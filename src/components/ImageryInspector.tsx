import { Download, Film, Layers, Pause, Play, Plus, SplitSquareHorizontal, XCircle } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuthorizedAssetUrl } from '../lib/api';
import type { DamageSeverity, DataAsset, DetectionClass, MissionBundle } from '../shared/types';
import { AlertNotice } from './StatusBadge';

interface ImageryInspectorProps {
  bundle: MissionBundle;
  selectedDetectionId: string | null;
  onSelectDetection: (id: string) => void;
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

interface SampledVideoFrame {
  frameNumber: number;
  timeSec: number;
  dataUrl: string;
}

export const ImageryInspector: React.FC<ImageryInspectorProps> = ({
  bundle,
  selectedDetectionId,
  onSelectDetection,
  onAddManualDetection,
  onUpdateVideoStats,
  onLogExport,
}) => {
  const imageryAssets = useMemo(
    () =>
      bundle.assets.filter((a) =>
        ['UAV Image', 'UAV Video', 'Satellite Optical', 'Satellite SAR', 'Satellite Hyperspectral'].includes(
          a.sourceType
        )
      ),
    [bundle.assets]
  );

  const [selectedAssetId, setSelectedAssetId] = useState<string>(imageryAssets[0]?.id ?? '');
  const [viewMode, setViewMode] = useState<'annotated' | 'compare'>('annotated');
  const [splitPercent, setSplitPercent] = useState(50);
  const [canvasError, setCanvasError] = useState<string | null>(null);

  const [showManualForm, setShowManualForm] = useState(false);
  const [manualClass, setManualClass] = useState<DetectionClass>('Building');
  const [manualSeverity, setManualSeverity] = useState<DamageSeverity>('Moderate');
  const [manualNotes, setManualNotes] = useState('');

  const [samplingIntervalSec, setSamplingIntervalSec] = useState(2);
  const [videoProcessing, setVideoProcessing] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [sampledFrames, setSampledFrames] = useState<SampledVideoFrame[]>([]);
  const [activeFrameIdx, setActiveFrameIdx] = useState(0);
  const cancelVideoRef = useRef(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!imageryAssets.some((a) => a.id === selectedAssetId)) {
      setSelectedAssetId(imageryAssets[0]?.id ?? '');
    }
  }, [imageryAssets, selectedAssetId]);

  const activeAsset: DataAsset | undefined = imageryAssets.find((a) => a.id === selectedAssetId);
  const preAsset = imageryAssets.find((a) => a.temporalTag === 'pre-event');
  const postAsset = imageryAssets.find((a) => a.temporalTag === 'post-event');

  const resolvedMainUrl = useAuthorizedAssetUrl(activeAsset?.previewUrl);
  const resolvedPreUrl = useAuthorizedAssetUrl(preAsset?.previewUrl);
  const resolvedPostUrl = useAuthorizedAssetUrl(postAsset?.previewUrl);

  const assetDetections = useMemo(
    () => bundle.detections.filter((d) => d.sourceAssetId === activeAsset?.id),
    [bundle.detections, activeAsset?.id]
  );

  const isTiff =
    activeAsset?.mimeType === 'image/tiff' || /\.tiff?$/i.test(activeAsset?.fileName ?? '');

  useEffect(() => {
    setCanvasError(null);
    if (viewMode !== 'annotated' || !activeAsset || activeAsset.sourceType === 'UAV Video' || isTiff) return;
    const canvas = canvasRef.current;
    if (!canvas || !resolvedMainUrl) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      canvas.width = img.naturalWidth || 1280;
      canvas.height = img.naturalHeight || 720;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      for (const det of assetDetections) {
        const dmg = bundle.damageAssessments.find((d) => d.detectionId === det.id);
        const isSelected = det.id === selectedDetectionId;
        const color =
          dmg?.severity === 'Severe'
            ? '#DC2626'
            : dmg?.severity === 'Moderate'
              ? '#D97706'
              : '#15803D';

        ctx.strokeStyle = isSelected ? '#FFFFFF' : color;
        ctx.lineWidth = isSelected ? 5 : 3;
        ctx.strokeRect(det.bboxPx.x, det.bboxPx.y, det.bboxPx.width, det.bboxPx.height);

        const label = `${det.objectClass}${det.confidence !== null ? ` (${Math.round(det.confidence * 100)}%)` : ' (Manual)'}${dmg ? ` · ${dmg.severity}` : ''}`;
        ctx.font = '600 15px "DM Sans", sans-serif';
        const textW = ctx.measureText(label).width + 18;
        const labelY = Math.max(28, det.bboxPx.y);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
        ctx.fillRect(det.bboxPx.x, labelY - 28, textW, 26);
        ctx.fillStyle = color;
        ctx.fillRect(det.bboxPx.x, labelY - 28, 5, 26);
        ctx.fillStyle = '#064E3B';
        ctx.fillText(label, det.bboxPx.x + 10, labelY - 10);
      }

      const footerH = 28;
      ctx.fillStyle = 'rgba(236, 253, 245, 0.92)';
      ctx.fillRect(0, canvas.height - footerH, canvas.width, footerH);
      ctx.font = '500 12px "JetBrains Mono", monospace';
      ctx.fillStyle = '#064E3B';
      const provText = `${activeAsset.isDemo ? 'DEMO' : 'UPLOADED'} | ${activeAsset.fileName} | Detections: ${assetDetections.length}`;
      ctx.fillText(provText, 12, canvas.height - 9);
    };
    img.onerror = () => {
      setCanvasError(`Cannot render "${activeAsset.fileName}" inline.`);
    };
    img.src = resolvedMainUrl;
  }, [viewMode, activeAsset, resolvedMainUrl, assetDetections, bundle.damageAssessments, selectedDetectionId, isTiff]);

  const handleDownloadAnnotatedPng = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `annotated_${activeAsset?.fileName ?? 'frame'}.png`;
    a.click();
    await onLogExport('annotated_frame', 'ready', assetDetections.length);
  };

  const processVideoFrames = async () => {
    if (!activeAsset || !resolvedMainUrl) return;
    setVideoError(null);
    setVideoProcessing(true);
    setVideoProgress(0);
    setSampledFrames([]);
    cancelVideoRef.current = false;

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.src = resolvedMainUrl;

    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('Browser could not decode this video.'));
      });

      const duration = Math.min(video.duration || 0, 120);
      if (duration <= 0) throw new Error('Video duration is 0 seconds.');

      const step = Math.max(1, samplingIntervalSec);
      const timestamps: number[] = [];
      for (let t = 0; t < duration && timestamps.length < 24; t += step) {
        timestamps.push(Number(t.toFixed(1)));
      }

      const offCanvas = document.createElement('canvas');
      offCanvas.width = video.videoWidth || 960;
      offCanvas.height = video.videoHeight || 540;
      const ctx = offCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');

      const frames: SampledVideoFrame[] = [];
      for (let i = 0; i < timestamps.length; i++) {
        if (cancelVideoRef.current) {
          throw new Error('Cancelled.');
        }
        const t = timestamps[i];
        video.currentTime = t;
        await new Promise<void>((resolve) => {
          video.onseeked = () => resolve();
        });
        ctx.drawImage(video, 0, 0, offCanvas.width, offCanvas.height);

        ctx.fillStyle = 'rgba(236, 253, 245, 0.92)';
        ctx.fillRect(0, offCanvas.height - 28, offCanvas.width, 28);
        ctx.font = '500 13px "JetBrains Mono", monospace';
        ctx.fillStyle = '#064E3B';
        ctx.fillText(`FRAME #${i + 1} | t=${t.toFixed(1)}s | ${activeAsset.fileName}`, 10, offCanvas.height - 9);

        frames.push({
          frameNumber: i + 1,
          timeSec: t,
          dataUrl: offCanvas.toDataURL('image/jpeg', 0.85),
        });
        setSampledFrames([...frames]);
        setVideoProgress(Math.round(((i + 1) / timestamps.length) * 100));
        await new Promise((r) => setTimeout(r, 40));
      }

      setActiveFrameIdx(0);
      await onUpdateVideoStats(activeAsset.id, {
        durationSec: Number(duration.toFixed(1)),
        sampledFrames: frames.length,
        samplingIntervalSec: step,
        processed: frames.length > 0,
      });
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : 'Video failed.');
    } finally {
      setVideoProcessing(false);
    }
  };

  if (imageryAssets.length === 0) {
    return (
      <div className="border border-dashed border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6 text-center text-sm text-[#3F5A4E]">
        No images or videos added yet. Upload files in Step 2 to inspect them here.
      </div>
    );
  }

  return (
    <section aria-labelledby="imagery-inspector-heading" className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="imagery-inspector-heading" className="text-base font-semibold text-[#064E3B]">
          Imagery &amp; Before / After Viewer
        </h3>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Choose image or video"
            value={selectedAssetId}
            onChange={(e) => setSelectedAssetId(e.target.value)}
            className="h-9 px-3 text-xs bg-white border border-[#A7F3D0] rounded-md text-[#064E3B] max-w-xs"
          >
            {imageryAssets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.fileName} ({a.temporalTag})
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-md border border-[#A7F3D0] p-0.5 bg-white">
            <button
              type="button"
              onClick={() => setViewMode('annotated')}
              className={`h-8 px-3 text-xs rounded inline-flex items-center gap-1.5 ${
                viewMode === 'annotated' ? 'bg-[#15803D] text-white font-semibold' : 'text-[#3F5A4E] hover:text-[#064E3B]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Annotated</span>
            </button>
            <button
              type="button"
              disabled={!preAsset || !postAsset}
              onClick={() => setViewMode('compare')}
              className={`h-8 px-3 text-xs rounded inline-flex items-center gap-1.5 disabled:opacity-40 ${
                viewMode === 'compare' ? 'bg-[#15803D] text-white font-semibold' : 'text-[#3F5A4E] hover:text-[#064E3B]'
              }`}
            >
              <SplitSquareHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Compare</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowManualForm((v) => !v)}
            className="h-9 px-3 text-xs font-medium rounded-md border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] text-[#064E3B] inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
            <span>Add Note</span>
          </button>

          {activeAsset?.sourceType !== 'UAV Video' && viewMode === 'annotated' && !isTiff && !canvasError && resolvedMainUrl && (
            <button
              type="button"
              onClick={handleDownloadAnnotatedPng}
              className="h-9 px-3 text-xs font-semibold rounded-md bg-[#15803D] hover:bg-[#166534] text-white inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Save PNG</span>
            </button>
          )}
        </div>
      </div>

      {showManualForm && activeAsset && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await onAddManualDetection({
              sourceAssetId: activeAsset.id,
              objectClass: manualClass,
              severity: manualSeverity,
              bboxPx: { x: 180, y: 140, width: 160, height: 120 },
              notes: manualNotes || 'Manual note',
            });
            setManualNotes('');
            setShowManualForm(false);
          }}
          className="border border-[#A7F3D0] bg-white rounded-lg p-4 flex flex-wrap items-end gap-3 text-xs"
        >
          <div>
            <label className="block text-[#064E3B] font-semibold mb-1">Object</label>
            <select
              value={manualClass}
              onChange={(e) => setManualClass(e.target.value as DetectionClass)}
              className="h-9 px-2.5 bg-[#F0FDF4] border border-[#A7F3D0] rounded-md text-[#0F291E]"
            >
              <option value="Building">Building</option>
              <option value="Person">Person</option>
              <option value="Vehicle">Vehicle</option>
              <option value="Bridge">Bridge</option>
              <option value="Road Segment">Road Segment</option>
              <option value="Affected Area">Affected Area</option>
            </select>
          </div>
          <div>
            <label className="block text-[#064E3B] font-semibold mb-1">Damage</label>
            <select
              value={manualSeverity}
              onChange={(e) => setManualSeverity(e.target.value as DamageSeverity)}
              className="h-9 px-2.5 bg-[#F0FDF4] border border-[#A7F3D0] rounded-md text-[#0F291E]"
            >
              <option value="No visible damage">No visible damage</option>
              <option value="Minor">Minor</option>
              <option value="Moderate">Moderate</option>
              <option value="Severe">Severe</option>
              <option value="Unknown">Unknown</option>
            </select>
          </div>
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[#064E3B] font-semibold mb-1">Note</label>
            <input
              type="text"
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="What do you see?"
              className="w-full h-9 px-3 bg-[#F0FDF4] border border-[#A7F3D0] rounded-md text-[#0F291E]"
            />
          </div>
          <button type="submit" className="h-9 px-4 rounded-md bg-[#15803D] hover:bg-[#166534] text-white font-semibold">
            Save
          </button>
        </form>
      )}

      {activeAsset?.sourceType === 'UAV Video' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 border border-[#A7F3D0] bg-white rounded-lg p-3 text-xs">
            <div className="flex items-center gap-2 text-[#064E3B]">
              <Film className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
              <span>Video Frames ({sampledFrames.length} ready)</span>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="sample-interval" className="text-[#3F5A4E]">
                Every:
              </label>
              <select
                id="sample-interval"
                value={samplingIntervalSec}
                onChange={(e) => setSamplingIntervalSec(Number(e.target.value))}
                disabled={videoProcessing}
                className="h-8 px-2 bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#064E3B]"
              >
                <option value={1}>1 sec</option>
                <option value={2}>2 sec</option>
                <option value={5}>5 sec</option>
              </select>
              {!videoProcessing ? (
                <button
                  type="button"
                  onClick={processVideoFrames}
                  className="h-8 px-3 rounded bg-[#15803D] hover:bg-[#166534] text-white font-semibold inline-flex items-center gap-1"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sample Frames</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    cancelVideoRef.current = true;
                  }}
                  className="h-8 px-3 rounded bg-[#DC2626] text-white font-semibold inline-flex items-center gap-1"
                >
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Stop ({videoProgress}%)</span>
                </button>
              )}
            </div>
          </div>

          {videoError && (
            <AlertNotice tone="warning" title="Video Notice">
              {videoError}
            </AlertNotice>
          )}

          {sampledFrames.length > 0 ? (
            <div className="space-y-2">
              <img
                src={sampledFrames[activeFrameIdx]?.dataUrl}
                alt={`Frame ${sampledFrames[activeFrameIdx]?.frameNumber}`}
                referrerPolicy="no-referrer"
                className="w-full max-h-[380px] object-contain rounded-lg border border-[#A7F3D0] bg-white"
              />
              <div className="flex gap-2 overflow-x-auto pb-1">
                {sampledFrames.map((f, idx) => (
                  <button
                    key={f.frameNumber}
                    type="button"
                    onClick={() => setActiveFrameIdx(idx)}
                    className={`shrink-0 px-2.5 py-1 text-xs font-mono rounded border ${
                      idx === activeFrameIdx
                        ? 'border-[#15803D] bg-[#15803D] text-white font-semibold'
                        : 'border-[#A7F3D0] bg-white text-[#064E3B]'
                    }`}
                  >
                    #{f.frameNumber} ({f.timeSec}s)
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="border border-dashed border-[#86EFAC] bg-white rounded-lg p-6 text-center text-xs text-[#3F5A4E]">
              Click &ldquo;Sample Frames&rdquo; to extract video frames.
            </div>
          )}
        </div>
      ) : viewMode === 'compare' && preAsset && postAsset && resolvedPreUrl && resolvedPostUrl ? (
        <div className="space-y-3">
          <div className="relative w-full h-[360px] overflow-hidden rounded-lg border border-[#A7F3D0] bg-white select-none">
            <img
              src={resolvedPostUrl}
              alt={`After: ${postAsset.fileName}`}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
            >
              <img
                src={resolvedPreUrl}
                alt={`Before: ${preAsset.fileName}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="absolute top-0 bottom-0 w-0.5 bg-[#15803D]" style={{ left: `${splitPercent}%` }} />
            <span className="absolute top-3 left-3 bg-white border border-[#A7F3D0] px-2.5 py-1 text-xs font-mono text-[#064E3B] rounded">
              BEFORE
            </span>
            <span className="absolute top-3 right-3 bg-[#FFFBEB] border border-[#FCD34D] px-2.5 py-1 text-xs font-mono text-[#78350F] rounded">
              AFTER
            </span>
          </div>
          <div className="flex items-center gap-3">
            <label htmlFor="split-slider" className="text-xs text-[#064E3B] font-medium whitespace-nowrap">
              Slider ({splitPercent}%)
            </label>
            <input
              id="split-slider"
              type="range"
              min={5}
              max={95}
              value={splitPercent}
              onChange={(e) => setSplitPercent(Number(e.target.value))}
              className="w-full accent-[#15803D]"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {isTiff ? (
            <AlertNotice tone="warning" title="GeoTIFF Stored">
              TIFF file is stored on the server, but browsers cannot preview GeoTIFF images directly.
            </AlertNotice>
          ) : canvasError ? (
            <AlertNotice tone="warning" title="Preview Notice">
              {canvasError}
            </AlertNotice>
          ) : resolvedMainUrl ? (
            <canvas
              ref={canvasRef}
              aria-label={`Image viewer for ${activeAsset?.fileName}`}
              className="w-full max-h-[400px] object-contain rounded-lg border border-[#A7F3D0] bg-white"
            />
          ) : (
            <div className="border border-[#A7F3D0] bg-white rounded-lg p-8 text-center text-xs text-[#3F5A4E] flex flex-col items-center gap-2">
              <XCircle className="w-5 h-5 text-[#3F5A4E]" aria-hidden="true" />
              <span>Preview unavailable.</span>
            </div>
          )}
          {assetDetections.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {assetDetections.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onSelectDetection(d.id)}
                  className={`px-2.5 py-1 text-xs rounded-md border ${
                    d.id === selectedDetectionId
                      ? 'border-[#15803D] bg-[#15803D] text-white font-semibold'
                      : 'border-[#A7F3D0] bg-white text-[#064E3B] hover:bg-[#DCFCE7]'
                  }`}
                >
                  {d.objectClass}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
