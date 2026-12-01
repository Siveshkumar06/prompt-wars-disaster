import type { BoundingBoxPx, CameraMetadata, GeoreferenceResult } from './types';

const EARTH_RADIUS_M = 6371000;

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function toDegrees(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * Computes WGS84 geodesic distance in metres using the Haversine formula.
 */
export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const dPhi = toRadians(lat2 - lat1);
  const dLambda = toRadians(lon2 - lon1);

  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

export interface ProjectionInput {
  missionId: string;
  detectionId: string;
  sourceAssetId: string;
  bboxPx: BoundingBoxPx;
  metadata: CameraMetadata;
  isDemo: boolean;
  timestamp: string;
}

/**
 * Projects a pixel bounding-box center onto a local flat ground plane (ENU)
 * using UAV GNSS coordinates, altitude AGL, camera orientation (yaw/pitch/roll),
 * and pinhole camera intrinsics.
 *
 * Conventions:
 * - yawDeg: clockwise from North (0 = North, 90 = East)
 * - pitchDeg: angle below horizontal (90 = straight down nadir, 0 = horizon)
 * - rollDeg: camera roll around optical axis (0 = level)
 * - Never fabricates precise coordinates when required metadata is missing.
 */
export function projectPixelToGround(input: ProjectionInput): GeoreferenceResult {
  const { metadata, bboxPx } = input;
  const missingInputs: string[] = [];
  const requiredInputsUsed: string[] = [];

  if (typeof metadata.gnssLat !== 'number' || !Number.isFinite(metadata.gnssLat)) {
    missingInputs.push('GNSS Latitude');
  } else {
    requiredInputsUsed.push('GNSS Latitude');
  }

  if (typeof metadata.gnssLon !== 'number' || !Number.isFinite(metadata.gnssLon)) {
    missingInputs.push('GNSS Longitude');
  } else {
    requiredInputsUsed.push('GNSS Longitude');
  }

  if (
    typeof metadata.altitudeM !== 'number' ||
    !Number.isFinite(metadata.altitudeM) ||
    metadata.altitudeM <= 0
  ) {
    missingInputs.push('Altitude AGL (m)');
  } else {
    requiredInputsUsed.push('Altitude AGL (m)');
  }

  const hasDimensions =
    typeof metadata.imageWidthPx === 'number' &&
    metadata.imageWidthPx > 0 &&
    typeof metadata.imageHeightPx === 'number' &&
    metadata.imageHeightPx > 0;
  if (!hasDimensions) {
    missingInputs.push('Image Dimensions (px)');
  } else {
    requiredInputsUsed.push('Image Dimensions (px)');
  }

  const hasIntrinsics =
    typeof metadata.focalLengthMm === 'number' &&
    metadata.focalLengthMm > 0 &&
    typeof metadata.sensorWidthMm === 'number' &&
    metadata.sensorWidthMm > 0;
  if (!hasIntrinsics) {
    missingInputs.push('Camera Intrinsics (focal length & sensor width)');
  } else {
    requiredInputsUsed.push('Camera Intrinsics');
  }

  const hasOrientation =
    typeof metadata.yawDeg === 'number' &&
    Number.isFinite(metadata.yawDeg) &&
    typeof metadata.pitchDeg === 'number' &&
    Number.isFinite(metadata.pitchDeg);
  if (!hasOrientation) {
    missingInputs.push('Camera Orientation (yaw & pitch)');
  } else {
    requiredInputsUsed.push('Camera Orientation (yaw/pitch/roll)');
  }

  // Case 1: Cannot georeference at all without UAV GNSS position
  if (
    typeof metadata.gnssLat !== 'number' ||
    typeof metadata.gnssLon !== 'number' ||
    !Number.isFinite(metadata.gnssLat) ||
    !Number.isFinite(metadata.gnssLon)
  ) {
    return {
      id: `georef_${input.detectionId}`,
      missionId: input.missionId,
      detectionId: input.detectionId,
      sourceAssetId: input.sourceAssetId,
      status: 'unavailable',
      latitude: null,
      longitude: null,
      crs: 'EPSG:4326',
      method: 'unavailable',
      requiredInputsUsed,
      missingInputs,
      uncertaintyMeters: null,
      explanation:
        'Ground coordinates unavailable: UAV GNSS latitude/longitude is missing. Supply GNSS coordinates or place manually on the map.',
      timestamp: input.timestamp,
      isDemo: input.isDemo,
    };
  }

  // Case 2: GNSS available, but missing altitude, intrinsics, or orientation -> approximate nadir footprint
  if (!hasDimensions || !hasIntrinsics || !hasOrientation || typeof metadata.altitudeM !== 'number' || metadata.altitudeM <= 0) {
    const estUncertainty = metadata.altitudeM && metadata.altitudeM > 0 ? Math.round(metadata.altitudeM * 0.45) : 120;
    return {
      id: `georef_${input.detectionId}`,
      missionId: input.missionId,
      detectionId: input.detectionId,
      sourceAssetId: input.sourceAssetId,
      status: 'approximate',
      latitude: Number(metadata.gnssLat.toFixed(6)),
      longitude: Number(metadata.gnssLon.toFixed(6)),
      crs: 'EPSG:4326',
      method: 'nadir_footprint_estimate',
      requiredInputsUsed,
      missingInputs,
      uncertaintyMeters: estUncertainty,
      explanation: `Approximate nadir platform position only (missing: ${missingInputs.join(', ')}). Pixel offset projection could not be solved.`,
      timestamp: input.timestamp,
      isDemo: input.isDemo,
    };
  }

  const aglM = Math.max(
    5,
    metadata.altitudeM - (typeof metadata.terrainElevationM === 'number' ? metadata.terrainElevationM : 0)
  );
  const imgW = metadata.imageWidthPx!;
  const imgH = metadata.imageHeightPx!;
  const sensorW = metadata.sensorWidthMm!;
  const sensorH =
    typeof metadata.sensorHeightMm === 'number' && metadata.sensorHeightMm > 0
      ? metadata.sensorHeightMm
      : sensorW * (imgH / imgW);
  const focalMm = metadata.focalLengthMm!;

  // Pixel center relative to optical center (u right, v down)
  const cxPx = bboxPx.x + bboxPx.width / 2;
  const cyPx = bboxPx.y + bboxPx.height / 2;
  const normX = (cxPx - imgW / 2) / imgW; // [-0.5, 0.5]
  const normY = (cyPx - imgH / 2) / imgH; // [-0.5, 0.5]

  // Camera frame ray: x_cam = right, y_cam = down, z_cam = forward optical axis
  const xCam = (normX * sensorW) / focalMm;
  const yCam = (normY * sensorH) / focalMm;
  const zCam = 1.0;

  // Apply roll around optical axis (z_cam)
  const roll = toRadians(metadata.rollDeg ?? 0);
  const xRoll = xCam * Math.cos(roll) - yCam * Math.sin(roll);
  const yRoll = xCam * Math.sin(roll) + yCam * Math.cos(roll);
  const zRoll = zCam;

  // Pitch: 90 deg = nadir straight down (-Up), 0 deg = horizontal forward
  // Angle above nadir = (90 - pitchDeg)
  const pitchFromHorizontal = toRadians(metadata.pitchDeg!);
  // Forward horizontal component and downward component in UAV body frame (East-North aligned before yaw)
  // At pitch = 90 deg (nadir): optical axis zRoll points straight down (up = -1, forward = 0), yRoll points backward (-forward)
  const cosP = Math.cos(pitchFromHorizontal);
  const sinP = Math.sin(pitchFromHorizontal);

  const forwardBody = zRoll * cosP - yRoll * sinP;
  const rightBody = xRoll;
  const downBody = zRoll * sinP + yRoll * cosP;

  if (downBody <= 0.03) {
    return {
      id: `georef_${input.detectionId}`,
      missionId: input.missionId,
      detectionId: input.detectionId,
      sourceAssetId: input.sourceAssetId,
      status: 'unavailable',
      latitude: null,
      longitude: null,
      crs: 'EPSG:4326',
      method: 'unavailable',
      requiredInputsUsed,
      missingInputs: ['Ray points at or above horizon (pitch angle too shallow for ground intersection)'],
      uncertaintyMeters: null,
      explanation:
        'Optical ray does not intersect ground plane cleanly (camera pitch too close to horizon). Manual placement required.',
      timestamp: input.timestamp,
      isDemo: input.isDemo,
    };
  }

  // Scale ray to intersect ground at downBody * t = aglM
  const scale = aglM / downBody;
  const forwardM = forwardBody * scale;
  const rightM = rightBody * scale;

  // Rotate (forward, right) by yaw clockwise from North
  const yaw = toRadians(metadata.yawDeg!);
  const dNorthM = forwardM * Math.cos(yaw) - rightM * Math.sin(yaw);
  const dEastM = forwardM * Math.sin(yaw) + rightM * Math.cos(yaw);

  // Convert local metric offsets to WGS84 degrees
  const metersPerDegLat = 111320;
  const metersPerDegLon = Math.max(1000, 111320 * Math.cos(toRadians(metadata.gnssLat)));

  const projectedLat = metadata.gnssLat + dNorthM / metersPerDegLat;
  const projectedLon = metadata.gnssLon + dEastM / metersPerDegLon;

  // Analytical uncertainty budget: GNSS baseline (3.5m) + oblique foreshortening + angular IMU uncertainty (1.2 deg)
  const slantRangeM = Math.sqrt(aglM * aglM + forwardM * forwardM + rightM * rightM);
  const angularErrM = slantRangeM * toRadians(1.2) / Math.max(0.25, sinP);
  const gnssBaselineM = 3.5;
  const terrainPenaltyM = typeof metadata.terrainElevationM === 'number' ? 1.5 : 4.5;
  const uncertaintyMeters = Number((gnssBaselineM + angularErrM + terrainPenaltyM).toFixed(1));

  return {
    id: `georef_${input.detectionId}`,
    missionId: input.missionId,
    detectionId: input.detectionId,
    sourceAssetId: input.sourceAssetId,
    status: 'projected',
    latitude: Number(projectedLat.toFixed(6)),
    longitude: Number(projectedLon.toFixed(6)),
    crs: 'EPSG:4326',
    method: 'pinhole_camera_projection',
    requiredInputsUsed,
    missingInputs: typeof metadata.terrainElevationM === 'number' ? [] : ['DEM Terrain Elevation (assumed flat ground plane)'],
    uncertaintyMeters,
    explanation: `Pinhole projection at ${aglM.toFixed(1)}m AGL, yaw ${metadata.yawDeg}°, pitch ${metadata.pitchDeg}° below horizon (offset ${dEastM.toFixed(1)}m E, ${dNorthM.toFixed(1)}m N).`,
    timestamp: input.timestamp,
    isDemo: input.isDemo,
  };
}
