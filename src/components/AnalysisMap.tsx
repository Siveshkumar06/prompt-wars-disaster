import L from 'leaflet';
import {
  AlertTriangle,
  Compass,
  Crosshair,
  Filter,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  RotateCcw,
  WifiOff,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isValidLatitude, isValidLongitude } from '../shared/validation';
import type { DamageSeverity, DetectionClass, MissionBundle, ReviewStatus } from '../shared/types';
import { HelpTip } from './HelpTip';
import { ImageryInspector } from './ImageryInspector';
import { AlertNotice, severityToTone, StatusLabel } from './StatusBadge';

interface AnalysisMapProps {
  bundle: MissionBundle;
  onUpdateDetection: (
    detId: string,
    payload: {
      reviewStatus?: ReviewStatus;
      severity?: DamageSeverity;
      latitude?: number;
      longitude?: number;
      notes?: string;
    }
  ) => Promise<void>;
  onAddManualDetection: (payload: {
    sourceAssetId: string;
    objectClass: DetectionClass;
    severity: DamageSeverity;
    bboxPx: { x: number; y: number; width: number; height: number };
    notes: string;
  }) => Promise<void>;
  onUpdateVideoStats: (
    assetId: string,
    stats: { durationSec: number; sampledFrames: number; samplingIntervalSec: number; processed: boolean }
  ) => Promise<void>;
  onLogExport: (format: 'annotated_frame', status: 'ready' | 'unavailable', count: number) => Promise<void>;
}

const DEFAULT_OSM_TILE_URL =
  import.meta.env.VITE_OSM_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export const AnalysisMap: React.FC<AnalysisMapProps> = ({
  bundle,
  onUpdateDetection,
  onAddManualDetection,
  onUpdateVideoStats,
  onLogExport,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);

  const [selectedDetectionId, setSelectedDetectionId] = useState<string | null>(
    bundle.detections[0]?.id ?? null
  );
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [tilesLoading, setTilesLoading] = useState(true);
  const [tileUnavailable, setTileUnavailable] = useState(false);
  const [schematicMode, setSchematicMode] = useState(false);
  const [pickOnMapMode, setPickOnMapMode] = useState(false);
  const pickModeRef = useRef(false);
  pickModeRef.current = pickOnMapMode;

  const [showDetections, setShowDetections] = useState(true);
  const [showPriorityZones, setShowPriorityZones] = useState(true);
  const [showRoads, setShowRoads] = useState(true);
  const [showFacilities, setShowFacilities] = useState(true);
  const [showShelters, setShowShelters] = useState(true);
  const [showResources, setShowResources] = useState(true);

  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [severityFilter, setSeverityFilter] = useState<string>('ALL');
  const [originFilter, setOriginFilter] = useState<'ALL' | 'MODEL' | 'MANUAL' | 'DEMO'>('ALL');

  const [manualLat, setManualLat] = useState('');
  const [manualLon, setManualLon] = useState('');
  const [editSeverity, setEditSeverity] = useState<DamageSeverity>('Unknown');
  const [coordError, setCoordError] = useState<string | null>(null);
  const [coordSavedNotice, setCoordSavedNotice] = useState<string | null>(null);

  const geoMap = useMemo(
    () => new Map(bundle.georeferences.map((g) => [g.detectionId, g])),
    [bundle.georeferences]
  );
  const dmgMap = useMemo(
    () => new Map(bundle.damageAssessments.map((d) => [d.detectionId, d])),
    [bundle.damageAssessments]
  );
  const assetMap = useMemo(
    () => new Map(bundle.assets.map((a) => [a.id, a])),
    [bundle.assets]
  );

  const filteredDetections = useMemo(() => {
    return bundle.detections.filter((d) => {
      if (classFilter !== 'ALL' && d.objectClass !== classFilter) return false;
      if (severityFilter !== 'ALL') {
        const dmg = dmgMap.get(d.id);
        if ((dmg?.severity ?? 'Unknown') !== severityFilter) return false;
      }
      if (originFilter === 'MANUAL' && d.modelVersion !== 'manual-analyst-annotation') return false;
      if (originFilter === 'DEMO' && !d.isDemo) return false;
      if (originFilter === 'MODEL' && (d.isDemo || d.modelVersion === 'manual-analyst-annotation')) return false;
      return true;
    });
  }, [bundle.detections, classFilter, severityFilter, originFilter, dmgMap]);

  const selectedDet = bundle.detections.find((d) => d.id === selectedDetectionId) ?? null;
  const selectedGeo = selectedDet ? geoMap.get(selectedDet.id) : undefined;
  const selectedDmg = selectedDet ? dmgMap.get(selectedDet.id) : undefined;
  const selectedAsset = selectedDet ? assetMap.get(selectedDet.sourceAssetId) : undefined;

  useEffect(() => {
    setCoordError(null);
    setCoordSavedNotice(null);
    if (selectedGeo && isValidLatitude(selectedGeo.latitude) && isValidLongitude(selectedGeo.longitude)) {
      setManualLat(String(selectedGeo.latitude));
      setManualLon(String(selectedGeo.longitude));
    } else {
      setManualLat(String(bundle.mission.centerLat));
      setManualLon(String(bundle.mission.centerLon));
    }
    if (selectedDmg) setEditSeverity(selectedDmg.severity);
  }, [
    selectedDet?.id,
    selectedGeo?.latitude,
    selectedGeo?.longitude,
    selectedDmg?.severity,
    bundle.mission.centerLat,
    bundle.mission.centerLon,
  ]);

  const allValidPoints = useMemo(() => {
    const pts: Array<[number, number]> = [];
    if (isValidLatitude(bundle.mission.centerLat) && isValidLongitude(bundle.mission.centerLon)) {
      pts.push([bundle.mission.centerLat, bundle.mission.centerLon]);
    }
    for (const g of bundle.georeferences) {
      if (isValidLatitude(g.latitude) && isValidLongitude(g.longitude)) {
        pts.push([g.latitude, g.longitude]);
      }
    }
    for (const layer of bundle.layers) {
      for (const feat of layer.featureCollection.features) {
        if (feat.geometry.type === 'Point') {
          const [lon, lat] = feat.geometry.coordinates as number[];
          if (isValidLatitude(lat) && isValidLongitude(lon)) pts.push([lat, lon]);
        } else if (feat.geometry.type === 'LineString') {
          for (const pair of feat.geometry.coordinates as number[][]) {
            const [lon, lat] = pair;
            if (isValidLatitude(lat) && isValidLongitude(lon)) pts.push([lat, lon]);
          }
        }
      }
    }
    for (const r of bundle.resources) {
      if (isValidLatitude(r.baseLat) && isValidLongitude(r.baseLon)) {
        pts.push([r.baseLat, r.baseLon]);
      }
    }
    return pts;
  }, [bundle]);

  const fitMapToData = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (allValidPoints.length >= 2) {
      const bounds = L.latLngBounds(allValidPoints);
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
        return;
      }
    }
    if (isValidLatitude(bundle.mission.centerLat) && isValidLongitude(bundle.mission.centerLon)) {
      map.setView([bundle.mission.centerLat, bundle.mission.centerLon], 15);
    }
  }, [allValidPoints, bundle.mission.centerLat, bundle.mission.centerLon]);

  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const initialLat = isValidLatitude(bundle.mission.centerLat) ? bundle.mission.centerLat : 26.758;
    const initialLon = isValidLongitude(bundle.mission.centerLon) ? bundle.mission.centerLon : 94.212;

    const map = L.map(mapContainerRef.current, {
      center: [initialLat, initialLon],
      zoom: 15,
      zoomControl: true,
    });

    const tileLayer = L.tileLayer(DEFAULT_OSM_TILE_URL, {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    });

    let loadedTiles = 0;
    let errorTiles = 0;

    tileLayer.on('loading', () => setTilesLoading(true));
    tileLayer.on('tileload', () => {
      loadedTiles++;
      setTileUnavailable(false);
    });
    tileLayer.on('load', () => setTilesLoading(false));
    tileLayer.on('tileerror', () => {
      errorTiles++;
      if (loadedTiles === 0 && errorTiles >= 2) {
        setTileUnavailable(true);
        setTilesLoading(false);
      }
    });

    tileLayer.addTo(map);
    L.control.scale({ imperial: false, metric: true }).addTo(map);

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      setCursorCoords({ lat: e.latlng.lat, lon: e.latlng.lng });
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (pickModeRef.current) {
        setManualLat(e.latlng.lat.toFixed(6));
        setManualLon(e.latlng.lng.toFixed(6));
        setPickOnMapMode(false);
        setCoordError(null);
      }
    });

    const overlayGroup = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    overlayGroupRef.current = overlayGroup;

    const timer = window.setTimeout(() => setTilesLoading(false), 3500);

    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(mapContainerRef.current);

    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      overlayGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    fitMapToData();
  }, [bundle.mission.id, fitMapToData]);

  useEffect(() => {
    const group = overlayGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (showRoads) {
      for (const layer of bundle.layers.filter((l) => l.layerType === 'roads')) {
        for (const feat of layer.featureCollection.features) {
          if (feat.geometry.type === 'LineString') {
            const coords = (feat.geometry.coordinates as number[][])
              .filter(([lon, lat]) => isValidLatitude(lat) && isValidLongitude(lon))
              .map(([lon, lat]) => [lat, lon] as [number, number]);
            if (coords.length < 2) continue;
            const cond = feat.properties.roadCondition;
            const color =
              cond === 'blocked_observed' ? '#DC2626' : cond === 'restricted' ? '#D97706' : '#15803D';
            L.polyline(coords, {
              color,
              weight: 4,
              dashArray: cond === 'blocked_observed' ? '8 6' : undefined,
            })
              .bindPopup(`<strong>${feat.properties.name}</strong><br/>Status: ${cond ?? 'unknown'}`)
              .addTo(group);
          }
        }
      }
    }

    if (showFacilities) {
      for (const layer of bundle.layers.filter((l) => l.layerType === 'facilities')) {
        for (const feat of layer.featureCollection.features) {
          if (feat.geometry.type === 'Point') {
            const [lon, lat] = feat.geometry.coordinates as number[];
            if (!isValidLatitude(lat) || !isValidLongitude(lon)) continue;
            L.circleMarker([lat, lon], {
              radius: 7,
              color: '#064E3B',
              fillColor: '#FFFFFF',
              fillOpacity: 1,
              weight: 2.5,
            })
              .bindPopup(`<strong>Facility:</strong> ${feat.properties.name}`)
              .addTo(group);
          }
        }
      }
    }

    if (showShelters) {
      for (const layer of bundle.layers.filter((l) => l.layerType === 'shelters')) {
        for (const feat of layer.featureCollection.features) {
          if (feat.geometry.type === 'Point') {
            const [lon, lat] = feat.geometry.coordinates as number[];
            if (!isValidLatitude(lat) || !isValidLongitude(lon)) continue;
            L.circleMarker([lat, lon], {
              radius: 7,
              color: '#FFFFFF',
              fillColor: '#10B981',
              fillOpacity: 1,
              weight: 2,
            })
              .bindPopup(`<strong>Shelter:</strong> ${feat.properties.name}`)
              .addTo(group);
          }
        }
      }
    }

    if (showResources) {
      for (const r of bundle.resources) {
        if (isValidLatitude(r.baseLat) && isValidLongitude(r.baseLon)) {
          L.circleMarker([r.baseLat, r.baseLon], {
            radius: 6,
            color: '#064E3B',
            fillColor: '#F59E0B',
            fillOpacity: 0.95,
            weight: 1.5,
          })
            .bindPopup(`<strong>Resource:</strong> ${r.name}<br/>${r.availability}`)
            .addTo(group);
        }
      }
    }

    if (showPriorityZones) {
      for (const pz of bundle.priorityZones) {
        if (isValidLatitude(pz.centerLat) && isValidLongitude(pz.centerLon)) {
          const color =
            pz.priorityTier === 'Critical'
              ? '#DC2626'
              : pz.priorityTier === 'High'
                ? '#D97706'
                : '#15803D';
          L.circle([pz.centerLat, pz.centerLon], {
            radius: pz.radiusMeters,
            color,
            fillColor: color,
            fillOpacity: 0.14,
            weight: 2,
          })
            .bindPopup(`<strong>${pz.name}</strong><br/>Score: ${pz.priorityScore}/100`)
            .addTo(group);
        }
      }
    }

    if (showDetections) {
      for (const det of filteredDetections) {
        const geo = geoMap.get(det.id);
        if (!geo || !isValidLatitude(geo.latitude) || !isValidLongitude(geo.longitude)) continue;
        const dmg = dmgMap.get(det.id);
        const isSelected = det.id === selectedDetectionId;
        const color =
          dmg?.severity === 'Severe'
            ? '#DC2626'
            : dmg?.severity === 'Moderate'
              ? '#D97706'
              : '#15803D';

        const marker = L.circleMarker([geo.latitude, geo.longitude], {
          radius: isSelected ? 10 : 7,
          color: isSelected ? '#064E3B' : '#FFFFFF',
          fillColor: color,
          fillOpacity: 0.95,
          weight: isSelected ? 3 : 2,
        });
        marker.on('click', () => setSelectedDetectionId(det.id));
        marker.bindTooltip(`${det.objectClass} · ${dmg?.severity ?? 'Unknown'}`, { direction: 'top' });
        marker.addTo(group);
      }
    }
  }, [
    bundle,
    filteredDetections,
    selectedDetectionId,
    showDetections,
    showPriorityZones,
    showRoads,
    showFacilities,
    showShelters,
    showResources,
    geoMap,
    dmgMap,
  ]);

  const handleSelectRow = (detId: string) => {
    setSelectedDetectionId(detId);
    const geo = geoMap.get(detId);
    if (geo && isValidLatitude(geo.latitude) && isValidLongitude(geo.longitude) && mapInstanceRef.current) {
      mapInstanceRef.current.panTo([geo.latitude, geo.longitude]);
    }
  };

  const schematicBounds = useMemo(() => {
    if (allValidPoints.length === 0) {
      return {
        minLat: bundle.mission.centerLat - 0.01,
        maxLat: bundle.mission.centerLat + 0.01,
        minLon: bundle.mission.centerLon - 0.01,
        maxLon: bundle.mission.centerLon + 0.01,
      };
    }
    const lats = allValidPoints.map((p) => p[0]);
    const lons = allValidPoints.map((p) => p[1]);
    const padLat = Math.max(0.0025, (Math.max(...lats) - Math.min(...lats)) * 0.2);
    const padLon = Math.max(0.0025, (Math.max(...lons) - Math.min(...lons)) * 0.2);
    return {
      minLat: Math.min(...lats) - padLat,
      maxLat: Math.max(...lats) + padLat,
      minLon: Math.min(...lons) - padLon,
      maxLon: Math.max(...lons) + padLon,
    };
  }, [allValidPoints, bundle.mission.centerLat, bundle.mission.centerLon]);

  const projectSchematic = (lat: number, lon: number): [number, number] => {
    const x =
      ((lon - schematicBounds.minLon) / Math.max(1e-6, schematicBounds.maxLon - schematicBounds.minLon)) * 760 + 20;
    const y =
      ((schematicBounds.maxLat - lat) / Math.max(1e-6, schematicBounds.maxLat - schematicBounds.minLat)) * 440 + 20;
    return [x, y];
  };

  const showOfflineSchematic = tileUnavailable || schematicMode;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#064E3B]">4. Map &amp; Results</h2>
          <p className="text-sm text-[#3F5A4E]">View locations, review damage, and inspect uploaded imagery.</p>
        </div>
        <button
          type="button"
          onClick={() => setSchematicMode((s) => !s)}
          className="self-start sm:self-auto h-10 px-4 text-xs font-medium rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#DCFCE7] text-[#064E3B] inline-flex items-center gap-2 whitespace-nowrap"
        >
          <WifiOff className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
          <span>{showOfflineSchematic ? 'Street Map View' : 'Offline Coordinate View'}</span>
        </button>
      </div>

      {tileUnavailable && (
        <AlertNotice tone="warning" title="Map Tiles Unavailable">
          Showing offline coordinate plot built from your mission points.
        </AlertNotice>
      )}

      {pickOnMapMode && (
        <AlertNotice tone="info" title="Click on the Map">
          Click anywhere on the map to set manual coordinates.
        </AlertNotice>
      )}

      {/* Map + Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-[#A7F3D0] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[#064E3B] font-semibold mr-1">
                <Layers className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
                <span>Layers:</span>
              </span>
              {(
                [
                  ['Detections', showDetections, setShowDetections],
                  ['Zones', showPriorityZones, setShowPriorityZones],
                  ['Roads', showRoads, setShowRoads],
                  ['Facilities', showFacilities, setShowFacilities],
                  ['Shelters', showShelters, setShowShelters],
                  ['Resources', showResources, setShowResources],
                ] as const
              ).map(([label, checked, setter]) => (
                <label
                  key={label}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#A7F3D0] bg-white cursor-pointer hover:bg-[#F0FDF4]"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => setter(e.target.checked)}
                    className="accent-[#15803D]"
                  />
                  <span className="text-[#064E3B] font-medium">{label}</span>
                </label>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={fitMapToData}
                className="h-8 px-3 rounded-md border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] text-[#064E3B] font-medium inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Maximize2 className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                <span>Fit All</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  mapInstanceRef.current?.setView([bundle.mission.centerLat, bundle.mission.centerLon], 15)
                }
                className="h-8 px-3 rounded-md border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] text-[#064E3B] font-medium inline-flex items-center gap-1 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                <span>Center</span>
              </button>
            </div>
          </div>

          <div className="px-4 py-2 border-b border-[#A7F3D0] bg-white flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 text-[#3F5A4E] font-medium">
              <Filter className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Filter:</span>
            </span>
            <select
              aria-label="Filter by object"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="h-8 px-2 bg-[#F0FDF4] border border-[#A7F3D0] rounded-md text-[#064E3B]"
            >
              <option value="ALL">All Objects</option>
              <option value="Person">Person</option>
              <option value="Vehicle">Vehicle</option>
              <option value="Building">Building</option>
              <option value="Bridge">Bridge</option>
              <option value="Affected Area">Affected Area</option>
            </select>
            <select
              aria-label="Filter by damage"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="h-8 px-2 bg-[#F0FDF4] border border-[#A7F3D0] rounded-md text-[#064E3B]"
            >
              <option value="ALL">All Damage</option>
              <option value="Severe">Severe</option>
              <option value="Moderate">Moderate</option>
              <option value="Minor">Minor</option>
              <option value="No visible damage">No visible damage</option>
              <option value="Unknown">Unknown</option>
            </select>
            <select
              aria-label="Filter by source"
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value as 'ALL' | 'MODEL' | 'MANUAL' | 'DEMO')}
              className="h-8 px-2 bg-[#F0FDF4] border border-[#A7F3D0] rounded-md text-[#064E3B]"
            >
              <option value="ALL">All Sources</option>
              <option value="MODEL">AI Model</option>
              <option value="MANUAL">Manual Notes</option>
              <option value="DEMO">Demo Data</option>
            </select>
            <span className="sm:ml-auto font-mono text-xs text-[#3F5A4E]">
              {cursorCoords
                ? `${cursorCoords.lat.toFixed(4)}°, ${cursorCoords.lon.toFixed(4)}°`
                : `${bundle.mission.centerLat.toFixed(4)}°, ${bundle.mission.centerLon.toFixed(4)}°`}
            </span>
          </div>

          <div className={`relative w-full h-[380px] sm:h-[460px] ${pickOnMapMode ? 'cursor-crosshair' : ''}`}>
            {tilesLoading && !showOfflineSchematic && (
              <div
                aria-live="polite"
                className="absolute top-3 left-1/2 -translate-x-1/2 z-[450] px-3 py-1.5 rounded-md bg-white border border-[#A7F3D0] shadow-sm text-xs text-[#064E3B] inline-flex items-center gap-2"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15803D]" aria-hidden="true" />
                <span>Loading map...</span>
              </div>
            )}

            <div
              ref={mapContainerRef}
              aria-label="Interactive OpenStreetMap"
              className={`w-full h-full z-0 ${showOfflineSchematic ? 'invisible pointer-events-none' : ''}`}
            />

            {showOfflineSchematic && (
              <div
                role="region"
                aria-label="Offline coordinate view"
                className="absolute inset-0 z-10 bg-white flex flex-col justify-between p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#3F5A4E]">
                  <span className="font-semibold text-[#064E3B] inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
                    <span>Offline Coordinate View</span>
                  </span>
                  <span className="font-mono">
                    {schematicBounds.minLat.toFixed(4)}°..{schematicBounds.maxLat.toFixed(4)}° ·{' '}
                    {schematicBounds.minLon.toFixed(4)}°..{schematicBounds.maxLon.toFixed(4)}°
                  </span>
                </div>

                <svg
                  viewBox="0 0 800 480"
                  className="w-full h-full max-h-[380px] border border-[#A7F3D0] rounded-md bg-[#F0FDF4] my-2"
                  role="img"
                  aria-label="Coordinate plot"
                >
                  {[1, 2, 3, 4].map((n) => (
                    <g key={n}>
                      <line x1={n * 160} y1={0} x2={n * 160} y2={480} stroke="#DCFCE7" strokeWidth={1} />
                      <line x1={0} y1={n * 96} x2={800} y2={n * 96} stroke="#DCFCE7" strokeWidth={1} />
                    </g>
                  ))}

                  {showPriorityZones &&
                    bundle.priorityZones.map((pz) => {
                      if (!isValidLatitude(pz.centerLat) || !isValidLongitude(pz.centerLon)) return null;
                      const [cx, cy] = projectSchematic(pz.centerLat, pz.centerLon);
                      const stroke =
                        pz.priorityTier === 'Critical'
                          ? '#DC2626'
                          : pz.priorityTier === 'High'
                            ? '#D97706'
                            : '#15803D';
                      return (
                        <circle
                          key={pz.id}
                          cx={cx}
                          cy={cy}
                          r={26}
                          fill={stroke}
                          fillOpacity={0.14}
                          stroke={stroke}
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                        />
                      );
                    })}

                  {showRoads &&
                    bundle.layers
                      .filter((l) => l.layerType === 'roads')
                      .flatMap((l) => l.featureCollection.features)
                      .map((feat) => {
                        if (feat.geometry.type !== 'LineString') return null;
                        const pts = (feat.geometry.coordinates as number[][])
                          .filter(([lon, lat]) => isValidLatitude(lat) && isValidLongitude(lon))
                          .map(([lon, lat]) => projectSchematic(lat, lon).join(','))
                          .join(' ');
                        if (!pts) return null;
                        const cond = feat.properties.roadCondition;
                        const stroke =
                          cond === 'blocked_observed' ? '#DC2626' : cond === 'restricted' ? '#D97706' : '#15803D';
                        return (
                          <polyline
                            key={feat.properties.id}
                            points={pts}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={3}
                            strokeDasharray={cond === 'blocked_observed' ? '8 5' : undefined}
                          />
                        );
                      })}

                  {showFacilities &&
                    bundle.layers
                      .filter((l) => l.layerType === 'facilities')
                      .flatMap((l) => l.featureCollection.features)
                      .map((feat) => {
                        if (feat.geometry.type !== 'Point') return null;
                        const [lon, lat] = feat.geometry.coordinates as number[];
                        if (!isValidLatitude(lat) || !isValidLongitude(lon)) return null;
                        const [cx, cy] = projectSchematic(lat, lon);
                        return (
                          <g key={feat.properties.id}>
                            <rect x={cx - 6} y={cy - 6} width={12} height={12} rx={2} fill="#FFFFFF" stroke="#064E3B" strokeWidth={2.5} />
                            <text x={cx + 10} y={cy + 4} fontSize={11} fill="#064E3B">
                              {feat.properties.name}
                            </text>
                          </g>
                        );
                      })}

                  {showShelters &&
                    bundle.layers
                      .filter((l) => l.layerType === 'shelters')
                      .flatMap((l) => l.featureCollection.features)
                      .map((feat) => {
                        if (feat.geometry.type !== 'Point') return null;
                        const [lon, lat] = feat.geometry.coordinates as number[];
                        if (!isValidLatitude(lat) || !isValidLongitude(lon)) return null;
                        const [cx, cy] = projectSchematic(lat, lon);
                        return (
                          <g key={feat.properties.id}>
                            <circle cx={cx} cy={cy} r={6} fill="#10B981" stroke="#FFFFFF" strokeWidth={2} />
                            <text x={cx + 10} y={cy + 4} fontSize={11} fill="#064E3B">
                              {feat.properties.name}
                            </text>
                          </g>
                        );
                      })}

                  {showResources &&
                    bundle.resources.map((r) => {
                      if (!isValidLatitude(r.baseLat) || !isValidLongitude(r.baseLon)) return null;
                      const [cx, cy] = projectSchematic(r.baseLat, r.baseLon);
                      return (
                        <g key={r.id}>
                          <polygon
                            points={`${cx},${cy - 7} ${cx + 7},${cy + 5} ${cx - 7},${cy + 5}`}
                            fill="#F59E0B"
                            stroke="#064E3B"
                            strokeWidth={1.5}
                          />
                          <text x={cx + 10} y={cy + 4} fontSize={10} fill="#3F5A4E">
                            {r.name}
                          </text>
                        </g>
                      );
                    })}

                  {showDetections &&
                    filteredDetections.map((det) => {
                      const geo = geoMap.get(det.id);
                      if (!geo || !isValidLatitude(geo.latitude) || !isValidLongitude(geo.longitude)) return null;
                      const [cx, cy] = projectSchematic(geo.latitude, geo.longitude);
                      const dmg = dmgMap.get(det.id);
                      const fill =
                        dmg?.severity === 'Severe'
                          ? '#DC2626'
                          : dmg?.severity === 'Moderate'
                            ? '#D97706'
                            : '#15803D';
                      const isSelected = det.id === selectedDetectionId;
                      return (
                        <g
                          key={det.id}
                          onClick={() => setSelectedDetectionId(det.id)}
                          className="cursor-pointer"
                        >
                          <circle
                            cx={cx}
                            cy={cy}
                            r={isSelected ? 9 : 6}
                            fill={fill}
                            stroke={isSelected ? '#064E3B' : '#FFFFFF'}
                            strokeWidth={2}
                          />
                          <text x={cx + 10} y={cy + 4} fontSize={11} fontWeight={600} fill="#064E3B">
                            {det.objectClass}
                          </text>
                        </g>
                      );
                    })}
                </svg>
              </div>
            )}
          </div>

          <div className="p-3 border-t border-[#A7F3D0] bg-white flex flex-wrap items-center justify-between gap-2 text-xs text-[#3F5A4E]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" aria-hidden="true" />
                Severe / Blocked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" aria-hidden="true" />
                Moderate
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#15803D]" aria-hidden="true" />
                Detection / Passable
              </span>
            </div>
            <span>OpenStreetMap street basemap</span>
          </div>
        </div>

        {/* Selected Detection Card (Green) */}
        <aside
          aria-labelledby="inspector-heading"
          className="xl:col-span-4 border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 id="inspector-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
              <span>Selected Object</span>
            </h3>
            {selectedDet && (
              <StatusLabel tone={severityToTone(selectedDet.reviewStatus)} label={selectedDet.reviewStatus} />
            )}
          </div>

          {!selectedDet ? (
            <div className="border border-dashed border-[#86EFAC] bg-white rounded-lg p-6 text-center text-xs text-[#3F5A4E]">
              Click a map marker or table row below.
            </div>
          ) : (
            <div className="space-y-4 text-sm">
              <div className="bg-white border border-[#A7F3D0] rounded-lg p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-semibold text-[#064E3B]">{selectedDet.objectClass}</span>
                  <span className="text-[11px] font-mono text-[#3F5A4E]">
                    {selectedDet.confidence !== null ? `${Math.round(selectedDet.confidence * 100)}%` : 'Manual'}
                  </span>
                </div>
                <p className="text-xs text-[#3F5A4E]">
                  File: <strong className="text-[#064E3B]">{selectedAsset?.fileName ?? selectedDet.sourceAssetId}</strong>
                </p>
                <div className="pt-1">
                  <StatusLabel
                    tone={severityToTone(selectedDmg?.severity ?? 'Unknown')}
                    label={selectedDmg?.severity ?? 'Unknown'}
                  />
                </div>
              </div>

              <div className="bg-white border border-[#A7F3D0] rounded-lg p-3.5 space-y-1">
                <p className="text-xs font-semibold text-[#064E3B] flex items-center">
                  <span>Location</span>
                  <HelpTip
                    term="Georeferencing"
                    explanation="Estimates map latitude/longitude from image boxes and drone GPS."
                  />
                </p>
                <p className="font-mono text-xs text-[#0F291E]">
                  {selectedGeo && isValidLatitude(selectedGeo.latitude) && isValidLongitude(selectedGeo.longitude)
                    ? `${selectedGeo.latitude.toFixed(5)}°, ${selectedGeo.longitude.toFixed(5)}°`
                    : 'Not available — set manually below'}
                </p>
                {selectedGeo?.uncertaintyMeters !== null && selectedGeo?.uncertaintyMeters !== undefined && (
                  <p className="text-[11px] text-[#3F5A4E]">Accuracy margin: ±{selectedGeo.uncertaintyMeters} m</p>
                )}
              </div>

              {/* Quick Edit Controls */}
              <div className="bg-white border border-[#A7F3D0] rounded-lg p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#064E3B]">Verify or Move Pin</p>
                  {!showOfflineSchematic && (
                    <button
                      type="button"
                      onClick={() => setPickOnMapMode((p) => !p)}
                      className={`h-7 px-2.5 text-[11px] font-medium rounded border inline-flex items-center gap-1 ${
                        pickOnMapMode
                          ? 'border-[#15803D] bg-[#15803D] text-white'
                          : 'border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#DCFCE7] text-[#064E3B]'
                      }`}
                    >
                      <Crosshair className="w-3 h-3" aria-hidden="true" />
                      <span>{pickOnMapMode ? 'Cancel' : 'Pick on Map'}</span>
                    </button>
                  )}
                </div>

                {coordError && (
                  <AlertNotice tone="danger" title="Invalid Coordinates">
                    {coordError}
                  </AlertNotice>
                )}
                {coordSavedNotice && (
                  <AlertNotice tone="info" title="Saved">
                    {coordSavedNotice}
                  </AlertNotice>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="det-sev-override" className="block text-[11px] text-[#3F5A4E] mb-1">
                      Damage
                    </label>
                    <select
                      id="det-sev-override"
                      value={editSeverity}
                      onChange={(e) => setEditSeverity(e.target.value as DamageSeverity)}
                      className="w-full h-9 px-2 text-xs bg-[#F0FDF4] border border-[#A7F3D0] rounded-md text-[#0F291E]"
                    >
                      <option value="No visible damage">No visible damage</option>
                      <option value="Minor">Minor</option>
                      <option value="Moderate">Moderate</option>
                      <option value="Severe">Severe</option>
                      <option value="Unknown">Unknown</option>
                    </select>
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={async () => {
                        await onUpdateDetection(selectedDet.id, {
                          reviewStatus: 'verified',
                          severity: editSeverity,
                        });
                        setCoordSavedNotice('Damage verified.');
                      }}
                      className="w-full h-9 px-3 text-xs font-semibold rounded-md bg-[#15803D] hover:bg-[#166534] text-white"
                    >
                      Verify
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="manual-lat-input" className="block text-[11px] text-[#3F5A4E] mb-1">
                      Lat (°)
                    </label>
                    <input
                      id="manual-lat-input"
                      type="number"
                      step="any"
                      value={manualLat}
                      onChange={(e) => setManualLat(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs font-mono bg-[#F0FDF4] border border-[#A7F3D0] rounded-md text-[#0F291E]"
                    />
                  </div>
                  <div>
                    <label htmlFor="manual-lon-input" className="block text-[11px] text-[#3F5A4E] mb-1">
                      Lon (°)
                    </label>
                    <input
                      id="manual-lon-input"
                      type="number"
                      step="any"
                      value={manualLon}
                      onChange={(e) => setManualLon(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs font-mono bg-[#F0FDF4] border border-[#A7F3D0] rounded-md text-[#0F291E]"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const lat = Number(manualLat);
                    const lon = Number(manualLon);
                    if (!isValidLatitude(lat) || !isValidLongitude(lon)) {
                      setCoordError('Latitude must be -90..90 and Longitude -180..180.');
                      return;
                    }
                    setCoordError(null);
                    await onUpdateDetection(selectedDet.id, {
                      latitude: lat,
                      longitude: lon,
                      reviewStatus: 'corrected',
                    });
                    setCoordSavedNotice('Pin updated.');
                  }}
                  className="w-full h-9 px-3 text-xs font-semibold rounded-md border border-[#15803D] bg-[#ECFDF5] text-[#064E3B] hover:bg-[#DCFCE7]"
                >
                  Save Location
                </button>
              </div>

              <details className="text-xs">
                <summary className="cursor-pointer font-medium text-[#3F5A4E] hover:text-[#064E3B] flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Technical Details</span>
                </summary>
                <div className="mt-2 space-y-1 text-[#3F5A4E] bg-white border border-[#A7F3D0] p-3 rounded-md">
                  <p>ID: <span className="font-mono text-[#064E3B]">{selectedDet.id}</span></p>
                  <p>Method: <span className="font-mono text-[#064E3B]">{selectedGeo?.method ?? 'unavailable'}</span></p>
                  <p>{selectedGeo?.explanation}</p>
                </div>
              </details>
            </div>
          )}
        </aside>
      </div>

      {/* Results Table Card (Green) */}
      <section aria-labelledby="sync-table-heading" className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5">
        <h3 id="sync-table-heading" className="text-base font-semibold text-[#064E3B] mb-3">
          Detections ({filteredDetections.length})
        </h3>

        {filteredDetections.length === 0 ? (
          <p className="text-sm text-[#3F5A4E] py-6 text-center border border-dashed border-[#86EFAC] bg-white rounded-lg">
            No matching detections.
          </p>
        ) : (
          <div className="overflow-x-auto bg-white rounded-lg border border-[#A7F3D0]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#A7F3D0] text-[#064E3B] bg-[#F0FDF4]">
                  <th className="py-2.5 px-3 font-semibold">Object</th>
                  <th className="py-2.5 px-3 font-semibold">Damage</th>
                  <th className="py-2.5 px-3 font-semibold">Review</th>
                  <th className="py-2.5 px-3 font-semibold">Location</th>
                  <th className="py-2.5 px-3 font-semibold">Source File</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCFCE7]">
                {filteredDetections.map((det) => {
                  const geo = geoMap.get(det.id);
                  const dmg = dmgMap.get(det.id);
                  const isSelected = det.id === selectedDetectionId;
                  return (
                    <tr key={det.id} className={isSelected ? 'bg-[#ECFDF5]' : 'hover:bg-[#F0FDF4]'}>
                      <td className="py-2.5 px-3 font-medium text-[#064E3B]">
                        {det.objectClass}
                        <span className="block text-[11px] font-mono text-[#3F5A4E]">
                          {det.confidence !== null ? `${Math.round(det.confidence * 100)}%` : 'Manual'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusLabel
                          tone={severityToTone(dmg?.severity ?? 'Unknown')}
                          label={dmg?.severity ?? 'Unknown'}
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusLabel tone={severityToTone(det.reviewStatus)} label={det.reviewStatus} />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[#0F291E]">
                        {geo && isValidLatitude(geo.latitude) && isValidLongitude(geo.longitude)
                          ? `${geo.latitude.toFixed(4)}°, ${geo.longitude.toFixed(4)}°`
                          : 'Unavailable'}
                      </td>
                      <td className="py-2.5 px-3 text-[#3F5A4E]">
                        {assetMap.get(det.sourceAssetId)?.fileName ?? det.sourceAssetId}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleSelectRow(det.id)}
                          className={`h-8 px-3 rounded-md border font-medium ${
                            isSelected
                              ? 'border-[#15803D] bg-[#15803D] text-white'
                              : 'border-[#A7F3D0] bg-white text-[#064E3B] hover:bg-[#ECFDF5]'
                          }`}
                        >
                          {isSelected ? 'Selected' : 'Select'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ImageryInspector
        bundle={bundle}
        selectedDetectionId={selectedDetectionId}
        onSelectDetection={handleSelectRow}
        onAddManualDetection={onAddManualDetection}
        onUpdateVideoStats={onUpdateVideoStats}
        onLogExport={onLogExport}
      />
    </div>
  );
};
