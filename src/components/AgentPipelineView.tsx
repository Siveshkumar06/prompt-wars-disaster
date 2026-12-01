import { ArrowDown, GitBranch, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import React, { useState } from 'react';
import type { AgentName, MissionBundle } from '../shared/types';
import { AlertNotice, severityToTone, StatusLabel } from './StatusBadge';

interface AgentPipelineViewProps {
  bundle: MissionBundle;
  runningWorkflow: boolean;
  onRunWorkflow: (options?: { retryFromStep?: AgentName; simulateFailureAtStep?: AgentName }) => Promise<void>;
}

const ORDERED_AGENTS: AgentName[] = [
  'Data & Metadata Validation Agent',
  'Image Interpretation Agent',
  'Damage Assessment Agent',
  'Georeferencing Agent',
  'Spatial Reasoning & Accessibility Agent',
  'Prioritisation Agent',
  'Response Planning Agent',
];

export const AgentPipelineView: React.FC<AgentPipelineViewProps> = ({
  bundle,
  runningWorkflow,
  onRunWorkflow,
}) => {
  const [simFailStep, setSimFailStep] = useState<AgentName | ''>('');

  const runByName = new Map(bundle.agentRuns.map((r) => [r.agentName, r]));
  const humanPending = bundle.recommendations.filter((r) => r.reviewStatus === 'draft').length;

  return (
    <div className="space-y-6">
      <div className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#064E3B] flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            <span>3. AI Analysis</span>
          </h2>
          <p className="text-sm text-[#3F5A4E] mt-0.5">
            Run the 7-step workflow to inspect data, detect damage, and draft response plans.
          </p>
        </div>

        <button
          type="button"
          disabled={runningWorkflow || bundle.assets.length === 0}
          onClick={() =>
            onRunWorkflow(simFailStep ? { simulateFailureAtStep: simFailStep } : undefined)
          }
          className="h-10 inline-flex items-center gap-2 px-5 text-xs font-semibold rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{runningWorkflow ? 'Running...' : 'Run AI Workflow'}</span>
        </button>
      </div>

      {bundle.assets.length === 0 && (
        <AlertNotice tone="warning" title="Add Data First">
          Upload files in Step 2 before running analysis.
        </AlertNotice>
      )}

      {/* Pipeline Cards (Green) */}
      <div className="space-y-2.5">
        {ORDERED_AGENTS.map((agentName, idx) => {
          const run = runByName.get(agentName);
          const status = run?.status ?? 'Queued';

          return (
            <React.Fragment key={agentName}>
              <article
                aria-label={`${agentName} ${status}`}
                className={`border rounded-xl p-4 bg-[#ECFDF5] ${
                  status === 'Failed'
                    ? 'border-[#FCA5A5]'
                    : status === 'Warning'
                      ? 'border-[#FCD34D]'
                      : 'border-[#A7F3D0]'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-xs text-[#3F5A4E]">0{idx + 1}.</span>
                    <h3 className="text-sm font-semibold text-[#064E3B]">{agentName}</h3>
                    <StatusLabel tone={severityToTone(status)} label={status} spinning={status === 'Running'} />
                  </div>

                  <div className="flex items-center gap-3 text-xs text-[#3F5A4E] font-mono">
                    {run?.durationMs !== null && run?.durationMs !== undefined && (
                      <span>{run.durationMs} ms</span>
                    )}
                    {run && (status === 'Failed' || status === 'Warning' || status === 'Completed') && (
                      <button
                        type="button"
                        disabled={runningWorkflow}
                        onClick={() => onRunWorkflow({ retryFromStep: agentName })}
                        className="h-8 inline-flex items-center gap-1 px-2.5 rounded-md border border-[#A7F3D0] bg-white hover:bg-[#DCFCE7] text-[#064E3B] font-sans font-medium"
                      >
                        <RotateCcw className="w-3 h-3 text-[#15803D]" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                    )}
                  </div>
                </div>

                {!run ? (
                  <p className="text-xs text-[#3F5A4E] mt-1">Waiting to run.</p>
                ) : (
                  <div className="mt-2 space-y-2 text-xs">
                    <p className="text-[#0F291E] bg-white border border-[#A7F3D0] rounded-lg p-2.5">
                      {run.outputSummary}
                    </p>

                    {run.errorMessage && (
                      <AlertNotice tone="danger" title="Step Failed">
                        {run.errorMessage}
                      </AlertNotice>
                    )}

                    {run.warnings.length > 0 && (
                      <ul className="space-y-1 text-[#78350F] bg-[#FFFBEB] border border-[#FCD34D] rounded-md p-2.5">
                        {run.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    )}

                    <details className="text-[11px] text-[#3F5A4E]">
                      <summary className="cursor-pointer hover:text-[#064E3B] font-medium">
                        Details
                      </summary>
                      <div className="mt-1.5 p-2.5 rounded bg-white border border-[#A7F3D0] space-y-1">
                        <p><strong>Input:</strong> {run.inputSummary}</p>
                        {run.uncertaintyNote && <p><strong>Note:</strong> {run.uncertaintyNote}</p>}
                      </div>
                    </details>
                  </div>
                )}
              </article>

              <div className="flex justify-center" aria-hidden="true">
                <ArrowDown className="w-4 h-4 text-[#15803D]" />
              </div>
            </React.Fragment>
          );
        })}

        {/* Human Review Gate */}
        <article className="border border-[#15803D] bg-[#ECFDF5] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#064E3B] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
              <span>08. Human Approval Required</span>
            </h3>
            <p className="text-xs text-[#3F5A4E]">
              Review and approve draft plans in Step 5 before taking action.
            </p>
          </div>
          <StatusLabel
            tone={bundle.recommendations.length === 0 ? 'neutral' : humanPending > 0 ? 'warning' : 'success'}
            label={
              bundle.recommendations.length === 0
                ? 'No Drafts Yet'
                : humanPending > 0
                  ? `${humanPending} Pending`
                  : 'All Reviewed'
            }
          />
        </article>
      </div>

      <details className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5">
        <summary className="cursor-pointer text-sm font-semibold text-[#064E3B]">
          Advanced: Test Failure Recovery &amp; History ({bundle.auditLog.length})
        </summary>
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-lg bg-white border border-[#A7F3D0] text-xs">
            <label htmlFor="sim-fail-select" className="font-medium text-[#064E3B]">
              Simulate failure at step:
            </label>
            <select
              id="sim-fail-select"
              value={simFailStep}
              onChange={(e) => setSimFailStep(e.target.value as AgentName | '')}
              className="h-9 px-2.5 bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#064E3B]"
            >
              <option value="">None (Normal Run)</option>
              {ORDERED_AGENTS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>

          <div className="divide-y divide-[#DCFCE7] max-h-60 overflow-y-auto bg-white border border-[#A7F3D0] rounded-lg p-3">
            {bundle.auditLog.map((entry) => (
              <div
                key={entry.id}
                className="py-2 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <span className="font-mono font-semibold text-[#15803D]">{entry.action}</span>
                  <span className="text-[#3F5A4E]"> · {entry.details}</span>
                </div>
                <span className="font-mono text-[11px] text-[#3F5A4E] shrink-0">
                  {entry.timestamp.slice(0, 19)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </details>
    </div>
  );
};
