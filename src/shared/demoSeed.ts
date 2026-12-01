import { evaluateGeoreferencingAccuracy } from './accuracy';
import type {
  DataAsset,
  Detection,
  GeographicLayer,
  Mission,
  MissionBundle,
  ResponseResource,
} from './types';

export const DEMO_PRE_SAT_URL = '/src/assets/images/demo_sat_pre_flood_1796103207979.jpg';
export const DEMO_POST_SAT_URL = '/src/assets/images/demo_sat_post_flood_1796103208622.jpg';
export const DEMO_UAV_OBLIQUE_URL = '/src/assets/images/demo_uav_oblique_flood_1796103209604.jpg';

export const DEMO_MISSION_ID = 'mission_demo_brahmaputra_2026';

export function createSyntheticDemoMissionBundle(nowIso = new Date().toISOString()): MissionBundle {
  const mission: Mission = {
    id: DEMO_MISSION_ID,
    name: 'Brahmaputra Flood Corridor — Synthetic Demo Sector',
    disasterType: 'Flood',
    affectedRegion: 'Jorhat–Majuli Riverine Basin (Synthetic Test Sector)',
    eventTime: '2026-07-14T06:30:00Z',
    crs: 'EPSG:4326',
    centerLat: 26.758,
    centerLon: 94.212,
    status: 'Ready for Analysis',
    isDemo: true,
    description:
      'Synthetic multi-source demonstration dataset combining simulated pre/post-event satellite orthophotos, UAV oblique imagery, road network, critical facilities, and response resources. Not connected to live ISRO or commercial satellite feeds.',
    createdAt: nowIso,
    updatedAt: nowIso,
    priorityWeights: {
      damageSeverity: 0.35,
      exposedPopulation: 0.25,
      detectedPeople: 0.2,
      facilityProximity: 0.1,
      accessConstraints: 0.1,
    },
  };

  const assets: DataAsset[] = [
    {
      id: 'asset_demo_sat_pre',
      missionId: DEMO_MISSION_ID,
      sourceType: 'Satellite Optical',
      fileName: 'SYNTHETIC_SAT_PRE_EVENT_20260702.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1420800,
      acquisitionTime: '2026-07-02T05:15:00Z',
      temporalTag: 'pre-event',
      crs: 'EPSG:4326',
      processingStatus: 'Validated',
      metadata: {
        gnssLat: 26.7582,
        gnssLon: 94.2124,
        altitudeM: 640000,
        yawDeg: 0,
        pitchDeg: 90,
        rollDeg: 0,
        imageWidthPx: 1408,
        imageHeightPx: 768,
        cameraOrientationLabel: 'Synthetic Nadir Baseline',
      },
      missingRequiredFields: [],
      validationIssues: [
        {
          severity: 'info',
          field: 'source',
          message: 'Synthetic demo satellite asset (offline baseline comparison).',
          impactOnAnalysis: 'Used as pre-event visual baseline for change assessment.',
        },
      ],
      previewUrl: DEMO_PRE_SAT_URL,
      isDemo: true,
      uploadedAt: nowIso,
      uploadedByRole: 'analyst',
    },
    {
      id: 'asset_demo_sat_post',
      missionId: DEMO_MISSION_ID,
      sourceType: 'Satellite Optical',
      fileName: 'SYNTHETIC_SAT_POST_EVENT_20260714.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1584200,
      acquisitionTime: '2026-07-14T08:10:00Z',
      temporalTag: 'post-event',
      crs: 'EPSG:4326',
      processingStatus: 'Validated',
      metadata: {
        gnssLat: 26.7582,
        gnssLon: 94.2124,
        altitudeM: 640000,
        yawDeg: 0,
        pitchDeg: 90,
        rollDeg: 0,
        imageWidthPx: 1408,
        imageHeightPx: 768,
        cameraOrientationLabel: 'Synthetic Nadir Post-Event',
      },
      missingRequiredFields: [],
      validationIssues: [
        {
          severity: 'info',
          field: 'source',
          message: 'Synthetic demo post-event satellite asset.',
          impactOnAnalysis: 'Used for simulated macro-scale flood extent and bridge debris inspection.',
        },
      ],
      previewUrl: DEMO_POST_SAT_URL,
      isDemo: true,
      uploadedAt: nowIso,
      uploadedByRole: 'analyst',
    },
    {
      id: 'asset_demo_uav_01',
      missionId: DEMO_MISSION_ID,
      sourceType: 'UAV Image',
      fileName: 'SYNTHETIC_UAV_SECTOR_A_FRAME_042.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 982400,
      acquisitionTime: '2026-07-14T09:42:18Z',
      temporalTag: 'post-event',
      crs: 'EPSG:4326',
      processingStatus: 'Validated',
      metadata: {
        gnssLat: 26.7574,
        gnssLon: 94.2108,
        altitudeM: 120,
        terrainElevationM: 0,
        yawDeg: 35,
        pitchDeg: 62,
        rollDeg: 0,
        focalLengthMm: 24,
        sensorWidthMm: 36,
        sensorHeightMm: 20.25,
        imageWidthPx: 1408,
        imageHeightPx: 768,
        cameraOrientationLabel: 'Forward Oblique 62°',
      },
      missingRequiredFields: [],
      validationIssues: [],
      previewUrl: DEMO_UAV_OBLIQUE_URL,
      isDemo: true,
      uploadedAt: nowIso,
      uploadedByRole: 'analyst',
    },
    {
      id: 'asset_demo_telemetry',
      missionId: DEMO_MISSION_ID,
      sourceType: 'UAV Telemetry',
      fileName: 'SYNTHETIC_UAV_FLIGHT_LOG.json',
      mimeType: 'application/json',
      sizeBytes: 4820,
      acquisitionTime: '2026-07-14T09:40:00Z',
      temporalTag: 'post-event',
      crs: 'EPSG:4326',
      processingStatus: 'Validated',
      metadata: {
        gnssLat: 26.7574,
        gnssLon: 94.2108,
        altitudeM: 120,
      },
      missingRequiredFields: [],
      validationIssues: [],
      isDemo: true,
      uploadedAt: nowIso,
      uploadedByRole: 'analyst',
    },
    {
      id: 'asset_demo_gis_layers',
      missionId: DEMO_MISSION_ID,
      sourceType: 'Road Network GeoJSON',
      fileName: 'SYNTHETIC_BASIN_GIS_LAYERS.geojson',
      mimeType: 'application/geo+json',
      sizeBytes: 18400,
      acquisitionTime: '2026-07-01T00:00:00Z',
      temporalTag: 'baseline',
      crs: 'EPSG:4326',
      processingStatus: 'Validated',
      metadata: {},
      missingRequiredFields: [],
      validationIssues: [],
      isDemo: true,
      uploadedAt: nowIso,
      uploadedByRole: 'analyst',
    },
  ];

  const layers: GeographicLayer[] = [
    {
      id: 'layer_demo_roads',
      missionId: DEMO_MISSION_ID,
      layerType: 'roads',
      name: 'Basin Road Corridors (Synthetic Demo)',
      crs: 'EPSG:4326',
      sourceAssetId: 'asset_demo_gis_layers',
      isDemo: true,
      featureCollection: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [94.2025, 26.7535],
                [94.2098, 26.7572],
                [94.2138, 26.7591],
                [94.2215, 26.7625],
              ],
            },
            properties: {
              id: 'road_nh_bridge',
              name: 'NH-715 River Crossing & Main Approach',
              category: 'Highway',
              roadCondition: 'blocked_observed',
              sourceAssetId: 'asset_demo_sat_post',
              evidenceNote: 'Debris accumulation and floodwater observed across bridge deck in synthetic post-event imagery.',
            },
          },
          {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [94.2015, 26.7642],
                [94.2102, 26.7634],
                [94.2198, 26.7631],
              ],
            },
            properties: {
              id: 'road_north_embankment',
              name: 'Northern Elevated Embankment Bypass',
              category: 'Embankment Road',
              roadCondition: 'passable',
              sourceAssetId: 'asset_demo_uav_01',
              evidenceNote: 'Elevated highway embankment appears above floodwater level in UAV overview.',
            },
          },
          {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [94.2085, 26.7512],
                [94.2115, 26.7568],
              ],
            },
            properties: {
              id: 'road_ward4_street',
              name: 'Ward-4 Market Street',
              category: 'Local Street',
              roadCondition: 'restricted',
              sourceAssetId: 'asset_demo_uav_01',
              evidenceNote: 'Standing floodwater observed; only high-clearance vehicles or boats advised.',
            },
          },
        ],
      },
    },
    {
      id: 'layer_demo_facilities',
      missionId: DEMO_MISSION_ID,
      layerType: 'facilities',
      name: 'Critical Facilities (Synthetic Demo)',
      crs: 'EPSG:4326',
      sourceAssetId: 'asset_demo_gis_layers',
      isDemo: true,
      featureCollection: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [94.2155, 26.7622] },
            properties: {
              id: 'fac_hospital_01',
              name: 'East Basin Community Hospital',
              category: 'Hospital',
              status: 'Operational (Elevated Pad)',
            },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [94.2078, 26.7562] },
            properties: {
              id: 'fac_substation_01',
              name: 'Ward-4 33kV Power Substation',
              category: 'Power Substation',
              status: 'At Risk — Floodwater Adjacent',
            },
          },
        ],
      },
    },
    {
      id: 'layer_demo_shelters',
      missionId: DEMO_MISSION_ID,
      layerType: 'shelters',
      name: 'Emergency Shelters (Synthetic Demo)',
      crs: 'EPSG:4326',
      sourceAssetId: 'asset_demo_gis_layers',
      isDemo: true,
      featureCollection: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [94.2178, 26.7634] },
            properties: {
              id: 'shl_school_01',
              name: 'North Ridge Higher Secondary Shelter',
              category: 'Relief Shelter',
              capacity: 450,
              status: 'Open (180/450 occupied)',
            },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [94.2022, 26.7639] },
            properties: {
              id: 'shl_hall_02',
              name: 'West Embankment Relief Camp',
              category: 'Relief Shelter',
              capacity: 300,
              status: 'Open',
            },
          },
        ],
      },
    },
    {
      id: 'layer_demo_population',
      missionId: DEMO_MISSION_ID,
      layerType: 'population',
      name: 'Population Exposure Clusters (Synthetic Demo)',
      crs: 'EPSG:4326',
      sourceAssetId: 'asset_demo_gis_layers',
      isDemo: true,
      featureCollection: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [94.2109, 26.7579] },
            properties: {
              id: 'pop_ward4',
              name: 'Ward-4 Riverfront Settlement',
              category: 'Residential Cluster',
              populationCount: 1850,
            },
          },
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [94.2135, 26.7592] },
            properties: {
              id: 'pop_bridge_east',
              name: 'East Bridge Market Hamlet',
              category: 'Residential Cluster',
              populationCount: 940,
            },
          },
        ],
      },
    },
  ];

  const resources: ResponseResource[] = [
    {
      id: 'res_demo_boat_01',
      missionId: DEMO_MISSION_ID,
      name: 'SDRF Swift-Water Boat Unit Alpha (2 Inflatable Boats)',
      resourceType: 'Swift Water Rescue',
      capacityLabel: '12 personnel · 2 motorized OBM boats',
      availability: 'Available',
      baseLat: 26.7634,
      baseLon: 94.2178,
      sourceAssetId: 'asset_demo_gis_layers',
      isDemo: true,
    },
    {
      id: 'res_demo_med_02',
      missionId: DEMO_MISSION_ID,
      name: 'Mobile Medical & Triage Ambulance Team B',
      resourceType: 'Medical Team',
      capacityLabel: '1 doctor, 3 paramedics, trauma + waterborne kit',
      availability: 'Available',
      baseLat: 26.7622,
      baseLon: 94.2155,
      sourceAssetId: 'asset_demo_gis_layers',
      isDemo: true,
    },
    {
      id: 'res_demo_eng_03',
      missionId: DEMO_MISSION_ID,
      name: 'PWD Bridge Debris & Pumping Crew',
      resourceType: 'Heavy Engineering',
      capacityLabel: '1 excavator, 2 dewatering pumps',
      availability: 'Standby',
      baseLat: 26.7639,
      baseLon: 94.2022,
      sourceAssetId: 'asset_demo_gis_layers',
      isDemo: true,
    },
  ];

  return {
    mission,
    assets,
    agentRuns: [],
    detections: [],
    damageAssessments: [],
    georeferences: [],
    layers,
    priorityZones: [],
    resources,
    recommendations: [],
    groundTruth: [],
    accuracyEvaluation: evaluateGeoreferencingAccuracy(DEMO_MISSION_ID, [], [], []),
    exports: [],
    auditLog: [
      {
        id: 'audit_demo_init',
        missionId: DEMO_MISSION_ID,
        timestamp: nowIso,
        actorRole: 'analyst',
        action: 'DEMO_MISSION_INITIALIZED',
        targetType: 'Mission',
        targetId: DEMO_MISSION_ID,
        details: 'Loaded synthetic demonstration flood corridor mission. Ready for agentic validation and analysis.',
        sourceRefs: assets.map((a) => a.id),
      },
    ],
  };
}

/**
 * Generates deterministic synthetic detections tied directly to the 3 generated demo images
 * so bounding boxes align cleanly with visual features on the imagery canvas.
 */
export function buildDemoVisionDetections(missionId: string, timestamp: string): Detection[] {
  return [
    {
      id: 'det_demo_01',
      missionId,
      sourceAssetId: 'asset_demo_uav_01',
      objectClass: 'Vehicle',
      bboxPx: { x: 645, y: 515, width: 135, height: 115 },
      timestamp: '2026-07-14T09:42:18Z',
      confidence: 0.91,
      confidenceNote: 'Synthetic demo detection (DemoVisionAdapter — not real model inference)',
      modelVersion: 'demo-vision-adapter-v1',
      isDemo: true,
      reviewStatus: 'unreviewed',
      notes: 'Stranded white utility vehicle in flooded residential corridor.',
    },
    {
      id: 'det_demo_02',
      missionId,
      sourceAssetId: 'asset_demo_uav_01',
      objectClass: 'Building',
      bboxPx: { x: 895, y: 315, width: 220, height: 155 },
      timestamp: '2026-07-14T09:42:18Z',
      confidence: 0.87,
      confidenceNote: 'Synthetic demo detection (DemoVisionAdapter — not real model inference)',
      modelVersion: 'demo-vision-adapter-v1',
      isDemo: true,
      reviewStatus: 'unreviewed',
      notes: 'Inundated residential structure along flooded Ward-4 street.',
    },
    {
      id: 'det_demo_03',
      missionId,
      sourceAssetId: 'asset_demo_uav_01',
      objectClass: 'Person',
      bboxPx: { x: 755, y: 248, width: 42, height: 52 },
      timestamp: '2026-07-14T09:42:18Z',
      confidence: 0.78,
      confidenceNote: 'Synthetic demo detection (DemoVisionAdapter — not real model inference)',
      modelVersion: 'demo-vision-adapter-v1',
      isDemo: true,
      reviewStatus: 'unreviewed',
      notes: 'Simulated human presence indicator near upper flooded bend.',
    },
    {
      id: 'det_demo_04',
      missionId,
      sourceAssetId: 'asset_demo_sat_post',
      objectClass: 'Bridge',
      bboxPx: { x: 775, y: 280, width: 280, height: 210 },
      timestamp: '2026-07-14T08:10:00Z',
      confidence: 0.89,
      confidenceNote: 'Synthetic demo detection (DemoVisionAdapter — not real model inference)',
      modelVersion: 'demo-vision-adapter-v1',
      isDemo: true,
      reviewStatus: 'unreviewed',
      notes: 'River bridge crossing showing debris buildup compared with pre-event baseline.',
    },
    {
      id: 'det_demo_05',
      missionId,
      sourceAssetId: 'asset_demo_sat_post',
      objectClass: 'Affected Area',
      bboxPx: { x: 185, y: 290, width: 420, height: 320 },
      timestamp: '2026-07-14T08:10:00Z',
      confidence: 0.84,
      confidenceNote: 'Synthetic demo detection (DemoVisionAdapter — not real model inference)',
      modelVersion: 'demo-vision-adapter-v1',
      isDemo: true,
      reviewStatus: 'unreviewed',
      notes: 'Floodwater inundation extent across lower-lying agricultural & residential blocks.',
    },
  ];
}

/**
 * Generates an explicit synthetic ground-truth sample CSV matching the demo mission
 * projections within ~5-8 metres so evaluators can test the accuracy evaluation workflow.
 */
export function buildSyntheticDemoGroundTruthCsv(): string {
  return [
    'id,class,lat,lon,timestamp',
    'gt_demo_01,Vehicle,26.75788,94.21108,2026-07-14T09:42:18Z',
    'gt_demo_02,Building,26.75824,94.21142,2026-07-14T09:42:18Z',
    'gt_demo_03,Person,26.75845,94.21132,2026-07-14T09:42:18Z',
    'gt_demo_04,Bridge,26.75812,94.21276,2026-07-14T08:10:00Z',
    'gt_demo_05,Affected Area,26.75810,94.21185,2026-07-14T08:10:00Z',
  ].join('\n');
}
