import { haversineDistanceMeters } from './georeferencing';
import type {
  DamageAssessment,
  DamageSeverity,
  Detection,
  GeographicLayer,
  GeoreferenceResult,
  Mission,
  PriorityFactor,
  PriorityZone,
} from './types';

const SEVERITY_SCORE: Record<DamageSeverity, number> = {
  'Severe': 1.0,
  'Moderate': 0.72,
  'Minor': 0.35,
  'No visible damage': 0.05,
  'Unknown': 0.4,
};

export interface PriorityComputationInput {
  mission: Mission;
  detections: Detection[];
  damageAssessments: DamageAssessment[];
  georeferences: GeoreferenceResult[];
  layers: GeographicLayer[];
  timestamp: string;
}

/**
 * Computes explainable priority zones by clustering georeferenced detections
 * and cross-referencing supplied geographic layers without fabricating missing inputs.
 */
export function computePriorityZones(input: PriorityComputationInput): PriorityZone[] {
  const { mission, detections, damageAssessments, georeferences, layers, timestamp } = input;
  const weights = mission.priorityWeights;

  const geoByDetId = new Map(georeferences.map((g) => [g.detectionId, g]));
  const dmgByDetId = new Map(damageAssessments.map((d) => [d.detectionId, d]));

  const georeferencedDetections = detections.filter((det) => {
    const g = geoByDetId.get(det.id);
    return g && g.latitude !== null && g.longitude !== null;
  });

  // If no detections have coordinates, return an honest single unlocated review zone if detections exist
  if (georeferencedDetections.length === 0) {
    if (detections.length === 0) return [];
    const severities = damageAssessments.map((d) => SEVERITY_SCORE[d.severity] ?? 0.3);
    const avgDmg = severities.length ? severities.reduce((a, b) => a + b, 0) / severities.length : 0.4;
    return [
      {
        id: `pz_${mission.id}_unlocated`,
        missionId: mission.id,
        name: `${mission.affectedRegion} — Ungeoreferenced Detections`,
        centerLat: null,
        centerLon: null,
        radiusMeters: 0,
        priorityScore: Math.round(avgDmg * 60),
        priorityTier: avgDmg >= 0.7 ? 'High' : 'Moderate',
        scoreDisclaimer:
          'Decision-support indicator only — NOT an official hazard rating. Spatial layers could not be joined because detection coordinates are unavailable.',
        factors: [
          {
            name: 'Visible Damage Severity',
            weight: weights.damageSeverity,
            rawValueLabel: `${damageAssessments.length} assessment(s), max ${damageAssessments[0]?.severity ?? 'Unknown'}`,
            normalizedScore: Number(avgDmg.toFixed(2)),
            contribution: Number((avgDmg * weights.damageSeverity * 100).toFixed(1)),
            evidenceIds: damageAssessments.map((d) => d.id),
            missing: damageAssessments.length === 0,
          },
        ],
        missingInputs: [
          'Georeferenced detection coordinates',
          'Spatial proximity to facilities/roads',
        ],
        uncertaintyLevel: 'High',
        accessSummary: 'Unavailable — ground coordinates missing for detections.',
        nearestFacilityName: null,
        nearestFacilityDistanceM: null,
        nearestShelterName: null,
        nearestShelterDistanceM: null,
        detectionIds: detections.map((d) => d.id),
        timestamp,
        isDemo: mission.isDemo,
      },
    ];
  }

  // Cluster georeferenced detections within 350m radius into actionable response zones
  const clusters: Array<{
    centerLat: number;
    centerLon: number;
    items: Detection[];
  }> = [];

  for (const det of georeferencedDetections) {
    const g = geoByDetId.get(det.id)!;
    const lat = g.latitude!;
    const lon = g.longitude!;

    let matched = false;
    for (const cluster of clusters) {
      const dist = haversineDistanceMeters(lat, lon, cluster.centerLat, cluster.centerLon);
      if (dist <= 350) {
        cluster.items.push(det);
        const n = cluster.items.length;
        cluster.centerLat = (cluster.centerLat * (n - 1) + lat) / n;
        cluster.centerLon = (cluster.centerLon * (n - 1) + lon) / n;
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({ centerLat: lat, centerLon: lon, items: [det] });
    }
  }

  const roadLayer = layers.find((l) => l.layerType === 'roads');
  const popLayer = layers.find((l) => l.layerType === 'population');
  const facilityLayer = layers.find((l) => l.layerType === 'facilities');
  const shelterLayer = layers.find((l) => l.layerType === 'shelters');

  const zones: PriorityZone[] = clusters.map((cluster, idx) => {
    const detIds = cluster.items.map((i) => i.id);
    const clusterDamage = detIds
      .map((id) => dmgByDetId.get(id))
      .filter((d): d is DamageAssessment => Boolean(d));

    const missingInputs: string[] = [];

    // 1. Visible Damage Severity
    const maxDmgScore = clusterDamage.length
      ? Math.max(...clusterDamage.map((d) => SEVERITY_SCORE[d.severity]))
      : 0.35;
    const avgDmgScore = clusterDamage.length
      ? clusterDamage.reduce((s, d) => s + SEVERITY_SCORE[d.severity], 0) / clusterDamage.length
      : 0.35;
    const dmgNorm = Number((0.6 * maxDmgScore + 0.4 * avgDmgScore).toFixed(3));
    if (clusterDamage.length === 0) missingInputs.push('Damage assessment records');

    // 2. Exposed Population (from population layer)
    let popNorm: number | null = null;
    let popLabel = 'Unavailable (no population layer)';
    const popEvidenceIds: string[] = [];
    if (popLayer && popLayer.featureCollection.features.length > 0) {
      let nearestPop = 0;
      let nearestDist = Infinity;
      for (const feat of popLayer.featureCollection.features) {
        const coords =
          feat.geometry.type === 'Point'
            ? (feat.geometry.coordinates as number[])
            : feat.geometry.type === 'Polygon'
              ? (feat.geometry.coordinates as number[][][])[0]?.[0]
              : null;
        if (coords && coords.length >= 2) {
          const d = haversineDistanceMeters(cluster.centerLat, cluster.centerLon, coords[1], coords[0]);
          if (d < nearestDist) {
            nearestDist = d;
            nearestPop = feat.properties.populationCount ?? 0;
            popEvidenceIds.push(feat.properties.id);
          }
        }
      }
      if (nearestDist <= 1500 && nearestPop > 0) {
        popNorm = Math.min(1, nearestPop / 2500);
        popLabel = `~${nearestPop.toLocaleString()} residents within sector`;
      } else {
        popNorm = 0.2;
        popLabel = 'Low / outside mapped population clusters';
      }
    } else {
      missingInputs.push('Population distribution layer');
    }

    // 3. Detected People
    const peopleCount = cluster.items.filter((i) => i.objectClass === 'Person').length;
    const peopleNorm = Math.min(1, peopleCount / 5);

    // 4. Critical Facility Proximity
    let nearestFacilityName: string | null = null;
    let nearestFacilityDistanceM: number | null = null;
    let facilityNorm: number | null = null;
    const facilityEvidenceIds: string[] = [];
    if (facilityLayer && facilityLayer.featureCollection.features.length > 0) {
      let bestDist = Infinity;
      for (const feat of facilityLayer.featureCollection.features) {
        if (feat.geometry.type === 'Point') {
          const [lon, lat] = feat.geometry.coordinates as number[];
          const d = haversineDistanceMeters(cluster.centerLat, cluster.centerLon, lat, lon);
          if (d < bestDist) {
            bestDist = d;
            nearestFacilityName = feat.properties.name;
            nearestFacilityDistanceM = Math.round(d);
            facilityEvidenceIds.push(feat.properties.id);
          }
        }
      }
      if (nearestFacilityDistanceM !== null) {
        facilityNorm = Math.max(0.1, Math.min(1, 1 - nearestFacilityDistanceM / 3000));
      }
    } else {
      missingInputs.push('Critical facilities layer');
    }

    // Nearest shelter (for response planning context)
    let nearestShelterName: string | null = null;
    let nearestShelterDistanceM: number | null = null;
    if (shelterLayer && shelterLayer.featureCollection.features.length > 0) {
      let bestDist = Infinity;
      for (const feat of shelterLayer.featureCollection.features) {
        if (feat.geometry.type === 'Point') {
          const [lon, lat] = feat.geometry.coordinates as number[];
          const d = haversineDistanceMeters(cluster.centerLat, cluster.centerLon, lat, lon);
          if (d < bestDist) {
            bestDist = d;
            nearestShelterName = feat.properties.name;
            nearestShelterDistanceM = Math.round(d);
          }
        }
      }
    } else {
      missingInputs.push('Emergency shelters layer');
    }

    // 5. Road Access Constraints
    let accessNorm: number | null = null;
    let accessSummary = 'Routable road network not supplied — access unknown';
    const roadEvidenceIds: string[] = [];
    if (roadLayer && roadLayer.featureCollection.features.length > 0) {
      let blockedNearby = 0;
      let restrictedNearby = 0;
      let passableNearby = 0;
      for (const feat of roadLayer.featureCollection.features) {
        const coords =
          feat.geometry.type === 'LineString' ? (feat.geometry.coordinates as number[][])[0] : null;
        if (!coords) continue;
        const d = haversineDistanceMeters(cluster.centerLat, cluster.centerLon, coords[1], coords[0]);
        if (d <= 900) {
          roadEvidenceIds.push(feat.properties.id);
          if (feat.properties.roadCondition === 'blocked_observed') blockedNearby++;
          else if (feat.properties.roadCondition === 'restricted') restrictedNearby++;
          else if (feat.properties.roadCondition === 'passable') passableNearby++;
        }
      }
      if (blockedNearby > 0) {
        accessNorm = 0.95;
        accessSummary = `${blockedNearby} observed blocked corridor(s), ${passableNearby} passable route(s) nearby`;
      } else if (restrictedNearby > 0) {
        accessNorm = 0.65;
        accessSummary = `${restrictedNearby} restricted road segment(s) nearby; passable approach requires caution`;
      } else {
        accessNorm = 0.25;
        accessSummary = `${passableNearby} nearby road segment(s) appear passable based on supplied layer`;
      }
    } else {
      missingInputs.push('Road network layer');
    }

    const factors: PriorityFactor[] = [
      {
        name: 'Visible Damage Severity',
        weight: weights.damageSeverity,
        rawValueLabel:
          clusterDamage.length > 0
            ? `Max ${clusterDamage.sort((a, b) => SEVERITY_SCORE[b.severity] - SEVERITY_SCORE[a.severity])[0].severity}`
            : 'No formal assessment',
        normalizedScore: dmgNorm,
        contribution: Number((dmgNorm * weights.damageSeverity * 100).toFixed(1)),
        evidenceIds: clusterDamage.map((d) => d.id),
        missing: clusterDamage.length === 0,
      },
      {
        name: 'Exposed Population',
        weight: weights.exposedPopulation,
        rawValueLabel: popLabel,
        normalizedScore: popNorm,
        contribution: popNorm !== null ? Number((popNorm * weights.exposedPopulation * 100).toFixed(1)) : 0,
        evidenceIds: popEvidenceIds,
        missing: popNorm === null,
      },
      {
        name: 'Detected People / Stranded Cues',
        weight: weights.detectedPeople,
        rawValueLabel: `${peopleCount} person detection(s)`,
        normalizedScore: peopleNorm,
        contribution: Number((peopleNorm * weights.detectedPeople * 100).toFixed(1)),
        evidenceIds: cluster.items.filter((i) => i.objectClass === 'Person').map((i) => i.id),
        missing: false,
      },
      {
        name: 'Critical Facility Proximity',
        weight: weights.facilityProximity,
        rawValueLabel:
          nearestFacilityName && nearestFacilityDistanceM !== null
            ? `${nearestFacilityName} (${nearestFacilityDistanceM} m)`
            : 'Unavailable',
        normalizedScore: facilityNorm,
        contribution:
          facilityNorm !== null ? Number((facilityNorm * weights.facilityProximity * 100).toFixed(1)) : 0,
        evidenceIds: facilityEvidenceIds,
        missing: facilityNorm === null,
      },
      {
        name: 'Road Access Constraints',
        weight: weights.accessConstraints,
        rawValueLabel: accessSummary,
        normalizedScore: accessNorm,
        contribution:
          accessNorm !== null ? Number((accessNorm * weights.accessConstraints * 100).toFixed(1)) : 0,
        evidenceIds: roadEvidenceIds,
        missing: accessNorm === null,
      },
    ];

    const availableWeight = factors
      .filter((f) => !f.missing && f.normalizedScore !== null)
      .reduce((s, f) => s + f.weight, 0);
    const rawContributionSum = factors.reduce((s, f) => s + f.contribution, 0);
    const normalizedTotal =
      availableWeight > 0 ? Math.min(100, Math.round(rawContributionSum / availableWeight)) : 0;

    const priorityTier: PriorityZone['priorityTier'] =
      normalizedTotal >= 75
        ? 'Critical'
        : normalizedTotal >= 55
          ? 'High'
          : normalizedTotal >= 32
            ? 'Moderate'
            : 'Low';

    const uncertaintyLevel: PriorityZone['uncertaintyLevel'] =
      missingInputs.length >= 2 ? 'High' : missingInputs.length === 1 ? 'Moderate' : 'Low';

    const primaryClass = cluster.items[0]?.objectClass ?? 'Sector';
    return {
      id: `pz_${mission.id}_${idx + 1}`,
      missionId: mission.id,
      name: `Priority Sector ${idx + 1} (${primaryClass} Cluster)`,
      centerLat: Number(cluster.centerLat.toFixed(6)),
      centerLon: Number(cluster.centerLon.toFixed(6)),
      radiusMeters: 220,
      priorityScore: normalizedTotal,
      priorityTier,
      scoreDisclaimer:
        'Decision-support indicator only (weighted sum over available evidence). Not an official hazard or triage rating.',
      factors,
      missingInputs,
      uncertaintyLevel,
      accessSummary,
      nearestFacilityName,
      nearestFacilityDistanceM,
      nearestShelterName,
      nearestShelterDistanceM,
      detectionIds: detIds,
      timestamp,
      isDemo: mission.isDemo,
    };
  });

  return zones.sort((a, b) => b.priorityScore - a.priorityScore);
}
