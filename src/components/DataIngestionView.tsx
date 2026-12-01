import { Check, Edit3, Eye, FileUp, Trash2, UploadCloud, X } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { useAuthorizedAssetUrl } from '../lib/api';
import type {
  AssetSourceType,
  CameraMetadata,
  DataAsset,
  MissionBundle,
  SystemCapabilities,
  TemporalTag,
  UserRole,
} from '../shared/types';
import { HelpTip } from './HelpTip';
import { AlertNotice, severityToTone, StatusLabel } from './StatusBadge';

interface DataIngestionViewProps {
  bundle: MissionBundle;
  capabilities: SystemCapabilities | null;
  role: UserRole;
  onUploadAsset: (formData: FormData, onProgress: (pct: number) => void) => Promise<void>;
  onUpdateAssetMetadata: (
    assetId: string,
    payload: { acquisitionTime: string; crs: string; temporalTag: TemporalTag; metadata: CameraMetadata }
  ) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
}

const SOURCE_TYPES: AssetSourceType[] = [
  'UAV Image',
  'UAV Video',
  'Satellite Optical',
  'Satellite SAR',
  'Satellite Hyperspectral',
  'UAV Telemetry',
  'Road Network GeoJSON',
  'Population Layer',
  'Critical Facilities',
  'Shelters',
  'Response Resources',
];

const TEMPORAL_TAGS: TemporalTag[] = ['pre-event', 'post-event', 'during-event', 'baseline', 'unspecified'];

export const DataIngestionView: React.FC<DataIngestionViewProps> = ({
  bundle,
  capabilities,
  role,
  onUploadAsset,
  onUpdateAssetMetadata,
  onDeleteAsset,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceType, setSourceType] = useState<AssetSourceType>('UAV Image');
  const [temporalTag, setTemporalTag] = useState<TemporalTag>('post-event');
  const [acquisitionTime, setAcquisitionTime] = useState(new Date().toISOString().slice(0, 19) + 'Z');
  const [crs, setCrs] = useState(bundle.mission.crs);
  const [gnssLat, setGnssLat] = useState('');
  const [gnssLon, setGnssLon] = useState('');
  const [altitudeM, setAltitudeM] = useState('');
  const [yawDeg, setYawDeg] = useState('');
  const [pitchDeg, setPitchDeg] = useState('90');
  const [rollDeg, setRollDeg] = useState('0');
  const [focalLengthMm, setFocalLengthMm] = useState('');
  const [sensorWidthMm, setSensorWidthMm] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);

  const [editingAsset, setEditingAsset] = useState<DataAsset | null>(null);
  const [editMeta, setEditMeta] = useState<CameraMetadata>({});
  const [editAcqTime, setEditAcqTime] = useState('');
  const [editCrs, setEditCrs] = useState('');
  const [editTemporal, setEditTemporal] = useState<TemporalTag>('post-event');

  const [previewAsset, setPreviewAsset] = useState<DataAsset | null>(null);
  const resolvedPreviewUrl = useAuthorizedAssetUrl(previewAsset?.previewUrl);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    setUploadSuccess(null);
    if (!selectedFile) {
      setUploadError('Choose a file first.');
      return;
    }
    if (capabilities && selectedFile.size > capabilities.maxUploadBytes) {
      setUploadError(
        `File exceeds ${(capabilities.maxUploadBytes / (1024 * 1024)).toFixed(0)} MB limit.`
      );
      return;
    }

    const meta: CameraMetadata = {};
    if (gnssLat !== '') meta.gnssLat = Number(gnssLat);
    if (gnssLon !== '') meta.gnssLon = Number(gnssLon);
    if (altitudeM !== '') meta.altitudeM = Number(altitudeM);
    if (yawDeg !== '') meta.yawDeg = Number(yawDeg);
    if (pitchDeg !== '') meta.pitchDeg = Number(pitchDeg);
    if (rollDeg !== '') meta.rollDeg = Number(rollDeg);
    if (focalLengthMm !== '') meta.focalLengthMm = Number(focalLengthMm);
    if (sensorWidthMm !== '') meta.sensorWidthMm = Number(sensorWidthMm);

    const fd = new FormData();
    fd.append('file', selectedFile);
    fd.append('sourceType', sourceType);
    fd.append('temporalTag', temporalTag);
    fd.append('acquisitionTime', acquisitionTime);
    fd.append('crs', crs);
    fd.append('metadata', JSON.stringify(meta));

    setUploading(true);
    setUploadProgress(0);
    try {
      await onUploadAsset(fd, (pct) => setUploadProgress(pct));
      setUploadSuccess(`Added "${selectedFile.name}".`);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const openEditor = (asset: DataAsset) => {
    setEditingAsset(asset);
    setEditMeta({ ...asset.metadata });
    setEditAcqTime(asset.acquisitionTime);
    setEditCrs(asset.crs);
    setEditTemporal(asset.temporalTag);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAsset) return;
    await onUpdateAssetMetadata(editingAsset.id, {
      acquisitionTime: editAcqTime,
      crs: editCrs,
      temporalTag: editTemporal,
      metadata: editMeta,
    });
    setEditingAsset(null);
  };

  const fieldClass =
    'w-full h-10 px-3 text-xs bg-white border border-[#A7F3D0] rounded-md text-[#0F291E]';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[#064E3B]">2. Add Data</h2>
        <p className="text-sm text-[#3F5A4E]">Upload drone photos/videos, satellite images, or GeoJSON/CSV map files.</p>
      </div>

      {/* Upload Card */}
      <section aria-labelledby="upload-heading" className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h3 id="upload-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
            <UploadCloud className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            <span>Upload File</span>
            <HelpTip
              term="GeoJSON"
              explanation="Map file format storing roads, shelters, or boundaries as coordinates."
            />
          </h3>
          <span className="text-xs text-[#3F5A4E]">
            Mission: <strong className="text-[#064E3B]">{bundle.mission.name}</strong>
          </span>
        </div>

        {uploadError && (
          <div className="mb-4">
            <AlertNotice tone="danger" title="Upload Failed">
              {uploadError}
            </AlertNotice>
          </div>
        )}
        {uploadSuccess && (
          <div className="mb-4">
            <AlertNotice tone="info" title="File Added">
              {uploadSuccess}
            </AlertNotice>
          </div>
        )}

        <form onSubmit={handleUpload} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="asset-file" className="block text-xs font-semibold text-[#064E3B] mb-1">
                File (JPG, PNG, TIFF, MP4, GeoJSON, CSV · max 25 MB)
              </label>
              <input
                ref={fileInputRef}
                id="asset-file"
                type="file"
                accept=".jpg,.jpeg,.png,.tif,.tiff,.mp4,.geojson,.json,.csv"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-[#0F291E] file:mr-3 file:h-9 file:px-3 file:rounded-md file:border file:border-[#86EFAC] file:bg-white file:text-[#064E3B] file:font-semibold hover:file:bg-[#DCFCE7]"
              />
            </div>

            <div>
              <label htmlFor="source-type" className="block text-xs font-semibold text-[#064E3B] mb-1">
                Data Type
              </label>
              <select
                id="source-type"
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as AssetSourceType)}
                className={fieldClass}
              >
                {SOURCE_TYPES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="temporal-tag" className="block text-xs font-semibold text-[#064E3B] mb-1">
                When Captured
              </label>
              <select
                id="temporal-tag"
                value={temporalTag}
                onChange={(e) => setTemporalTag(e.target.value as TemporalTag)}
                className={fieldClass}
              >
                {TEMPORAL_TAGS.map((tt) => (
                  <option key={tt} value={tt}>
                    {tt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="acq-time" className="block text-xs font-semibold text-[#064E3B] mb-1">
                Capture Time
              </label>
              <input
                id="acq-time"
                type="text"
                value={acquisitionTime}
                onChange={(e) => setAcquisitionTime(e.target.value)}
                className={`${fieldClass} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="asset-crs" className="block text-xs font-semibold text-[#064E3B] mb-1">
                Map System (CRS)
              </label>
              <input
                id="asset-crs"
                type="text"
                value={crs}
                onChange={(e) => setCrs(e.target.value)}
                className={`${fieldClass} font-mono`}
              />
            </div>
          </div>

          <details className="border border-[#A7F3D0] rounded-lg bg-white p-4">
            <summary className="cursor-pointer text-xs font-semibold text-[#064E3B] flex items-center gap-1">
              <span>Optional: Drone GPS &amp; Camera Settings</span>
              <HelpTip
                term="GNSS & Camera"
                explanation="Auto-read from JPEG EXIF when available. Needed to place detections on the map."
              />
            </summary>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
              <div>
                <label htmlFor="gnss-lat" className="block text-xs text-[#3F5A4E] mb-1">GPS Lat (°)</label>
                <input
                  id="gnss-lat"
                  type="number"
                  step="any"
                  placeholder="Optional"
                  value={gnssLat}
                  onChange={(e) => setGnssLat(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
                />
              </div>
              <div>
                <label htmlFor="gnss-lon" className="block text-xs text-[#3F5A4E] mb-1">GPS Lon (°)</label>
                <input
                  id="gnss-lon"
                  type="number"
                  step="any"
                  placeholder="Optional"
                  value={gnssLon}
                  onChange={(e) => setGnssLon(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
                />
              </div>
              <div>
                <label htmlFor="alt-m" className="block text-xs text-[#3F5A4E] mb-1">Altitude (m)</label>
                <input
                  id="alt-m"
                  type="number"
                  step="any"
                  placeholder="120"
                  value={altitudeM}
                  onChange={(e) => setAltitudeM(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
                />
              </div>
              <div>
                <label htmlFor="yaw-deg" className="block text-xs text-[#3F5A4E] mb-1">Yaw (°)</label>
                <input
                  id="yaw-deg"
                  type="number"
                  step="any"
                  placeholder="0..360"
                  value={yawDeg}
                  onChange={(e) => setYawDeg(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
                />
              </div>
              <div>
                <label htmlFor="pitch-deg" className="block text-xs text-[#3F5A4E] mb-1">Pitch (°)</label>
                <input
                  id="pitch-deg"
                  type="number"
                  step="any"
                  value={pitchDeg}
                  onChange={(e) => setPitchDeg(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
                />
              </div>
              <div>
                <label htmlFor="roll-deg" className="block text-xs text-[#3F5A4E] mb-1">Roll (°)</label>
                <input
                  id="roll-deg"
                  type="number"
                  step="any"
                  value={rollDeg}
                  onChange={(e) => setRollDeg(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
                />
              </div>
              <div>
                <label htmlFor="focal-mm" className="block text-xs text-[#3F5A4E] mb-1">Focal (mm)</label>
                <input
                  id="focal-mm"
                  type="number"
                  step="any"
                  placeholder="24"
                  value={focalLengthMm}
                  onChange={(e) => setFocalLengthMm(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
                />
              </div>
              <div>
                <label htmlFor="sensor-mm" className="block text-xs text-[#3F5A4E] mb-1">Sensor (mm)</label>
                <input
                  id="sensor-mm"
                  type="number"
                  step="any"
                  placeholder="36"
                  value={sensorWidthMm}
                  onChange={(e) => setSensorWidthMm(e.target.value)}
                  className="w-full h-9 px-2.5 text-xs font-mono bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
                />
              </div>
            </div>
          </details>

          {uploading && (
            <div className="space-y-1" aria-live="polite">
              <div className="flex justify-between text-xs text-[#064E3B] font-mono">
                <span>Uploading...</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-white overflow-hidden border border-[#A7F3D0]">
                <div
                  className="h-full bg-[#15803D] transition-all duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={uploading}
              className="h-10 inline-flex items-center gap-2 px-5 text-xs font-semibold rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white"
            >
              <FileUp className="w-4 h-4" aria-hidden="true" />
              <span>{uploading ? `Uploading (${uploadProgress}%)...` : 'Upload File'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Inline Preview Card */}
      {previewAsset && (
        <section
          aria-labelledby="asset-preview-heading"
          className="border border-[#15803D] bg-[#ECFDF5] rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 id="asset-preview-heading" className="text-sm font-semibold text-[#064E3B]">
              Preview — {previewAsset.fileName}
            </h3>
            <button
              type="button"
              onClick={() => setPreviewAsset(null)}
              className="text-xs text-[#3F5A4E] hover:text-[#064E3B] inline-flex items-center gap-1"
            >
              <X className="w-4 h-4" aria-hidden="true" />
              <span>Close</span>
            </button>
          </div>

          {previewAsset.mimeType === 'image/tiff' ? (
            <AlertNotice tone="warning" title="GeoTIFF Stored">
              TIFF file saved on server, but browsers cannot preview raw GeoTIFF images directly.
            </AlertNotice>
          ) : previewAsset.mimeType.startsWith('image/') && resolvedPreviewUrl ? (
            <img
              src={resolvedPreviewUrl}
              alt={`Preview of ${previewAsset.fileName}`}
              referrerPolicy="no-referrer"
              className="max-h-80 w-auto rounded border border-[#A7F3D0] bg-white"
            />
          ) : (
            <div className="border border-[#A7F3D0] bg-white rounded-lg p-4 text-xs text-[#0F291E] space-y-1 font-mono">
              <p>Type: {previewAsset.sourceType}</p>
              <p>Size: {(previewAsset.sizeBytes / 1024).toFixed(1)} KB</p>
              {previewAsset.checksumSha256 && <p>SHA-256: {previewAsset.checksumSha256}</p>}
            </div>
          )}
        </section>
      )}

      {/* Uploaded Files Card */}
      <section aria-labelledby="asset-inventory-heading" className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6">
        <h3 id="asset-inventory-heading" className="text-base font-semibold text-[#064E3B] mb-4">
          Mission Files ({bundle.assets.length})
        </h3>

        {bundle.assets.length === 0 ? (
          <div className="border border-dashed border-[#86EFAC] bg-white rounded-lg p-6 text-center">
            <p className="text-sm text-[#064E3B] font-medium">No files added yet</p>
            <p className="text-xs text-[#3F5A4E] mt-1">Upload an image, video, or map file above.</p>
          </div>
        ) : (
          <div className="overflow-x-auto bg-white rounded-lg border border-[#A7F3D0]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#A7F3D0] text-[#064E3B] bg-[#F0FDF4]">
                  <th className="py-2.5 px-3 font-semibold">File</th>
                  <th className="py-2.5 px-3 font-semibold">Timing &amp; CRS</th>
                  <th className="py-2.5 px-3 font-semibold">GPS / Camera</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCFCE7]">
                {bundle.assets.map((asset) => (
                  <tr key={asset.id} className="align-top">
                    <td className="py-3 px-3">
                      <p className="font-semibold text-[#064E3B]">{asset.fileName}</p>
                      <p className="text-[#3F5A4E] mt-0.5">
                        {asset.sourceType} · {(asset.sizeBytes / 1024).toFixed(1)} KB
                      </p>
                    </td>
                    <td className="py-3 px-3 font-mono text-[#0F291E]">
                      <p>{asset.temporalTag}</p>
                      <p className="text-[11px] text-[#3F5A4E]">{asset.crs}</p>
                    </td>
                    <td className="py-3 px-3 font-mono text-[#0F291E] text-[11px]">
                      {typeof asset.metadata.gnssLat === 'number' && typeof asset.metadata.gnssLon === 'number' ? (
                        <p>
                          {asset.metadata.gnssLat.toFixed(4)}°, {asset.metadata.gnssLon.toFixed(4)}°
                        </p>
                      ) : (
                        <p className="text-[#B45309]">GPS missing</p>
                      )}
                      <p className="text-[#3F5A4E]">Alt: {asset.metadata.altitudeM ?? 'N/A'} m</p>
                    </td>
                    <td className="py-3 px-3 max-w-xs">
                      <StatusLabel tone={severityToTone(asset.processingStatus)} label={asset.processingStatus} />
                      {asset.missingRequiredFields.length > 0 && (
                        <p className="text-[11px] text-[#B45309] mt-0.5">
                          Missing: {asset.missingRequiredFields.join(', ')}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => setPreviewAsset(asset)}
                        className="h-8 inline-flex items-center gap-1 px-2.5 rounded-md border border-[#A7F3D0] bg-white hover:bg-[#ECFDF5] text-[#064E3B]"
                      >
                        <Eye className="w-3 h-3 text-[#15803D]" aria-hidden="true" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditor(asset)}
                        className="h-8 inline-flex items-center gap-1 px-2.5 rounded-md border border-[#A7F3D0] bg-white hover:bg-[#ECFDF5] text-[#064E3B]"
                      >
                        <Edit3 className="w-3 h-3 text-[#15803D]" aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                      {(role === 'incident_commander' || role === 'administrator') && (
                        <button
                          type="button"
                          aria-label={`Delete ${asset.fileName}`}
                          onClick={() => onDeleteAsset(asset.id)}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-[#A7F3D0] bg-white hover:border-[#FCA5A5] hover:text-[#DC2626] text-[#3F5A4E]"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Edit Metadata Card */}
      {editingAsset && (
        <section
          aria-labelledby="edit-meta-heading"
          className="border border-[#15803D] bg-[#ECFDF5] rounded-xl p-6"
        >
          <div className="flex items-center justify-between mb-4">
            <h3 id="edit-meta-heading" className="text-base font-semibold text-[#064E3B]">
              Edit Details — {editingAsset.fileName}
            </h3>
            <button
              type="button"
              onClick={() => setEditingAsset(null)}
              className="text-xs font-medium text-[#3F5A4E] hover:text-[#064E3B]"
            >
              Cancel
            </button>
          </div>
          <form onSubmit={saveEdit} className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">Capture Time</label>
              <input
                type="text"
                value={editAcqTime}
                onChange={(e) => setEditAcqTime(e.target.value)}
                className="w-full h-9 px-2.5 font-mono bg-white border border-[#A7F3D0] rounded text-[#0F291E]"
              />
            </div>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">Timing</label>
              <select
                value={editTemporal}
                onChange={(e) => setEditTemporal(e.target.value as TemporalTag)}
                className="w-full h-9 px-2.5 bg-white border border-[#A7F3D0] rounded text-[#0F291E]"
              >
                {TEMPORAL_TAGS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">CRS</label>
              <input
                type="text"
                value={editCrs}
                onChange={(e) => setEditCrs(e.target.value)}
                className="w-full h-9 px-2.5 font-mono bg-white border border-[#A7F3D0] rounded text-[#0F291E]"
              />
            </div>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">GPS Lat (°)</label>
              <input
                type="number"
                step="any"
                value={editMeta.gnssLat ?? ''}
                onChange={(e) => setEditMeta({ ...editMeta, gnssLat: e.target.value === '' ? undefined : Number(e.target.value) })}
                className="w-full h-9 px-2.5 font-mono bg-white border border-[#A7F3D0] rounded text-[#0F291E]"
              />
            </div>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">GPS Lon (°)</label>
              <input
                type="number"
                step="any"
                value={editMeta.gnssLon ?? ''}
                onChange={(e) => setEditMeta({ ...editMeta, gnssLon: e.target.value === '' ? undefined : Number(e.target.value) })}
                className="w-full h-9 px-2.5 font-mono bg-white border border-[#A7F3D0] rounded text-[#0F291E]"
              />
            </div>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">Altitude (m)</label>
              <input
                type="number"
                step="any"
                value={editMeta.altitudeM ?? ''}
                onChange={(e) => setEditMeta({ ...editMeta, altitudeM: e.target.value === '' ? undefined : Number(e.target.value) })}
                className="w-full h-9 px-2.5 font-mono bg-white border border-[#A7F3D0] rounded text-[#0F291E]"
              />
            </div>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">Yaw / Pitch (°)</label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  step="any"
                  aria-label="Yaw degrees"
                  value={editMeta.yawDeg ?? ''}
                  onChange={(e) => setEditMeta({ ...editMeta, yawDeg: e.target.value === '' ? undefined : Number(e.target.value) })}
                  className="w-1/2 h-9 px-2 font-mono bg-white border border-[#A7F3D0] rounded text-[#0F291E]"
                />
                <input
                  type="number"
                  step="any"
                  aria-label="Pitch degrees"
                  value={editMeta.pitchDeg ?? ''}
                  onChange={(e) => setEditMeta({ ...editMeta, pitchDeg: e.target.value === '' ? undefined : Number(e.target.value) })}
                  className="w-1/2 h-9 px-2 font-mono bg-white border border-[#A7F3D0] rounded text-[#0F291E]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">Focal / Sensor (mm)</label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  step="any"
                  aria-label="Focal length mm"
                  value={editMeta.focalLengthMm ?? ''}
                  onChange={(e) => setEditMeta({ ...editMeta, focalLengthMm: e.target.value === '' ? undefined : Number(e.target.value) })}
                  className="w-1/2 h-9 px-2 font-mono bg-white border border-[#A7F3D0] rounded text-[#0F291E]"
                />
                <input
                  type="number"
                  step="any"
                  aria-label="Sensor width mm"
                  value={editMeta.sensorWidthMm ?? ''}
                  onChange={(e) => setEditMeta({ ...editMeta, sensorWidthMm: e.target.value === '' ? undefined : Number(e.target.value) })}
                  className="w-1/2 h-9 px-2 font-mono bg-white border border-[#A7F3D0] rounded text-[#0F291E]"
                />
              </div>
            </div>
            <div className="col-span-2 sm:col-span-4 flex justify-end pt-2">
              <button
                type="submit"
                className="h-9 inline-flex items-center gap-1.5 px-4 rounded-md bg-[#15803D] hover:bg-[#166534] text-white font-semibold"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save Details</span>
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
};
