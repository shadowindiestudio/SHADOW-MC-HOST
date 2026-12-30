import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  CheckCircle2,
  FolderOpen,
  Info,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  UserCircle2,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import {
  DEFAULT_LAUNCH_SECTIONS,
  DefaultLaunchSection,
  DefaultWorkspaceMode,
  LAUNCH_SECTION_LABELS,
  MAX_DEFAULT_MEMORY_MB,
  MIN_DEFAULT_MEMORY_MB,
  SaveAppSettingsInput,
  areAppSettingsEqual,
  createDefaultAppSettings,
  validateAppSettingsMemoryRange,
} from '../lib/appSettings';
import { classifyCommandError, sanitizeDiagnosticText } from '../lib/errors';
import { WorkspaceSection } from '../lib/navigation';
import { LocalProfile } from '../lib/profile';
import {
  AppSettingsMutationOutcome,
  AppSettingsState,
} from '../lib/tauriBridge';

type SettingsSectionTab =
  | 'general'
  | 'startup'
  | 'storage'
  | 'notifications_updates'
  | 'advanced';

export interface SettingsViewProps {
  section: WorkspaceSection;
  settingsState: AppSettingsState;
  localProfile: LocalProfile | null;
  defaultAdvancedMode?: boolean;
  onRefresh: () => void | Promise<void>;
  onSave: (
    input: SaveAppSettingsInput,
  ) => Promise<AppSettingsMutationOutcome | void>;
  onReset: (userConfirmed: boolean) => Promise<AppSettingsMutationOutcome | void>;
  onOpenProfileEditor?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const SECTION_TABS: ReadonlyArray<{ id: SettingsSectionTab; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'startup', label: 'Startup & Behavior' },
  { id: 'storage', label: 'Storage & Locations' },
  { id: 'notifications_updates', label: 'Notifications & Updates' },
  { id: 'advanced', label: 'Advanced' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  section,
  settingsState,
  localProfile,
  defaultAdvancedMode = false,
  onRefresh,
  onSave,
  onReset,
  onOpenProfileEditor,
  onDirtyChange,
}) => {
  const isPreview = settingsState.mode === 'browser-preview';
  const snapshot = settingsState.snapshot;
  const isCorrupted = snapshot?.status === 'corrupted';
  const savedSettings = snapshot?.settings ?? createDefaultAppSettings();

  const [activeTab, setActiveTab] = useState<SettingsSectionTab>('general');
  const [advancedMode, setAdvancedMode] = useState(defaultAdvancedMode);
  const [workspaceModeDraft, setWorkspaceModeDraft] =
    useState<DefaultWorkspaceMode>(savedSettings.defaultWorkspaceMode);
  const [launchSectionDraft, setLaunchSectionDraft] =
    useState<DefaultLaunchSection>(savedSettings.defaultLaunchSection);
  const [minMemoryDraft, setMinMemoryDraft] = useState(
    String(savedSettings.defaultMemoryMinMb),
  );
  const [maxMemoryDraft, setMaxMemoryDraft] = useState(
    String(savedSettings.defaultMemoryMaxMb),
  );
  const [showDiagnosticsDraft, setShowDiagnosticsDraft] = useState(
    savedSettings.showDiagnosticsByDefault,
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  useEffect(() => {
    setAdvancedMode(
      snapshot?.settings.showDiagnosticsByDefault ?? defaultAdvancedMode,
    );
  }, [defaultAdvancedMode, snapshot?.settings.showDiagnosticsByDefault]);

  useEffect(() => {
    if (!snapshot) return;
    setWorkspaceModeDraft(snapshot.settings.defaultWorkspaceMode);
    setLaunchSectionDraft(snapshot.settings.defaultLaunchSection);
    setMinMemoryDraft(String(snapshot.settings.defaultMemoryMinMb));
    setMaxMemoryDraft(String(snapshot.settings.defaultMemoryMaxMb));
    setShowDiagnosticsDraft(snapshot.settings.showDiagnosticsByDefault);
  }, [snapshot]);

  const parsedMin = Number(minMemoryDraft);
  const parsedMax = Number(maxMemoryDraft);
  const memoryError = useMemo(
    () =>
      minMemoryDraft.trim() === '' || maxMemoryDraft.trim() === ''
        ? 'Enter both minimum and maximum default memory values (MiB).'
        : validateAppSettingsMemoryRange(parsedMin, parsedMax),
    [maxMemoryDraft, minMemoryDraft, parsedMax, parsedMin],
  );

  const isDirty = useMemo(() => {
    if (isPreview || !snapshot || isCorrupted) return false;
    return !areAppSettingsEqual(snapshot.settings, {
      defaultWorkspaceMode: workspaceModeDraft,
      defaultLaunchSection: launchSectionDraft,
      defaultMemoryMinMb: parsedMin,
      defaultMemoryMaxMb: parsedMax,
      showDiagnosticsByDefault: showDiagnosticsDraft,
    });
  }, [
    isCorrupted,
    isPreview,
    launchSectionDraft,
    parsedMax,
    parsedMin,
    showDiagnosticsDraft,
    snapshot,
    workspaceModeDraft,
  ]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const handleDiscard = () => {
    setWorkspaceModeDraft(savedSettings.defaultWorkspaceMode);
    setLaunchSectionDraft(savedSettings.defaultLaunchSection);
    setMinMemoryDraft(String(savedSettings.defaultMemoryMinMb));
    setMaxMemoryDraft(String(savedSettings.defaultMemoryMaxMb));
    setShowDiagnosticsDraft(savedSettings.showDiagnosticsByDefault);
    setStatusMessage(null);
    setActionError(null);
  };

  const handleSave = async () => {
    if (isPreview || !snapshot || isCorrupted || memoryError) return;
    setStatusMessage(null);
    setActionError(null);
    const outcome = await onSave({
      defaultWorkspaceMode: workspaceModeDraft,
      defaultLaunchSection: launchSectionDraft,
      defaultMemoryMinMb: parsedMin,
      defaultMemoryMaxMb: parsedMax,
      showDiagnosticsByDefault: showDiagnosticsDraft,
      expectedUpdatedAtEpochMs: snapshot.settings.updatedAtEpochMs,
    });
    if (!outcome) return;
    if (outcome.error) {
      setActionError(sanitizeDiagnosticText(outcome.error.message));
      return;
    }
    setStatusMessage(
      'Application settings saved locally. Running servers and server.properties files were not modified.',
    );
  };

  const handleConfirmReset = async () => {
    setResetDialogOpen(false);
    setStatusMessage(null);
    setActionError(null);
    const outcome = await onReset(true);
    if (!outcome) return;
    if (outcome.error) {
      setActionError(sanitizeDiagnosticText(outcome.error.message));
      return;
    }
    setStatusMessage(
      'Application settings reset to safe defaults. Any previous file was preserved as a backup.',
    );
  };

  const errorDiagnostic = settingsState.error
    ? classifyCommandError(settingsState.error)
    : null;

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-[#262B31]">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.04em] text-[#707984]">
            <Settings className="w-3.5 h-3.5 text-[#10B981]" />
            <span>{section.stageLabel}</span>
          </div>
          <h1 className="text-[20px] font-semibold tracking-[-0.015em] text-[#E6E8EB]">
            {section.label}
          </h1>
          <p className="text-[13px] text-[#9AA3AD] max-w-2xl leading-relaxed">
            Manage global SHADOW MC HOST preferences stored locally in Windows AppData.
            Server-specific settings stay inside Server Configuration and are never
            overwritten by changes here.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            aria-pressed={advancedMode}
            onClick={() => setAdvancedMode((v) => !v)}
            className={`px-2.5 py-1.5 rounded-[3px] text-[12px] font-medium border transition-colors ${
              advancedMode
                ? 'bg-[#22272D] text-[#E6E8EB] border-[#30363D]'
                : 'bg-[#171A1E] text-[#9AA3AD] border-[#262B31] hover:text-[#E6E8EB]'
            }`}
          >
            {advancedMode ? 'Advanced Mode: On' : 'Simple Mode'}
          </button>
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={isPreview || settingsState.loading || settingsState.saving}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#171A1E] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${settingsState.loading ? 'animate-spin' : ''}`}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Honest preview banner */}
      {isPreview && (
        <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-3.5 flex items-start gap-2.5 text-[12px]">
          <Info className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[#E6E8EB]">
              Browser Preview Mode — Native Settings Persistence Unavailable
            </p>
            <p className="text-[#9AA3AD] leading-relaxed">
              Persistent application settings are stored in Windows AppData through the
              Rust backend. Saving and resetting are disabled in browser preview so no
              fake persistence is shown.
            </p>
          </div>
        </div>
      )}

      {/* Corrupted settings alert */}
      {isCorrupted && (
        <div className="rounded-[3px] border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3.5 flex items-start gap-2.5 text-[12px]">
          <ShieldAlert className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          <div className="space-y-1.5 min-w-0">
            <p className="font-semibold text-[#E6E8EB]">
              Existing Settings File Preserved — Recovery Required
            </p>
            <p className="text-[#9AA3AD] leading-relaxed">
              {snapshot?.corruptionError ??
                'The existing app-settings.json file could not be validated. SHADOW MC HOST refused to overwrite it automatically.'}
            </p>
            <button
              type="button"
              disabled={isPreview || settingsState.resetting}
              onClick={() => setResetDialogOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#F59E0B] hover:bg-[#D97706] text-[#101214] disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Back Up &amp; Reset to Defaults</span>
            </button>
          </div>
        </div>
      )}

      {/* Load / Action errors */}
      {(errorDiagnostic || actionError) && (
        <div className="rounded-[3px] border border-[#F85149]/40 bg-[#F85149]/10 p-3.5 flex items-start gap-2.5 text-[12px]">
          <AlertTriangle className="w-4 h-4 text-[#F85149] shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <p className="font-semibold text-[#E6E8EB]">
              {errorDiagnostic?.title ?? 'Could Not Update Settings'}
            </p>
            <p className="text-[#9AA3AD] leading-relaxed">
              {actionError ?? errorDiagnostic?.plainExplanation}
            </p>
            {errorDiagnostic && (
              <p className="text-[#9AA3AD]/90 text-[11px]">
                {errorDiagnostic.dataSafetyNote}
              </p>
            )}
          </div>
        </div>
      )}

      {statusMessage && (
        <div className="rounded-[3px] border border-[#10B981]/40 bg-[#10B981]/10 p-3 flex items-start gap-2 text-[12px] text-[#E6E8EB]">
          <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Section tabs */}
      <div
        role="tablist"
        aria-label="Application settings sections"
        className="flex flex-wrap gap-1 border-b border-[#262B31] pb-2"
      >
        {SECTION_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-[3px] text-[12px] font-medium border transition-colors ${
                active
                  ? 'bg-[#22272D] text-[#E6E8EB] border-[#30363D]'
                  : 'bg-transparent text-[#9AA3AD] border-transparent hover:bg-[#171A1E] hover:text-[#E6E8EB]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'general' && (
        <div className="space-y-4">
          {/* Local Profile reuse card (no duplicate editor!) */}
          <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <UserCircle2 className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                  Local Profile &amp; Display Preferences
                </h2>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  {localProfile
                    ? `Active profile: ${localProfile.displayName} (language: English, compact density: ${
                        localProfile.preferences.compactWorkspaceDensity ? 'On' : 'Off'
                      }, prerelease PaperMC: ${
                        localProfile.preferences.showPrereleasePapermc ? 'Shown' : 'Hidden'
                      }).`
                    : 'Local profile display name, avatar, workspace density, and PaperMC prerelease filter are stored in your local profile file.'}
                </p>
              </div>
            </div>
            {onOpenProfileEditor && localProfile && (
              <button
                type="button"
                onClick={onOpenProfileEditor}
                className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] shrink-0"
              >
                Edit Local Profile
              </button>
            )}
          </div>

          <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-4 space-y-4">
            <div>
              <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                Workspace &amp; Default Instance Settings
              </h2>
              <p className="text-[12px] text-[#9AA3AD] mt-0.5">
                These defaults apply to future sessions and newly created instances only.
                Existing servers keep their own configuration.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="space-y-1.5 text-[12px]">
                <span className="font-medium text-[#E6E8EB]">Default View Mode</span>
                <select
                  value={workspaceModeDraft}
                  disabled={isPreview || isCorrupted || settingsState.saving}
                  onChange={(e) =>
                    setWorkspaceModeDraft(e.target.value as DefaultWorkspaceMode)
                  }
                  className="w-full px-2.5 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[#E6E8EB] disabled:opacity-50"
                >
                  <option value="simple">Simple (recommended for beginners)</option>
                  <option value="advanced">Advanced (show technical details)</option>
                </select>
                <span className="block text-[11px] text-[#707984]">
                  Controls the default detail level in Settings, Backups, Connectivity, and Extensions.
                </span>
              </label>

              <div className="space-y-1.5 text-[12px]">
                <span className="font-medium text-[#E6E8EB]">Interface Language</span>
                <div className="px-2.5 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#262B31] text-[#9AA3AD]">
                  English (only language supported in V1)
                </div>
                <span className="block text-[11px] text-[#707984]">
                  Additional translations are not yet implemented.
                </span>
              </div>

              <label className="space-y-1.5 text-[12px]">
                <span className="font-medium text-[#E6E8EB]">
                  Default Minimum Memory for New Instances (MiB)
                </span>
                <input
                  type="number"
                  min={MIN_DEFAULT_MEMORY_MB}
                  max={MAX_DEFAULT_MEMORY_MB}
                  step={256}
                  value={minMemoryDraft}
                  disabled={isPreview || isCorrupted || settingsState.saving}
                  onChange={(e) => setMinMemoryDraft(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[#E6E8EB] font-mono-tabular disabled:opacity-50"
                />
              </label>

              <label className="space-y-1.5 text-[12px]">
                <span className="font-medium text-[#E6E8EB]">
                  Default Maximum Memory for New Instances (MiB)
                </span>
                <input
                  type="number"
                  min={MIN_DEFAULT_MEMORY_MB}
                  max={MAX_DEFAULT_MEMORY_MB}
                  step={256}
                  value={maxMemoryDraft}
                  disabled={isPreview || isCorrupted || settingsState.saving}
                  onChange={(e) => setMaxMemoryDraft(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[#E6E8EB] font-mono-tabular disabled:opacity-50"
                />
              </label>
            </div>

            {memoryError && (
              <p className="text-[12px] text-[#F85149]">{memoryError}</p>
            )}
          </div>
        </div>
      )}

      {activeTab === 'startup' && (
        <div className="space-y-4">
          <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-4 space-y-4">
            <label className="block space-y-1.5 text-[12px] max-w-md">
              <span className="font-medium text-[#E6E8EB]">
                Default Screen on Launch (Returning Users)
              </span>
              <select
                value={launchSectionDraft}
                disabled={isPreview || isCorrupted || settingsState.saving}
                onChange={(e) =>
                  setLaunchSectionDraft(e.target.value as DefaultLaunchSection)
                }
                className="w-full px-2.5 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[#E6E8EB] disabled:opacity-50"
              >
                {DEFAULT_LAUNCH_SECTIONS.map((id) => (
                  <option key={id} value={id}>
                    {LAUNCH_SECTION_LABELS[id]}
                  </option>
                ))}
              </select>
              <span className="block text-[11px] text-[#707984]">
                Applies after first-launch onboarding is complete. Never starts or stops
                any Minecraft server automatically.
              </span>
            </label>
          </div>

          <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-4 flex items-start gap-2.5 text-[12px]">
            <Info className="w-4 h-4 text-[#9AA3AD] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-[#E6E8EB]">
                Windows Startup &amp; Automatic Server Resume (Not Enabled in V1)
              </p>
              <p className="text-[#9AA3AD] leading-relaxed">
                SHADOW MC HOST does not register background Windows startup tasks and does
                not automatically start Minecraft servers when opened. You stay in explicit
                control of starting and stopping every server instance.
              </p>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'storage' && (
        <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-4 space-y-3 text-[12px]">
          <div className="flex items-start gap-2.5">
            <FolderOpen className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                Local Storage Locations (Read-Only in V1)
              </h2>
              <p className="text-[#9AA3AD] leading-relaxed">
                Application settings are kept separate from your local profile and your
                Minecraft server folders. Moving the server storage root is intentionally
                unsupported in V1 so existing server worlds are never silently relocated.
              </p>
            </div>
          </div>

          {snapshot ? (
            <dl className="divide-y divide-[#262B31] border border-[#262B31] rounded-[3px] bg-[#171A1E]">
              {[
                ['Application Settings File', snapshot.storagePaths.settingsFilePath],
                ['Local Profile Directory', snapshot.storagePaths.profileDirectory],
                ['Minecraft Server Instances Root', snapshot.storagePaths.instancesDirectory],
                ['Extension Manifests Folder (Inert)', snapshot.storagePaths.modulesDirectory],
              ].map(([label, val]) => (
                <div
                  key={label}
                  className="px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                >
                  <dt className="text-[#9AA3AD] font-medium shrink-0">{label}</dt>
                  <dd className="text-[#E6E8EB] font-mono-tabular text-[11px] break-all">
                    {val}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-[#707984]">
              Actual Windows AppData paths are displayed when running inside the Tauri
              desktop application.
            </p>
          )}
        </div>
      )}

      {activeTab === 'notifications_updates' && (
        <div className="space-y-4">
          <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-4 flex items-start gap-2.5 text-[12px]">
            <BellOff className="w-4 h-4 text-[#9AA3AD] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                Desktop Notifications (Not Implemented in V1)
              </h2>
              <p className="text-[#9AA3AD] leading-relaxed">
                Background Windows toast notifications are not implemented in V1. All
                server alerts, backup verification results, and recovery notices appear
                directly inside the app window.
              </p>
            </div>
          </div>

          <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-4 flex items-start gap-2.5 text-[12px]">
            <Info className="w-4 h-4 text-[#9AA3AD] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                Application Updates (Manual Only in V1)
              </h2>
              <p className="text-[#9AA3AD] leading-relaxed">
                Automatic in-app updating is not implemented in V1. Check official
                SHADOW MC HOST releases manually when updating the desktop application.
              </p>
            </div>
          </div>

          <section
            aria-labelledby="about-shadow-mc-host-heading"
            className="rounded-[4px] border border-[#30363D] bg-[#121518] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[12px]"
          >
            <div className="space-y-2.5 min-w-0">
              <BrandMark variant="full" size="md" />
              <div className="space-y-0.5">
                <h2
                  id="about-shadow-mc-host-heading"
                  className="text-[13px] font-semibold text-[#E6E8EB]"
                >
                  About SHADOW MC HOST
                </h2>
                <p className="text-[#9AA3AD] leading-relaxed max-w-xl">
                  Local-first Windows 10/11 desktop application for setting up,
                  configuring, backing up, and managing PaperMC Minecraft Java
                  Edition servers.
                </p>
              </div>
            </div>
            <dl className="grid grid-cols-2 sm:grid-cols-1 gap-x-4 gap-y-1 text-[11px] font-mono-tabular shrink-0 border-t sm:border-t-0 sm:border-l border-[#262B31] pt-3 sm:pt-0 sm:pl-4">
              <div>
                <dt className="text-[#707984]">Version</dt>
                <dd className="text-[#E6E8EB]">v0.1.0</dd>
              </div>
              <div>
                <dt className="text-[#707984]">Runtime</dt>
                <dd className="text-[#E6E8EB]">Rust + Tauri v2</dd>
              </div>
              <div>
                <dt className="text-[#707984]">Target Engine</dt>
                <dd className="text-[#E6E8EB]">PaperMC</dd>
              </div>
            </dl>
          </section>
        </div>
      )}

      {activeTab === 'advanced' && (
        <div className="space-y-4">
          <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-4 space-y-3 text-[12px]">
            <div className="flex items-start gap-2.5">
              <SlidersHorizontal className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                  Diagnostics &amp; Recovery Controls
                </h2>
                <p className="text-[#9AA3AD] leading-relaxed">
                  Control whether technical diagnostics are expanded by default. Secrets
                  and credentials are always redacted before display.
                </p>
              </div>
            </div>

            <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={showDiagnosticsDraft}
                disabled={isPreview || isCorrupted || settingsState.saving}
                onChange={(e) => setShowDiagnosticsDraft(e.target.checked)}
                className="rounded-[2px] border-[#30363D] bg-[#171A1E] accent-[#10B981]"
              />
              <span className="text-[#E6E8EB]">
                Expand technical diagnostics by default in Settings
              </span>
            </label>

            {(advancedMode || showDiagnosticsDraft) && (
              <div className="mt-2 rounded-[3px] border border-[#262B31] bg-[#171A1E] p-3 space-y-1 text-[11px] font-mono-tabular text-[#9AA3AD]">
                <p>schemaVersion: {snapshot?.schemaVersion ?? 1}</p>
                <p>status: {snapshot?.status ?? 'browser_preview'}</p>
                <p>
                  updatedAtEpochMs: {snapshot?.settings.updatedAtEpochMs ?? 0}
                </p>
              </div>
            )}
          </div>

          <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px]">
            <div className="space-y-0.5">
              <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                Reset Application Settings to Defaults
              </h2>
              <p className="text-[#9AA3AD]">
                Backs up the current app-settings.json file before restoring safe defaults.
                Does not affect your local profile or any Minecraft server instance.
              </p>
            </div>
            <button
              type="button"
              disabled={isPreview || settingsState.resetting}
              onClick={() => setResetDialogOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50 shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset to Defaults</span>
            </button>
          </div>
        </div>
      )}

      {/* Save / Discard bar (shown on editable tabs) */}
      {(activeTab === 'general' ||
        activeTab === 'startup' ||
        activeTab === 'advanced') && (
        <div className="rounded-[4px] border border-[#30363D] bg-[#171A1E] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px]">
          <p className="text-[#9AA3AD]">
            {isPreview
              ? 'Read-only preview. Changes cannot be saved in a web browser.'
              : isDirty
                ? 'You have unsaved application settings changes.'
                : 'All application settings match the last saved values.'}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDiscard}
              disabled={!isDirty || settingsState.saving}
              className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40"
            >
              Discard Changes
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={
                isPreview ||
                isCorrupted ||
                !isDirty ||
                Boolean(memoryError) ||
                settingsState.saving
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#10B981] hover:bg-[#059669] text-[#0B120F] disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{settingsState.saving ? 'Saving…' : 'Save Settings'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Reset confirmation modal */}
      {resetDialogOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-reset-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#30363D] bg-[#171A1E] overflow-hidden text-[12px]">
            <div className="px-4 py-3 border-b border-[#262B31] bg-[#121518]">
              <h3
                id="settings-reset-title"
                className="text-[13px] font-semibold text-[#E6E8EB]"
              >
                Reset Application Settings?
              </h3>
            </div>
            <div className="p-4 space-y-4">
              <p className="text-[#9AA3AD] leading-relaxed">
                This will back up your existing <code className="text-[#E6E8EB]">app-settings.json</code>{' '}
                file and restore safe defaults for workspace mode, launch screen, and new-instance
                memory defaults. Your local profile and all Minecraft servers remain untouched.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#262B31]">
                <button
                  type="button"
                  onClick={() => setResetDialogOpen(false)}
                  className="px-3 py-1.5 rounded-[3px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmReset()}
                  className="px-3.5 py-1.5 rounded-[3px] font-semibold bg-[#F59E0B] hover:bg-[#D97706] text-[#101214]"
                >
                  Confirm Reset
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
