import { describe, expect, it } from 'vitest';
import {
  authenticateRequest,
  requireRole,
  signSessionToken,
  verifySessionToken,
} from '../server/auth';
import { runAgenticWorkflow } from '../server/orchestrator';
import { evaluateGeoreferencingAccuracy, parseGroundTruthCsv } from '../src/shared/accuracy';
import { createSyntheticDemoMissionBundle } from '../src/shared/demoSeed';
import {
  buildDamageAssessmentCsv,
  buildDetectionsCsv,
  buildDetectionsGeoJson,
  buildGroundTruthEvaluationCsv,
  buildMissionReportJson,
  buildPriorityAndResponseCsv,
} from '../src/shared/exportUtils';
import { haversineDistanceMeters, projectPixelToGround } from '../src/shared/georeferencing';
import { computePriorityZones } from '../src/shared/scoring';
import {
  escapeCsvValue,
  inspectFileMagicBytes,
  validateAssetMetadata,
} from '../src/shared/validation';

describe('Upload & Metadata Validation', () => {
  it('verifies JPEG/PNG magic bytes and rejects disguised HTML/script payloads', () => {
    const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    expect(inspectFileMagicBytes(jpegHeader, 'drone.jpg')).toEqual({ valid: true, detectedKind: 'jpeg' });

    const fakeHtml = new TextEncoder().encode('<!DOCTYPE html><script>alert(1)</script>');
    const res = inspectFileMagicBytes(fakeHtml, 'evil.csv');
    expect(res.valid).toBe(false);
    expect(res.detectedKind).toBe('unknown');
  });

  it('flags missing UAV GNSS, altitude, orientation, and intrinsics with impact warnings', () => {
    const val = validateAssetMetadata('UAV Image', '2026-07-14T08:00:00Z', 'EPSG:4326', {});
    expect(val.status).toBe('Validation Warning');
    expect(val.missingRequiredFields).toContain('GNSS Latitude/Longitude');
    expect(val.missingRequiredFields).toContain('Altitude AGL (m)');
    expect(val.missingRequiredFields).toContain('Camera Orientation (Yaw/Pitch)');
    expect(val.missingRequiredFields).toContain('Camera Intrinsics (Focal/Sensor)');
  });
});

describe('Georeferencing Transformations & Uncertainty', () => {
  it('returns unavailable without fabricating coordinates when GNSS is missing', () => {
    const res = projectPixelToGround({
      missionId: 'm1',
      detectionId: 'd1',
      sourceAssetId: 'a1',
      bboxPx: { x: 100, y: 100, width: 50, height: 50 },
      metadata: { altitudeM: 100 },
      isDemo: false,
      timestamp: '2026-07-14T08:00:00Z',
    });
    expect(res.status).toBe('unavailable');
    expect(res.latitude).toBeNull();
    expect(res.longitude).toBeNull();
  });

  it('projects pinhole pixel ray to ground coordinates with realistic offset and uncertainty', () => {
    const res = projectPixelToGround({
      missionId: 'm1',
      detectionId: 'd2',
      sourceAssetId: 'a1',
      bboxPx: { x: 650, y: 350, width: 100, height: 80 },
      metadata: {
        gnssLat: 26.7574,
        gnssLon: 94.2108,
        altitudeM: 120,
        yawDeg: 0,
        pitchDeg: 60,
        rollDeg: 0,
        focalLengthMm: 24,
        sensorWidthMm: 36,
        sensorHeightMm: 20.25,
        imageWidthPx: 1408,
        imageHeightPx: 768,
      },
      isDemo: true,
      timestamp: '2026-07-14T09:42:18Z',
    });
    expect(res.status).toBe('projected');
    expect(res.method).toBe('pinhole_camera_projection');
    expect(res.latitude).not.toBeNull();
    expect(res.longitude).not.toBeNull();
    expect(res.latitude!).toBeGreaterThan(26.7574); // Looking North with pitch 60 deg
    expect(res.uncertaintyMeters).toBeGreaterThan(0);
  });
});

describe('Accuracy Evaluation & Mean Positional Error', () => {
  it('reports "Not evaluated — ground truth not provided" when ground truth is absent', () => {
    const res = evaluateGeoreferencingAccuracy('m1', [], [], []);
    expect(res.status).toBe('not_evaluated');
    expect(res.message).toBe('Not evaluated — ground truth not provided');
    expect(res.meetsTarget).toBeNull();
    expect(res.meanPositionalErrorMeters).toBeNull();
  });

  it('computes geodesic mean positional error in metres against ground truth', () => {
    const gt = parseGroundTruthCsv(
      'id,class,lat,lon,timestamp\ngt1,Vehicle,26.758000,94.211000,2026-07-14T09:00:00Z',
      'm1'
    );
    expect(gt.records.length).toBe(1);

    const distCheck = haversineDistanceMeters(26.758, 94.211, 26.758045, 94.211045);
    expect(distCheck).toBeGreaterThan(5);
    expect(distCheck).toBeLessThan(8);

    const evalOut = evaluateGeoreferencingAccuracy(
      'm1',
      [
        {
          id: 'det1',
          missionId: 'm1',
          sourceAssetId: 'a1',
          objectClass: 'Vehicle',
          bboxPx: { x: 10, y: 10, width: 20, height: 20 },
          timestamp: '2026-07-14T09:00:00Z',
          confidence: 0.9,
          confidenceNote: 'test',
          modelVersion: 'test',
          isDemo: true,
          reviewStatus: 'unreviewed',
        },
      ],
      [
        {
          id: 'geo1',
          missionId: 'm1',
          detectionId: 'det1',
          sourceAssetId: 'a1',
          status: 'projected',
          latitude: 26.758045,
          longitude: 94.211045,
          crs: 'EPSG:4326',
          method: 'pinhole_camera_projection',
          requiredInputsUsed: [],
          missingInputs: [],
          uncertaintyMeters: 6,
          explanation: 'test',
          timestamp: '2026-07-14T09:00:00Z',
          isDemo: true,
        },
      ],
      gt.records
    );

    expect(evalOut.status).toBe('evaluated');
    expect(evalOut.matchedCount).toBe(1);
    expect(evalOut.meanPositionalErrorMeters).toBeLessThan(10);
    expect(evalOut.meetsTarget).toBe(true);
  });
});

describe('Priority Scoring & Missing-Data Handling', () => {
  it('flags missing GIS layers without fabricating values', () => {
    const bundle = createSyntheticDemoMissionBundle();
    runAgenticWorkflow(bundle, { actorRole: 'analyst' });
    // Now compute with all GIS layers stripped out
    const zonesNoLayers = computePriorityZones({
      mission: bundle.mission,
      detections: bundle.detections,
      damageAssessments: bundle.damageAssessments,
      georeferences: bundle.georeferences,
      layers: [],
      timestamp: '2026-07-14T10:00:00Z',
    });
    expect(zonesNoLayers.length).toBeGreaterThan(0);
    expect(zonesNoLayers[0].missingInputs).toContain('Population distribution layer');
    expect(zonesNoLayers[0].missingInputs).toContain('Road network layer');
    expect(zonesNoLayers[0].uncertaintyLevel).toBe('High');
  });
});

describe('Agent Workflow Failure & Safe Retry Without Duplication', () => {
  it('halts on failure and resumes safely without duplicating records', () => {
    const bundle = createSyntheticDemoMissionBundle();
    const failed = runAgenticWorkflow(bundle, {
      actorRole: 'analyst',
      simulateFailureAtStep: 'Georeferencing Agent',
    });
    expect(failed.mission.status).toBe('Failed');
    const failedStep = failed.agentRuns.find((r) => r.agentName === 'Georeferencing Agent');
    expect(failedStep?.status).toBe('Failed');
    expect(failed.priorityZones.length).toBe(0);

    const detCountBeforeRetry = failed.detections.length;

    const retried = runAgenticWorkflow(failed, {
      actorRole: 'analyst',
      retryFromStep: 'Georeferencing Agent',
    });
    expect(retried.mission.status).toBe('Completed with Warnings');
    expect(retried.detections.length).toBe(detCountBeforeRetry);
    expect(retried.georeferences.length).toBe(detCountBeforeRetry);
    expect(retried.priorityZones.length).toBeGreaterThan(0);
  });
});

describe('GeoJSON & CSV Export Sanitization', () => {
  it('neutralizes CSV formula injection and builds RFC-7946 [lon, lat] GeoJSON', () => {
    expect(escapeCsvValue('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeCsvValue('-26.75')).toBe('-26.75');

    const bundle = createSyntheticDemoMissionBundle();
    runAgenticWorkflow(bundle, { actorRole: 'analyst' });

    const geo = buildDetectionsGeoJson(
      bundle.mission,
      bundle.detections,
      bundle.damageAssessments,
      bundle.georeferences
    );
    expect(geo.available).toBe(true);
    expect(geo.geojson?.features[0].geometry.coordinates[0]).toBeGreaterThan(90); // lon first
    expect(geo.geojson?.features[0].geometry.coordinates[1]).toBeLessThan(30); // lat second

    const csv = buildDetectionsCsv(
      bundle.mission,
      bundle.detections,
      bundle.damageAssessments,
      bundle.georeferences
    );
    expect(csv.available).toBe(true);
    expect(csv.csvContent).toContain('detection_id,mission_id');
    expect(csv.csvContent).toContain('SYNTHETIC_DEMO');

    const dmgCsv = buildDamageAssessmentCsv(
      bundle.mission,
      bundle.damageAssessments,
      bundle.detections,
      bundle.georeferences
    );
    expect(dmgCsv.available).toBe(true);
    expect(dmgCsv.csvContent).toContain('assessment_id,mission_id');

    const prioCsv = buildPriorityAndResponseCsv(
      bundle.mission,
      bundle.priorityZones,
      bundle.recommendations
    );
    expect(prioCsv.available).toBe(true);
    expect(prioCsv.csvContent).toContain('zone_id,mission_id');

    const gtCsvEmpty = buildGroundTruthEvaluationCsv(bundle.accuracyEvaluation);
    expect(gtCsvEmpty.available).toBe(false);

    const reportJson = buildMissionReportJson(bundle);
    expect(reportJson.dataOrigin).toBe('SIMULATED DEMO DATA');
    expect(reportJson.agentExecutionSummary.length).toBe(7);
    expect(reportJson.damageSummary.totalAssessments).toBe(bundle.damageAssessments.length);
  });
});

describe('RBAC & Session Token Enforcement', () => {
  it('verifies HMAC tokens and blocks unauthorized role actions', () => {
    const token = signSessionToken('analyst');
    const payload = verifySessionToken(token);
    expect(payload?.role).toBe('analyst');
    expect(verifySessionToken(`${token}tampered`)).toBeNull();

    let statusSet = 0;
    const mockReq = { headers: { authorization: `Bearer ${token}` } } as never;
    const mockRes = {
      status(code: number) {
        statusSet = code;
        return this;
      },
      json() {
        return this;
      },
    } as never;

    let nextCalled = false;
    authenticateRequest(mockReq, mockRes, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(true);

    let rbacNext = false;
    requireRole(['incident_commander', 'administrator'])(mockReq, mockRes, () => {
      rbacNext = true;
    });
    expect(rbacNext).toBe(false);
    expect(statusSet).toBe(403);
  });
});
