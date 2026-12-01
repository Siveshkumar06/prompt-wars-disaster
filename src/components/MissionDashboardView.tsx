import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Compass,
  Database,
  Layers,
  MapPin,
  Play,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import React from 'react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { MissionBundle, SystemCapabilities } from '../shared/types';
import { severityToTone, StatusLabel } from './StatusBadge';

export type NavSection =
  | 'dashboard'
  | 'manage'
  | 'ingestion'
  | 'map'
  | 'agents'
  | 'planning'
  | 'reports'
  | 'settings';

interface MissionDashboardViewProps {
  bundle: MissionBundle;
  allMissions: MissionBundle[];
  capabilities: SystemCapabilities | null;
  runningWorkflow: boolean;
  onSelectMission: (id: string) => void;
  onNavigate: (section: NavSection) => void;
  onRunWorkflow: () => void;
  onResetDemo: () => void;
}

export const MissionDashboardView: React.FC<MissionDashboardViewProps> = ({
  bundle,
  allMissions,
  capabilities,
  runningWorkflow,
  onSelectMission,
  onNavigate,
  onRunWorkflow,
  onResetDemo,
}) => {
  const { mission, assets, detections, georeferences, priorityZones, recommendations, agentRuns } = bundle;

  const georeferencedCount = georeferences.filter((g) => g.latitude !== null && g.longitude !== null).length;
  const severeCount = bundle.damageAssessments.filter((d) => d.severity === 'Severe').length;
  const approvedCount = recommendations.filter((r) => r.reviewStatus === 'approved').length;

  const classCounts = detections.reduce<Record<string, number>>((acc, d) => {
    acc[d.objectClass] = (acc[d.objectClass] || 0) + 1;
    return acc;
  }, {});
  const chartData = Object.entries(classCounts).map(([name, count]) => ({ name, count }));

  const workflowSteps: Array<{
    num: string;
    label: string;
    done: boolean;
    target: NavSection;
  }> = [
    { num: '1', label: 'Create Mission', done: true, target: 'manage' },
    { num: '2', label: 'Add Data', done: assets.length > 0, target: 'ingestion' },
    { num: '3', label: 'Run AI', done: agentRuns.length > 0, target: 'agents' },
    { num: '4', label: 'View Map', done: detections.length > 0, target: 'map' },
    { num: '5', label: 'Plan Response', done: approvedCount > 0, target: 'planning' },
  ];

  const completedAgentCount = agentRuns.filter((r) => r.status === 'Completed' || r.status === 'Warning').length;

  return (
    <div className="space-y-6">
      {/* Simple 5-Step Guide */}
      <nav aria-label="Mission steps" className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-3">
        <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {workflowSteps.map((step) => (
            <li key={step.num}>
              <button
                type="button"
                onClick={() => onNavigate(step.target)}
                className="w-full text-left px-3 py-2.5 rounded-lg border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] transition-colors flex items-center justify-between gap-2"
              >
                <span className="text-xs font-semibold text-[#064E3B] truncate">
                  {step.num}. {step.label}
                </span>
                {step.done && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] shrink-0" aria-label="Done" />
                )}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      {/* Mission Overview Card (Green) */}
      <section className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-semibold text-[#064E3B]">{mission.name}</h2>
              <StatusLabel tone={severityToTone(mission.status)} label={mission.status} spinning={runningWorkflow} />
            </div>
            <p className="text-xs text-[#3F5A4E] flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium text-[#064E3B]">{mission.disasterType}</span>
              <span aria-hidden="true">·</span>
              <span>{mission.affectedRegion}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{mission.crs}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRunWorkflow}
              disabled={runningWorkflow || assets.length === 0}
              className="h-10 inline-flex items-center gap-2 px-4 text-xs font-semibold rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 disabled:cursor-not-allowed text-white transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{agentRuns.length > 0 ? 'Re-run AI' : 'Analyse Mission'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="h-10 inline-flex items-center gap-2 px-4 text-xs font-semibold rounded-lg border border-[#86EFAC] bg-white hover:bg-[#DCFCE7] text-[#064E3B] transition-colors whitespace-nowrap"
            >
              <MapPin className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
              <span>Open Map</span>
            </button>
            {mission.isDemo && (
              <button
                type="button"
                onClick={onResetDemo}
                className="h-10 inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] text-[#064E3B] transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                <span>Reset Demo</span>
              </button>
            )}
          </div>
        </div>

        {/* 4 Key Numbers */}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="p-4 rounded-lg bg-white border border-[#A7F3D0]">
            <p className="text-xs text-[#3F5A4E]">Files Added</p>
            <p className="text-2xl font-semibold font-mono text-[#064E3B] mt-1">{assets.length}</p>
          </div>
          <div className="p-4 rounded-lg bg-white border border-[#A7F3D0]">
            <p className="text-xs text-[#3F5A4E]">Located Objects</p>
            <p className="text-2xl font-semibold font-mono text-[#064E3B] mt-1">
              {georeferencedCount} <span className="text-xs font-normal text-[#3F5A4E]">/ {detections.length}</span>
            </p>
            <p className="text-[11px] text-[#B91C1C] mt-0.5">{severeCount} severe</p>
          </div>
          <div className="p-4 rounded-lg bg-white border border-[#A7F3D0]">
            <p className="text-xs text-[#3F5A4E]">Priority Areas</p>
            <p className="text-2xl font-semibold font-mono text-[#064E3B] mt-1">{priorityZones.length}</p>
            <p className="text-[11px] text-[#3F5A4E] mt-0.5">{approvedCount} approved</p>
          </div>
          <div className="p-4 rounded-lg bg-white border border-[#A7F3D0]">
            <p className="text-xs text-[#3F5A4E]">Accuracy (≤ 10 m)</p>
            <p className="text-lg font-semibold font-mono text-[#064E3B] mt-1">
              {bundle.accuracyEvaluation.meanPositionalErrorMeters !== null
                ? `${bundle.accuracyEvaluation.meanPositionalErrorMeters} m`
                : 'Not evaluated'}
            </p>
            <p className="text-[11px] text-[#3F5A4E] mt-0.5">
              {bundle.accuracyEvaluation.status === 'not_evaluated'
                ? 'No ground truth'
                : bundle.accuracyEvaluation.meetsTarget
                  ? 'Target met'
                  : 'Exceeds 10 m'}
            </p>
          </div>
        </div>

        {capabilities && (
          <p className="text-xs text-[#3F5A4E]">
            <strong className="text-[#064E3B]">Source:</strong>{' '}
            {mission.isDemo ? 'Demo fixtures (offline)' : 'User uploads'} ·{' '}
            {capabilities.visionModelConfigured ? 'External AI model active' : 'Demo / manual detection'}
          </p>
        )}
      </section>

      {/* Priority Areas + Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section
          aria-labelledby="dash-priority-heading"
          className="lg:col-span-7 border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h3 id="dash-priority-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#D97706]" aria-hidden="true" />
              <span>Priority Areas</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('planning')}
              className="text-xs font-semibold text-[#15803D] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>Review Plans</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {priorityZones.length === 0 ? (
            <div className="border border-dashed border-[#86EFAC] bg-white rounded-lg p-6 text-center">
              <p className="text-sm text-[#064E3B] font-medium">No priority areas yet</p>
              <p className="text-xs text-[#3F5A4E] mt-1">Click &ldquo;Analyse Mission&rdquo; above to compute.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {priorityZones.map((zone) => (
                <div
                  key={zone.id}
                  className="p-3.5 rounded-lg bg-white border border-[#A7F3D0] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#064E3B]">{zone.name}</span>
                      <StatusLabel tone={severityToTone(zone.priorityTier)} label={zone.priorityTier} />
                    </div>
                    <p className="text-xs text-[#3F5A4E] mt-0.5">{zone.accessSummary}</p>
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <span className="text-base font-mono font-semibold text-[#064E3B]">
                      {zone.priorityScore}/100
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="dash-analytics-heading" className="lg:col-span-5 space-y-6">
          <div className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5">
            <h3 id="dash-analytics-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2 mb-3">
              <Layers className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
              <span>Detected Objects</span>
            </h3>
            {chartData.length === 0 ? (
              <p className="text-xs text-[#3F5A4E] py-6 text-center bg-white rounded-lg border border-[#A7F3D0]">
                No detections yet.
              </p>
            ) : (
              <div className="h-44 w-full bg-white rounded-lg border border-[#A7F3D0] p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <XAxis dataKey="name" tick={{ fill: '#3F5A4E', fontSize: 11 }} axisLine={{ stroke: '#A7F3D0' }} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: '#3F5A4E', fontSize: 11 }} axisLine={{ stroke: '#A7F3D0' }} tickLine={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#A7F3D0', fontSize: 12, color: '#064E3B' }}
                    />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                      {chartData.map((_, i) => (
                        <Cell key={i} fill={i % 2 === 0 ? '#15803D' : '#10B981'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
                <span>AI Pipeline ({completedAgentCount}/7)</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('agents')}
                className="text-xs font-semibold text-[#15803D] hover:underline"
              >
                View Details
              </button>
            </div>
            {agentRuns.length === 0 ? (
              <p className="text-xs text-[#3F5A4E]">Not run yet.</p>
            ) : (
              <ul className="space-y-1.5 bg-white rounded-lg border border-[#A7F3D0] p-3">
                {agentRuns.map((run) => (
                  <li key={run.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#0F291E] truncate">
                      {run.stepOrder}. {run.agentName.replace(' Agent', '')}
                    </span>
                    <StatusLabel tone={severityToTone(run.status)} label={run.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Missions List */}
      <section aria-labelledby="recent-missions-heading" className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h3 id="recent-missions-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
            <Database className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            <span>All Missions ({allMissions.length})</span>
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('manage')}
            className="text-xs font-semibold text-[#15803D] hover:underline inline-flex items-center gap-1"
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Create / Edit Mission</span>
          </button>
        </div>
        <div className="overflow-x-auto bg-white rounded-lg border border-[#A7F3D0]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#A7F3D0] text-[#064E3B] bg-[#F0FDF4]">
                <th className="py-2.5 px-3 font-semibold">Mission</th>
                <th className="py-2.5 px-3 font-semibold">Type &amp; Area</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                <th className="py-2.5 px-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCFCE7]">
              {allMissions.map((m) => (
                <tr key={m.mission.id} className={m.mission.id === mission.id ? 'bg-[#ECFDF5]' : ''}>
                  <td className="py-2.5 px-3 font-semibold text-[#064E3B]">{m.mission.name}</td>
                  <td className="py-2.5 px-3 text-[#3F5A4E]">
                    {m.mission.disasterType} · {m.mission.affectedRegion}
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusLabel tone={severityToTone(m.mission.status)} label={m.mission.status} />
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => onSelectMission(m.mission.id)}
                      className={`h-8 px-3 rounded-md border font-medium whitespace-nowrap ${
                        m.mission.id === mission.id
                          ? 'border-[#15803D] bg-[#15803D] text-white'
                          : 'border-[#A7F3D0] bg-white text-[#064E3B] hover:bg-[#ECFDF5]'
                      }`}
                    >
                      {m.mission.id === mission.id ? 'Active' : 'Open'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
