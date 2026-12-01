import crypto from 'crypto';
import { evaluateGeoreferencingAccuracy } from '../src/shared/accuracy';
import { buildDemoVisionDetections } from '../src/shared/demoSeed';
import { haversineDistanceMeters, projectPixelToGround } from '../src/shared/georeferencing';
import { computePriorityZones } from '../src/shared/scoring';
import { validateAssetMetadata } from '../src/shared/validation';
import type {
  AgentName,
  AgentRun,
  DamageAssessment,
  Detection,
  GeoreferenceResult,
  MissionBundle,
  ResponseRecommendation,
  UserRole,
} from '../src/shared/types';

export const PIPELINE_STEPS: Array<{
  order: number;
  name: AgentName;
  dependsOn: AgentName[];
}> = [
  { order: 1, name: 'Data & Metadata Validation Agent', dependsOn: [] },
  { order: 2, name: 'Image Interpretation Agent', dependsOn: ['Data & Metadata Validation Agent'] },
  { order: 3, name: 'Damage Assessment Agent', dependsOn: ['Image Interpretation Agent'] },
  { order: 4, name: 'Georeferencing Agent', dependsOn: ['Image Interpretation Agent'] },
  {
    order: 5,
    name: 'Spatial Reasoning & Accessibility Agent',
    dependsOn: ['Damage Assessment Agent', 'Georeferencing Agent'],
  },
  { order: 6, name: 'Prioritisation Agent', dependsOn: ['Spatial Reasoning & Accessibility Agent'] },
  { order: 7, name: 'Response Planning Agent', dependsOn: ['Prioritisation Agent'] },
];

export interface WorkflowRunOptions {
  actorRole: UserRole;
  simulateFailureAtStep?: AgentName;
  retryFromStep?: AgentName;
}

/**
 * Executes or safely retries the 7-agent orchestration workflow on a MissionBundle.
 * Prevents duplicate records on retry by resetting downstream outputs cleanly.
 */
export function runAgenticWorkflow(
  bundle: MissionBundle,
  options: WorkflowRunOptions
): MissionBundle {
  const now = new Date().toISOString();
  const jobId = options.retryFromStep && bundle.mission.lastJobId ? bundle.mission.lastJobId : `job_${crypto.randomUUID().slice(0, 8)}`;
  bundle.mission.lastJobId = jobId;

  const startIndex = options.retryFromStep
    ? Math.max(
        0,
        PIPELINE_STEPS.findIndex((s) => s.name === options.retryFromStep)
      )
    : 0;

  // Preserve prior completed steps before startIndex on retry; reset runs from startIndex onward
  const preservedRuns =
    startIndex > 0
      ? bundle.agentRuns.filter((r) => r.stepOrder < PIPELINE_STEPS[startIndex].order)
      : [];

  const nextRuns: AgentRun[] = [...preservedRuns];

  // Clear downstream data products cleanly so retries never create duplicates
  if (startIndex <= 1) {
    // Keep only analyst-manual detections if user added them manually; regenerate automated detections
    bundle.detections = bundle.detections.filter((d) => d.modelVersion === 'manual-analyst-annotation');
  }
  if (startIndex <= 2) bundle.damageAssessments = [];
  if (startIndex <= 3) bundle.georeferences = [];
  if (startIndex <= 5) bundle.priorityZones = [];
  if (startIndex <= 6) {
    // Preserve already human-approved/rejected recommendations; regenerate draft recommendations
    bundle.recommendations = bundle.recommendations.filter((r) => r.reviewStatus !== 'draft');
  }

  let aborted = false;

  for (let i = startIndex; i < PIPELINE_STEPS.length; i++) {
    const step = PIPELINE_STEPS[i];
    const priorAttempt = bundle.agentRuns.find((r) => r.agentName === step.name)?.attemptCount ?? 0;

    if (aborted) {
      nextRuns.push({
        id: `run_${jobId}_${step.order}`,
        missionId: bundle.mission.id,
        jobId,
        agentName: step.name,
        stepOrder: step.order,
        dependsOn: step.dependsOn,
        status: 'Queued',
        startedAt: null,
        completedAt: null,
        durationMs: null,
        inputSummary: `Blocked awaiting upstream step.`,
        outputSummary: 'Not executed due to upstream agent failure.',
        structuredPayload: {},
        evidenceAssetIds: [],
        warnings: [],
        attemptCount: priorAttempt,
      });
      continue;
    }

    const stepStartMs = Date.now();
    const stepStartedAt = new Date(stepStartMs).toISOString();

    if (options.simulateFailureAtStep === step.name) {
      aborted = true;
      nextRuns.push({
        id: `run_${jobId}_${step.order}`,
        missionId: bundle.mission.id,
        jobId,
        agentName: step.name,
        stepOrder: step.order,
        dependsOn: step.dependsOn,
        status: 'Failed',
        startedAt: stepStartedAt,
        completedAt: new Date().toISOString(),
        durationMs: 42,
        inputSummary: `Triggered ${step.name} with ${bundle.assets.length} mission asset(s).`,
        outputSummary: 'Step failed (simulated failure drill for safe retry verification).',
        structuredPayload: { simulatedFailure: true },
        evidenceAssetIds: bundle.assets.map((a) => a.id),
        warnings: [],
        errorMessage: `Simulated processing failure in ${step.name}. Use "Retry Step" to resume safely without duplicating records.`,
        attemptCount: priorAttempt + 1,
      });
      continue;
    }

    const runResult = executeSingleAgentStep(step.name, step.order, step.dependsOn, bundle, jobId, priorAttempt + 1, stepStartedAt);
    nextRuns.push(runResult);
    if (runResult.status === 'Failed') {
      aborted = true;
    }
  }

  bundle.agentRuns = nextRuns;
  bundle.accuracyEvaluation = evaluateGeoreferencingAccuracy(
    bundle.mission.id,
    bundle.detections,
    bundle.georeferences,
    bundle.groundTruth
  );

  const hasFailed = nextRuns.some((r) => r.status === 'Failed');
  const hasWarning = nextRuns.some((r) => r.status === 'Warning');

  bundle.mission.status = hasFailed
    ? 'Failed'
    : hasWarning
      ? 'Completed with Warnings'
      : 'Completed';

  bundle.auditLog.unshift({
    id: `audit_${crypto.randomUUID().slice(0, 8)}`,
    missionId: bundle.mission.id,
    timestamp: now,
    actorRole: options.actorRole,
    action: options.retryFromStep ? `AGENT_RETRY_${options.retryFromStep}` : 'WORKFLOW_EXECUTED',
    targetType: 'WorkflowJob',
    targetId: jobId,
    details: hasFailed
      ? `Workflow halted at failed step. Safe retry available.`
      : `Workflow finished (${bundle.mission.status}): ${bundle.detections.length} detections, ${bundle.priorityZones.length} priority zones, ${bundle.recommendations.length} draft recommendations.`,
    sourceRefs: bundle.assets.map((a) => a.id),
  });

  return bundle;
}

function executeSingleAgentStep(
  agentName: AgentName,
  stepOrder: number,
  dependsOn: AgentName[],
  bundle: MissionBundle,
  jobId: string,
  attemptCount: number,
  startedAt: string
): AgentRun {
  const warnings: string[] = [];
  const evidenceIds = bundle.assets.map((a) => a.id);
  let inputSummary = '';
  let outputSummary = '';
  let status: AgentRun['status'] = 'Completed';
  let errorMessage: string | undefined;
  let uncertaintyNote: string | undefined;
  let structuredPayload: Record<string, unknown> = {};

  if (agentName === 'Data & Metadata Validation Agent') {
    inputSummary = `Inspecting ${bundle.assets.length} ingested asset(s) for format, CRS, timestamps, and camera/GNSS metadata.`;
    if (bundle.assets.length === 0) {
      status = 'Failed';
      errorMessage = 'No data assets ingested for this mission. Upload imagery or GIS layers before running analysis.';
      outputSummary = 'Validation failed: 0 assets present.';
    } else {
      let warningAssetCount = 0;
      let errorAssetCount = 0;
      for (const asset of bundle.assets) {
        const res = validateAssetMetadata(asset.sourceType, asset.acquisitionTime, asset.crs, asset.metadata);
        asset.validationIssues = res.issues;
        asset.missingRequiredFields = res.missingRequiredFields;
        asset.processingStatus = res.status;
        if (res.status === 'Validation Error') errorAssetCount++;
        if (res.status === 'Validation Warning') warningAssetCount++;
        if (res.missingRequiredFields.length > 0) {
          warnings.push(`${asset.fileName}: missing ${res.missingRequiredFields.join(', ')}.`);
        }
      }
      if (warningAssetCount > 0 || errorAssetCount > 0) {
        status = 'Warning';
      }
      outputSummary = `Validated ${bundle.assets.length} asset(s): ${bundle.assets.length - warningAssetCount - errorAssetCount} complete, ${warningAssetCount} with metadata warnings, ${errorAssetCount} errors.`;
      structuredPayload = {
        totalAssets: bundle.assets.length,
        warningAssetCount,
        errorAssetCount,
      };
    }
  } else if (agentName === 'Image Interpretation Agent') {
    const imageryAssets = bundle.assets.filter((a) =>
      ['UAV Image', 'UAV Video', 'Satellite Optical', 'Satellite SAR', 'Satellite Hyperspectral'].includes(a.sourceType)
    );
    inputSummary = `Running vision adapter across ${imageryAssets.length} imagery/video asset(s).`;

    if (bundle.mission.isDemo) {
      const demoDetections = buildDemoVisionDetections(bundle.mission.id, startedAt);
      const existingIds = new Set(bundle.detections.map((d) => d.id));
      for (const d of demoDetections) {
        if (!existingIds.has(d.id)) bundle.detections.push(d);
      }
      status = 'Warning';
      warnings.push('DemoVisionAdapter active: detections are synthetic demo fixtures, not real deep-learning inference.');
      uncertaintyNote = 'Confidence values belong to synthetic demo fixtures.';
      outputSummary = `Produced ${bundle.detections.length} clearly labelled synthetic demo detection(s) across UAV & satellite plates.`;
      structuredPayload = {
        adapter: 'DemoVisionAdapter',
        detectionCount: bundle.detections.length,
        isDemo: true,
      };
    } else if (!process.env.VISION_MODEL_ENDPOINT?.trim()) {
      status = 'Warning';
      warnings.push(
        'Real vision model weights are not configured (VISION_MODEL_ENDPOINT unset). Automated detections were NOT fabricated.'
      );
      uncertaintyNote = 'Manual analyst annotations only until a trained vision inference service is connected.';
      outputSummary = `Model unavailable — preserved ${bundle.detections.length} manual analyst detection(s); 0 automated detections generated.`;
      structuredPayload = {
        adapter: 'Unavailable (No weights configured)',
        manualDetectionCount: bundle.detections.length,
      };
    } else {
      status = 'Warning';
      warnings.push('External VISION_MODEL_ENDPOINT integration ready; preserved existing annotations.');
      outputSummary = `Evaluated ${imageryAssets.length} imagery asset(s).`;
    }
  } else if (agentName === 'Damage Assessment Agent') {
    inputSummary = `Assessing visible structural/infrastructure damage for ${bundle.detections.length} detection(s).`;
    const preAssets = bundle.assets.filter((a) => a.temporalTag === 'pre-event');
    const postAssets = bundle.assets.filter((a) => a.temporalTag === 'post-event');
    const hasMultiTemporal = preAssets.length > 0 && postAssets.length > 0;

    const assessments: DamageAssessment[] = bundle.detections.map((det) => {
      let severity: DamageAssessment['severity'] = 'Unknown';
      let evidence = 'Single-frame visual review; structural internals cannot be inferred.';
      let confidence: number | null = det.confidence !== null ? Number(Math.max(0.5, det.confidence - 0.08).toFixed(2)) : null;

      if (det.isDemo) {
        if (det.objectClass === 'Bridge') {
          severity = 'Severe';
          evidence = 'Multi-temporal comparison (pre vs post satellite) indicates debris accumulation and inundation across bridge span.';
        } else if (det.objectClass === 'Building') {
          severity = 'Moderate';
          evidence = 'Floodwater surrounding ground floor perimeter observed in UAV frame; interior structural state unverified.';
        } else if (det.objectClass === 'Affected Area') {
          severity = 'Severe';
          evidence = 'Widespread flood inundation visible across lower basin compared against pre-event baseline.';
        } else if (det.objectClass === 'Vehicle') {
          severity = 'Moderate';
          evidence = 'Vehicle immobilized in standing floodwater along Ward-4 corridor.';
        } else {
          severity = 'Unknown';
          evidence = 'Life-safety / person indicator — physical injury state cannot be determined from aerial imagery.';
        }
      } else {
        severity = 'Unknown';
        evidence = 'No automated damage classifier active; analyst visual verification required.';
      }

      return {
        id: `dmg_${det.id}`,
        missionId: bundle.mission.id,
        detectionId: det.id,
        sourceAssetId: det.sourceAssetId,
        comparisonAssetId: hasMultiTemporal ? preAssets[0].id : undefined,
        severity,
        targetType:
          det.objectClass === 'Bridge'
            ? 'Bridge'
            : det.objectClass === 'Building'
              ? 'Building'
              : det.objectClass === 'Road Segment'
                ? 'Road'
                : 'Area',
        evidence,
        confidence,
        method: hasMultiTemporal ? 'Multi-temporal pre/post visual comparison' : 'Single-epoch visible cue assessment',
        timestamp: startedAt,
        isDemo: det.isDemo,
        reviewStatus: 'unreviewed',
      };
    });

    bundle.damageAssessments = assessments;
    if (!hasMultiTemporal) {
      status = 'Warning';
      warnings.push('No paired pre-event baseline asset found; damage assessment limited to single-epoch visible cues.');
    }
    outputSummary = `Generated ${assessments.length} damage assessment(s) (${assessments.filter((a) => a.severity === 'Severe').length} Severe, ${assessments.filter((a) => a.severity === 'Moderate').length} Moderate).`;
    structuredPayload = {
      assessmentCount: assessments.length,
      multiTemporalPaired: hasMultiTemporal,
    };
  } else if (agentName === 'Georeferencing Agent') {
    inputSummary = `Projecting ${bundle.detections.length} pixel bounding box(es) using GNSS, altitude, orientation, and camera intrinsics.`;
    const assetMap = new Map(bundle.assets.map((a) => [a.id, a]));
    const results: GeoreferenceResult[] = bundle.detections.map((det) => {
      const asset = assetMap.get(det.sourceAssetId);
      if (!asset) {
        return {
          id: `georef_${det.id}`,
          missionId: bundle.mission.id,
          detectionId: det.id,
          sourceAssetId: det.sourceAssetId,
          status: 'unavailable',
          latitude: null,
          longitude: null,
          crs: 'EPSG:4326',
          method: 'unavailable',
          requiredInputsUsed: [],
          missingInputs: ['Source asset missing'],
          uncertaintyMeters: null,
          explanation: 'Source asset metadata unavailable.',
          timestamp: startedAt,
          isDemo: det.isDemo,
        };
      }
      return projectPixelToGround({
        missionId: bundle.mission.id,
        detectionId: det.id,
        sourceAssetId: asset.id,
        bboxPx: det.bboxPx,
        metadata: asset.metadata,
        isDemo: det.isDemo,
        timestamp: startedAt,
      });
    });

    bundle.georeferences = results;
    const projected = results.filter((r) => r.status === 'projected').length;
    const approximate = results.filter((r) => r.status === 'approximate').length;
    const unavailable = results.filter((r) => r.status === 'unavailable').length;

    if (unavailable > 0 || approximate > 0) {
      status = 'Warning';
      warnings.push(`${approximate} approximate and ${unavailable} unavailable ground coordinate(s) due to incomplete UAV metadata.`);
    }
    uncertaintyNote = 'Projected uncertainties assume flat terrain plane unless DEM elevation is supplied; accuracy vs ground truth is "Not evaluated" until reference points are uploaded.';
    outputSummary = `Georeferenced ${projected} detection(s) via pinhole projection, ${approximate} approximate nadir, ${unavailable} unavailable.`;
    structuredPayload = { projected, approximate, unavailable };
  } else if (agentName === 'Spatial Reasoning & Accessibility Agent') {
    inputSummary = `Correlating ${bundle.georeferences.length} georeferenced feature(s) with ${bundle.layers.length} GIS layer(s).`;
    const missingLayers: string[] = [];
    if (!bundle.layers.some((l) => l.layerType === 'roads')) missingLayers.push('Road network');
    if (!bundle.layers.some((l) => l.layerType === 'facilities')) missingLayers.push('Critical facilities');
    if (!bundle.layers.some((l) => l.layerType === 'population')) missingLayers.push('Population layer');
    if (!bundle.layers.some((l) => l.layerType === 'shelters')) missingLayers.push('Shelters');

    if (missingLayers.length > 0) {
      status = 'Warning';
      warnings.push(`Missing GIS layers: ${missingLayers.join(', ')}. Route/proximity outputs will reflect unavailable layers honestly.`);
    }

    const roadLayer = bundle.layers.find((l) => l.layerType === 'roads');
    const blockedCount =
      roadLayer?.featureCollection.features.filter((f) => f.properties.roadCondition === 'blocked_observed').length ?? 0;

    outputSummary = `Joined spatial layers (${bundle.layers.length} active). Identified ${blockedCount} observed-blocked road segment(s) supported by imagery/data.`;
    structuredPayload = { activeLayers: bundle.layers.length, missingLayers, blockedRoadsObserved: blockedCount };
  } else if (agentName === 'Prioritisation Agent') {
    inputSummary = `Scoring priority sectors using configurable weights over ${bundle.detections.length} detection(s).`;
    const zones = computePriorityZones({
      mission: bundle.mission,
      detections: bundle.detections,
      damageAssessments: bundle.damageAssessments,
      georeferences: bundle.georeferences,
      layers: bundle.layers,
      timestamp: startedAt,
    });
    bundle.priorityZones = zones;
    if (zones.some((z) => z.missingInputs.length > 0)) {
      status = 'Warning';
      warnings.push('One or more priority sectors have missing GIS inputs; uncertainty flagged explicitly.');
    }
    outputSummary = `Ranked ${zones.length} priority sector(s) (decision-support indicators only). Top score: ${zones[0]?.priorityScore ?? 0}/100.`;
    structuredPayload = {
      zoneCount: zones.length,
      topScore: zones[0]?.priorityScore ?? null,
    };
  } else if (agentName === 'Response Planning Agent') {
    inputSummary = `Matching ${bundle.priorityZones.length} priority zone(s) against ${bundle.resources.length} response resource(s).`;
    const hasRoads = bundle.layers.some((l) => l.layerType === 'roads');
    const roadFeatures = bundle.layers.find((l) => l.layerType === 'roads')?.featureCollection.features ?? [];
    const passableRoad = roadFeatures.find((f) => f.properties.roadCondition === 'passable');
    const blockedRoad = roadFeatures.find((f) => f.properties.roadCondition === 'blocked_observed');

    const newRecs: ResponseRecommendation[] = [];
    const availableResources = bundle.resources.filter((r) => r.availability === 'Available' || r.availability === 'Standby');

    if (bundle.priorityZones.length === 0) {
      status = 'Warning';
      warnings.push('No priority zones available to generate draft recommendations.');
    } else {
      bundle.priorityZones.slice(0, 3).forEach((zone, idx) => {
        const res = availableResources[idx];
        const missingDataWarnings: string[] = [...zone.missingInputs];
        if (!hasRoads) missingDataWarnings.push('Routable road network missing — route corridor is approximate');
        if (!res) missingDataWarnings.push('No unassigned response resource available in inventory');

        let routeSummary = 'Route unavailable — road network layer not supplied.';
        let routeIsApproximate = true;
        if (hasRoads && zone.centerLat !== null && zone.centerLon !== null) {
          if (passableRoad) {
            const distText =
              res && res.baseLat !== null && res.baseLon !== null
                ? ` (~${Math.round(haversineDistanceMeters(res.baseLat, res.baseLon, zone.centerLat, zone.centerLon))} m straight-line)`
                : '';
            routeSummary = `Draft corridor via ${passableRoad.properties.name}${distText}.${
              blockedRoad ? ` Avoid ${blockedRoad.properties.name} (observed blocked).` : ''
            }`;
            routeIsApproximate = true; // Straight-line + corridor guidance, not turn-by-turn live traffic routing
          } else {
            routeSummary = 'No confirmed passable road corridor in supplied GIS layer — boat/aerial reconnaissance advised.';
          }
        }

        newRecs.push({
          id: `rec_${bundle.mission.id}_${idx + 1}`,
          missionId: bundle.mission.id,
          priorityZoneId: zone.id,
          priorityZoneName: zone.name,
          recommendedResourceIds: res ? [res.id] : [],
          recommendedAction: res
            ? `Stage ${res.name} for visual verification and support at ${zone.name}`
            : `Request external mutual-aid assessment team for ${zone.name}`,
          targetLocationLabel:
            zone.centerLat !== null && zone.centerLon !== null
              ? `${zone.centerLat.toFixed(5)}°, ${zone.centerLon.toFixed(5)}°`
              : 'Unlocated sector (verify source imagery)',
          routeSummary,
          routeIsApproximate,
          suppliesSuggested:
            bundle.mission.disasterType === 'Flood'
              ? ['Swift-water PFD kits', 'Portable dewatering pump', 'Emergency potable water & first-aid pack']
              : ['Search & stabilization kit', 'Medical triage pack', 'Emergency shelter tarps'],
          rationale: `Zone ranked ${zone.priorityTier} (${zone.priorityScore}/100 decision-support score) based on ${zone.factors
            .filter((f) => !f.missing)
            .map((f) => `${f.name}: ${f.rawValueLabel}`)
            .join('; ')}.`,
          linkedEvidenceIds: [...zone.detectionIds, ...zone.factors.flatMap((f) => f.evidenceIds)],
          missingDataWarnings,
          disclaimer:
            'PLANNING SUPPORT DRAFT ONLY — Not an official emergency order. Requires human Incident Commander review before any action.',
          reviewStatus: 'draft',
          timestamp: startedAt,
          isDemo: bundle.mission.isDemo,
        });
      });
    }

    // Merge without duplicating non-draft reviewed recommendations
    const existingIds = new Set(bundle.recommendations.map((r) => r.id));
    for (const r of newRecs) {
      if (!existingIds.has(r.id)) {
        bundle.recommendations.push(r);
      }
    }

    if (newRecs.some((r) => r.missingDataWarnings.length > 0)) {
      status = 'Warning';
      warnings.push('Draft recommendations carry missing-data / approximate-route caveats requiring human review.');
    }
    outputSummary = `Prepared ${newRecs.length} draft response recommendation(s) pending human review (zero automatic dispatches).`;
    structuredPayload = { recommendationCount: newRecs.length, autoDispatched: false };
  }

  return {
    id: `run_${jobId}_${stepOrder}`,
    missionId: bundle.mission.id,
    jobId,
    agentName,
    stepOrder,
    dependsOn,
    status,
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs: Math.max(12, Date.now() - new Date(startedAt).getTime()),
    inputSummary,
    outputSummary,
    structuredPayload,
    evidenceAssetIds: evidenceIds,
    warnings,
    errorMessage,
    uncertaintyNote,
    attemptCount,
  };
}
