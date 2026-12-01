import { Edit3, PlusCircle, RotateCcw, Sliders, Trash2, X } from 'lucide-react';
import React, { useState } from 'react';
import type { DisasterType, MissionBundle, MissionStatus, UserRole } from '../shared/types';
import { HelpTip } from './HelpTip';
import { AlertNotice, severityToTone, StatusLabel } from './StatusBadge';

interface ManageMissionViewProps {
  activeBundle: MissionBundle;
  allMissions: MissionBundle[];
  role: UserRole;
  onCreateMission: (payload: {
    name: string;
    disasterType: DisasterType;
    affectedRegion: string;
    eventTime: string;
    crs: string;
    centerLat: number;
    centerLon: number;
    description: string;
  }) => Promise<void>;
  onUpdateMission: (
    missionId: string,
    payload: {
      name: string;
      disasterType: DisasterType;
      affectedRegion: string;
      eventTime: string;
      crs: string;
      centerLat: number;
      centerLon: number;
      description: string;
      status: MissionStatus;
    }
  ) => Promise<void>;
  onSelectMission: (id: string) => void;
  onDeleteMission: (id: string) => Promise<void>;
  onResetDemo: () => Promise<void>;
  onUpdateWeights: (weights: MissionBundle['mission']['priorityWeights']) => Promise<void>;
}

const DISASTER_TYPES: DisasterType[] = [
  'Flood',
  'Earthquake',
  'Cyclone',
  'Landslide',
  'Wildfire',
  'Industrial Incident',
];

const MISSION_STATUSES: MissionStatus[] = [
  'Draft',
  'Ready for Analysis',
  'Processing',
  'Completed',
  'Completed with Warnings',
  'Failed',
];

export const ManageMissionView: React.FC<ManageMissionViewProps> = ({
  activeBundle,
  allMissions,
  role,
  onCreateMission,
  onUpdateMission,
  onSelectMission,
  onDeleteMission,
  onResetDemo,
  onUpdateWeights,
}) => {
  const [name, setName] = useState('');
  const [disasterType, setDisasterType] = useState<DisasterType>('Flood');
  const [affectedRegion, setAffectedRegion] = useState('');
  const [eventTime, setEventTime] = useState('2026-07-14T08:00:00Z');
  const [crs, setCrs] = useState('EPSG:4326');
  const [centerLat, setCenterLat] = useState('26.758');
  const [centerLon, setCenterLon] = useState('94.212');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDisasterType, setEditDisasterType] = useState<DisasterType>('Flood');
  const [editRegion, setEditRegion] = useState('');
  const [editEventTime, setEditEventTime] = useState('');
  const [editCrs, setEditCrs] = useState('EPSG:4326');
  const [editLat, setEditLat] = useState('');
  const [editLon, setEditLon] = useState('');
  const [editStatus, setEditStatus] = useState<MissionStatus>('Draft');
  const [editDesc, setEditDesc] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [weights, setWeights] = useState(activeBundle.mission.priorityWeights);
  const [weightsSaved, setWeightsSaved] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  React.useEffect(() => {
    setWeights(activeBundle.mission.priorityWeights);
    setWeightsSaved(false);
  }, [activeBundle.mission.id, activeBundle.mission.priorityWeights]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const lat = Number(centerLat);
    const lon = Number(centerLon);
    if (name.trim().length < 3) {
      setFormError('Mission name must be at least 3 characters.');
      return;
    }
    if (!affectedRegion.trim()) {
      setFormError('Affected region is required.');
      return;
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      setFormError('Enter valid latitude (-90..90) and longitude (-180..180).');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateMission({
        name: name.trim(),
        disasterType,
        affectedRegion: affectedRegion.trim(),
        eventTime: eventTime.trim(),
        crs: crs.trim(),
        centerLat: lat,
        centerLon: lon,
        description: description.trim(),
      });
      setName('');
      setAffectedRegion('');
      setDescription('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create mission.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditMission = (b: MissionBundle) => {
    setEditError(null);
    setEditingId(b.mission.id);
    setEditName(b.mission.name);
    setEditDisasterType(b.mission.disasterType);
    setEditRegion(b.mission.affectedRegion);
    setEditEventTime(b.mission.eventTime);
    setEditCrs(b.mission.crs);
    setEditLat(String(b.mission.centerLat));
    setEditLon(String(b.mission.centerLon));
    setEditStatus(b.mission.status);
    setEditDesc(b.mission.description);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    setEditError(null);
    try {
      await onUpdateMission(editingId, {
        name: editName.trim(),
        disasterType: editDisasterType,
        affectedRegion: editRegion.trim(),
        eventTime: editEventTime.trim(),
        crs: editCrs.trim(),
        centerLat: Number(editLat),
        centerLon: Number(editLon),
        description: editDesc.trim(),
        status: editStatus,
      });
      setEditingId(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update mission.');
    }
  };

  const inputClass =
    'w-full h-10 px-3 text-sm bg-white border border-[#A7F3D0] rounded-md text-[#0F291E] placeholder:text-[#64748B]';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[#064E3B]">1. Missions</h2>
        <p className="text-sm text-[#3F5A4E]">Create a new disaster mission or switch between existing ones.</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Create Mission Card */}
        <section
          aria-labelledby="create-mission-heading"
          className="xl:col-span-6 border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6"
        >
          <h3 id="create-mission-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2 mb-4">
            <PlusCircle className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            <span>New Mission</span>
          </h3>

          {formError && (
            <div className="mb-4">
              <AlertNotice tone="danger" title="Check Fields">
                {formError}
              </AlertNotice>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="mission-name" className="block text-xs font-semibold text-[#064E3B] mb-1">
                Mission Name
              </label>
              <input
                id="mission-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Coastal Flood Sector B"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="disaster-type" className="block text-xs font-semibold text-[#064E3B] mb-1">
                  Disaster Type
                </label>
                <select
                  id="disaster-type"
                  value={disasterType}
                  onChange={(e) => setDisasterType(e.target.value as DisasterType)}
                  className={inputClass}
                >
                  {DISASTER_TYPES.map((dt) => (
                    <option key={dt} value={dt}>
                      {dt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="mission-crs" className="block text-xs font-semibold text-[#064E3B] mb-1">
                  Map System (CRS)
                  <HelpTip
                    term="CRS"
                    explanation="Coordinate system. EPSG:4326 is standard GPS latitude and longitude."
                  />
                </label>
                <input
                  id="mission-crs"
                  type="text"
                  required
                  value={crs}
                  onChange={(e) => setCrs(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>

            <div>
              <label htmlFor="affected-region" className="block text-xs font-semibold text-[#064E3B] mb-1">
                Region / City
              </label>
              <input
                id="affected-region"
                type="text"
                required
                value={affectedRegion}
                onChange={(e) => setAffectedRegion(e.target.value)}
                placeholder="e.g., Puri District"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="event-time" className="block text-xs font-semibold text-[#064E3B] mb-1">
                  Date &amp; Time
                </label>
                <input
                  id="event-time"
                  type="text"
                  required
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  className="w-full h-10 px-3 text-xs font-mono bg-white border border-[#A7F3D0] rounded-md text-[#0F291E]"
                />
              </div>
              <div>
                <label htmlFor="center-lat" className="block text-xs font-semibold text-[#064E3B] mb-1">
                  Center Lat (°)
                </label>
                <input
                  id="center-lat"
                  type="number"
                  step="any"
                  required
                  value={centerLat}
                  onChange={(e) => setCenterLat(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label htmlFor="center-lon" className="block text-xs font-semibold text-[#064E3B] mb-1">
                  Center Lon (°)
                </label>
                <input
                  id="center-lon"
                  type="number"
                  step="any"
                  required
                  value={centerLon}
                  onChange={(e) => setCenterLon(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>

            <div>
              <label htmlFor="mission-desc" className="block text-xs font-semibold text-[#064E3B] mb-1">
                Notes (Optional)
              </label>
              <textarea
                id="mission-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief summary..."
                className="w-full p-3 text-sm bg-white border border-[#A7F3D0] rounded-md text-[#0F291E] placeholder:text-[#64748B]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="h-10 px-5 text-xs font-semibold rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white transition-colors"
            >
              {submitting ? 'Creating...' : 'Create Mission & Add Data'}
            </button>
          </form>
        </section>

        {/* Saved Missions + Edit + Weights */}
        <div className="xl:col-span-6 space-y-6">
          <section
            aria-labelledby="mission-list-heading"
            className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 id="mission-list-heading" className="text-base font-semibold text-[#064E3B]">
                Saved Missions ({allMissions.length})
              </h3>
              <button
                type="button"
                onClick={() => onResetDemo()}
                className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-md border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] text-[#064E3B]"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                <span>Restore Demo</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {allMissions.map((b) => (
                <div
                  key={b.mission.id}
                  className="p-3 rounded-lg bg-white border border-[#A7F3D0] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#064E3B]">{b.mission.name}</span>
                      <StatusLabel tone={severityToTone(b.mission.status)} label={b.mission.status} />
                    </div>
                    <p className="text-xs text-[#3F5A4E]">
                      {b.assets.length} files ·{' '}
                      <span className="font-mono">
                        {b.mission.centerLat.toFixed(3)}°, {b.mission.centerLon.toFixed(3)}°
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditMission(b)}
                      aria-label={`Edit ${b.mission.name}`}
                      className="h-8 px-2.5 text-xs rounded-md border border-[#A7F3D0] bg-white hover:bg-[#ECFDF5] text-[#064E3B] inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3 text-[#15803D]" aria-hidden="true" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectMission(b.mission.id)}
                      className={`h-8 px-3 text-xs rounded-md border font-medium transition-colors ${
                        b.mission.id === activeBundle.mission.id
                          ? 'border-[#15803D] bg-[#15803D] text-white'
                          : 'border-[#A7F3D0] bg-white hover:bg-[#ECFDF5] text-[#064E3B]'
                      }`}
                    >
                      {b.mission.id === activeBundle.mission.id ? 'Selected' : 'Select'}
                    </button>

                    {role === 'administrator' &&
                      (confirmDeleteId === b.mission.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteMission(b.mission.id);
                              setConfirmDeleteId(null);
                            }}
                            className="h-8 px-2.5 text-xs rounded-md bg-[#DC2626] text-white font-semibold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 px-2 text-xs rounded-md border border-[#A7F3D0] bg-white text-[#3F5A4E]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Delete ${b.mission.name}`}
                          onClick={() => setConfirmDeleteId(b.mission.id)}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-[#A7F3D0] bg-white hover:border-[#FCA5A5] hover:text-[#DC2626] text-[#3F5A4E]"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {editingId && (
            <section aria-labelledby="edit-mission-heading" className="border border-[#15803D] bg-[#ECFDF5] rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 id="edit-mission-heading" className="text-base font-semibold text-[#064E3B]">
                  Edit Mission
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="text-xs text-[#3F5A4E] hover:text-[#064E3B] inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Close</span>
                </button>
              </div>
              {editError && (
                <AlertNotice tone="danger" title="Error">
                  {editError}
                </AlertNotice>
              )}
              <form onSubmit={handleEditSubmit} className="space-y-3 text-xs">
                <div>
                  <label className="block text-[#064E3B] font-semibold mb-1">Mission Name</label>
                  <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className={inputClass} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[#064E3B] font-semibold mb-1">Type</label>
                    <select value={editDisasterType} onChange={(e) => setEditDisasterType(e.target.value as DisasterType)} className={inputClass}>
                      {DISASTER_TYPES.map((dt) => (
                        <option key={dt} value={dt}>{dt}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#064E3B] font-semibold mb-1">Status</label>
                    <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as MissionStatus)} className={inputClass}>
                      {MISSION_STATUSES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#064E3B] font-semibold mb-1">CRS</label>
                    <input type="text" value={editCrs} onChange={(e) => setEditCrs(e.target.value)} className={`${inputClass} font-mono`} />
                  </div>
                </div>
                <div>
                  <label className="block text-[#064E3B] font-semibold mb-1">Region</label>
                  <input type="text" required value={editRegion} onChange={(e) => setEditRegion(e.target.value)} className={inputClass} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[#064E3B] font-semibold mb-1">Date &amp; Time</label>
                    <input type="text" value={editEventTime} onChange={(e) => setEditEventTime(e.target.value)} className={`${inputClass} font-mono text-xs`} />
                  </div>
                  <div>
                    <label className="block text-[#064E3B] font-semibold mb-1">Lat (°)</label>
                    <input type="number" step="any" value={editLat} onChange={(e) => setEditLat(e.target.value)} className={`${inputClass} font-mono`} />
                  </div>
                  <div>
                    <label className="block text-[#064E3B] font-semibold mb-1">Lon (°)</label>
                    <input type="number" step="any" value={editLon} onChange={(e) => setEditLon(e.target.value)} className={`${inputClass} font-mono`} />
                  </div>
                </div>
                <div>
                  <label className="block text-[#064E3B] font-semibold mb-1">Notes</label>
                  <textarea rows={2} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="w-full p-2.5 text-sm bg-white border border-[#A7F3D0] rounded-md text-[#0F291E]" />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingId(null)} className="h-9 px-3 rounded border border-[#A7F3D0] bg-white text-[#3F5A4E]">
                    Cancel
                  </button>
                  <button type="submit" className="h-9 px-4 rounded bg-[#15803D] hover:bg-[#166534] text-white font-semibold">
                    Save Changes
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* Optional Priority Weights */}
          <details className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5">
            <summary className="cursor-pointer text-sm font-semibold text-[#064E3B] flex items-center gap-2">
              <Sliders className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
              <span>Priority Weights (Optional)</span>
            </summary>
            <div className="mt-4 space-y-3 bg-white p-4 rounded-lg border border-[#A7F3D0]">
              {(
                [
                  ['damageSeverity', 'Damage Severity'],
                  ['exposedPopulation', 'Population'],
                  ['detectedPeople', 'Detected People'],
                  ['facilityProximity', 'Near Hospital / Facility'],
                  ['accessConstraints', 'Blocked Roads'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="grid grid-cols-12 items-center gap-3">
                  <label htmlFor={`weight-${key}`} className="col-span-6 text-xs text-[#0F291E]">
                    {label}
                  </label>
                  <input
                    id={`weight-${key}`}
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={weights[key]}
                    onChange={(e) => {
                      setWeightsSaved(false);
                      setWeights({ ...weights, [key]: Number(e.target.value) });
                    }}
                    className="col-span-4 accent-[#15803D]"
                  />
                  <span className="col-span-2 text-right font-mono text-xs text-[#064E3B]">
                    {weights[key].toFixed(2)}
                  </span>
                </div>
              ))}
              <div className="pt-2 flex items-center justify-between gap-2">
                <span className="text-xs text-[#15803D] font-medium">
                  {weightsSaved ? 'Weights saved.' : ''}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await onUpdateWeights(weights);
                    setWeightsSaved(true);
                  }}
                  className="h-9 px-4 text-xs font-semibold rounded-md bg-[#15803D] hover:bg-[#166534] text-white"
                >
                  Apply Weights
                </button>
              </div>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
};
