import { KeyRound, Lock, Server, Shield } from 'lucide-react';
import React, { useState } from 'react';
import type { SystemCapabilities, UserRole } from '../shared/types';
import { AlertNotice, StatusLabel } from './StatusBadge';

interface SettingsStatusViewProps {
  capabilities: SystemCapabilities | null;
  role: UserRole;
  onSwitchRole: (role: UserRole, passcode?: string) => Promise<void>;
}

export const SettingsStatusView: React.FC<SettingsStatusViewProps> = ({
  capabilities,
  role,
  onSwitchRole,
}) => {
  const [targetRole, setTargetRole] = useState<UserRole>(role);
  const [passcode, setPasscode] = useState('');
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [authErr, setAuthErr] = useState<string | null>(null);

  const handleRoleChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthMsg(null);
    setAuthErr(null);
    try {
      await onSwitchRole(targetRole, passcode || undefined);
      setAuthMsg(`Switched role to ${targetRole}.`);
      setPasscode('');
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : 'Role switch failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[#064E3B]">Settings</h2>
        <p className="text-sm text-[#3F5A4E]">Check active AI sources and switch user permissions.</p>
      </div>

      {/* System Status Card */}
      <section aria-labelledby="model-status-heading" className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6 space-y-4">
        <h3 id="model-status-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
          <Server className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
          <span>System Status</span>
        </h3>

        {!capabilities ? (
          <p className="text-xs text-[#3F5A4E]">Loading...</p>
        ) : (
          <div className="space-y-2.5 text-xs">
            <div className="p-3 rounded-lg bg-white border border-[#A7F3D0] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="font-semibold text-[#064E3B]">Vision Detection Model</span>
              <StatusLabel
                tone={capabilities.visionModelConfigured ? 'success' : 'warning'}
                label={capabilities.visionModelConfigured ? 'External Endpoint' : 'Demo / Manual'}
              />
            </div>

            <div className="p-3 rounded-lg bg-white border border-[#A7F3D0] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="font-semibold text-[#064E3B]">Situation Summary (Gemini)</span>
              <StatusLabel
                tone={capabilities.geminiConfigured ? 'success' : 'neutral'}
                label={capabilities.geminiConfigured ? 'Configured' : 'Template Fallback'}
              />
            </div>

            <div className="p-3 rounded-lg bg-white border border-[#A7F3D0] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="font-semibold text-[#064E3B]">Street Basemap</span>
              <StatusLabel tone="success" label="OpenStreetMap (No Key)" />
            </div>

            <div className="p-3 rounded-lg bg-white border border-[#A7F3D0] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="font-semibold text-[#064E3B]">Live Satellite / ISRO Feed</span>
              <StatusLabel tone="neutral" label="Offline Prototype" />
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section aria-labelledby="rbac-heading" className="xl:col-span-6 border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6 space-y-4">
          <h3 id="rbac-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            <span>Switch Role</span>
          </h3>

          {authErr && (
            <AlertNotice tone="danger" title="Error">
              {authErr}
            </AlertNotice>
          )}
          {authMsg && (
            <AlertNotice tone="info" title="Updated">
              {authMsg}
            </AlertNotice>
          )}

          <form onSubmit={handleRoleChange} className="space-y-3 text-xs">
            <div>
              <label htmlFor="role-select" className="block text-[#064E3B] mb-1 font-semibold">
                Role
              </label>
              <select
                id="role-select"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value as UserRole)}
                className="w-full h-10 px-3 bg-white border border-[#A7F3D0] rounded-md text-[#0F291E]"
              >
                <option value="analyst">Analyst (Upload, Run AI, Export)</option>
                <option value="incident_commander">Incident Commander (+ Approve Plans)</option>
                <option value="administrator">Administrator (+ Delete Missions)</option>
              </select>
            </div>

            {capabilities?.authMode === 'passcode_protected' &&
              (targetRole === 'incident_commander' || targetRole === 'administrator') && (
                <div>
                  <label htmlFor="admin-passcode" className="block text-[#064E3B] mb-1 font-semibold">
                    Passcode
                  </label>
                  <input
                    id="admin-passcode"
                    type="password"
                    required
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    className="w-full h-10 px-3 bg-white border border-[#A7F3D0] rounded-md text-[#0F291E]"
                  />
                </div>
              )}

            <button
              type="submit"
              className="h-10 inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white font-semibold"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Apply Role</span>
            </button>
          </form>
        </section>

        <section aria-labelledby="privacy-heading" className="xl:col-span-6 border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-6 space-y-4">
          <h3 id="privacy-heading" className="text-base font-semibold text-[#064E3B] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            <span>Permissions &amp; Data Policy</span>
          </h3>
          <p className="text-xs text-[#3F5A4E] leading-relaxed">
            Uploaded files stay private on the server and are deleted permanently when removed.
          </p>
          <div className="overflow-x-auto bg-white rounded-lg border border-[#A7F3D0]">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#A7F3D0] text-[#064E3B] bg-[#F0FDF4]">
                  <th className="py-2 px-3">Action</th>
                  <th className="py-2 px-3">Analyst</th>
                  <th className="py-2 px-3">Commander</th>
                  <th className="py-2 px-3">Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCFCE7] text-[#0F291E]">
                <tr>
                  <td className="py-2 px-3">Upload, Run AI, Export</td>
                  <td className="py-2 px-3 text-[#15803D] font-medium">Yes</td>
                  <td className="py-2 px-3 text-[#15803D] font-medium">Yes</td>
                  <td className="py-2 px-3 text-[#15803D] font-medium">Yes</td>
                </tr>
                <tr>
                  <td className="py-2 px-3">Approve / Reject Plans</td>
                  <td className="py-2 px-3 text-[#64748B]">No</td>
                  <td className="py-2 px-3 text-[#15803D] font-medium">Yes</td>
                  <td className="py-2 px-3 text-[#15803D] font-medium">Yes</td>
                </tr>
                <tr>
                  <td className="py-2 px-3">Delete Missions</td>
                  <td className="py-2 px-3 text-[#64748B]">No</td>
                  <td className="py-2 px-3 text-[#64748B]">No</td>
                  <td className="py-2 px-3 text-[#15803D] font-medium">Yes</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
