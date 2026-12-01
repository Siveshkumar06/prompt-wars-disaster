import { Download, FileJson, FileSpreadsheet, FileText, Sparkles, Target, Trash2, Upload } from 'lucide-react';
import React, { useState } from 'react';
import { Bar, BarChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  buildDamageAssessmentCsv,
  buildDetectionsCsv,
  buildDetectionsGeoJson,
  buildGroundTruthEvaluationCsv,
  buildMissionReportJson,
  buildPriorityAndResponseCsv,
} from '../shared/exportUtils';
import type { MissionBundle } from '../shared/types';
import { AlertNotice, StatusLabel } from './StatusBadge';

interface ReportsEvaluationViewProps {
  bundle: MissionBundle;
  onUploadGroundTruth: (payload: {
    mode?: 'synthetic_demo_sample';
    format?: 'csv' | 'geojson';
    content?: string;
  }) => Promise<void>;
  onClearGroundTruth: () => Promise<void>;
  onLogExport: (payload: {
    format: 'geojson' | 'csv' | 'annotated_frame' | 'mission_report';
    status: 'ready' | 'unavailable';
    recordCount: number;
    excludedCount: number;
    reasonIfUnavailable?: string;
  }) => Promise<void>;
  onGenerateSummary: () => Promise<void>;
}

export const ReportsEvaluationView: React.FC<ReportsEvaluationViewProps> = ({
  bundle,
  onUploadGroundTruth,
  onClearGroundTruth,
  onLogExport,
  onGenerateSummary,
}) => {
  const [gtError, setGtError] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [exportTone, setExportTone] = useState<'info' | 'warning'>('info');
  const [generatingBrief, setGeneratingBrief] = useState(false);

  const evalRes = bundle.accuracyEvaluation;
  const geoExport = buildDetectionsGeoJson(
    bundle.mission,
    bundle.detections,
    bundle.damageAssessments,
    bundle.georeferences
  );
  const csvExport = buildDetectionsCsv(
    bundle.mission,
    bundle.detections,
    bundle.damageAssessments,
    bundle.georeferences
  );
  const dmgCsvExport = buildDamageAssessmentCsv(
    bundle.mission,
    bundle.damageAssessments,
    bundle.detections,
    bundle.georeferences
  );
  const priorityCsvExport = buildPriorityAndResponseCsv(
    bundle.mission,
    bundle.priorityZones,
    bundle.recommendations
  );
  const gtCsvExport = buildGroundTruthEvaluationCsv(evalRes);

  const gtRecallPct =
    evalRes.groundTruthCount > 0 ? Math.round((evalRes.matchedCount / evalRes.groundTruthCount) * 100) : null;
  const predMatchPct =
    evalRes.georeferencedPredictionCount > 0
      ? Math.round((evalRes.matchedCount / evalRes.georeferencedPredictionCount) * 100)
      : null;

  const triggerDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleGroundTruthFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setGtError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const isGeoJson = file.name.toLowerCase().endsWith('.geojson') || file.name.toLowerCase().endsWith('.json');
      await onUploadGroundTruth({
        format: isGeoJson ? 'geojson' : 'csv',
        content: text,
      });
    } catch (err) {
      setGtError(err instanceof Error ? err.message : 'Failed to read file.');
    }
  };

  const downloadGeoJson = async () => {
    setExportMsg(null);
    if (!geoExport.available || !geoExport.geojson) {
      setExportTone('warning');
      setExportMsg(geoExport.reason || 'GeoJSON unavailable.');
      await onLogExport({
        format: 'geojson',
        status: 'unavailable',
        recordCount: 0,
        excludedCount: geoExport.excludedCount,
        reasonIfUnavailable: geoExport.reason,
      });
      return;
    }
    triggerDownload(
      JSON.stringify(geoExport.geojson, null, 2),
      `${bundle.mission.id}_detections.geojson`,
      'application/geo+json'
    );
    setExportTone('info');
    setExportMsg(`Downloaded GeoJSON (${geoExport.recordCount} items).`);
    await onLogExport({
      format: 'geojson',
      status: 'ready',
      recordCount: geoExport.recordCount,
      excludedCount: geoExport.excludedCount,
    });
  };

  const downloadCsvReport = async (
    result: { available: boolean; reason?: string; recordCount: number; csvContent: string | null },
    filename: string,
    label: string
  ) => {
    setExportMsg(null);
    if (!result.available || !result.csvContent) {
      setExportTone('warning');
      setExportMsg(result.reason || `${label} unavailable.`);
      await onLogExport({
        format: 'csv',
        status: 'unavailable',
        recordCount: 0,
        excludedCount: 0,
        reasonIfUnavailable: result.reason,
      });
      return;
    }
    triggerDownload(result.csvContent, filename, 'text/csv;charset=utf-8');
    setExportTone('info');
    setExportMsg(`Downloaded ${label} (${result.recordCount} rows).`);
    await onLogExport({
      format: 'csv',
      status: 'ready',
      recordCount: result.recordCount,
      excludedCount: 0,
    });
  };

  const downloadMissionReportJson = async () => {
    const report = buildMissionReportJson(bundle);
    triggerDownload(
      JSON.stringify(report, null, 2),
      `${bundle.mission.id}_mission_report.json`,
      'application/json'
    );
    setExportTone('info');
    setExportMsg('Downloaded Mission Report JSON.');
    await onLogExport({
      format: 'mission_report',
      status: 'ready',
      recordCount: bundle.detections.length + bundle.priorityZones.length + bundle.recommendations.length,
      excludedCount: 0,
    });
  };

  const errorChartData = evalRes.matches.map((m) => ({
    id: m.detectionId.replace('det_', ''),
    errorMeters: m.errorMeters,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[#064E3B]">Reports &amp; Export</h2>
        <p className="text-sm text-[#3F5A4E]">Download mission files, check accuracy, and generate a summary brief.</p>
      </div>

      {/* Accuracy Card (Green) */}
      <section aria-labelledby="accuracy-eval-heading" className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h3 id="accuracy-eval-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
            <Target className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            <span>Location Accuracy (Target ≤ 10 m)</span>
          </h3>
          <StatusLabel
            tone={
              evalRes.status === 'not_evaluated'
                ? 'neutral'
                : evalRes.meetsTarget
                  ? 'success'
                  : 'warning'
            }
            label={
              evalRes.status === 'not_evaluated'
                ? 'Not Evaluated'
                : evalRes.meetsTarget
                  ? 'Target ≤ 10 m Met'
                  : 'Exceeds 10 m'
            }
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 border border-[#A7F3D0] bg-white rounded-lg p-3 text-xs">
          <label className="h-9 inline-flex items-center gap-2 px-3 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#DCFCE7] text-[#064E3B] font-semibold cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
            <span>Upload Ground Truth</span>
            <input type="file" accept=".csv,.geojson,.json" onChange={handleGroundTruthFile} className="sr-only" />
          </label>

          {bundle.mission.isDemo && (
            <button
              type="button"
              onClick={() => onUploadGroundTruth({ mode: 'synthetic_demo_sample' })}
              className="h-9 px-3 rounded-md border border-[#FCD34D] bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#78350F] font-medium"
            >
              Load Demo Sample
            </button>
          )}

          {bundle.groundTruth.length > 0 && (
            <button
              type="button"
              onClick={() => onClearGroundTruth()}
              className="h-9 inline-flex items-center gap-1 px-3 rounded-md border border-[#A7F3D0] bg-white hover:bg-[#ECFDF5] text-[#3F5A4E]"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}

          <span className="sm:ml-auto text-[#3F5A4E]">
            Columns: <code className="text-[#064E3B]">id,class,lat,lon,timestamp</code>
          </span>
        </div>

        {gtError && (
          <AlertNotice tone="danger" title="File Error">
            {gtError}
          </AlertNotice>
        )}

        {evalRes.status === 'not_evaluated' ? (
          <div className="border border-dashed border-[#86EFAC] bg-white rounded-lg p-6 text-center space-y-1">
            <p className="text-sm font-semibold text-[#064E3B]">{evalRes.message}</p>
            <p className="text-xs text-[#3F5A4E]">Upload a CSV or GeoJSON ground-truth file to measure error.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              {[
                ['Mean Error', evalRes.meanPositionalErrorMeters !== null ? `${evalRes.meanPositionalErrorMeters} m` : 'N/A'],
                ['Median', evalRes.medianPositionalErrorMeters !== null ? `${evalRes.medianPositionalErrorMeters} m` : 'N/A'],
                ['RMSE', evalRes.rmseMeters !== null ? `${evalRes.rmseMeters} m` : 'N/A'],
                ['P90 / Max', evalRes.p90ErrorMeters !== null ? `${evalRes.p90ErrorMeters} / ${evalRes.maxErrorMeters} m` : 'N/A'],
                ['GT Match', gtRecallPct !== null ? `${gtRecallPct}%` : 'N/A'],
                ['Pred Match', predMatchPct !== null ? `${predMatchPct}%` : 'N/A'],
              ].map(([label, val]) => (
                <div key={label} className="border border-[#A7F3D0] rounded-lg p-3 bg-white">
                  <p className="text-[11px] text-[#3F5A4E]">{label}</p>
                  <p className="text-sm font-mono font-semibold text-[#064E3B] mt-0.5">{val}</p>
                </div>
              ))}
            </div>

            {errorChartData.length > 0 && (
              <div className="h-44 w-full bg-white rounded-lg border border-[#A7F3D0] p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={errorChartData} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                    <XAxis dataKey="id" tick={{ fill: '#3F5A4E', fontSize: 11 }} axisLine={{ stroke: '#A7F3D0' }} />
                    <YAxis tick={{ fill: '#3F5A4E', fontSize: 11 }} axisLine={{ stroke: '#A7F3D0' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#A7F3D0',
                        fontSize: 12,
                        color: '#064E3B',
                      }}
                    />
                    <ReferenceLine
                      y={10}
                      stroke="#15803D"
                      strokeDasharray="4 4"
                      label={{ value: '10m Target', fill: '#15803D', fontSize: 11 }}
                    />
                    <Bar dataKey="errorMeters" fill="#10B981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Downloads + Brief Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section aria-labelledby="exports-heading" className="xl:col-span-6 border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6 space-y-4">
          <h3 id="exports-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
            <Download className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            <span>Download Files</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={downloadGeoJson}
              className="h-10 inline-flex items-center justify-center gap-2 px-3 text-xs font-semibold rounded-lg bg-[#15803D] hover:bg-[#166534] text-white"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Detections GeoJSON ({geoExport.recordCount})</span>
            </button>

            <button
              type="button"
              onClick={() =>
                downloadCsvReport(csvExport, `${bundle.mission.id}_detections.csv`, 'Detections CSV')
              }
              className="h-10 inline-flex items-center justify-center gap-2 px-3 text-xs font-semibold rounded-lg border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] text-[#064E3B]"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
              <span>Detections CSV ({csvExport.recordCount})</span>
            </button>

            <button
              type="button"
              onClick={() =>
                downloadCsvReport(
                  dmgCsvExport,
                  `${bundle.mission.id}_damage_assessments.csv`,
                  'Damage CSV'
                )
              }
              className="h-10 inline-flex items-center justify-center gap-2 px-3 text-xs font-semibold rounded-lg border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] text-[#064E3B]"
            >
              <FileText className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
              <span>Damage CSV ({dmgCsvExport.recordCount})</span>
            </button>

            <button
              type="button"
              onClick={() =>
                downloadCsvReport(
                  priorityCsvExport,
                  `${bundle.mission.id}_priority_response.csv`,
                  'Priority Plan CSV'
                )
              }
              className="h-10 inline-flex items-center justify-center gap-2 px-3 text-xs font-semibold rounded-lg border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] text-[#064E3B]"
            >
              <FileText className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
              <span>Priority Plan CSV ({priorityCsvExport.recordCount})</span>
            </button>

            <button
              type="button"
              onClick={() =>
                downloadCsvReport(
                  gtCsvExport,
                  `${bundle.mission.id}_ground_truth_accuracy.csv`,
                  'Accuracy CSV'
                )
              }
              className="h-10 inline-flex items-center justify-center gap-2 px-3 text-xs font-semibold rounded-lg border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] text-[#064E3B]"
            >
              <Target className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
              <span>Accuracy CSV ({gtCsvExport.recordCount})</span>
            </button>

            <button
              type="button"
              onClick={downloadMissionReportJson}
              className="h-10 inline-flex items-center justify-center gap-2 px-3 text-xs font-semibold rounded-lg border border-[#15803D] bg-white hover:bg-[#DCFCE7] text-[#064E3B]"
            >
              <FileJson className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
              <span>Full Report JSON</span>
            </button>
          </div>

          {exportMsg && (
            <AlertNotice tone={exportTone} title="Download">
              {exportMsg}
            </AlertNotice>
          )}
        </section>

        <section aria-labelledby="brief-heading" className="xl:col-span-6 border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 id="brief-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
              <span>Situation Summary</span>
            </h3>
            <button
              type="button"
              disabled={generatingBrief}
              onClick={async () => {
                setGeneratingBrief(true);
                try {
                  await onGenerateSummary();
                } finally {
                  setGeneratingBrief(false);
                }
              }}
              className="h-9 px-3 text-xs font-semibold rounded-md bg-[#15803D] hover:bg-[#166534] text-white disabled:opacity-50"
            >
              {generatingBrief ? 'Generating...' : 'Generate Brief'}
            </button>
          </div>

          {!bundle.briefSummary ? (
            <p className="text-xs text-[#3F5A4E] py-6 text-center bg-white rounded-lg border border-[#A7F3D0]">
              Click &ldquo;Generate Brief&rdquo; to create a short summary.
            </p>
          ) : (
            <div className="space-y-3 text-xs bg-white border border-[#A7F3D0] rounded-lg p-4">
              <p className="text-sm text-[#0F291E] leading-relaxed">{bundle.briefSummary.executiveSummary}</p>
              {bundle.briefSummary.keyFindings.length > 0 && (
                <ul className="list-disc pl-4 space-y-0.5 text-[#064E3B]">
                  {bundle.briefSummary.keyFindings.map((k, i) => (
                    <li key={i}>{k}</li>
                  ))}
                </ul>
              )}
              {bundle.briefSummary.criticalGaps.length > 0 && (
                <ul className="list-disc pl-4 space-y-0.5 text-[#B45309]">
                  {bundle.briefSummary.criticalGaps.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
