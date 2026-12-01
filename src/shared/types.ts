export type UserRole = 'analyst' | 'incident_commander' | 'administrator';

export type DisasterType =
  | 'Flood'
  | 'Earthquake'
  | 'Cyclone'
  | 'Landslide'
  | 'Wildfire'
  | 'Industrial Incident';

export type MissionStatus =
  | 'Draft'
  | 'Ready for Analysis'
  | 'Processing'
  | 'Completed'
  | 'Completed with Warnings'
  | 'Failed';

export type AssetSourceType =
  | 'UAV Image'
  | 'UAV Video'
  | 'Satellite Optical'
  | 'Satellite SAR'
  | 'Satellite Hyperspectral'
  | 'UAV Telemetry'
  | 'Road Network GeoJSON'
  | 'Population Layer'
  | 'Critical Facilities'
  | 'Shelters'
  | 'Response Resources';

export type TemporalTag = 'pre-event' | 'post-event' | 'baseline' | 'during-event' | 'unspecified';

export type AssetProcessingStatus =
  | 'Pending Validation'
  | 'Validated'
  | 'Validation Warning'
  | 'Validation Error'
  | 'Processed';

export interface CameraMetadata {
  gnssLat?: number;
  gnssLon?: number;
  altitudeM?: number;
  terrainElevationM?: number;
  yawDeg?: number;
  pitchDeg?: number;
  rollDeg?: number;
  focalLengthMm?: number;
  sensorWidthMm?: number;
  sensorHeightMm?: number;
  imageWidthPx?: number;
  imageHeightPx?: number;
  cameraOrientationLabel?: string;
}

export interface ValidationIssue {
  severity: 'error' | 'warning' | 'info';
  field: string;
  message: string;
  impactOnAnalysis: string;
}

export interface DataAsset {
  id: string;
  missionId: string;
  sourceType: AssetSourceType;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  acquisitionTime: string;
  temporalTag: TemporalTag;
  crs: string;
  processingStatus: AssetProcessingStatus;
  metadata: CameraMetadata;
  missingRequiredFields: string[];
  validationIssues: ValidationIssue[];
  previewUrl?: string;
  isDemo: boolean;
  uploadedAt: string;
  uploadedByRole: UserRole;
  checksumSha256?: string;
  /** Video processing metadata when asset is UAV Video */
  videoStats?: {
    durationSec?: number;
    sampledFrames?: number;
    samplingIntervalSec?: number;
    processed: boolean;
  };
}

export type DetectionClass = 'Person' | 'Vehicle' | 'Building' | 'Affected Area' | 'Road Segment' | 'Bridge';

export type DamageSeverity = 'No visible damage' | 'Minor' | 'Moderate' | 'Severe' | 'Unknown';

export type ReviewStatus = 'unreviewed' | 'verified' | 'corrected' | 'rejected';

export interface BoundingBoxPx {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Detection {
  id: string;
  missionId: string;
  sourceAssetId: string;
  objectClass: DetectionClass;
  bboxPx: BoundingBoxPx;
  frameNumber?: number;
  timestamp: string;
  confidence: number | null;
  confidenceNote: string;
  modelVersion: string;
  isDemo: boolean;
  reviewStatus: ReviewStatus;
  notes?: string;
}

export interface DamageAssessment {
  id: string;
  missionId: string;
  detectionId: string;
  sourceAssetId: string;
  comparisonAssetId?: string;
  severity: DamageSeverity;
  targetType: 'Building' | 'Road' | 'Bridge' | 'Infrastructure' | 'Area';
  evidence: string;
  confidence: number | null;
  method: string;
  timestamp: string;
  isDemo: boolean;
  reviewStatus: ReviewStatus;
}

export type GeoreferenceMethod =
  | 'pinhole_camera_projection'
  | 'nadir_footprint_estimate'
  | 'manual_analyst_placement'
  | 'unavailable';

export interface GeoreferenceResult {
  id: string;
  missionId: string;
  detectionId: string;
  sourceAssetId: string;
  status: 'projected' | 'approximate' | 'manual' | 'unavailable';
  latitude: number | null;
  longitude: number | null;
  crs: string;
  method: GeoreferenceMethod;
  requiredInputsUsed: string[];
  missingInputs: string[];
  uncertaintyMeters: number | null;
  explanation: string;
  timestamp: string;
  isDemo: boolean;
}

export type GeoLayerType =
  | 'roads'
  | 'population'
  | 'facilities'
  | 'shelters'
  | 'affected_areas';

export interface GeoFeatureProperties {
  id: string;
  name: string;
  category: string;
  status?: string;
  populationCount?: number;
  roadCondition?: 'passable' | 'restricted' | 'blocked_observed' | 'unknown';
  capacity?: number;
  sourceAssetId?: string;
  evidenceNote?: string;
}

export interface GeographicLayer {
  id: string;
  missionId: string;
  layerType: GeoLayerType;
  name: string;
  crs: string;
  sourceAssetId: string;
  isDemo: boolean;
  featureCollection: {
    type: 'FeatureCollection';
    features: Array<{
      type: 'Feature';
      geometry: {
        type: 'Point' | 'LineString' | 'Polygon';
        coordinates: number[] | number[][] | number[][][];
      };
      properties: GeoFeatureProperties;
    }>;
  };
}

export interface PriorityFactor {
  name: string;
  weight: number;
  rawValueLabel: string;
  normalizedScore: number | null;
  contribution: number;
  evidenceIds: string[];
  missing: boolean;
}

export interface PriorityZone {
  id: string;
  missionId: string;
  name: string;
  centerLat: number | null;
  centerLon: number | null;
  radiusMeters: number;
  /** Decision-support indicator 0–100, NOT an official hazard rating */
  priorityScore: number;
  priorityTier: 'Critical' | 'High' | 'Moderate' | 'Low';
  scoreDisclaimer: string;
  factors: PriorityFactor[];
  missingInputs: string[];
  uncertaintyLevel: 'Low' | 'Moderate' | 'High';
  accessSummary: string;
  nearestFacilityName: string | null;
  nearestFacilityDistanceM: number | null;
  nearestShelterName: string | null;
  nearestShelterDistanceM: number | null;
  detectionIds: string[];
  timestamp: string;
  isDemo: boolean;
}

export type ResourceAvailability = 'Available' | 'Standby' | 'Assigned (Draft)' | 'Unavailable';

export interface ResponseResource {
  id: string;
  missionId: string;
  name: string;
  resourceType: 'Swift Water Rescue' | 'Medical Team' | 'Heavy Engineering' | 'Relief Logistics' | 'UAV Recon Unit';
  capacityLabel: string;
  availability: ResourceAvailability;
  baseLat: number | null;
  baseLon: number | null;
  sourceAssetId: string;
  isDemo: boolean;
}

export type RecommendationReviewStatus = 'draft' | 'approved' | 'rejected';

export interface ResponseRecommendation {
  id: string;
  missionId: string;
  priorityZoneId: string;
  priorityZoneName: string;
  recommendedResourceIds: string[];
  recommendedAction: string;
  targetLocationLabel: string;
  routeSummary: string;
  routeIsApproximate: boolean;
  suppliesSuggested: string[];
  rationale: string;
  linkedEvidenceIds: string[];
  missingDataWarnings: string[];
  disclaimer: string;
  reviewStatus: RecommendationReviewStatus;
  reviewedByRole?: UserRole;
  reviewedAt?: string;
  reviewerNotes?: string;
  timestamp: string;
  isDemo: boolean;
}

export type AgentName =
  | 'Data & Metadata Validation Agent'
  | 'Image Interpretation Agent'
  | 'Damage Assessment Agent'
  | 'Georeferencing Agent'
  | 'Spatial Reasoning & Accessibility Agent'
  | 'Prioritisation Agent'
  | 'Response Planning Agent';

export type AgentStatus = 'Queued' | 'Running' | 'Completed' | 'Warning' | 'Failed';

export interface AgentRun {
  id: string;
  missionId: string;
  jobId: string;
  agentName: AgentName;
  stepOrder: number;
  dependsOn: AgentName[];
  status: AgentStatus;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  inputSummary: string;
  outputSummary: string;
  structuredPayload: Record<string, unknown>;
  evidenceAssetIds: string[];
  warnings: string[];
  errorMessage?: string;
  uncertaintyNote?: string;
  attemptCount: number;
}

export interface GroundTruthRecord {
  id: string;
  missionId: string;
  objectClass: DetectionClass;
  latitude: number;
  longitude: number;
  timestamp?: string;
  sourceLabel: string;
  isDemo: boolean;
}

export interface AccuracyMatchPair {
  groundTruthId: string;
  detectionId: string;
  objectClass: DetectionClass;
  predictedLat: number;
  predictedLon: number;
  groundTruthLat: number;
  groundTruthLon: number;
  errorMeters: number;
}

export interface AccuracyEvaluationResult {
  missionId: string;
  status: 'not_evaluated' | 'evaluated' | 'insufficient_matches';
  message: string;
  targetThresholdMeters: number;
  meetsTarget: boolean | null;
  matchingMethod: string;
  groundTruthCount: number;
  georeferencedPredictionCount: number;
  matchedCount: number;
  unmatchedGroundTruthCount: number;
  unmatchedPredictionCount: number;
  meanPositionalErrorMeters: number | null;
  medianPositionalErrorMeters: number | null;
  rmseMeters: number | null;
  p90ErrorMeters: number | null;
  maxErrorMeters: number | null;
  matches: AccuracyMatchPair[];
  evaluatedAt: string;
  isSyntheticGroundTruth: boolean;
}

export interface ExportJob {
  id: string;
  missionId: string;
  format: 'geojson' | 'csv' | 'annotated_frame' | 'mission_report';
  status: 'ready' | 'unavailable';
  recordCount: number;
  excludedCount: number;
  reasonIfUnavailable?: string;
  createdAt: string;
  createdByRole: UserRole;
}

export interface AuditLogEntry {
  id: string;
  missionId: string;
  timestamp: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  sourceRefs: string[];
}

export interface MissionBriefSummary {
  source: 'gemini' | 'deterministic_template';
  modelName: string;
  generatedAt: string;
  executiveSummary: string;
  keyFindings: string[];
  criticalGaps: string[];
  caveat: string;
}

export interface Mission {
  id: string;
  name: string;
  disasterType: DisasterType;
  affectedRegion: string;
  eventTime: string;
  crs: string;
  centerLat: number;
  centerLon: number;
  status: MissionStatus;
  isDemo: boolean;
  description: string;
  createdAt: string;
  updatedAt: string;
  lastJobId?: string;
  priorityWeights: {
    damageSeverity: number;
    exposedPopulation: number;
    detectedPeople: number;
    facilityProximity: number;
    accessConstraints: number;
  };
}

export interface MissionBundle {
  mission: Mission;
  assets: DataAsset[];
  agentRuns: AgentRun[];
  detections: Detection[];
  damageAssessments: DamageAssessment[];
  georeferences: GeoreferenceResult[];
  layers: GeographicLayer[];
  priorityZones: PriorityZone[];
  resources: ResponseResource[];
  recommendations: ResponseRecommendation[];
  groundTruth: GroundTruthRecord[];
  accuracyEvaluation: AccuracyEvaluationResult;
  exports: ExportJob[];
  auditLog: AuditLogEntry[];
  briefSummary?: MissionBriefSummary;
}

export interface SystemCapabilities {
  visionModelConfigured: boolean;
  visionModelLabel: string;
  geminiConfigured: boolean;
  geminiModelName: string;
  liveSatelliteFeedConnected: boolean;
  isroFeedStatus: string;
  authMode: 'prototype_role_switch' | 'passcode_protected';
  maxUploadBytes: number;
  supportedImageFormats: string[];
  supportedVideoFormats: string[];
  supportedGeoFormats: string[];
  retentionPolicyNote: string;
}
