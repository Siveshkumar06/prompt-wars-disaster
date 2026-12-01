import { CheckCircle2, Edit3, ShieldAlert, Truck, XCircle } from 'lucide-react';
import React, { useState } from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { MissionBundle, ResponseRecommendation, UserRole } from '../shared/types';
import { AlertNotice, severityToTone, StatusLabel } from './StatusBadge';

interface ResponsePlanningViewProps {
  bundle: MissionBundle;
  role: UserRole;
  onEditRecommendation: (
    recId: string,
    payload: {
      recommendedAction: string;
      routeSummary: string;
      rationale: string;
      suppliesSuggested: string[];
    }
  ) => Promise<void>;
  onReviewRecommendation: (
    recId: string,
    decision: 'approved' | 'rejected',
    reviewerNotes: string
  ) => Promise<void>;
}

export const ResponsePlanningView: React.FC<ResponsePlanningViewProps> = ({
  bundle,
  role,
  onEditRecommendation,
  onReviewRecommendation,
}) => {
  const [editingRec, setEditingRec] = useState<ResponseRecommendation | null>(null);
  const [editAction, setEditAction] = useState('');
  const [editRoute, setEditRoute] = useState('');
  const [editRationale, setEditRationale] = useState('');
  const [editSupplies, setEditSupplies] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const canApprove = role === 'incident_commander' || role === 'administrator';

  const startEdit = (rec: ResponseRecommendation) => {
    setEditingRec(rec);
    setEditAction(rec.recommendedAction);
    setEditRoute(rec.routeSummary);
    setEditRationale(rec.rationale);
    setEditSupplies(rec.suppliesSuggested.join(', '));
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRec) return;
    setActionError(null);
    try {
      await onEditRecommendation(editingRec.id, {
        recommendedAction: editAction,
        routeSummary: editRoute,
        rationale: editRationale,
        suppliesSuggested: editSupplies
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setEditingRec(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save edit.');
    }
  };

  const priorityChartData = bundle.priorityZones.map((z) => ({
    name: z.name.replace(/Priority Sector /, 'S'),
    score: z.priorityScore,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[#064E3B]">5. Response Plan</h2>
        <p className="text-sm text-[#3F5A4E]">Check priority areas and approve or edit suggested response drafts.</p>
      </div>

      <AlertNotice tone="warning" title="Human Review Required">
        Plans stay as drafts until approved by an Incident Commander or Administrator. Nothing is dispatched automatically.
      </AlertNotice>

      {actionError && (
        <AlertNotice tone="danger" title="Action Blocked">
          {actionError}
        </AlertNotice>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Priority Areas Card */}
        <section
          aria-labelledby="priority-explain-heading"
          className="xl:col-span-7 border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 id="priority-explain-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#D97706]" aria-hidden="true" />
              <span>Priority Areas ({bundle.priorityZones.length})</span>
            </h3>
            <span className="text-xs text-[#3F5A4E]">Score 0–100</span>
          </div>

          {bundle.priorityZones.length === 0 ? (
            <p className="text-sm text-[#3F5A4E] py-6 text-center bg-white rounded-lg border border-[#A7F3D0]">
              Run Step 3 (AI Analysis) first.
            </p>
          ) : (
            <>
              <div className="h-40 w-full bg-white rounded-lg border border-[#A7F3D0] p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={priorityChartData} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                    <XAxis dataKey="name" tick={{ fill: '#3F5A4E', fontSize: 11 }} axisLine={{ stroke: '#A7F3D0' }} />
                    <YAxis domain={[0, 100]} tick={{ fill: '#3F5A4E', fontSize: 11 }} axisLine={{ stroke: '#A7F3D0' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#A7F3D0',
                        fontSize: 12,
                        color: '#064E3B',
                      }}
                    />
                    <Bar dataKey="score" fill="#15803D" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-3">
                {bundle.priorityZones.map((zone) => (
                  <div key={zone.id} className="border border-[#A7F3D0] rounded-lg p-4 bg-white space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#064E3B]">{zone.name}</span>
                        <StatusLabel tone={severityToTone(zone.priorityTier)} label={zone.priorityTier} />
                      </div>
                      <span className="font-mono text-sm font-semibold text-[#064E3B]">
                        {zone.priorityScore} / 100
                      </span>
                    </div>

                    <p className="text-xs text-[#3F5A4E]">{zone.accessSummary}</p>

                    <details className="pt-1 text-xs">
                      <summary className="cursor-pointer font-medium text-[#15803D] hover:underline">
                        Score Breakdown
                      </summary>
                      <div className="overflow-x-auto mt-2 bg-[#F0FDF4] rounded border border-[#A7F3D0] p-2">
                        <table className="w-full text-left text-[11px]">
                          <thead>
                            <tr className="border-b border-[#A7F3D0] text-[#064E3B]">
                              <th className="py-1 pr-2">Factor</th>
                              <th className="py-1 pr-2">Evidence</th>
                              <th className="py-1 text-right">Points</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#DCFCE7]">
                            {zone.factors.map((f) => (
                              <tr key={f.name}>
                                <td className="py-1 pr-2 text-[#064E3B]">{f.name}</td>
                                <td className={`py-1 pr-2 ${f.missing ? 'text-[#B45309]' : 'text-[#3F5A4E]'}`}>
                                  {f.rawValueLabel}
                                </td>
                                <td className="py-1 text-right font-mono text-[#064E3B]">
                                  {f.missing ? 'Missing' : `+${f.contribution}`}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Available Resources Card */}
        <section
          aria-labelledby="resources-heading"
          className="xl:col-span-5 border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-5"
        >
          <h3 id="resources-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2 mb-4">
            <Truck className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            <span>Response Teams ({bundle.resources.length})</span>
          </h3>
          {bundle.resources.length === 0 ? (
            <div className="border border-dashed border-[#86EFAC] bg-white rounded-lg p-6 text-center text-xs text-[#3F5A4E]">
              No teams added yet. Upload a Response Resources CSV in Step 2.
            </div>
          ) : (
            <div className="space-y-2.5">
              {bundle.resources.map((res) => (
                <div key={res.id} className="p-3 rounded-lg bg-white border border-[#A7F3D0] text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#064E3B]">{res.name}</span>
                    <StatusLabel tone={severityToTone(res.availability)} label={res.availability} />
                  </div>
                  <p className="text-[#3F5A4E]">
                    {res.resourceType} · {res.capacityLabel}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recommendations Card */}
      <section aria-labelledby="recs-heading" className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="recs-heading" className="text-base font-semibold text-[#064E3B]">
            Suggested Plans ({bundle.recommendations.length})
          </h3>
          {!canApprove && (
            <span className="text-xs text-[#B45309] font-medium">
              Switch Role to Incident Commander (top right) to Approve/Reject.
            </span>
          )}
        </div>

        {bundle.recommendations.length === 0 ? (
          <p className="text-sm text-[#3F5A4E] py-6 text-center bg-white rounded-lg border border-[#A7F3D0]">
            Run Step 3 (AI Analysis) to generate response suggestions.
          </p>
        ) : (
          <div className="space-y-4">
            {bundle.recommendations.map((rec) => (
              <article key={rec.id} className="border border-[#A7F3D0] rounded-lg p-4 bg-white space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h4 className="text-sm font-semibold text-[#064E3B]">{rec.recommendedAction}</h4>
                      <StatusLabel tone={severityToTone(rec.reviewStatus)} label={rec.reviewStatus.toUpperCase()} />
                    </div>
                    <p className="text-xs text-[#3F5A4E] mt-0.5">
                      Area: {rec.priorityZoneName} · <span className="font-mono text-[#064E3B]">{rec.targetLocationLabel}</span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => startEdit(rec)}
                    className="h-8 inline-flex items-center gap-1 px-3 text-xs font-medium rounded-md border border-[#A7F3D0] bg-[#ECFDF5] hover:bg-[#DCFCE7] text-[#064E3B]"
                  >
                    <Edit3 className="w-3 h-3 text-[#15803D]" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-[#F0FDF4] p-3 rounded border border-[#A7F3D0]">
                  <div>
                    <p className="text-[#064E3B] font-semibold">Route</p>
                    <p className="text-[#3F5A4E] mt-0.5">{rec.routeSummary}</p>
                  </div>
                  <div>
                    <p className="text-[#064E3B] font-semibold">Supplies</p>
                    <p className="text-[#3F5A4E] mt-0.5">{rec.suppliesSuggested.join(' · ')}</p>
                  </div>
                </div>

                <p className="text-xs text-[#0F291E]">{rec.rationale}</p>

                {rec.reviewedByRole && (
                  <p className="text-xs text-[#3F5A4E] font-mono">
                    Reviewed by {rec.reviewedByRole}
                    {rec.reviewerNotes ? ` — "${rec.reviewerNotes}"` : ''}
                  </p>
                )}

                <div className="pt-3 border-t border-[#DCFCE7] flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    type="text"
                    aria-label={`Review note for ${rec.id}`}
                    placeholder="Add review note..."
                    value={reviewNotes[rec.id] ?? ''}
                    onChange={(e) => setReviewNotes({ ...reviewNotes, [rec.id]: e.target.value })}
                    className="flex-1 h-9 px-3 text-xs bg-[#F0FDF4] border border-[#A7F3D0] rounded-md text-[#0F291E]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canApprove}
                      onClick={async () => {
                        setActionError(null);
                        try {
                          await onReviewRecommendation(rec.id, 'approved', reviewNotes[rec.id] ?? '');
                        } catch (err) {
                          setActionError(err instanceof Error ? err.message : 'Approval failed.');
                        }
                      }}
                      className="h-9 inline-flex items-center gap-1.5 px-4 text-xs font-semibold rounded-md bg-[#15803D] hover:bg-[#166534] disabled:opacity-40 disabled:cursor-not-allowed text-white"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canApprove}
                      onClick={async () => {
                        setActionError(null);
                        try {
                          await onReviewRecommendation(rec.id, 'rejected', reviewNotes[rec.id] ?? '');
                        } catch (err) {
                          setActionError(err instanceof Error ? err.message : 'Rejection failed.');
                        }
                      }}
                      className="h-9 inline-flex items-center gap-1.5 px-4 text-xs font-semibold rounded-md bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-40 disabled:cursor-not-allowed text-white"
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {editingRec && (
          <form onSubmit={saveEdit} className="border border-[#15803D] bg-white rounded-lg p-5 space-y-3 text-xs">
            <h4 className="text-sm font-semibold text-[#064E3B]">Edit Plan</h4>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">Action</label>
              <input
                type="text"
                value={editAction}
                onChange={(e) => setEditAction(e.target.value)}
                className="w-full h-9 px-3 bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
              />
            </div>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">Route</label>
              <input
                type="text"
                value={editRoute}
                onChange={(e) => setEditRoute(e.target.value)}
                className="w-full h-9 px-3 bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
              />
            </div>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">Supplies (comma-separated)</label>
              <input
                type="text"
                value={editSupplies}
                onChange={(e) => setEditSupplies(e.target.value)}
                className="w-full h-9 px-3 bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
              />
            </div>
            <div>
              <label className="block text-[#064E3B] font-semibold mb-1">Reason</label>
              <textarea
                rows={2}
                value={editRationale}
                onChange={(e) => setEditRationale(e.target.value)}
                className="w-full p-2.5 bg-[#F0FDF4] border border-[#A7F3D0] rounded text-[#0F291E]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingRec(null)}
                className="h-9 px-3 rounded border border-[#A7F3D0] bg-white text-[#3F5A4E]"
              >
                Cancel
              </button>
              <button type="submit" className="h-9 px-4 rounded bg-[#15803D] hover:bg-[#166534] text-white font-semibold">
                Save
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
};
