import { escapeCsvValue } from './validation';
import type {
  AccuracyEvaluationResult,
  AgentRun,
  DamageAssessment,
  Detection,
  GeoreferenceResult,
  Mission,
  MissionBundle,
  PriorityZone,
  ResponseRecommendation,
} from './types';

export interface GeoJsonExportResult {
  available: boolean;
  reason?: string;
  recordCount: number;
  excludedCount: number;
  geojson: {
    type: 'FeatureCollection';
    metadata: Record<string, unknown>;
    features: Array<{
      type: 'Feature';
      id: string;
      geometry: { type: 'Point'; coordinates: [number, number] };
      properties: Record<string, unknown>;
    }>;
  } | null;
}

export function buildDetectionsGeoJson(
  mission: Mission,
  detections: Detection[],
  damageAssessments: DamageAssessment[],
  georeferences: GeoreferenceResult[]
): GeoJsonExportResult {
  const geoMap = new Map(georeferences.map((g) => [g.detectionId, g]));
  const dmgMap = new Map(damageAssessments.map((d) => [d.detectionId, d]));

  const features: Array<{
    type: 'Feature';
    id: string;
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: Record<string, unknown>;
  }> = [];

  let excludedCount = 0;

  for (const det of detections) {
    const geo = geoMap.get(det.id);
    if (!geo || geo.latitude === null || geo.longitude === null || geo.status === 'unavailable') {
      excludedCount++;
      continue;
    }
    const dmg = dmgMap.get(det.id);
    features.push({
      type: 'Feature',
      id: det.id,
      geometry: {
        type: 'Point',
        coordinates: [geo.longitude, geo.latitude], // RFC 7946 [lon, lat]
      },
      properties: {
        missionId: mission.id,
        missionName: mission.name,
        sourceAssetId: det.sourceAssetId,
        objectClass: det.objectClass,
        bboxPx: det.bboxPx,
        frameNumber: det.frameNumber ?? null,
        timestamp: det.timestamp,
        confidence: det.confidence,
        modelVersion: det.modelVersion,
        observationOrigin:
          det.modelVersion === 'manual-analyst-annotation'
            ? 'MANUAL_VISUAL_OBSERVATION'
            : det.isDemo
              ? 'SYNTHETIC_DEMO_MODEL'
              : 'MODEL_PREDICTION',
        damageSeverity: dmg?.severity ?? 'Unknown',
        damageConfidence: dmg?.confidence ?? null,
        georeferenceStatus: geo.status,
        georeferenceMethod: geo.method,
        sourceCrs: mission.crs,
        outputCrs: 'EPSG:4326',
        uncertaintyMeters: geo.uncertaintyMeters,
        reviewStatus: det.reviewStatus,
        dataOrigin: det.isDemo ? 'SYNTHETIC_DEMO' : 'USER_INGESTED',
      },
    });
  }

  if (features.length === 0) {
    return {
      available: false,
      reason:
        detections.length === 0
          ? 'Export unavailable: No detections exist for this mission. Run the analysis workflow first.'
          : 'Export unavailable: None of the current detections have valid WGS84 ground coordinates.',
      recordCount: 0,
      excludedCount,
      geojson: null,
    };
  }

  return {
    available: true,
    recordCount: features.length,
    excludedCount,
    geojson: {
      type: 'FeatureCollection',
      metadata: {
        missionId: mission.id,
        missionName: mission.name,
        crs: 'EPSG:4326',
        sourceMissionCrs: mission.crs,
        generatedAt: new Date().toISOString(),
        dataOrigin: mission.isDemo ? 'SYNTHETIC_DEMO_DATA' : 'USER_INGESTED_DATA',
        excludedUnlocatedCount: excludedCount,
      },
      features,
    },
  };
}

export interface CsvExportResult {
  available: boolean;
  reason?: string;
  recordCount: number;
  csvContent: string | null;
}

export function buildDetectionsCsv(
  mission: Mission,
  detections: Detection[],
  damageAssessments: DamageAssessment[],
  georeferences: GeoreferenceResult[]
): CsvExportResult {
  if (detections.length === 0) {
    return {
      available: false,
      reason: 'CSV export unavailable: No detections exist for this mission.',
      recordCount: 0,
      csvContent: null,
    };
  }

  const geoMap = new Map(georeferences.map((g) => [g.detectionId, g]));
  const dmgMap = new Map(damageAssessments.map((d) => [d.detectionId, d]));

  const headers = [
    'detection_id',
    'mission_id',
    'source_asset_id',
    'object_class',
    'bbox_x_px',
    'bbox_y_px',
    'bbox_w_px',
    'bbox_h_px',
    'timestamp',
    'confidence',
    'model_version',
    'damage_severity',
    'georef_status',
    'latitude_wgs84',
    'longitude_wgs84',
    'georef_method',
    'uncertainty_meters',
    'crs',
    'review_status',
    'data_origin',
  ];

  const rows = detections.map((det) => {
    const geo = geoMap.get(det.id);
    const dmg = dmgMap.get(det.id);
    return [
      det.id,
      mission.id,
      det.sourceAssetId,
      det.objectClass,
      det.bboxPx.x,
      det.bboxPx.y,
      det.bboxPx.width,
      det.bboxPx.height,
      det.timestamp,
      det.confidence ?? 'N/A',
      det.modelVersion,
      dmg?.severity ?? 'Unknown',
      geo?.status ?? 'unavailable',
      geo?.latitude ?? 'UNAVAILABLE',
      geo?.longitude ?? 'UNAVAILABLE',
      geo?.method ?? 'unavailable',
      geo?.uncertaintyMeters ?? 'N/A',
      geo?.crs ?? mission.crs,
      det.reviewStatus,
      det.isDemo ? 'SYNTHETIC_DEMO' : 'USER_INGESTED',
    ]
      .map(escapeCsvValue)
      .join(',');
  });

  return {
    available: true,
    recordCount: detections.length,
    csvContent: [headers.join(','), ...rows].join('\n'),
  };
}

export function buildDamageAssessmentCsv(
  mission: Mission,
  damageAssessments: DamageAssessment[],
  detections: Detection[],
  georeferences: GeoreferenceResult[]
): CsvExportResult {
  if (damageAssessments.length === 0) {
    return {
      available: false,
      reason: 'Damage assessment export unavailable: No assessments exist yet.',
      recordCount: 0,
      csvContent: null,
    };
  }
  const detMap = new Map(detections.map((d) => [d.id, d]));
  const geoMap = new Map(georeferences.map((g) => [g.detectionId, g]));
  const headers = [
    'assessment_id',
    'mission_id',
    'detection_id',
    'object_class',
    'target_type',
    'severity',
    'confidence',
    'method',
    'evidence',
    'source_asset_id',
    'comparison_asset_id',
    'latitude_wgs84',
    'longitude_wgs84',
    'review_status',
    'data_origin',
    'timestamp',
  ];
  const rows = damageAssessments.map((dmg) => {
    const det = detMap.get(dmg.detectionId);
    const geo = geoMap.get(dmg.detectionId);
    return [
      dmg.id,
      mission.id,
      dmg.detectionId,
      det?.objectClass ?? 'Unknown',
      dmg.targetType,
      dmg.severity,
      dmg.confidence ?? 'N/A',
      dmg.method,
      dmg.evidence,
      dmg.sourceAssetId,
      dmg.comparisonAssetId ?? 'Single-epoch',
      geo?.latitude ?? 'UNAVAILABLE',
      geo?.longitude ?? 'UNAVAILABLE',
      dmg.reviewStatus,
      dmg.isDemo ? 'SYNTHETIC_DEMO' : 'USER_INGESTED',
      dmg.timestamp,
    ]
      .map(escapeCsvValue)
      .join(',');
  });
  return {
    available: true,
    recordCount: damageAssessments.length,
    csvContent: [headers.join(','), ...rows].join('\n'),
  };
}

export function buildPriorityAndResponseCsv(
  mission: Mission,
  priorityZones: PriorityZone[],
  recommendations: ResponseRecommendation[]
): CsvExportResult {
  if (priorityZones.length === 0 && recommendations.length === 0) {
    return {
      available: false,
      reason: 'Priority & response report unavailable: Run analysis first.',
      recordCount: 0,
      csvContent: null,
    };
  }
  const recByZone = new Map(recommendations.map((r) => [r.priorityZoneId, r]));
  const headers = [
    'zone_id',
    'mission_id',
    'zone_name',
    'priority_score',
    'priority_tier',
    'uncertainty_level',
    'center_lat',
    'center_lon',
    'access_summary',
    'missing_inputs',
    'recommended_action',
    'route_summary',
    'review_status',
    'reviewed_by_role',
    'disclaimer',
  ];
  const rows = priorityZones.map((z) => {
    const rec = recByZone.get(z.id);
    return [
      z.id,
      mission.id,
      z.name,
      z.priorityScore,
      z.priorityTier,
      z.uncertaintyLevel,
      z.centerLat ?? 'UNAVAILABLE',
      z.centerLon ?? 'UNAVAILABLE',
      z.accessSummary,
      z.missingInputs.join('; '),
      rec?.recommendedAction ?? 'None drafted',
      rec?.routeSummary ?? 'N/A',
      rec?.reviewStatus ?? 'none',
      rec?.reviewedByRole ?? 'Unreviewed',
      rec?.disclaimer ?? z.scoreDisclaimer,
    ]
      .map(escapeCsvValue)
      .join(',');
  });
  return {
    available: true,
    recordCount: rows.length,
    csvContent: [headers.join(','), ...rows].join('\n'),
  };
}

export function buildGroundTruthEvaluationCsv(evalRes: AccuracyEvaluationResult): CsvExportResult {
  if (evalRes.status === 'not_evaluated' || evalRes.matches.length === 0) {
    return {
      available: false,
      reason: evalRes.message,
      recordCount: 0,
      csvContent: null,
    };
  }
  const headers = [
    'mission_id',
    'ground_truth_id',
    'detection_id',
    'object_class',
    'predicted_lat',
    'predicted_lon',
    'ground_truth_lat',
    'ground_truth_lon',
    'positional_error_meters',
    'mean_error_meters',
    'median_error_meters',
    'rmse_meters',
    'p90_error_meters',
    'meets_10m_target',
    'is_synthetic_gt',
  ];
  const rows = evalRes.matches.map((m) =>
    [
      evalRes.missionId,
      m.groundTruthId,
      m.detectionId,
      m.objectClass,
      m.predictedLat,
      m.predictedLon,
      m.groundTruthLat,
      m.groundTruthLon,
      m.errorMeters,
      evalRes.meanPositionalErrorMeters ?? 'N/A',
      evalRes.medianPositionalErrorMeters ?? 'N/A',
      evalRes.rmseMeters ?? 'N/A',
      evalRes.p90ErrorMeters ?? 'N/A',
      evalRes.meetsTarget === null ? 'Not evaluated' : evalRes.meetsTarget ? 'Yes' : 'No',
      evalRes.isSyntheticGroundTruth ? 'SYNTHETIC_DEMO_GT' : 'UPLOADED_GT',
    ]
      .map(escapeCsvValue)
      .join(',')
  );
  return {
    available: true,
    recordCount: rows.length,
    csvContent: [headers.join(','), ...rows].join('\n'),
  };
}

export function buildMissionReportJson(bundle: MissionBundle): {
  generatedAt: string;
  dataOrigin: string;
  disclaimer: string;
  mission: Mission;
  assetCount: number;
  agentExecutionSummary: Array<{
    stepOrder: number;
    agentName: AgentRun['agentName'];
    status: AgentRun['status'];
    durationMs: number | null;
    outputSummary: string;
    warnings: string[];
    attemptCount: number;
  }>;
  damageSummary: {
    totalAssessments: number;
    bySeverity: Record<string, number>;
    records: DamageAssessment[];
  };
  priorityZones: PriorityZone[];
  recommendations: ResponseRecommendation[];
  accuracyEvaluation: AccuracyEvaluationResult;
  briefSummary: MissionBundle['briefSummary'] | null;
} {
  const bySeverity = bundle.damageAssessments.reduce<Record<string, number>>((acc, d) => {
    acc[d.severity] = (acc[d.severity] || 0) + 1;
    return acc;
  }, {});
  return {
    generatedAt: new Date().toISOString(),
    dataOrigin: bundle.mission.isDemo ? 'SIMULATED DEMO DATA' : 'USER MISSION DATA',
    disclaimer:
      'Decision-support report generated from actual mission state. Not an official hazard rating or automated emergency dispatch order.',
    mission: bundle.mission,
    assetCount: bundle.assets.length,
    agentExecutionSummary: bundle.agentRuns.map((r) => ({
      stepOrder: r.stepOrder,
      agentName: r.agentName,
      status: r.status,
      durationMs: r.durationMs,
      outputSummary: r.outputSummary,
      warnings: r.warnings,
      attemptCount: r.attemptCount,
    })),
    damageSummary: {
      totalAssessments: bundle.damageAssessments.length,
      bySeverity,
      records: bundle.damageAssessments,
    },
    priorityZones: bundle.priorityZones,
    recommendations: bundle.recommendations,
    accuracyEvaluation: bundle.accuracyEvaluation,
    briefSummary: bundle.briefSummary ?? null,
  };
}
