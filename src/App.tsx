import {
  Activity,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Compass,
  FileBarChart2,
  FolderKanban,
  LayoutDashboard,
  Map as MapIcon,
  Menu,
  Play,
  Settings,
  UploadCloud,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { AgentPipelineView } from './components/AgentPipelineView';
import { AnalysisMap } from './components/AnalysisMap';
import { DataIngestionView } from './components/DataIngestionView';
import { ManageMissionView } from './components/ManageMissionView';
import { MissionDashboardView, type NavSection } from './components/MissionDashboardView';
import { ReportsEvaluationView } from './components/ReportsEvaluationView';
import { ResponsePlanningView } from './components/ResponsePlanningView';
import { SettingsStatusView } from './components/SettingsStatusView';
import { AlertNotice } from './components/StatusBadge';
import { api } from './lib/api';
import type {
  AgentName,
  MissionBundle,
  SystemCapabilities,
  UserRole,
} from './shared/types';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'manage', label: '1. Missions', icon: FolderKanban },
  { id: 'ingestion', label: '2. Add Data', icon: UploadCloud },
  { id: 'agents', label: '3. AI Analysis', icon: Activity },
  { id: 'map', label: '4. Map & Results', icon: MapIcon },
  { id: 'planning', label: '5. Response Plan', icon: ClipboardCheck },
  { id: 'reports', label: 'Reports & Export', icon: FileBarChart2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [nav, setNav] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [role, setRole] = useState<UserRole>('analyst');
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [missions, setMissions] = useState<MissionBundle[]>([]);
  const [activeMissionId, setActiveMissionId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [runningWorkflow, setRunningWorkflow] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');

  const announce = useCallback((msg: string) => {
    setLiveAnnouncement(msg);
  }, []);

  const bootstrap = useCallback(async () => {
    setLoading(true);
    setGlobalError(null);
    try {
      const caps = await api.getCapabilities();
      setCapabilities(caps);
      await api.createSession('analyst');
      const { missions: loaded } = await api.listMissions();
      setMissions(loaded);
      if (loaded.length > 0) {
        setActiveMissionId((prev) => (loaded.some((m) => m.mission.id === prev) ? prev : loaded[0].mission.id));
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to load missions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const updateBundleInState = useCallback((updated: MissionBundle) => {
    setMissions((prev) => {
      const exists = prev.some((m) => m.mission.id === updated.mission.id);
      if (!exists) return [updated, ...prev];
      return prev.map((m) => (m.mission.id === updated.mission.id ? updated : m));
    });
  }, []);

  const activeBundle = missions.find((m) => m.mission.id === activeMissionId) ?? missions[0] ?? null;

  const handleRunWorkflow = async (options?: {
    retryFromStep?: AgentName;
    simulateFailureAtStep?: AgentName;
  }) => {
    if (!activeBundle) return;
    setRunningWorkflow(true);
    setGlobalError(null);
    announce(`Running workflow for ${activeBundle.mission.name}`);
    try {
      const { bundle } = await api.runWorkflow(activeBundle.mission.id, options);
      updateBundleInState(bundle);
      announce(`Workflow finished: ${bundle.mission.status}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Workflow failed.';
      setGlobalError(msg);
      announce(msg);
    } finally {
      setRunningWorkflow(false);
    }
  };

  const handleSwitchRole = async (nextRole: UserRole, passcode?: string) => {
    const res = await api.createSession(nextRole, passcode);
    setRole(res.role);
    announce(`Role switched to ${res.role}`);
  };

  return (
    <div className="min-h-screen bg-white text-[#0F291E] flex flex-col md:flex-row overflow-x-hidden">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <a
        href="#main-workspace"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:bg-[#15803D] focus:text-white focus:rounded"
      >
        Skip to workspace
      </a>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        aria-label="Main navigation"
        className={`fixed md:sticky top-0 left-0 z-50 h-screen bg-white border-r border-[#A7F3D0] flex flex-col transition-all duration-150 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } ${sidebarCollapsed ? 'md:w-[68px]' : 'w-60'}`}
      >
        <div className="h-14 px-4 border-b border-[#A7F3D0] flex items-center justify-between gap-2 shrink-0">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2 min-w-0">
              <Compass className="w-5 h-5 text-[#15803D] shrink-0" aria-hidden="true" />
              <span className="font-semibold text-sm text-[#064E3B] truncate">AegisEO</span>
            </div>
          )}
          {sidebarCollapsed && (
            <Compass className="w-5 h-5 text-[#15803D] mx-auto" aria-hidden="true" />
          )}
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden p-1.5 rounded text-[#3F5A4E] hover:text-[#064E3B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 py-3 px-2 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = nav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                title={sidebarCollapsed ? item.label : undefined}
                onClick={() => {
                  setNav(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full h-10 flex items-center gap-3 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#15803D] text-white font-semibold'
                    : 'text-[#0F291E] hover:bg-[#ECFDF5] border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-[#15803D]'}`} aria-hidden="true" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-2 border-t border-[#A7F3D0] hidden md:flex justify-end">
          <button
            type="button"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="p-2 rounded text-[#3F5A4E] hover:text-[#064E3B] hover:bg-[#ECFDF5]"
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 bg-white">
        {/* Top Bar */}
        <header className="h-14 border-b border-[#A7F3D0] bg-white px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 rounded-md border border-[#A7F3D0] text-[#064E3B] hover:bg-[#ECFDF5]"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <label htmlFor="top-mission-select" className="text-xs font-medium text-[#3F5A4E] hidden sm:inline whitespace-nowrap">
                Mission:
              </label>
              <select
                id="top-mission-select"
                value={activeBundle?.mission.id ?? ''}
                onChange={(e) => setActiveMissionId(e.target.value)}
                className="h-9 px-2.5 text-xs bg-[#ECFDF5] border border-[#A7F3D0] rounded-md text-[#064E3B] font-medium max-w-[180px] sm:max-w-xs truncate"
              >
                {missions.map((m) => (
                  <option key={m.mission.id} value={m.mission.id}>
                    {m.mission.name} {m.mission.isDemo ? '(Demo)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 text-xs">
              <label htmlFor="top-role-select" className="text-[#3F5A4E] font-medium">
                Role:
              </label>
              <select
                id="top-role-select"
                value={role}
                onChange={async (e) => {
                  const next = e.target.value as UserRole;
                  if (capabilities?.authMode === 'passcode_protected' && next !== 'analyst') {
                    setNav('settings');
                    announce('Elevated role requires passcode in Settings.');
                    return;
                  }
                  try {
                    await handleSwitchRole(next);
                  } catch {
                    setNav('settings');
                  }
                }}
                className="h-9 px-2.5 text-xs bg-[#ECFDF5] border border-[#A7F3D0] rounded-md text-[#064E3B] font-medium"
              >
                <option value="analyst">Analyst</option>
                <option value="incident_commander">Incident Commander</option>
                <option value="administrator">Administrator</option>
              </select>
            </div>

            <button
              type="button"
              disabled={!activeBundle || runningWorkflow || activeBundle.assets.length === 0}
              title={activeBundle?.assets.length === 0 ? 'Add data in Step 2 first' : 'Run AI analysis'}
              onClick={() => handleRunWorkflow()}
              className="h-9 inline-flex items-center gap-1.5 px-4 text-xs font-semibold rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 text-white whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{runningWorkflow ? 'Running...' : 'Analyse'}</span>
            </button>
          </div>
        </header>

        {/* Concise Demo Notice */}
        {activeBundle?.mission.isDemo && (
          <div
            role="region"
            aria-label="Demo mode notice"
            className="bg-[#FFFBEB] border-b border-[#FCD34D] px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#78350F]"
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" aria-hidden="true" />
              <span>
                <strong>Demo Mode:</strong> Simulated imagery &amp; offline GIS data (not live satellite feeds).
              </span>
            </div>
            <button
              type="button"
              onClick={() => setNav('manage')}
              className="underline font-semibold text-[#15803D] hover:text-[#166534] whitespace-nowrap"
            >
              Create Custom Mission
            </button>
          </div>
        )}

        {/* Main Workspace */}
        <main id="main-workspace" className="flex-1 p-4 lg:p-6 max-w-[1400px] w-full mx-auto space-y-6 bg-white">
          {globalError && (
            <AlertNotice tone="danger" title="Error">
              {globalError}
            </AlertNotice>
          )}

          {loading ? (
            <div className="space-y-4" aria-busy="true" aria-label="Loading workspace">
              <div className="h-24 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] animate-pulse" />
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-20 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] animate-pulse" />
                ))}
              </div>
              <div className="h-64 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] animate-pulse" />
            </div>
          ) : !activeBundle ? (
            <div className="border border-[#A7F3D0] bg-[#ECFDF5] rounded-xl p-8 text-center space-y-3">
              <p className="text-sm font-medium text-[#064E3B]">No missions found</p>
              <button
                type="button"
                onClick={async () => {
                  const { bundle } = await api.resetDemoMission();
                  updateBundleInState(bundle);
                  setActiveMissionId(bundle.mission.id);
                }}
                className="h-10 px-4 text-xs font-semibold rounded-lg bg-[#15803D] hover:bg-[#166534] text-white"
              >
                Load Demo Mission
              </button>
            </div>
          ) : (
            <>
              {nav === 'dashboard' && (
                <MissionDashboardView
                  bundle={activeBundle}
                  allMissions={missions}
                  capabilities={capabilities}
                  runningWorkflow={runningWorkflow}
                  onSelectMission={(id) => setActiveMissionId(id)}
                  onNavigate={(s) => setNav(s)}
                  onRunWorkflow={() => handleRunWorkflow()}
                  onResetDemo={async () => {
                    const { bundle } = await api.resetDemoMission();
                    updateBundleInState(bundle);
                    setActiveMissionId(bundle.mission.id);
                    announce('Demo mission reset.');
                  }}
                />
              )}

              {nav === 'manage' && (
                <ManageMissionView
                  activeBundle={activeBundle}
                  allMissions={missions}
                  role={role}
                  onCreateMission={async (payload) => {
                    const { bundle } = await api.createMission(payload);
                    updateBundleInState(bundle);
                    setActiveMissionId(bundle.mission.id);
                    announce(`Created ${bundle.mission.name}`);
                    setNav('ingestion');
                  }}
                  onUpdateMission={async (missionId, payload) => {
                    const { bundle } = await api.updateMission(missionId, payload);
                    updateBundleInState(bundle);
                    announce(`Updated ${bundle.mission.name}`);
                  }}
                  onSelectMission={(id) => setActiveMissionId(id)}
                  onDeleteMission={async (id) => {
                    await api.deleteMission(id);
                    setMissions((prev) => {
                      const next = prev.filter((m) => m.mission.id !== id);
                      if (activeMissionId === id && next.length > 0) {
                        setActiveMissionId(next[0].mission.id);
                      }
                      return next;
                    });
                    announce('Mission deleted.');
                  }}
                  onResetDemo={async () => {
                    const { bundle } = await api.resetDemoMission();
                    updateBundleInState(bundle);
                    setActiveMissionId(bundle.mission.id);
                  }}
                  onUpdateWeights={async (w) => {
                    const { bundle } = await api.updateWeights(activeBundle.mission.id, w);
                    updateBundleInState(bundle);
                    announce('Priority weights updated.');
                  }}
                />
              )}

              {nav === 'ingestion' && (
                <DataIngestionView
                  bundle={activeBundle}
                  capabilities={capabilities}
                  role={role}
                  onUploadAsset={async (fd, onProgress) => {
                    const { bundle } = await api.uploadAsset(activeBundle.mission.id, fd, onProgress);
                    updateBundleInState(bundle);
                    announce('File uploaded.');
                  }}
                  onUpdateAssetMetadata={async (assetId, payload) => {
                    const { bundle } = await api.updateAssetMetadata(activeBundle.mission.id, assetId, payload);
                    updateBundleInState(bundle);
                    announce('Metadata saved.');
                  }}
                  onDeleteAsset={async (assetId) => {
                    const { bundle } = await api.deleteAsset(activeBundle.mission.id, assetId);
                    updateBundleInState(bundle);
                    announce('File removed.');
                  }}
                />
              )}

              {nav === 'map' && (
                <AnalysisMap
                  bundle={activeBundle}
                  onUpdateDetection={async (detId, payload) => {
                    const { bundle } = await api.updateDetection(activeBundle.mission.id, detId, payload);
                    updateBundleInState(bundle);
                    announce('Detection updated.');
                  }}
                  onAddManualDetection={async (payload) => {
                    const { bundle } = await api.addManualDetection(activeBundle.mission.id, payload);
                    updateBundleInState(bundle);
                    announce('Manual note saved.');
                  }}
                  onUpdateVideoStats={async (assetId, videoStats) => {
                    const { bundle } = await api.updateAssetMetadata(activeBundle.mission.id, assetId, {
                      videoStats,
                    });
                    updateBundleInState(bundle);
                    announce(`Sampled ${videoStats.sampledFrames} frames.`);
                  }}
                  onLogExport={async (format, status, count) => {
                    const { bundle } = await api.logExport(activeBundle.mission.id, {
                      format,
                      status,
                      recordCount: count,
                      excludedCount: 0,
                    });
                    updateBundleInState(bundle);
                  }}
                />
              )}

              {nav === 'agents' && (
                <AgentPipelineView
                  bundle={activeBundle}
                  runningWorkflow={runningWorkflow}
                  onRunWorkflow={handleRunWorkflow}
                />
              )}

              {nav === 'planning' && (
                <ResponsePlanningView
                  bundle={activeBundle}
                  role={role}
                  onEditRecommendation={async (recId, payload) => {
                    const { bundle } = await api.editRecommendation(activeBundle.mission.id, recId, payload);
                    updateBundleInState(bundle);
                    announce('Draft updated.');
                  }}
                  onReviewRecommendation={async (recId, decision, notes) => {
                    const { bundle } = await api.reviewRecommendation(
                      activeBundle.mission.id,
                      recId,
                      decision,
                      notes
                    );
                    updateBundleInState(bundle);
                    announce(`Plan ${decision}.`);
                  }}
                />
              )}

              {nav === 'reports' && (
                <ReportsEvaluationView
                  bundle={activeBundle}
                  onUploadGroundTruth={async (payload) => {
                    const { bundle } = await api.uploadGroundTruth(activeBundle.mission.id, payload);
                    updateBundleInState(bundle);
                    announce('Accuracy updated.');
                  }}
                  onClearGroundTruth={async () => {
                    const { bundle } = await api.clearGroundTruth(activeBundle.mission.id);
                    updateBundleInState(bundle);
                    announce('Ground truth cleared.');
                  }}
                  onLogExport={async (payload) => {
                    const { bundle } = await api.logExport(activeBundle.mission.id, payload);
                    updateBundleInState(bundle);
                  }}
                  onGenerateSummary={async () => {
                    const { bundle } = await api.generateSummary(activeBundle.mission.id);
                    updateBundleInState(bundle);
                    announce('Brief ready.');
                  }}
                />
              )}

              {nav === 'settings' && (
                <SettingsStatusView
                  capabilities={capabilities}
                  role={role}
                  onSwitchRole={handleSwitchRole}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
