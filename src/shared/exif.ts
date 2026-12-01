import type { CameraMetadata } from './types';

/**
 * Lightweight pure-TypeScript JPEG/PNG dimension & EXIF GPS/focal-length reader.
 * Extracts real embedded metadata where present without external native binaries.
 */
export function extractImageMetadataFromBytes(bytes: Uint8Array): Partial<CameraMetadata> {
  const result: Partial<CameraMetadata> = {};
  if (bytes.length < 24) return result;

  // PNG dimensions (IHDR chunk)
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    result.imageWidthPx = view.getUint32(16, false);
    result.imageHeightPx = view.getUint32(20, false);
    return result;
  }

  // JPEG SOF & APP1 EXIF parsing
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1];
      offset += 2;
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      const segLen = view.getUint16(offset, false);
      if (segLen < 2 || offset + segLen > bytes.length) break;

      // APP1 EXIF
      if (
        marker === 0xe1 &&
        segLen > 14 &&
        bytes[offset + 2] === 0x45 &&
        bytes[offset + 3] === 0x78 &&
        bytes[offset + 4] === 0x69 &&
        bytes[offset + 5] === 0x66
      ) {
        try {
          Object.assign(result, parseExifTiff(bytes, offset + 8, segLen - 8));
        } catch {
          // Ignore malformed EXIF segments safely
        }
      }

      // SOF0 / SOF2 image dimensions
      if ((marker === 0xc0 || marker === 0xc2) && segLen >= 7) {
        result.imageHeightPx = view.getUint16(offset + 3, false);
        result.imageWidthPx = view.getUint16(offset + 5, false);
      }

      offset += segLen;
    }
  }

  return result;
}

function parseExifTiff(bytes: Uint8Array, tiffStart: number, maxLen: number): Partial<CameraMetadata> {
  const out: Partial<CameraMetadata> = {};
  if (tiffStart + 8 > bytes.length || maxLen < 8) return out;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
  const firstIfdOffset = view.getUint32(tiffStart + 4, little);

  const readRational = (valOffset: number): number | undefined => {
    if (valOffset + 8 > bytes.length) return undefined;
    const num = view.getUint32(valOffset, little);
    const den = view.getUint32(valOffset + 4, little);
    if (!den) return undefined;
    return num / den;
  };

  const readIfd = (ifdRelOffset: number) => {
    const abs = tiffStart + ifdRelOffset;
    if (abs + 2 > bytes.length) return {};
    const count = view.getUint16(abs, little);
    const tags: Record<number, { type: number; count: number; valueOffset: number; inlineVal: number }> = {};
    for (let i = 0; i < count; i++) {
      const entry = abs + 2 + i * 12;
      if (entry + 12 > bytes.length) break;
      const tag = view.getUint16(entry, little);
      const type = view.getUint16(entry + 2, little);
      const valCount = view.getUint32(entry + 4, little);
      const valOffset = view.getUint32(entry + 8, little);
      tags[tag] = { type, count: valCount, valueOffset: tiffStart + valOffset, inlineVal: valOffset };
    }
    return tags;
  };

  const ifd0 = readIfd(firstIfdOffset);
  // ExifIFD pointer (0x8769)
  if (ifd0[0x8769]) {
    const exifIfd = readIfd(ifd0[0x8769].inlineVal);
    if (exifIfd[0x920a]) {
      const fl = readRational(exifIfd[0x920a].valueOffset);
      if (fl && fl > 0 && fl < 1000) out.focalLengthMm = Number(fl.toFixed(2));
    }
  }

  // GPS IFD pointer (0x8825)
  if (ifd0[0x8825]) {
    const gpsIfd = readIfd(ifd0[0x8825].inlineVal);
    const readDms = (entry?: { valueOffset: number }): number | undefined => {
      if (!entry) return undefined;
      const d = readRational(entry.valueOffset);
      const m = readRational(entry.valueOffset + 8);
      const s = readRational(entry.valueOffset + 16);
      if (d === undefined || m === undefined || s === undefined) return undefined;
      return d + m / 60 + s / 3600;
    };

    const lat = readDms(gpsIfd[0x0002]);
    const lon = readDms(gpsIfd[0x0004]);
    if (lat !== undefined) {
      const latRef = String.fromCharCode(bytes[tiffStart + 8] ? gpsIfd[0x0001]?.inlineVal & 0xff : 78);
      out.gnssLat = Number((latRef === 'S' ? -lat : lat).toFixed(6));
    }
    if (lon !== undefined) {
      const lonRef = String.fromCharCode(gpsIfd[0x0003]?.inlineVal & 0xff);
      out.gnssLon = Number((lonRef === 'W' ? -lon : lon).toFixed(6));
    }
    if (gpsIfd[0x0006]) {
      const alt = readRational(gpsIfd[0x0006].valueOffset);
      if (alt !== undefined) out.altitudeM = Number(alt.toFixed(1));
    }
  }

  return out;
}
