import type { AssetSourceType, CameraMetadata, DataAsset, ValidationIssue } from './types';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB prototype upload limit

export function isValidLatitude(lat: unknown): lat is number {
  return typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90;
}

export function isValidLongitude(lon: unknown): lon is number {
  return typeof lon === 'number' && Number.isFinite(lon) && lon >= -180 && lon <= 180;
}

export function isValidIsoTimestamp(value: string): boolean {
  if (!value || typeof value !== 'string') return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms);
}

export function isValidCrs(crs: string): boolean {
  return /^(EPSG:\d{4,6}|WGS84|WGS 84)$/i.test(crs.trim());
}

/**
 * Neutralizes CSV spreadsheet formula injection and escapes per RFC-4180.
 */
export function escapeCsvValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str) && !/^-\d+(\.\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface DetectedFileType {
  valid: boolean;
  detectedKind: 'jpeg' | 'png' | 'tiff' | 'mp4' | 'json' | 'csv' | 'unknown';
  reason?: string;
}

/**
 * Inspects actual file header magic bytes (not just filename extension).
 */
export function inspectFileMagicBytes(buffer: Uint8Array, fileName: string): DetectedFileType {
  if (buffer.length < 4) {
    return { valid: false, detectedKind: 'unknown', reason: 'File is empty or truncated (< 4 bytes).' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, detectedKind: 'jpeg' };
  }
  // PNG: 89 50 4E 47
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { valid: true, detectedKind: 'png' };
  }
  // TIFF: II*\0 or MM\0*
  if (
    (buffer[0] === 0x49 && buffer[1] === 0x49 && buffer[2] === 0x2a && buffer[3] === 0x00) ||
    (buffer[0] === 0x4d && buffer[1] === 0x4d && buffer[2] === 0x00 && buffer[3] === 0x2a)
  ) {
    return { valid: true, detectedKind: 'tiff' };
  }
  // MP4 / QuickTime: ftyp box at bytes 4..7
  if (
    buffer.length >= 12 &&
    buffer[4] === 0x66 &&
    buffer[5] === 0x74 &&
    buffer[6] === 0x79 &&
    buffer[7] === 0x70
  ) {
    return { valid: true, detectedKind: 'mp4' };
  }

  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  const textSlice = new TextDecoder('utf-8', { fatal: false }).decode(buffer.slice(0, 4096)).trimStart();

  // Reject binary executables or HTML/script payloads masquerading as text
  if (/^(<!doctype|<html|<script|\x00)/i.test(textSlice)) {
    return { valid: false, detectedKind: 'unknown', reason: 'Disallowed HTML/script or binary content detected.' };
  }

  if ((ext === 'json' || ext === 'geojson') && (textSlice.startsWith('{') || textSlice.startsWith('['))) {
    return { valid: true, detectedKind: 'json' };
  }

  if (ext === 'csv' && /^[\x20-\x7E\r\n\t,;"'._-]+/.test(textSlice)) {
    return { valid: true, detectedKind: 'csv' };
  }

  return {
    valid: false,
    detectedKind: 'unknown',
    reason: `File signature does not match supported imagery (JPG/PNG/TIFF), video (MP4), or geospatial (GeoJSON/JSON/CSV) formats.`,
  };
}

export function validateAssetMetadata(
  sourceType: AssetSourceType,
  acquisitionTime: string,
  crs: string,
  metadata: CameraMetadata
): {
  issues: ValidationIssue[];
  missingRequiredFields: string[];
  status: DataAsset['processingStatus'];
} {
  const issues: ValidationIssue[] = [];
  const missingRequiredFields: string[] = [];

  if (!isValidIsoTimestamp(acquisitionTime)) {
    missingRequiredFields.push('Acquisition Timestamp');
    issues.push({
      severity: 'error',
      field: 'acquisitionTime',
      message: 'Valid ISO-8601 acquisition timestamp is missing or malformed.',
      impactOnAnalysis: 'Multi-temporal ordering and detection timestamps will be unreliable.',
    });
  }

  if (!isValidCrs(crs)) {
    missingRequiredFields.push('Coordinate Reference System');
    issues.push({
      severity: 'warning',
      field: 'crs',
      message: `Unrecognized CRS "${crs}". Expected EPSG code (e.g. EPSG:4326).`,
      impactOnAnalysis: 'Coordinates require manual verification before export.',
    });
  }

  const isImagery =
    sourceType === 'UAV Image' ||
    sourceType === 'UAV Video' ||
    sourceType === 'Satellite Optical' ||
    sourceType === 'Satellite SAR' ||
    sourceType === 'Satellite Hyperspectral';

  if (isImagery) {
    if (!isValidLatitude(metadata.gnssLat) || !isValidLongitude(metadata.gnssLon)) {
      missingRequiredFields.push('GNSS Latitude/Longitude');
      issues.push({
        severity: 'warning',
        field: 'gnss',
        message: 'Platform GNSS latitude/longitude is missing or out of valid WGS84 bounds.',
        impactOnAnalysis: 'Georeferencing Agent will mark ground coordinates as unavailable unless manually placed.',
      });
    }

    if (sourceType === 'UAV Image' || sourceType === 'UAV Video') {
      if (typeof metadata.altitudeM !== 'number' || metadata.altitudeM <= 0) {
        missingRequiredFields.push('Altitude AGL (m)');
        issues.push({
          severity: 'warning',
          field: 'altitudeM',
          message: 'UAV altitude AGL is missing or non-positive.',
          impactOnAnalysis: 'Cannot project oblique pixels; fallback will be approximate nadir only.',
        });
      }
      if (typeof metadata.yawDeg !== 'number' || typeof metadata.pitchDeg !== 'number') {
        missingRequiredFields.push('Camera Orientation (Yaw/Pitch)');
        issues.push({
          severity: 'warning',
          field: 'orientation',
          message: 'Camera yaw/pitch angles are missing.',
          impactOnAnalysis: 'Estimated horizontal uncertainty increases significantly.',
        });
      }
      if (
        typeof metadata.focalLengthMm !== 'number' ||
        metadata.focalLengthMm <= 0 ||
        typeof metadata.sensorWidthMm !== 'number' ||
        metadata.sensorWidthMm <= 0
      ) {
        missingRequiredFields.push('Camera Intrinsics (Focal/Sensor)');
        issues.push({
          severity: 'warning',
          field: 'intrinsics',
          message: 'Camera focal length or sensor width is missing.',
          impactOnAnalysis: 'Pinhole projection cannot compute ray angles accurately.',
        });
      }
    }
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarning = issues.some((i) => i.severity === 'warning');

  return {
    issues,
    missingRequiredFields,
    status: hasError ? 'Validation Error' : hasWarning ? 'Validation Warning' : 'Validated',
  };
}

export function validateGeoJsonPayload(raw: unknown): { valid: boolean; error?: string; featureCount: number } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Payload is not a valid JSON object.', featureCount: 0 };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.type !== 'FeatureCollection' || !Array.isArray(obj.features)) {
    return { valid: false, error: 'GeoJSON must be a FeatureCollection with a features array.', featureCount: 0 };
  }
  for (let i = 0; i < obj.features.length; i++) {
    const f = obj.features[i] as Record<string, unknown> | undefined;
    if (!f || f.type !== 'Feature' || !f.geometry) {
      return { valid: false, error: `Feature at index ${i} is missing type="Feature" or geometry.`, featureCount: 0 };
    }
  }
  return { valid: true, featureCount: obj.features.length };
}

export function sanitizeText(input: string, maxLength = 500): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLength);
}
