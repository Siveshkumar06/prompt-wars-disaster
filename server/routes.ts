import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import {
  evaluateGeoreferencingAccuracy,
  parseGroundTruthCsv,
  parseGroundTruthGeoJson,
} from '../src/shared/accuracy';
import { buildSyntheticDemoGroundTruthCsv } from '../src/shared/demoSeed';
import { extractImageMetadataFromBytes } from '../src/shared/exif';
import { computePriorityZones } from '../src/shared/scoring';
import {
  inspectFileMagicBytes,
  isValidCrs,
  isValidIsoTimestamp,
  isValidLatitude,
  isValidLongitude,
  MAX_UPLOAD_BYTES,
  sanitizeText,
  validateAssetMetadata,
  validateGeoJsonPayload,
} from '../src/shared/validation';
import type {
  AgentName,
  AssetSourceType,
  CameraMetadata,
  DamageSeverity,
  DataAsset,
  DetectionClass,
  DisasterType,
  GeoLayerType,
  MissionBundle,
  ReviewStatus,
  TemporalTag,
} from '../src/shared/types';
import {
  authenticateRequest,
  isPasscodeRequiredForRole,
  isValidRole,
  requireRole,
  signSessionToken,
  verifyAdminPasscode,
  type AuthenticatedRequest,
} from './auth';
import { generateEvidenceConstrainedSummary, isGeminiConfigured } from './geminiAdapter';
import { runAgenticWorkflow } from './orchestrator';
import { missionRepo, resolveSafeUploadPath } from './store';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

const MIME_BY_KIND: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  tiff: 'image/tiff',
  mp4: 'video/mp4',
  json: 'application/json',
  csv: 'text/csv',
};

const VALID_DISASTER_TYPES: DisasterType[] = [
  'Flood',
  'Earthquake',
  'Cyclone',
  'Landslide',
  'Wildfire',
  'Industrial Incident',
];

const VALID_MISSION_STATUSES: MissionBundle['mission']['status'][] = [
  'Draft',
  'Ready for Analysis',
  'Processing',
  'Completed',
  'Completed with Warnings',
  'Failed',
];

const VALID_EXPORT_FORMATS = ['geojson', 'csv', 'annotated_frame', 'mission_report'] as const;
const VALID_EXPORT_STATUSES = ['ready', 'unavailable'] as const;

export function createApiRouter(): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'aegiseo-command-centre', timestamp: new Date().toISOString() });
  });

  router.get('/system/capabilities', (_req, res) => {
    const passcodeProtected = Boolean(process.env.ADMIN_PASSCODE?.trim());
    res.json({
      visionModelConfigured: Boolean(process.env.VISION_MODEL_ENDPOINT?.trim()),
      visionModelLabel: process.env.VISION_MODEL_ENDPOINT?.trim()
        ? 'Configured External Vision Endpoint'
        : 'Unavailable (Demo Mode uses DemoVisionAdapter; custom uploads use manual annotation)',
      geminiConfigured: isGeminiConfigured(),
      geminiModelName: isGeminiConfigured()
        ? 'gemini-4-hydrogen (evidence-constrained summary)'
        : 'Unavailable (Deterministic template fallback active)',
      liveSatelliteFeedConnected: false,
      isroFeedStatus:
        'Not connected — prototype uses local uploads and explicitly labelled synthetic demo imagery only (no official ISRO affiliation or live feed).',
      authMode: passcodeProtected ? 'passcode_protected' : 'prototype_role_switch',
      maxUploadBytes: MAX_UPLOAD_BYTES,
      supportedImageFormats: ['JPG', 'JPEG', 'PNG', 'TIFF'],
      supportedVideoFormats: ['MP4'],
      supportedGeoFormats: ['GeoJSON', 'JSON', 'CSV'],
      retentionPolicyNote:
        'Uploaded files are stored locally under confined server storage with randomized IDs, never exposed publicly, and deleted permanently when the mission or asset is purged.',
    });
  });

  router.post('/auth/session', (req, res) => {
    const { role, passcode } = req.body ?? {};
    if (!isValidRole(role)) {
      res.status(400).json({ error: 'Invalid role. Must be analyst, incident_commander, or administrator.' });
      return;
    }
    if (isPasscodeRequiredForRole(role) && !verifyAdminPasscode(typeof passcode === 'string' ? passcode : undefined)) {
      res.status(403).json({ error: 'Invalid passcode for elevated role.' });
      return;
    }
    const token = signSessionToken(role);
    res.json({
      token,
      role,
      passcodeRequiredForElevated: Boolean(process.env.ADMIN_PASSCODE?.trim()),
    });
  });

  // Protected mission endpoints
  router.use(authenticateRequest);

  router.get('/missions', async (_req, res) => {
    const bundles = await missionRepo.listBundles();
    res.json({ missions: bundles });
  });

  router.post('/missions', requireRole(['analyst', 'incident_commander', 'administrator']), async (req: AuthenticatedRequest, res) => {
    const body = req.body ?? {};
    const name = sanitizeText(String(body.name ?? ''), 120);
    const affectedRegion = sanitizeText(String(body.affectedRegion ?? ''), 160);
    const description = sanitizeText(String(body.description ?? ''), 500);
    const disasterType = String(body.disasterType ?? 'Flood') as DisasterType;
    const eventTime = String(body.eventTime ?? '');
    const crs = sanitizeText(String(body.crs ?? 'EPSG:4326'), 32);
    const centerLat = Number(body.centerLat);
    const centerLon = Number(body.centerLon);

    if (!VALID_DISASTER_TYPES.includes(disasterType)) {
      res.status(400).json({ error: 'Invalid disaster type selected.' });
      return;
    }
    if (!name || name.length < 3) {
      res.status(400).json({ error: 'Mission name must be at least 3 characters.' });
      return;
    }
    if (!affectedRegion) {
      res.status(400).json({ error: 'Affected region is required.' });
      return;
    }
    if (!isValidIsoTimestamp(eventTime)) {
      res.status(400).json({ error: 'Valid ISO event time is required.' });
      return;
    }
    if (!isValidCrs(crs)) {
      res.status(400).json({ error: 'Coordinate Reference System must be a valid EPSG code or WGS84.' });
      return;
    }
    if (!isValidLatitude(centerLat) || !isValidLongitude(centerLon)) {
      res.status(400).json({ error: 'Mission center latitude (-90..90) and longitude (-180..180) must be valid.' });
      return;
    }

    const now = new Date().toISOString();
    const id = `mission_${crypto.randomUUID().slice(0, 8)}`;
    const bundle: MissionBundle = {
      mission: {
        id,
        name,
        disasterType,
        affectedRegion,
        eventTime,
        crs,
        centerLat,
        centerLon,
        status: 'Draft',
        isDemo: false,
        description: description || 'User-created disaster assessment mission.',
        createdAt: now,
        updatedAt: now,
        priorityWeights: {
          damageSeverity: 0.35,
          exposedPopulation: 0.25,
          detectedPeople: 0.2,
          facilityProximity: 0.1,
          accessConstraints: 0.1,
        },
      },
      assets: [],
      agentRuns: [],
      detections: [],
      damageAssessments: [],
      georeferences: [],
      layers: [],
      priorityZones: [],
      resources: [],
      recommendations: [],
      groundTruth: [],
      accuracyEvaluation: evaluateGeoreferencingAccuracy(id, [], [], []),
      exports: [],
      auditLog: [
        {
          id: `audit_${crypto.randomUUID().slice(0, 8)}`,
          missionId: id,
          timestamp: now,
          actorRole: req.userSession!.role,
          action: 'MISSION_CREATED',
          targetType: 'Mission',
          targetId: id,
          details: `Created mission "${name}" (${disasterType}) at ${centerLat.toFixed(4)}, ${centerLon.toFixed(4)} (${crs}).`,
          sourceRefs: [],
        },
      ],
    };

    await missionRepo.saveBundle(bundle);
    res.status(201).json({ bundle });
  });

  router.post('/missions/demo/reset', requireRole(['analyst', 'incident_commander', 'administrator']), async (_req, res) => {
    const bundle = await missionRepo.resetDemoMission();
    res.json({ bundle });
  });

  router.patch('/missions/:id', requireRole(['analyst', 'incident_commander', 'administrator']), async (req: AuthenticatedRequest, res) => {
    const bundle = await missionRepo.getBundle(String(req.params.id));
    if (!bundle) {
      res.status(404).json({ error: 'Mission not found.' });
      return;
    }
    const body = req.body ?? {};
    if (body.name !== undefined) {
      const nextName = sanitizeText(String(body.name), 120);
      if (nextName.length < 3) {
        res.status(400).json({ error: 'Mission name must be at least 3 characters.' });
        return;
      }
      bundle.mission.name = nextName;
    }
    if (body.disasterType !== undefined) {
      const dt = String(body.disasterType) as DisasterType;
      if (!VALID_DISASTER_TYPES.includes(dt)) {
        res.status(400).json({ error: 'Invalid disaster type.' });
        return;
      }
      bundle.mission.disasterType = dt;
    }
    if (body.affectedRegion !== undefined) {
      const reg = sanitizeText(String(body.affectedRegion), 160);
      if (!reg) {
        res.status(400).json({ error: 'Affected region cannot be empty.' });
        return;
      }
      bundle.mission.affectedRegion = reg;
    }
    if (body.eventTime !== undefined) {
      const et = String(body.eventTime).trim();
      if (!isValidIsoTimestamp(et)) {
        res.status(400).json({ error: 'Event time must be a valid ISO-8601 timestamp.' });
        return;
      }
      bundle.mission.eventTime = et;
    }
    if (body.crs !== undefined) {
      const nextCrs = sanitizeText(String(body.crs), 32);
      if (!isValidCrs(nextCrs)) {
        res.status(400).json({ error: 'CRS must be a valid EPSG code or WGS84.' });
        return;
      }
      bundle.mission.crs = nextCrs;
    }
    if (body.centerLat !== undefined || body.centerLon !== undefined) {
      const lat = body.centerLat !== undefined ? Number(body.centerLat) : bundle.mission.centerLat;
      const lon = body.centerLon !== undefined ? Number(body.centerLon) : bundle.mission.centerLon;
      if (!isValidLatitude(lat) || !isValidLongitude(lon)) {
        res.status(400).json({ error: 'Center coordinates out of WGS84 bounds.' });
        return;
      }
      bundle.mission.centerLat = lat;
      bundle.mission.centerLon = lon;
    }
    if (body.description !== undefined) {
      bundle.mission.description = sanitizeText(String(body.description), 500);
    }
    if (body.status !== undefined) {
      const st = String(body.status) as MissionBundle['mission']['status'];
      if (!VALID_MISSION_STATUSES.includes(st)) {
        res.status(400).json({ error: 'Invalid mission status.' });
        return;
      }
      bundle.mission.status = st;
    }

    bundle.auditLog.unshift({
      id: `audit_${crypto.randomUUID().slice(0, 8)}`,
      missionId: bundle.mission.id,
      timestamp: new Date().toISOString(),
      actorRole: req.userSession!.role,
      action: 'MISSION_UPDATED',
      targetType: 'Mission',
      targetId: bundle.mission.id,
      details: `Updated mission details for "${bundle.mission.name}" (${bundle.mission.status}).`,
      sourceRefs: [],
    });

    await missionRepo.saveBundle(bundle);
    res.json({ bundle });
  });

  router.delete('/missions/:id', requireRole(['administrator']), async (req: AuthenticatedRequest, res) => {
    const deleted = await missionRepo.deleteBundle(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Mission not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  router.patch('/missions/:id/weights', requireRole(['analyst', 'incident_commander', 'administrator']), async (req: AuthenticatedRequest, res) => {
    const bundle = await missionRepo.getBundle(String(req.params.id));
    if (!bundle) {
      res.status(404).json({ error: 'Mission not found.' });
      return;
    }
    const w = req.body?.priorityWeights ?? {};
    const nextWeights = {
      damageSeverity: Math.max(0, Math.min(1, Number(w.damageSeverity ?? bundle.mission.priorityWeights.damageSeverity))),
      exposedPopulation: Math.max(0, Math.min(1, Number(w.exposedPopulation ?? bundle.mission.priorityWeights.exposedPopulation))),
      detectedPeople: Math.max(0, Math.min(1, Number(w.detectedPeople ?? bundle.mission.priorityWeights.detectedPeople))),
      facilityProximity: Math.max(0, Math.min(1, Number(w.facilityProximity ?? bundle.mission.priorityWeights.facilityProximity))),
      accessConstraints: Math.max(0, Math.min(1, Number(w.accessConstraints ?? bundle.mission.priorityWeights.accessConstraints))),
    };
    const sum = Object.values(nextWeights).reduce((a, b) => a + b, 0);
    if (sum <= 0) {
      res.status(400).json({ error: 'At least one priority weight must be positive.' });
      return;
    }
    // Normalize weights to sum to 1.0
    bundle.mission.priorityWeights = {
      damageSeverity: Number((nextWeights.damageSeverity / sum).toFixed(3)),
      exposedPopulation: Number((nextWeights.exposedPopulation / sum).toFixed(3)),
      detectedPeople: Number((nextWeights.detectedPeople / sum).toFixed(3)),
      facilityProximity: Number((nextWeights.facilityProximity / sum).toFixed(3)),
      accessConstraints: Number((nextWeights.accessConstraints / sum).toFixed(3)),
    };
    if (bundle.detections.length > 0) {
      bundle.priorityZones = computePriorityZones({
        mission: bundle.mission,
        detections: bundle.detections,
        damageAssessments: bundle.damageAssessments,
        georeferences: bundle.georeferences,
        layers: bundle.layers,
        timestamp: new Date().toISOString(),
      });
    }
    bundle.auditLog.unshift({
      id: `audit_${crypto.randomUUID().slice(0, 8)}`,
      missionId: bundle.mission.id,
      timestamp: new Date().toISOString(),
      actorRole: req.userSession!.role,
      action: 'PRIORITY_WEIGHTS_UPDATED',
      targetType: 'Mission',
      targetId: bundle.mission.id,
      details: 'Updated configurable prioritisation weights and recomputed priority sectors.',
      sourceRefs: [],
    });
    await missionRepo.saveBundle(bundle);
    res.json({ bundle });
  });

  // Upload asset with magic-byte verification, EXIF extraction, and path confinement
  router.post(
    '/missions/:id/assets',
    requireRole(['analyst', 'incident_commander', 'administrator']),
    upload.single('file'),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'No file uploaded.' });
        return;
      }

      const originalName = sanitizeText(file.originalname || 'upload.bin', 140).replace(/[/\\]/g, '_');
      const magic = inspectFileMagicBytes(new Uint8Array(file.buffer), originalName);
      if (!magic.valid) {
        res.status(400).json({ error: magic.reason || 'Unsupported or unsafe file content.' });
        return;
      }

      const sourceType = sanitizeText(String(req.body.sourceType ?? 'UAV Image'), 60) as AssetSourceType;
      const temporalTag = sanitizeText(String(req.body.temporalTag ?? 'post-event'), 32) as TemporalTag;
      const acquisitionTime = String(req.body.acquisitionTime ?? new Date().toISOString());
      const crs = sanitizeText(String(req.body.crs ?? bundle.mission.crs), 32);

      let parsedMeta: CameraMetadata = {};
      if (req.body.metadata) {
        try {
          parsedMeta = JSON.parse(String(req.body.metadata)) as CameraMetadata;
        } catch {
          parsedMeta = {};
        }
      }

      // Extract real EXIF / image dimensions if JPEG or PNG
      if (magic.detectedKind === 'jpeg' || magic.detectedKind === 'png') {
        const extracted = extractImageMetadataFromBytes(new Uint8Array(file.buffer));
        parsedMeta = { ...extracted, ...parsedMeta };
      }

      const storedKey = `${crypto.randomUUID()}.${magic.detectedKind === 'jpeg' ? 'jpg' : magic.detectedKind}`;
      const safePath = resolveSafeUploadPath(storedKey);
      fs.writeFileSync(safePath, file.buffer);

      const checksumSha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
      const assetId = `asset_${crypto.randomUUID().slice(0, 8)}`;

      // If uploaded file is GeoJSON layer or Resource JSON, validate and register cleanly
      if (magic.detectedKind === 'json') {
        try {
          const jsonObj = JSON.parse(file.buffer.toString('utf-8')) as Record<string, unknown> | Array<Record<string, unknown>>;
          if (!Array.isArray(jsonObj) && jsonObj.type === 'FeatureCollection') {
            const gjCheck = validateGeoJsonPayload(jsonObj);
            if (!gjCheck.valid) {
              fs.unlinkSync(safePath);
              res.status(400).json({ error: gjCheck.error });
              return;
            }
            const layerTypeMap: Partial<Record<AssetSourceType, GeoLayerType>> = {
              'Road Network GeoJSON': 'roads',
              'Population Layer': 'population',
              'Critical Facilities': 'facilities',
              'Shelters': 'shelters',
            };
            const lType = layerTypeMap[sourceType] ?? 'affected_areas';
            bundle.layers.push({
              id: `layer_${crypto.randomUUID().slice(0, 8)}`,
              missionId: bundle.mission.id,
              layerType: lType,
              name: originalName,
              crs,
              sourceAssetId: assetId,
              isDemo: false,
              featureCollection: jsonObj as MissionBundle['layers'][0]['featureCollection'],
            });
          } else if (sourceType === 'Response Resources' && Array.isArray(jsonObj)) {
            for (const item of jsonObj) {
              const rLat = Number(item.baseLat ?? item.lat);
              const rLon = Number(item.baseLon ?? item.lon);
              bundle.resources.push({
                id: `res_${crypto.randomUUID().slice(0, 8)}`,
                missionId: bundle.mission.id,
                name: sanitizeText(String(item.name ?? 'Uploaded Resource'), 120),
                resourceType: 'Relief Logistics',
                capacityLabel: sanitizeText(String(item.capacityLabel ?? item.capacity ?? 'Uploaded inventory'), 120),
                availability: 'Available',
                baseLat: isValidLatitude(rLat) ? rLat : null,
                baseLon: isValidLongitude(rLon) ? rLon : null,
                sourceAssetId: assetId,
                isDemo: false,
              });
            }
          }
        } catch {
          fs.unlinkSync(safePath);
          res.status(400).json({ error: 'Uploaded JSON/GeoJSON file could not be parsed.' });
          return;
        }
      } else if (magic.detectedKind === 'csv') {
        const csvLines = file.buffer
          .toString('utf-8')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (csvLines.length >= 2) {
          const headers = csvLines[0].split(',').map((h) => h.trim().toLowerCase());
          const latIdx = headers.findIndex((h) => h === 'lat' || h === 'latitude' || h === 'baselat');
          const lonIdx = headers.findIndex((h) => h === 'lon' || h === 'lng' || h === 'longitude' || h === 'baselon');
          const nameIdx = headers.findIndex((h) => h === 'name' || h === 'label' || h === 'id');
          const capIdx = headers.findIndex((h) => h === 'capacity' || h === 'population' || h === 'count');

          if (sourceType === 'Response Resources') {
            for (let i = 1; i < csvLines.length; i++) {
              const cols = csvLines[i].split(',').map((c) => c.trim());
              const rLat = latIdx >= 0 ? Number(cols[latIdx]) : NaN;
              const rLon = lonIdx >= 0 ? Number(cols[lonIdx]) : NaN;
              bundle.resources.push({
                id: `res_${crypto.randomUUID().slice(0, 8)}`,
                missionId: bundle.mission.id,
                name: sanitizeText(nameIdx >= 0 && cols[nameIdx] ? cols[nameIdx] : `Resource Row ${i}`, 120),
                resourceType: 'Relief Logistics',
                capacityLabel: sanitizeText(capIdx >= 0 && cols[capIdx] ? cols[capIdx] : 'CSV inventory', 120),
                availability: 'Available',
                baseLat: isValidLatitude(rLat) ? rLat : null,
                baseLon: isValidLongitude(rLon) ? rLon : null,
                sourceAssetId: assetId,
                isDemo: false,
              });
            }
          } else if (
            ['Population Layer', 'Critical Facilities', 'Shelters'].includes(sourceType) &&
            latIdx >= 0 &&
            lonIdx >= 0
          ) {
            const features = [];
            for (let i = 1; i < csvLines.length; i++) {
              const cols = csvLines[i].split(',').map((c) => c.trim());
              const lat = Number(cols[latIdx]);
              const lon = Number(cols[lonIdx]);
              if (!isValidLatitude(lat) || !isValidLongitude(lon)) continue;
              const numericCap = capIdx >= 0 ? Number(cols[capIdx]) : undefined;
              features.push({
                type: 'Feature' as const,
                geometry: { type: 'Point' as const, coordinates: [lon, lat] },
                properties: {
                  id: `csv_${assetId}_${i}`,
                  name: sanitizeText(nameIdx >= 0 && cols[nameIdx] ? cols[nameIdx] : `Point ${i}`, 120),
                  category: sourceType,
                  populationCount: Number.isFinite(numericCap) ? numericCap : undefined,
                  capacity: Number.isFinite(numericCap) ? numericCap : undefined,
                  sourceAssetId: assetId,
                },
              });
            }
            if (features.length > 0) {
              const lType: GeoLayerType =
                sourceType === 'Population Layer'
                  ? 'population'
                  : sourceType === 'Critical Facilities'
                    ? 'facilities'
                    : 'shelters';
              bundle.layers.push({
                id: `layer_${crypto.randomUUID().slice(0, 8)}`,
                missionId: bundle.mission.id,
                layerType: lType,
                name: originalName,
                crs,
                sourceAssetId: assetId,
                isDemo: false,
                featureCollection: { type: 'FeatureCollection', features },
              });
            }
          }
        }
      }

      const validation = validateAssetMetadata(sourceType, acquisitionTime, crs, parsedMeta);
      const asset: DataAsset = {
        id: assetId,
        missionId: bundle.mission.id,
        sourceType,
        fileName: originalName,
        mimeType: MIME_BY_KIND[magic.detectedKind] || 'application/octet-stream',
        sizeBytes: file.size,
        acquisitionTime,
        temporalTag,
        crs,
        processingStatus: validation.status,
        metadata: parsedMeta,
        missingRequiredFields: validation.missingRequiredFields,
        validationIssues: validation.issues,
        previewUrl: `/api/assets/file/${storedKey}`,
        isDemo: false,
        uploadedAt: new Date().toISOString(),
        uploadedByRole: req.userSession!.role,
        checksumSha256,
      };

      bundle.assets.push(asset);
      if (bundle.mission.status === 'Draft') {
        bundle.mission.status = 'Ready for Analysis';
      }
      bundle.auditLog.unshift({
        id: `audit_${crypto.randomUUID().slice(0, 8)}`,
        missionId: bundle.mission.id,
        timestamp: new Date().toISOString(),
        actorRole: req.userSession!.role,
        action: 'ASSET_INGESTED',
        targetType: 'DataAsset',
        targetId: assetId,
        details: `Ingested ${sourceType} "${originalName}" (${(file.size / 1024).toFixed(1)} KB). Status: ${validation.status}.`,
        sourceRefs: [assetId],
      });

      await missionRepo.saveBundle(bundle);
      res.status(201).json({ bundle, asset });
    }
  );

  // Authenticated private upload file retrieval (blocks path traversal and public unauthenticated access)
  router.get('/assets/file/:fileKey', (req, res) => {
    const fileKey = String(req.params.fileKey);
    if (!/^[a-zA-Z0-9._-]+$/.test(fileKey)) {
      res.status(400).json({ error: 'Invalid file identifier.' });
      return;
    }
    try {
      const safePath = resolveSafeUploadPath(fileKey);
      if (!fs.existsSync(safePath)) {
        res.status(404).json({ error: 'Asset file not found.' });
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.sendFile(safePath);
    } catch {
      res.status(400).json({ error: 'Rejected invalid file path.' });
    }
  });

  // Update asset camera/GNSS metadata
  router.patch(
    '/missions/:id/assets/:assetId/metadata',
    requireRole(['analyst', 'incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const asset = bundle.assets.find((a) => a.id === req.params.assetId);
      if (!asset) {
        res.status(404).json({ error: 'Asset not found.' });
        return;
      }

      const body = req.body ?? {};
      if (typeof body.acquisitionTime === 'string' && body.acquisitionTime.trim()) {
        asset.acquisitionTime = body.acquisitionTime.trim();
      }
      if (typeof body.crs === 'string' && body.crs.trim()) {
        asset.crs = sanitizeText(body.crs.trim(), 32);
      }
      if (typeof body.temporalTag === 'string') {
        asset.temporalTag = body.temporalTag as TemporalTag;
      }
      if (body.metadata && typeof body.metadata === 'object') {
        const m = body.metadata as Record<string, unknown>;
        const numOrUndef = (v: unknown) => (v === '' || v === null || v === undefined ? undefined : Number(v));
        const nextMeta: CameraMetadata = {
          ...asset.metadata,
          gnssLat: numOrUndef(m.gnssLat),
          gnssLon: numOrUndef(m.gnssLon),
          altitudeM: numOrUndef(m.altitudeM),
          terrainElevationM: numOrUndef(m.terrainElevationM),
          yawDeg: numOrUndef(m.yawDeg),
          pitchDeg: numOrUndef(m.pitchDeg),
          rollDeg: numOrUndef(m.rollDeg),
          focalLengthMm: numOrUndef(m.focalLengthMm),
          sensorWidthMm: numOrUndef(m.sensorWidthMm),
          sensorHeightMm: numOrUndef(m.sensorHeightMm),
          imageWidthPx: numOrUndef(m.imageWidthPx),
          imageHeightPx: numOrUndef(m.imageHeightPx),
        };
        if (nextMeta.gnssLat !== undefined && !isValidLatitude(nextMeta.gnssLat)) {
          res.status(400).json({ error: 'GNSS Latitude must be between -90 and 90.' });
          return;
        }
        if (nextMeta.gnssLon !== undefined && !isValidLongitude(nextMeta.gnssLon)) {
          res.status(400).json({ error: 'GNSS Longitude must be between -180 and 180.' });
          return;
        }
        asset.metadata = nextMeta;
      }
      if (body.videoStats && typeof body.videoStats === 'object') {
        asset.videoStats = {
          durationSec: Number(body.videoStats.durationSec ?? 0),
          sampledFrames: Number(body.videoStats.sampledFrames ?? 0),
          samplingIntervalSec: Number(body.videoStats.samplingIntervalSec ?? 2),
          processed: Boolean(body.videoStats.processed),
        };
      }

      const val = validateAssetMetadata(asset.sourceType, asset.acquisitionTime, asset.crs, asset.metadata);
      asset.validationIssues = val.issues;
      asset.missingRequiredFields = val.missingRequiredFields;
      asset.processingStatus = val.status;

      bundle.auditLog.unshift({
        id: `audit_${crypto.randomUUID().slice(0, 8)}`,
        missionId: bundle.mission.id,
        timestamp: new Date().toISOString(),
        actorRole: req.userSession!.role,
        action: 'ASSET_METADATA_UPDATED',
        targetType: 'DataAsset',
        targetId: asset.id,
        details: `Updated metadata for "${asset.fileName}". Validation status: ${asset.processingStatus}.`,
        sourceRefs: [asset.id],
      });

      await missionRepo.saveBundle(bundle);
      res.json({ bundle, asset });
    }
  );

  router.delete(
    '/missions/:id/assets/:assetId',
    requireRole(['incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const idx = bundle.assets.findIndex((a) => a.id === req.params.assetId);
      if (idx === -1) {
        res.status(404).json({ error: 'Asset not found.' });
        return;
      }
      const [removed] = bundle.assets.splice(idx, 1);
      if (!removed.isDemo && removed.previewUrl?.startsWith('/api/assets/file/')) {
        const key = removed.previewUrl.replace('/api/assets/file/', '');
        try {
          const safePath = resolveSafeUploadPath(key);
          if (fs.existsSync(safePath)) fs.unlinkSync(safePath);
        } catch {
          // ignore
        }
      }
      bundle.auditLog.unshift({
        id: `audit_${crypto.randomUUID().slice(0, 8)}`,
        missionId: bundle.mission.id,
        timestamp: new Date().toISOString(),
        actorRole: req.userSession!.role,
        action: 'ASSET_PURGED',
        targetType: 'DataAsset',
        targetId: removed.id,
        details: `Purged asset "${removed.fileName}" under data retention control.`,
        sourceRefs: [],
      });
      await missionRepo.saveBundle(bundle);
      res.json({ bundle });
    }
  );

  // Manual analyst detection addition (critical when real model weights are unavailable)
  router.post(
    '/missions/:id/detections/manual',
    requireRole(['analyst', 'incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const b = req.body ?? {};
      const sourceAssetId = String(b.sourceAssetId ?? bundle.assets[0]?.id ?? '');
      if (!sourceAssetId) {
        res.status(400).json({ error: 'Select a valid source asset for manual detection.' });
        return;
      }
      const objectClass = (b.objectClass ?? 'Building') as DetectionClass;
      const severity = (b.severity ?? 'Unknown') as DamageSeverity;
      const now = new Date().toISOString();
      const detId = `det_manual_${crypto.randomUUID().slice(0, 8)}`;

      bundle.detections.push({
        id: detId,
        missionId: bundle.mission.id,
        sourceAssetId,
        objectClass,
        bboxPx: {
          x: Math.max(0, Number(b.bboxPx?.x ?? 100)),
          y: Math.max(0, Number(b.bboxPx?.y ?? 100)),
          width: Math.max(10, Number(b.bboxPx?.width ?? 120)),
          height: Math.max(10, Number(b.bboxPx?.height ?? 100)),
        },
        frameNumber: typeof b.frameNumber === 'number' ? b.frameNumber : undefined,
        timestamp: now,
        confidence: null,
        confidenceNote: 'Analyst manual annotation (human observation)',
        modelVersion: 'manual-analyst-annotation',
        isDemo: false,
        reviewStatus: 'verified',
        notes: sanitizeText(String(b.notes ?? 'Manually annotated by analyst'), 240),
      });

      bundle.damageAssessments.push({
        id: `dmg_${detId}`,
        missionId: bundle.mission.id,
        detectionId: detId,
        sourceAssetId,
        severity,
        targetType: objectClass === 'Bridge' ? 'Bridge' : objectClass === 'Building' ? 'Building' : 'Area',
        evidence: sanitizeText(String(b.notes ?? 'Analyst visual inspection'), 240),
        confidence: null,
        method: 'Analyst visual inspection',
        timestamp: now,
        isDemo: false,
        reviewStatus: 'verified',
      });

      if (isValidLatitude(Number(b.latitude)) && isValidLongitude(Number(b.longitude))) {
        bundle.georeferences.push({
          id: `georef_${detId}`,
          missionId: bundle.mission.id,
          detectionId: detId,
          sourceAssetId,
          status: 'manual',
          latitude: Number(b.latitude),
          longitude: Number(b.longitude),
          crs: 'EPSG:4326',
          method: 'manual_analyst_placement',
          requiredInputsUsed: ['Manual map placement'],
          missingInputs: [],
          uncertaintyMeters: 15,
          explanation: 'Manually placed by analyst on map.',
          timestamp: now,
          isDemo: false,
        });
      }

      await missionRepo.saveBundle(bundle);
      res.status(201).json({ bundle });
    }
  );

  // Update detection review status, damage severity, or manual coordinate placement
  router.patch(
    '/missions/:id/detections/:detId',
    requireRole(['analyst', 'incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const det = bundle.detections.find((d) => d.id === req.params.detId);
      if (!det) {
        res.status(404).json({ error: 'Detection not found.' });
        return;
      }
      const b = req.body ?? {};
      if (b.reviewStatus) det.reviewStatus = b.reviewStatus as ReviewStatus;
      if (typeof b.notes === 'string') det.notes = sanitizeText(b.notes, 300);

      if (b.severity) {
        const dmg = bundle.damageAssessments.find((a) => a.detectionId === det.id);
        if (dmg) {
          dmg.severity = b.severity as DamageSeverity;
          dmg.reviewStatus = 'corrected';
        }
      }

      if (b.latitude !== undefined && b.longitude !== undefined) {
        const lat = Number(b.latitude);
        const lon = Number(b.longitude);
        if (!isValidLatitude(lat) || !isValidLongitude(lon)) {
          res.status(400).json({ error: 'Manual latitude/longitude out of WGS84 range.' });
          return;
        }
        const existingGeo = bundle.georeferences.find((g) => g.detectionId === det.id);
        const updatedGeo = {
          id: existingGeo?.id ?? `georef_${det.id}`,
          missionId: bundle.mission.id,
          detectionId: det.id,
          sourceAssetId: det.sourceAssetId,
          status: 'manual' as const,
          latitude: Number(lat.toFixed(6)),
          longitude: Number(lon.toFixed(6)),
          crs: 'EPSG:4326',
          method: 'manual_analyst_placement' as const,
          requiredInputsUsed: ['Manual Analyst Placement'],
          missingInputs: [],
          uncertaintyMeters: 15,
          explanation: 'Manually placed/corrected by analyst on interactive map.',
          timestamp: new Date().toISOString(),
          isDemo: det.isDemo,
        };
        if (existingGeo) {
          Object.assign(existingGeo, updatedGeo);
        } else {
          bundle.georeferences.push(updatedGeo);
        }
      }

      bundle.auditLog.unshift({
        id: `audit_${crypto.randomUUID().slice(0, 8)}`,
        missionId: bundle.mission.id,
        timestamp: new Date().toISOString(),
        actorRole: req.userSession!.role,
        action: 'DETECTION_REVIEWED',
        targetType: 'Detection',
        targetId: det.id,
        details: `Updated detection ${det.id} (${det.objectClass}) review=${det.reviewStatus}.`,
        sourceRefs: [det.sourceAssetId],
      });

      await missionRepo.saveBundle(bundle);
      res.json({ bundle });
    }
  );

  // Execute or safely retry the 7-agent workflow
  router.post(
    '/missions/:id/workflow/run',
    requireRole(['analyst', 'incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const retryFromStep = req.body?.retryFromStep as AgentName | undefined;
      const simulateFailureAtStep = req.body?.simulateFailureAtStep as AgentName | undefined;

      const updated = runAgenticWorkflow(bundle, {
        actorRole: req.userSession!.role,
        retryFromStep,
        simulateFailureAtStep,
      });

      await missionRepo.saveBundle(updated);
      res.json({ bundle: updated });
    }
  );

  // Edit draft recommendation
  router.patch(
    '/missions/:id/recommendations/:recId',
    requireRole(['analyst', 'incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const rec = bundle.recommendations.find((r) => r.id === req.params.recId);
      if (!rec) {
        res.status(404).json({ error: 'Recommendation not found.' });
        return;
      }
      const b = req.body ?? {};
      if (typeof b.recommendedAction === 'string') rec.recommendedAction = sanitizeText(b.recommendedAction, 300);
      if (typeof b.routeSummary === 'string') rec.routeSummary = sanitizeText(b.routeSummary, 400);
      if (typeof b.rationale === 'string') rec.rationale = sanitizeText(b.rationale, 500);
      if (Array.isArray(b.suppliesSuggested)) {
        rec.suppliesSuggested = b.suppliesSuggested.map((s: unknown) => sanitizeText(String(s), 80)).filter(Boolean);
      }
      if (Array.isArray(b.recommendedResourceIds)) {
        rec.recommendedResourceIds = b.recommendedResourceIds.map((id: unknown) => String(id));
      }
      rec.reviewStatus = 'draft';

      bundle.auditLog.unshift({
        id: `audit_${crypto.randomUUID().slice(0, 8)}`,
        missionId: bundle.mission.id,
        timestamp: new Date().toISOString(),
        actorRole: req.userSession!.role,
        action: 'RECOMMENDATION_EDITED',
        targetType: 'ResponseRecommendation',
        targetId: rec.id,
        details: `Edited draft recommendation for ${rec.priorityZoneName}. Returned to draft review status.`,
        sourceRefs: rec.linkedEvidenceIds,
      });

      await missionRepo.saveBundle(bundle);
      res.json({ bundle });
    }
  );

  // Approve or Reject recommendation (restricted to Incident Commander or Administrator)
  router.post(
    '/missions/:id/recommendations/:recId/review',
    requireRole(['incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const rec = bundle.recommendations.find((r) => r.id === req.params.recId);
      if (!rec) {
        res.status(404).json({ error: 'Recommendation not found.' });
        return;
      }
      const decision = req.body?.decision;
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: 'Decision must be "approved" or "rejected".' });
        return;
      }
      rec.reviewStatus = decision;
      rec.reviewedByRole = req.userSession!.role;
      rec.reviewedAt = new Date().toISOString();
      rec.reviewerNotes = sanitizeText(String(req.body?.reviewerNotes ?? ''), 300);

      // Update draft-assigned resource status if approved
      if (decision === 'approved') {
        for (const resId of rec.recommendedResourceIds) {
          const rObj = bundle.resources.find((x) => x.id === resId);
          if (rObj) rObj.availability = 'Assigned (Draft)';
        }
      }

      bundle.auditLog.unshift({
        id: `audit_${crypto.randomUUID().slice(0, 8)}`,
        missionId: bundle.mission.id,
        timestamp: new Date().toISOString(),
        actorRole: req.userSession!.role,
        action: `RECOMMENDATION_${decision.toUpperCase()}`,
        targetType: 'ResponseRecommendation',
        targetId: rec.id,
        details: `${req.userSession!.role} ${decision} recommendation "${rec.recommendedAction}". (Decision-support record only; no external auto-dispatch.)`,
        sourceRefs: rec.linkedEvidenceIds,
      });

      await missionRepo.saveBundle(bundle);
      res.json({ bundle });
    }
  );

  // Ground Truth upload / synthetic test sample / clear
  router.post(
    '/missions/:id/ground-truth',
    requireRole(['analyst', 'incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const { mode, format, content } = req.body ?? {};
      let parsed: { records: MissionBundle['groundTruth']; errors: string[] };

      if (mode === 'synthetic_demo_sample') {
        if (!bundle.mission.isDemo) {
          res.status(400).json({ error: 'Synthetic ground-truth sample is only valid for the synthetic demo mission.' });
          return;
        }
        parsed = parseGroundTruthCsv(buildSyntheticDemoGroundTruthCsv(), bundle.mission.id, true);
      } else if (format === 'geojson') {
        let jsonObj: unknown;
        try {
          jsonObj = typeof content === 'string' ? JSON.parse(content) : content;
        } catch {
          res.status(400).json({ error: 'Invalid GeoJSON ground-truth JSON.' });
          return;
        }
        parsed = parseGroundTruthGeoJson(jsonObj, bundle.mission.id, false);
      } else {
        parsed = parseGroundTruthCsv(String(content ?? ''), bundle.mission.id, false);
      }

      if (parsed.records.length === 0) {
        res.status(400).json({ error: parsed.errors[0] || 'No valid ground-truth coordinates found.' });
        return;
      }

      bundle.groundTruth = parsed.records;
      bundle.accuracyEvaluation = evaluateGeoreferencingAccuracy(
        bundle.mission.id,
        bundle.detections,
        bundle.georeferences,
        bundle.groundTruth
      );

      bundle.auditLog.unshift({
        id: `audit_${crypto.randomUUID().slice(0, 8)}`,
        missionId: bundle.mission.id,
        timestamp: new Date().toISOString(),
        actorRole: req.userSession!.role,
        action: 'ACCURACY_EVALUATED',
        targetType: 'GroundTruthRecord',
        targetId: bundle.mission.id,
        details: `Loaded ${parsed.records.length} ground-truth point(s). ${bundle.accuracyEvaluation.message}`,
        sourceRefs: [],
      });

      await missionRepo.saveBundle(bundle);
      res.json({ bundle, parseWarnings: parsed.errors });
    }
  );

  router.delete(
    '/missions/:id/ground-truth',
    requireRole(['analyst', 'incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      bundle.groundTruth = [];
      bundle.accuracyEvaluation = evaluateGeoreferencingAccuracy(
        bundle.mission.id,
        bundle.detections,
        bundle.georeferences,
        []
      );
      await missionRepo.saveBundle(bundle);
      res.json({ bundle });
    }
  );

  router.post(
    '/missions/:id/exports/log',
    requireRole(['analyst', 'incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const { format, status, recordCount, excludedCount, reasonIfUnavailable } = req.body ?? {};
      if (!VALID_EXPORT_FORMATS.includes(format)) {
        res.status(400).json({ error: 'Invalid export format.' });
        return;
      }
      if (!VALID_EXPORT_STATUSES.includes(status)) {
        res.status(400).json({ error: 'Invalid export status.' });
        return;
      }
      bundle.exports.unshift({
        id: `exp_${crypto.randomUUID().slice(0, 8)}`,
        missionId: bundle.mission.id,
        format,
        status,
        recordCount: Math.max(0, Number(recordCount ?? 0)),
        excludedCount: Math.max(0, Number(excludedCount ?? 0)),
        reasonIfUnavailable: reasonIfUnavailable ? sanitizeText(String(reasonIfUnavailable), 240) : undefined,
        createdAt: new Date().toISOString(),
        createdByRole: req.userSession!.role,
      });
      await missionRepo.saveBundle(bundle);
      res.json({ bundle });
    }
  );

  router.post(
    '/missions/:id/summary',
    requireRole(['analyst', 'incident_commander', 'administrator']),
    async (req: AuthenticatedRequest, res) => {
      const bundle = await missionRepo.getBundle(String(req.params.id));
      if (!bundle) {
        res.status(404).json({ error: 'Mission not found.' });
        return;
      }
      const summary = await generateEvidenceConstrainedSummary(bundle);
      bundle.briefSummary = summary;
      bundle.auditLog.unshift({
        id: `audit_${crypto.randomUUID().slice(0, 8)}`,
        missionId: bundle.mission.id,
        timestamp: new Date().toISOString(),
        actorRole: req.userSession!.role,
        action: 'EVIDENCE_SUMMARY_GENERATED',
        targetType: 'MissionBriefSummary',
        targetId: bundle.mission.id,
        details: `Generated structured brief via ${summary.modelName}.`,
        sourceRefs: [],
      });
      await missionRepo.saveBundle(bundle);
      res.json({ bundle, summary });
    }
  );

  return router;
}
