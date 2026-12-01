import { haversineDistanceMeters } from './georeferencing';
import { isValidLatitude, isValidLongitude } from './validation';
import type {
  AccuracyEvaluationResult,
  AccuracyMatchPair,
  Detection,
  DetectionClass,
  GeoreferenceResult,
  GroundTruthRecord,
} from './types';

export const CHALLENGE_TARGET_METERS = 10.0;
const DEFAULT_MAX_MATCH_RADIUS_M = 250;

export function parseGroundTruthCsv(
  csvText: string,
  missionId: string,
  isDemo = false
): { records: GroundTruthRecord[]; errors: string[] } {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return { records: [], errors: ['CSV must include a header row and at least one data row.'] };
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const latIdx = headers.findIndex((h) => h === 'lat' || h === 'latitude');
  const lonIdx = headers.findIndex((h) => h === 'lon' || h === 'lng' || h === 'longitude');
  const classIdx = headers.findIndex((h) => h === 'class' || h === 'object_class' || h === 'label');
  const idIdx = headers.findIndex((h) => h === 'id' || h === 'gt_id');
  const tsIdx = headers.findIndex((h) => h === 'timestamp' || h === 'time');

  if (latIdx === -1 || lonIdx === -1) {
    return {
      records: [],
      errors: ['CSV must contain latitude ("lat" or "latitude") and longitude ("lon" or "longitude") columns.'],
    };
  }

  const records: GroundTruthRecord[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const lat = Number(cols[latIdx]);
    const lon = Number(cols[lonIdx]);
    if (!isValidLatitude(lat) || !isValidLongitude(lon)) {
      errors.push(`Row ${i + 1}: Invalid coordinates (${cols[latIdx]}, ${cols[lonIdx]}).`);
      continue;
    }
    const rawClass = classIdx >= 0 ? cols[classIdx] : 'Building';
    const objectClass = normalizeClassLabel(rawClass);
    records.push({
      id: idIdx >= 0 && cols[idIdx] ? cols[idIdx] : `gt_${i}`,
      missionId,
      objectClass,
      latitude: lat,
      longitude: lon,
      timestamp: tsIdx >= 0 ? cols[tsIdx] : undefined,
      sourceLabel: isDemo ? 'Synthetic Ground Truth Sample' : 'Uploaded Ground Truth CSV',
      isDemo,
    });
  }

  return { records, errors };
}

export function parseGroundTruthGeoJson(
  raw: unknown,
  missionId: string,
  isDemo = false
): { records: GroundTruthRecord[]; errors: string[] } {
  if (!raw || typeof raw !== 'object') {
    return { records: [], errors: ['Invalid JSON object.'] };
  }
  const fc = raw as { type?: string; features?: Array<Record<string, unknown>> };
  if (fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
    return { records: [], errors: ['GeoJSON must be a FeatureCollection.'] };
  }

  const records: GroundTruthRecord[] = [];
  const errors: string[] = [];

  fc.features.forEach((feat, idx) => {
    const geom = feat.geometry as { type?: string; coordinates?: unknown } | undefined;
    const props = (feat.properties ?? {}) as Record<string, unknown>;
    if (!geom || geom.type !== 'Point' || !Array.isArray(geom.coordinates) || geom.coordinates.length < 2) {
      errors.push(`Feature ${idx + 1}: Expected Point geometry.`);
      return;
    }
    const lon = Number(geom.coordinates[0]);
    const lat = Number(geom.coordinates[1]);
    if (!isValidLatitude(lat) || !isValidLongitude(lon)) {
      errors.push(`Feature ${idx + 1}: Coordinates out of WGS84 range.`);
      return;
    }
    records.push({
      id: String(props.id ?? `gt_geojson_${idx + 1}`),
      missionId,
      objectClass: normalizeClassLabel(String(props.class ?? props.objectClass ?? 'Building')),
      latitude: lat,
      longitude: lon,
      timestamp: props.timestamp ? String(props.timestamp) : undefined,
      sourceLabel: isDemo ? 'Synthetic Ground Truth Sample' : 'Uploaded Ground Truth GeoJSON',
      isDemo,
    });
  });

  return { records, errors };
}

function normalizeClassLabel(raw: string): DetectionClass {
  const lower = raw.toLowerCase();
  if (lower.includes('person') || lower.includes('people')) return 'Person';
  if (lower.includes('vehicle') || lower.includes('car') || lower.includes('truck')) return 'Vehicle';
  if (lower.includes('bridge')) return 'Bridge';
  if (lower.includes('road')) return 'Road Segment';
  if (lower.includes('area') || lower.includes('flood')) return 'Affected Area';
  return 'Building';
}

/**
 * Evaluates georeferencing positional accuracy against supplied ground-truth points.
 * Uses class-constrained greedy minimum-distance bipartite matching within a maximum radius.
 * Returns "Not evaluated — ground truth not provided" whenever ground truth is absent.
 */
export function evaluateGeoreferencingAccuracy(
  missionId: string,
  detections: Detection[],
  georeferences: GeoreferenceResult[],
  groundTruth: GroundTruthRecord[],
  maxMatchRadiusMeters = DEFAULT_MAX_MATCH_RADIUS_M
): AccuracyEvaluationResult {
  const evaluatedAt = new Date().toISOString();
  const validGeo = georeferences.filter(
    (g) => g.latitude !== null && g.longitude !== null && g.status !== 'unavailable'
  );

  if (groundTruth.length === 0) {
    return {
      missionId,
      status: 'not_evaluated',
      message: 'Not evaluated — ground truth not provided',
      targetThresholdMeters: CHALLENGE_TARGET_METERS,
      meetsTarget: null,
      matchingMethod: `Class-constrained nearest-neighbor matching (max radius ${maxMatchRadiusMeters} m)`,
      groundTruthCount: 0,
      georeferencedPredictionCount: validGeo.length,
      matchedCount: 0,
      unmatchedGroundTruthCount: 0,
      unmatchedPredictionCount: validGeo.length,
      meanPositionalErrorMeters: null,
      medianPositionalErrorMeters: null,
      rmseMeters: null,
      p90ErrorMeters: null,
      maxErrorMeters: null,
      matches: [],
      evaluatedAt,
      isSyntheticGroundTruth: false,
    };
  }

  const detById = new Map(detections.map((d) => [d.id, d]));
  const isSynthetic = groundTruth.some((g) => g.isDemo);

  // Build candidate pairs sorted by geodesic distance
  interface Candidate {
    gt: GroundTruthRecord;
    geo: GeoreferenceResult;
    objectClass: DetectionClass;
    distM: number;
  }
  const candidates: Candidate[] = [];

  for (const gt of groundTruth) {
    for (const geo of validGeo) {
      const det = detById.get(geo.detectionId);
      if (!det) continue;
      if (det.objectClass !== gt.objectClass) continue;
      const distM = haversineDistanceMeters(
        gt.latitude,
        gt.longitude,
        geo.latitude!,
        geo.longitude!
      );
      if (distM <= maxMatchRadiusMeters) {
        candidates.push({ gt, geo, objectClass: det.objectClass, distM });
      }
    }
  }

  candidates.sort((a, b) => a.distM - b.distM);

  const usedGt = new Set<string>();
  const usedPred = new Set<string>();
  const matches: AccuracyMatchPair[] = [];

  for (const c of candidates) {
    if (usedGt.has(c.gt.id) || usedPred.has(c.geo.detectionId)) continue;
    usedGt.add(c.gt.id);
    usedPred.add(c.geo.detectionId);
    matches.push({
      groundTruthId: c.gt.id,
      detectionId: c.geo.detectionId,
      objectClass: c.objectClass,
      predictedLat: c.geo.latitude!,
      predictedLon: c.geo.longitude!,
      groundTruthLat: c.gt.latitude,
      groundTruthLon: c.gt.longitude,
      errorMeters: Number(c.distM.toFixed(2)),
    });
  }

  if (matches.length === 0) {
    return {
      missionId,
      status: 'insufficient_matches',
      message: `No predicted detections matched supplied ground-truth points within ${maxMatchRadiusMeters} m for matching object classes.`,
      targetThresholdMeters: CHALLENGE_TARGET_METERS,
      meetsTarget: null,
      matchingMethod: `Class-constrained nearest-neighbor matching (max radius ${maxMatchRadiusMeters} m)`,
      groundTruthCount: groundTruth.length,
      georeferencedPredictionCount: validGeo.length,
      matchedCount: 0,
      unmatchedGroundTruthCount: groundTruth.length,
      unmatchedPredictionCount: validGeo.length,
      meanPositionalErrorMeters: null,
      medianPositionalErrorMeters: null,
      rmseMeters: null,
      p90ErrorMeters: null,
      maxErrorMeters: null,
      matches: [],
      evaluatedAt,
      isSyntheticGroundTruth: isSynthetic,
    };
  }

  const errorsSorted = matches.map((m) => m.errorMeters).sort((a, b) => a - b);
  const sum = errorsSorted.reduce((s, e) => s + e, 0);
  const mean = sum / errorsSorted.length;
  const mid = Math.floor(errorsSorted.length / 2);
  const median =
    errorsSorted.length % 2 === 0
      ? (errorsSorted[mid - 1] + errorsSorted[mid]) / 2
      : errorsSorted[mid];
  const rmse = Math.sqrt(errorsSorted.reduce((s, e) => s + e * e, 0) / errorsSorted.length);
  const p90Idx = Math.min(errorsSorted.length - 1, Math.floor(0.9 * (errorsSorted.length - 1)));
  const p90 = errorsSorted[p90Idx];
  const maxErr = errorsSorted[errorsSorted.length - 1];

  const roundedMean = Number(mean.toFixed(2));
  const meetsTarget = roundedMean <= CHALLENGE_TARGET_METERS;

  return {
    missionId,
    status: 'evaluated',
    message: meetsTarget
      ? `Evaluated on ${matches.length} matched point(s): Mean error ${roundedMean} m meets target ≤ ${CHALLENGE_TARGET_METERS} m.`
      : `Evaluated on ${matches.length} matched point(s): Mean error ${roundedMean} m exceeds target ≤ ${CHALLENGE_TARGET_METERS} m.`,
    targetThresholdMeters: CHALLENGE_TARGET_METERS,
    meetsTarget,
    matchingMethod: `Class-constrained nearest-neighbor bipartite matching (WGS84 Haversine, max radius ${maxMatchRadiusMeters} m)`,
    groundTruthCount: groundTruth.length,
    georeferencedPredictionCount: validGeo.length,
    matchedCount: matches.length,
    unmatchedGroundTruthCount: groundTruth.length - matches.length,
    unmatchedPredictionCount: validGeo.length - matches.length,
    meanPositionalErrorMeters: roundedMean,
    medianPositionalErrorMeters: Number(median.toFixed(2)),
    rmseMeters: Number(rmse.toFixed(2)),
    p90ErrorMeters: Number(p90.toFixed(2)),
    maxErrorMeters: Number(maxErr.toFixed(2)),
    matches,
    evaluatedAt,
    isSyntheticGroundTruth: isSynthetic,
  };
}
