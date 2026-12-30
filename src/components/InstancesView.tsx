import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Coffee,
  Edit3,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  HardDrive,
  RefreshCw,
  Server,
  Settings2,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { WorkspaceSection, WorkspaceSectionId } from '../lib/navigation';
import {
  MAX_INSTANCE_NAME_LENGTH,
  MAX_MEMORY_MB,
  MINECRAFT_EULA_URL,
  MIN_MEMORY_MB,
  ServerInstanceRecord,
  formatLifecycleStateLabel,
  formatMemoryAllocation,
  isActivePaperDownloadPhase,
  isActiveServerLifecycleState,
  parseAndValidateMemoryDraftStrings,
  validateInstanceName,
  validateMinecraftVersionInput,
} from '../lib/instances';
import {
  CreateServerInstancePayload,
  DeleteServerInstancePayload,
  InstanceConsoleState,
  InstanceLifecycleStateBundle,
  JavaScanState,
  PaperCatalogState,
  PaperCompatibilityState,
  PaperServerDownloadState,
  PaperVersionDetailsState,
  ServerConfigLoadState,
  ServerConfigRestoreState,
  ServerConfigSaveState,
  ServerInstancesState,
  StartPaperDownloadPayload,
  StartupConfigLoadState,
  StartupConfigSaveState,
  UpdateServerInstancePayload,
} from '../lib/tauriBridge';
import {
  PropertyUpdateItem,
  RestoreServerPropertiesResult,
  SaveServerPropertiesResult,
} from '../lib/serverConfig';
import {
  SaveInstanceStartupConfigPayload,
  SaveInstanceStartupConfigResult,
} from '../lib/startupConfig';
import { InstanceLifecyclePanel } from './InstanceLifecyclePanel';
import { InstanceWizardModal } from './InstanceWizardModal';
import { ServerConfigPanel } from './ServerConfigPanel';

interface InstancesViewProps {
  section: WorkspaceSection;
  instancesState: ServerInstancesState;
  paperCatalogState: PaperCatalogState;
  paperDetailsState: PaperVersionDetailsState;
  paperCompatibilityState: PaperCompatibilityState;
  javaScanState: JavaScanState;
  selectedPaperVersion: string | null;
  defaultIncludePrereleases: boolean;
  defaultMemoryMinMb?: number;
  defaultMemoryMaxMb?: number;
  lifecycleState?: InstanceLifecycleStateBundle;
  paperDownloadState?: PaperServerDownloadState;
  consoleState?: InstanceConsoleState;
  onSelectInstanceForLifecycle?: (instanceId: string | null) => void;
  onRefreshLifecycle?: (instanceId: string) => void;
  onFetchVersionBuilds?: (version: string) => void;
  onStartPaperDownload?: (payload: StartPaperDownloadPayload) => Promise<void>;
  onCancelPaperDownload?: (instanceId: string) => Promise<void>;
  onAcceptEula?: (instanceId: string, accepted: boolean) => Promise<void>;
  onInitializeServer?: (instanceId: string) => Promise<void>;
  onStartServer?: (instanceId: string) => Promise<void>;
  onStopServer?: (instanceId: string) => Promise<void>;
  onForceStopServer?: (
    instanceId: string,
    confirmForceStop: boolean,
  ) => Promise<void>;
  onRefreshConsole?: (instanceId: string) => void;
  configState?: ServerConfigLoadState;
  configSaving?: boolean;
  configRestoring?: boolean;
  configLastSaveResult?: SaveServerPropertiesResult | null;
  configLastRestoreResult?: RestoreServerPropertiesResult | null;
  configActionError?: string | null;
  onReloadConfig?: (instanceId: string) => void | Promise<void>;
  onSaveConfig?: (payload: {
    instanceId: string;
    updates: PropertyUpdateItem[];
    expectedFileSha256: string | null;
    userConfirmed: boolean;
  }) => Promise<ServerConfigSaveState | void>;
  onRestoreConfigBackup?: (payload: {
    instanceId: string;
    backupId: string;
    expectedFileSha256: string | null;
    userConfirmed: boolean;
  }) => Promise<ServerConfigRestoreState | void>;
  onClearConfigFeedback?: () => void;
  onConfigDirtyChange?: (dirty: boolean) => void;
  startupConfigState?: StartupConfigLoadState;
  startupConfigSaving?: boolean;
  startupConfigLastSaveResult?: SaveInstanceStartupConfigResult | null;
  startupConfigActionError?: string | null;
  onReloadStartupConfig?: (instanceId: string) => void | Promise<void>;
  onSaveStartupConfig?: (
    payload: SaveInstanceStartupConfigPayload,
  ) => Promise<StartupConfigSaveState | void>;
  onClearStartupConfigFeedback?: () => void;
  onRefreshInstances: () => void;
  onCreateInstance: (payload: CreateServerInstancePayload) => Promise<boolean>;
  onUpdateInstance: (payload: UpdateServerInstancePayload) => Promise<boolean>;
  onDeleteInstance: (payload: DeleteServerInstancePayload) => Promise<boolean>;
  onOpenInstanceFolder: (instanceId: string) => Promise<void>;
  onRecoverInstanceMetadata?: (instanceId: string) => Promise<boolean>;
  folderOpenMessage: { ok: boolean; text: string } | null;
  onClearFolderMessage: () => void;
  onClearInstancesError?: () => void;
  onFetchPaperVersions: (forceRefresh: boolean) => void;
  onSelectPaperVersion: (version: string) => void;
  onScanJava: () => void;
  onOpenJavaInstaller: () => void;
  onSelectSection: (id: WorkspaceSectionId) => void;
}

export const InstancesView: React.FC<InstancesViewProps> = ({
  section,
  instancesState,
  paperCatalogState,
  paperDetailsState,
  paperCompatibilityState,
  javaScanState,
  selectedPaperVersion,
  defaultIncludePrereleases,
  defaultMemoryMinMb,
  defaultMemoryMaxMb,
  lifecycleState,
  paperDownloadState,
  consoleState,
  onSelectInstanceForLifecycle,
  onRefreshLifecycle,
  onFetchVersionBuilds,
  onStartPaperDownload,
  onCancelPaperDownload,
  onAcceptEula,
  onInitializeServer,
  onStartServer,
  onStopServer,
  onForceStopServer,
  onRefreshConsole,
  configState,
  configSaving = false,
  configRestoring = false,
  configLastSaveResult = null,
  configLastRestoreResult = null,
  configActionError = null,
  onReloadConfig,
  onSaveConfig,
  onRestoreConfigBackup,
  onClearConfigFeedback,
  onConfigDirtyChange,
  startupConfigState,
  startupConfigSaving = false,
  startupConfigLastSaveResult = null,
  startupConfigActionError = null,
  onReloadStartupConfig,
  onSaveStartupConfig,
  onClearStartupConfigFeedback,
  onRefreshInstances,
  onCreateInstance,
  onUpdateInstance,
  onDeleteInstance,
  onOpenInstanceFolder,
  onRecoverInstanceMetadata,
  folderOpenMessage,
  onClearFolderMessage,
  onClearInstancesError,
  onFetchPaperVersions,
  onSelectPaperVersion,
  onScanJava,
  onOpenJavaInstaller,
  onSelectSection,
}) => {
  const instances = instancesState.report?.instances ?? [];
  const corruptedEntries = instancesState.report?.corruptedEntries ?? [];

  const [selectedId, setSelectedId] = useState<string | null>(
    () => instances[0]?.instanceId ?? null,
  );
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [deleteTarget, setDeleteTarget] =
    useState<ServerInstanceRecord | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [detailTab, setDetailTab] = useState<'lifecycle' | 'config'>('lifecycle');
  const [configDirty, setConfigDirty] = useState(false);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<{
    label: string;
    run: () => void;
  } | null>(null);

  const [editName, setEditName] = useState('');
  const [editVersion, setEditVersion] = useState('');
  const [editMinDraft, setEditMinDraft] = useState('1024');
  const [editMaxDraft, setEditMaxDraft] = useState('2048');
  const [editJavaId, setEditJavaId] = useState<string | null>(null);

  useEffect(() => {
    if (instances.length === 0) {
      setSelectedId(null);
      setEditMode(false);
      return;
    }
    if (!selectedId || !instances.some((item) => item.instanceId === selectedId)) {
      setSelectedId(instances[0].instanceId);
      setEditMode(false);
    }
  }, [instances, selectedId]);

  const selectedInstance =
    instances.find((item) => item.instanceId === selectedId) ??
    instances[0] ??
    null;

  useEffect(() => {
    onSelectInstanceForLifecycle?.(selectedInstance?.instanceId ?? null);
  }, [onSelectInstanceForLifecycle, selectedInstance?.instanceId]);

  useEffect(() => {
    if (detailTab === 'config' && selectedInstance && !editMode) {
      void onReloadConfig?.(selectedInstance.instanceId);
      void onReloadStartupConfig?.(selectedInstance.instanceId);
    }
  }, [
    detailTab,
    selectedInstance?.instanceId,
    editMode,
    onReloadConfig,
    onReloadStartupConfig,
  ]);

  useEffect(() => {
    onConfigDirtyChange?.(detailTab === 'config' && configDirty);
  }, [detailTab, configDirty, onConfigDirtyChange]);

  useEffect(() => {
    return () => {
      onConfigDirtyChange?.(false);
    };
  }, [onConfigDirtyChange]);

  const guardConfigNavigation = (label: string, action: () => void) => {
    if (detailTab === 'config' && configDirty && !editMode) {
      setPendingLeaveAction({ label, run: action });
      return;
    }
    action();
  };

  const resolvedLifecycleState: InstanceLifecycleStateBundle = lifecycleState ?? {
    mode: instancesState.mode,
    loading: false,
    mutating: false,
    snapshot: selectedInstance
      ? {
          instanceId: selectedInstance.instanceId,
          lifecycleState: selectedInstance.lifecycleState,
          installedJarName: null,
          installedPaperVersion: selectedInstance.minecraftVersion,
          installedPaperBuildId: selectedInstance.paperBuildId,
          installedJarSha256: null,
          installedJarVerified: false,
          jarVerificationNote: null,
          eulaStatus: 'missing',
          eulaUrl: MINECRAFT_EULA_URL,
          eulaAcceptedAtEpochMs: null,
          serverInitialized: false,
          serverPropertiesExists: false,
          javaPreflight: {
            valid: false,
            compatible: false,
            requiredMinimumJava: null,
            documentedRecommendedJava: null,
            selectedJavaMajor: selectedInstance.selectedJavaMajor,
            selectedJavaPath: selectedInstance.selectedJavaPath,
            detectedActualMajor: null,
            summary:
              instancesState.mode === 'browser-preview'
                ? 'Local Java verification runs inside the Windows Tauri desktop app.'
                : 'Click Re-check Status to inspect local Java and server files.',
            guidance: null,
          },
          processRunning: isActiveServerLifecycleState(
            selectedInstance.lifecycleState,
          ),
          processPid: null,
          stopTimedOut: false,
          canDownload: false,
          canAcceptEula: false,
          canInitialize: false,
          canStart: false,
          canStop: isActiveServerLifecycleState(selectedInstance.lifecycleState),
          canForceStop: isActiveServerLifecycleState(
            selectedInstance.lifecycleState,
          ),
          lastExitCode: null,
          lastError: null,
          blockingReason: null,
        }
      : null,
    error: null,
  };

  const resolvedDownloadState: PaperServerDownloadState = paperDownloadState ?? {
    mode: instancesState.mode,
    loading: false,
    cancelling: false,
    progress: null,
    error: null,
  };

  const resolvedConsoleState: InstanceConsoleState = consoleState ?? {
    mode: instancesState.mode,
    loading: false,
    report: null,
    error: null,
  };

  const activeDownloadForSelected = Boolean(
    selectedInstance &&
      resolvedDownloadState.progress &&
      resolvedDownloadState.progress.instanceId === selectedInstance.instanceId &&
      isActivePaperDownloadPhase(resolvedDownloadState.progress.phase),
  );

  const selectedServerActive = Boolean(
    selectedInstance &&
      (isActiveServerLifecycleState(selectedInstance.lifecycleState) ||
        (resolvedLifecycleState.snapshot?.instanceId ===
          selectedInstance.instanceId &&
          (resolvedLifecycleState.snapshot.processRunning ||
            isActiveServerLifecycleState(
              resolvedLifecycleState.snapshot.lifecycleState,
            ))) ||
        activeDownloadForSelected),
  );

  useEffect(() => {
    if (selectedServerActive) {
      setEditMode(false);
      if (
        deleteTarget &&
        selectedInstance &&
        deleteTarget.instanceId === selectedInstance.instanceId
      ) {
        setDeleteTarget(null);
      }
    }
  }, [deleteTarget, selectedInstance, selectedServerActive]);

  const beginEdit = (inst: ServerInstanceRecord) => {
    if (selectedServerActive) {
      return;
    }
    setEditName(inst.name);
    setEditVersion(inst.minecraftVersion);
    setEditMinDraft(String(inst.memoryMinMb));
    setEditMaxDraft(String(inst.memoryMaxMb));
    setEditJavaId(inst.selectedJavaId);
    setEditMode(true);
    onClearFolderMessage();
    onClearInstancesError?.();
  };

  const editNameCheck = selectedInstance
    ? validateInstanceName(editName, instances, selectedInstance.instanceId)
    : { valid: false, normalized: '', error: null };
  const editVersionCheck = validateMinecraftVersionInput(editVersion);
  const editMemoryCheck = parseAndValidateMemoryDraftStrings(
    editMinDraft,
    editMaxDraft,
  );

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !selectedInstance ||
      !editNameCheck.valid ||
      !editVersionCheck.valid ||
      !editMemoryCheck.valid ||
      editMemoryCheck.minMb === null ||
      editMemoryCheck.maxMb === null
    ) {
      return;
    }

    const pickedJava =
      javaScanState.report?.installations.find((j) => j.id === editJavaId) ??
      null;

    const keepExistingJava =
      editJavaId !== null &&
      editJavaId === selectedInstance.selectedJavaId &&
      !pickedJava;

    const ok = await onUpdateInstance({
      instanceId: selectedInstance.instanceId,
      name: editNameCheck.normalized,
      minecraftVersion: editVersionCheck.normalized,
      paperBuildId:
        editVersionCheck.normalized === selectedInstance.minecraftVersion
          ? selectedInstance.paperBuildId
          : null,
      selectedJavaId: pickedJava
        ? pickedJava.id
        : keepExistingJava
          ? selectedInstance.selectedJavaId
          : null,
      selectedJavaPath: pickedJava
        ? pickedJava.executablePath
        : keepExistingJava
          ? selectedInstance.selectedJavaPath
          : null,
      selectedJavaMajor: pickedJava
        ? pickedJava.majorVersion
        : keepExistingJava
          ? selectedInstance.selectedJavaMajor
          : null,
      memoryMinMb: editMemoryCheck.minMb,
      memoryMaxMb: editMemoryCheck.maxMb,
    });
    if (ok) {
      setEditMode(false);
    }
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget || deleteConfirmText.trim() !== deleteTarget.name) {
      return;
    }
    const ok = await onDeleteInstance({
      instanceId: deleteTarget.instanceId,
      confirmDelete: true,
      confirmName: deleteConfirmText.trim(),
    });
    if (ok) {
      setDeleteTarget(null);
      setDeleteConfirmText('');
    }
  };

  return (
    <div className="w-full max-w-[1360px] px-4 sm:px-5 py-4 space-y-4">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#262B31]">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#707984]">
            <span className="font-medium text-[#9AA3AD]">
              {section.stageLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>Local Instance Storage &amp; Organization</span>
          </div>
          <h1 className="text-[18px] font-semibold text-[#E6E8EB] tracking-[-0.01em]">
            Server Instances
          </h1>
          <p className="text-[12px] text-[#9AA3AD] max-w-2xl">
            {section.summary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefreshInstances}
            disabled={instancesState.loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-[#9AA3AD] ${
                instancesState.loading ? 'animate-spin' : ''
              }`}
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClearFolderMessage();
              onClearInstancesError?.();
              setWizardOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>New Server Instance</span>
          </button>
        </div>
      </section>

      {/* Browser Preview Honest Boundary Notice */}
      {instancesState.mode === 'browser-preview' && (
        <section
          aria-label="Browser preview instance storage notice"
          className="rounded-[4px] border border-[#4D3B1D] bg-[#191612] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#D29922] shrink-0 mt-0.5" />
            <p className="text-[#9AA3AD] leading-relaxed">
              <span className="text-[#E6E8EB] font-medium">
                Browser Preview Mode:
              </span>{' '}
              Instances created here are stored in temporary browser session
              storage to preview the workflow. Real Windows directories under{' '}
              <span className="font-mono-tabular text-[#E6E8EB]">
                %AppData%\SHADOW MC HOST\instances\
              </span>{' '}
              are created only inside the Tauri desktop app.
            </p>
          </div>
        </section>
      )}

      {/* Backend Error */}
      {instancesState.error && (
        <div
          role="alert"
          className="rounded-[4px] border border-[#5A2D2D] bg-[#1A1314] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[12px]"
        >
          <div className="space-y-0.5">
            <p className="font-medium text-[#F85149]">
              Instance operation error ({instancesState.error.code})
            </p>
            <p className="text-[#9AA3AD]">{instancesState.error.message}</p>
          </div>
          <button
            type="button"
            onClick={onRefreshInstances}
            className="px-2.5 py-1 rounded-[3px] bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
          >
            Retry
          </button>
        </div>
      )}

      {/* Corrupted Metadata Preservation Notice */}
      {corruptedEntries.length > 0 && (
        <section
          aria-label="Corrupted instance metadata alerts"
          className="desktop-panel rounded-[4px] border-[#5A2D2D] overflow-hidden"
        >
          <div className="desktop-panel-header px-3.5 py-2 flex items-center gap-2 text-[#F85149]">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.04em]">
              Damaged Instance Metadata Preserved ({corruptedEntries.length})
            </h2>
          </div>
          <div className="p-3.5 space-y-2 text-[12px]">
            <p className="text-[#9AA3AD]">
              The folders below have missing or damaged{' '}
              <span className="font-mono-tabular text-[#E6E8EB]">
                instance.json
              </span>{' '}
              files. SHADOW MC HOST left their{' '}
              <span className="font-mono-tabular text-[#E6E8EB]">
                server/, logs/, and backups/
              </span>{' '}
              folders untouched so no world data is lost.
            </p>
            <ul className="space-y-1.5">
              {corruptedEntries.map((entry) => (
                <li
                  key={entry.folderName}
                  className="rounded-[3px] border border-[#30363D] bg-[#121518] px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-mono-tabular text-[#E6E8EB]">
                      {entry.folderName} · {entry.instanceDirectory}
                    </p>
                    <p className="text-[#F85149] mt-0.5">{entry.error}</p>
                  </div>
                  {entry.recoverableRollback && onRecoverInstanceMetadata && (
                    <button
                      type="button"
                      disabled={instancesState.mutating}
                      onClick={() =>
                        void onRecoverInstanceMetadata(entry.folderName)
                      }
                      className="px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50 shrink-0"
                    >
                      Recover from Rollback
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Empty State */}
      {!instancesState.loading && instances.length === 0 ? (
        <section className="desktop-panel rounded-[4px] p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-[3px] border border-[#30363D] bg-[#171A1E] flex items-center justify-center shrink-0">
              <FolderGit2 className="w-4 h-4 text-[#9AA3AD]" />
            </div>
            <div className="space-y-1.5 max-w-2xl">
              <h2 className="text-[14px] font-semibold text-[#E6E8EB]">
                {section.emptyStateTitle}
              </h2>
              <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                {section.emptyStateDescription}
              </p>
              {instancesState.report?.instancesRoot && (
                <p className="text-[11px] font-mono-tabular text-[#707984] break-all">
                  Managed root: {instancesState.report.instancesRoot}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                onClearFolderMessage();
                onClearInstancesError?.();
                setWizardOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB]"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Create First Server Instance</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectSection('papermc')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
            >
              <span>Browse PaperMC Versions</span>
            </button>
          </div>
        </section>
      ) : (
        /* Master-Detail Instances Workspace */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Instance List */}
          <section
            aria-label="Configured server instances"
            className="lg:col-span-5 desktop-panel rounded-[4px] overflow-hidden"
          >
            <div className="desktop-panel-header px-3.5 py-2 flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]">
                Instances ({instances.length})
              </span>
              <span className="text-[11px] font-mono-tabular text-[#707984]">
                PaperMC Local
              </span>
            </div>

            <div className="divide-y divide-[#262B31]">
              {instances.map((inst) => {
                const isSelected = inst.instanceId === selectedInstance?.instanceId;
                return (
                  <button
                    key={inst.instanceId}
                    type="button"
                    onClick={() => {
                      if (inst.instanceId === selectedInstance?.instanceId) {
                        return;
                      }
                      guardConfigNavigation(`switch to "${inst.name}"`, () => {
                        setSelectedId(inst.instanceId);
                        setEditMode(false);
                        setConfigDirty(false);
                        onClearFolderMessage();
                      });
                    }}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`w-full px-3.5 py-3 text-left transition-colors flex flex-col gap-1.5 ${
                      isSelected
                        ? 'bg-[#22272D] border-l-2 border-l-[#3FB950]'
                        : 'hover:bg-[#1A1E23] border-l-2 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[#E6E8EB] truncate">
                        {inst.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-[3px] border border-[#30363D] bg-[#171A1E] text-[10px] font-medium text-[#3FB950] whitespace-nowrap">
                        {formatLifecycleStateLabel(inst.lifecycleState)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-tabular text-[#9AA3AD]">
                      <span>PaperMC {inst.minecraftVersion}</span>
                      <span>
                        {inst.memoryMinMb}–{inst.memoryMaxMb} MiB
                      </span>
                      <span>
                        {inst.selectedJavaMajor
                          ? `Java ${inst.selectedJavaMajor}`
                          : 'Java unassigned'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Instance Inspector */}
          {selectedInstance && (
            <section
              aria-label="Selected server instance details"
              className="lg:col-span-7 desktop-panel rounded-[4px] overflow-hidden"
            >
              <div className="desktop-panel-header px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Server className="w-4 h-4 text-[#9AA3AD] shrink-0" />
                  <h2 className="text-[13px] font-semibold text-[#E6E8EB] truncate">
                    {selectedInstance.name}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void onOpenInstanceFolder(selectedInstance.instanceId)
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#9AA3AD]" />
                    <span>Open Folder</span>
                  </button>
                  {!editMode && (
                    <button
                      type="button"
                      onClick={() =>
                        guardConfigNavigation('edit instance settings', () => {
                          setConfigDirty(false);
                          beginEdit(selectedInstance);
                        })
                      }
                      disabled={selectedServerActive}
                      title={
                        selectedServerActive
                          ? 'Stop the server or wait for the PaperMC download to finish before editing settings.'
                          : undefined
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#9AA3AD]" />
                      <span>Edit Settings</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={selectedServerActive}
                    title={
                      selectedServerActive
                        ? 'Stop the server or wait for the PaperMC download to finish before deleting this instance.'
                        : undefined
                    }
                    onClick={() => {
                      if (selectedServerActive) {
                        return;
                      }
                      guardConfigNavigation('delete this instance', () => {
                        setDeleteConfirmText('');
                        onClearInstancesError?.();
                        setDeleteTarget(selectedInstance);
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#1A1314] hover:bg-[#2A1B1D] text-[#F85149] border border-[#5A2D2D] disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              <div className="p-4 space-y-4 text-[12px]">
                {folderOpenMessage && (
                  <div
                    role="status"
                    className={`rounded-[3px] border px-3 py-2 text-[11px] ${
                      folderOpenMessage.ok
                        ? 'border-[#2C4A34] bg-[#121915] text-[#3FB950]'
                        : 'border-[#4D3B1D] bg-[#191612] text-[#D29922]'
                    }`}
                  >
                    {folderOpenMessage.text}
                  </div>
                )}

                {editMode ? (
                  <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="edit-instance-name"
                          className="block text-[12px] font-medium text-[#E6E8EB]"
                        >
                          Instance Name
                        </label>
                        <input
                          id="edit-instance-name"
                          type="text"
                          value={editName}
                          maxLength={MAX_INSTANCE_NAME_LENGTH + 4}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[12px] text-[#E6E8EB]"
                        />
                        {!editNameCheck.valid && (
                          <p className="text-[11px] text-[#F85149]">
                            {editNameCheck.error}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="edit-instance-version"
                          className="block text-[12px] font-medium text-[#E6E8EB]"
                        >
                          Minecraft Version
                        </label>
                        <input
                          id="edit-instance-version"
                          type="text"
                          value={editVersion}
                          onChange={(e) => setEditVersion(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] font-mono-tabular text-[12px] text-[#E6E8EB]"
                        />
                        {!editVersionCheck.valid && (
                          <p className="text-[11px] text-[#F85149]">
                            {editVersionCheck.error}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="edit-instance-min-ram"
                          className="block text-[12px] font-medium text-[#E6E8EB]"
                        >
                          Minimum Memory (MiB)
                        </label>
                        <input
                          id="edit-instance-min-ram"
                          type="number"
                          min={MIN_MEMORY_MB}
                          max={MAX_MEMORY_MB}
                          step={256}
                          value={editMinDraft}
                          onChange={(e) => setEditMinDraft(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] font-mono-tabular text-[12px] text-[#E6E8EB]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="edit-instance-max-ram"
                          className="block text-[12px] font-medium text-[#E6E8EB]"
                        >
                          Maximum Memory (MiB)
                        </label>
                        <input
                          id="edit-instance-max-ram"
                          type="number"
                          min={MIN_MEMORY_MB}
                          max={MAX_MEMORY_MB}
                          step={256}
                          value={editMaxDraft}
                          onChange={(e) => setEditMaxDraft(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] font-mono-tabular text-[12px] text-[#E6E8EB]"
                        />
                      </div>
                    </div>

                    {!editMemoryCheck.valid && (
                      <p className="text-[11px] text-[#F85149]">
                        {editMemoryCheck.error}
                      </p>
                    )}

                    <div className="space-y-1">
                      <label
                        htmlFor="edit-instance-java"
                        className="block text-[12px] font-medium text-[#E6E8EB]"
                      >
                        Assigned Java Runtime
                      </label>
                      <select
                        id="edit-instance-java"
                        value={editJavaId ?? ''}
                        onChange={(e) => setEditJavaId(e.target.value || null)}
                        className="w-full px-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[12px] text-[#E6E8EB]"
                      >
                        <option value="">Unassigned</option>
                        {selectedInstance.selectedJavaId &&
                          !javaScanState.report?.installations.some(
                            (j) => j.id === selectedInstance.selectedJavaId,
                          ) && (
                            <option value={selectedInstance.selectedJavaId}>
                              Saved: Java {selectedInstance.selectedJavaMajor ?? '?'}{' '}
                              ({selectedInstance.selectedJavaPath ?? selectedInstance.selectedJavaId})
                            </option>
                          )}
                        {javaScanState.report?.installations.map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            Java {inst.majorVersion ?? '?'} ·{' '}
                            {inst.vendor ?? 'Unknown'} ({inst.executablePath})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#262B31]">
                      <button
                        type="button"
                        onClick={() => {
                          setEditMode(false);
                          onClearInstancesError?.();
                        }}
                        disabled={instancesState.mutating}
                        className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={
                          instancesState.mutating ||
                          !editNameCheck.valid ||
                          !editVersionCheck.valid ||
                          !editMemoryCheck.valid
                        }
                        className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] disabled:opacity-40"
                      >
                        {instancesState.mutating ? 'Saving...' : 'Save Changes'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-4">
                    <div
                      role="tablist"
                      aria-label="Instance workspace views"
                      className="flex flex-wrap items-center gap-1 border-b border-[#262B31] pb-2"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={detailTab === 'lifecycle'}
                        onClick={() => {
                          if (detailTab === 'lifecycle') {
                            return;
                          }
                          guardConfigNavigation('switch to Lifecycle & Console', () => {
                            setConfigDirty(false);
                            setDetailTab('lifecycle');
                          });
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[11px] font-semibold border transition-colors ${
                          detailTab === 'lifecycle'
                            ? 'bg-[#22272D] border-[#10B981]/50 text-[#E6E8EB]'
                            : 'bg-transparent border-transparent text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#171A1E]'
                        }`}
                      >
                        <Server className="w-3.5 h-3.5 shrink-0" />
                        <span>Lifecycle &amp; Console</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={detailTab === 'config'}
                        onClick={() => setDetailTab('config')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[11px] font-semibold border transition-colors ${
                          detailTab === 'config'
                            ? 'bg-[#22272D] border-[#10B981]/50 text-[#E6E8EB]'
                            : 'bg-transparent border-transparent text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#171A1E]'
                        }`}
                      >
                        <Settings2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Server Configuration</span>
                      </button>
                    </div>

                    {detailTab === 'config' ? (
                      <ServerConfigPanel
                        mode={instancesState.mode}
                        instanceId={selectedInstance.instanceId}
                        instanceName={selectedInstance.name}
                        serverRunning={Boolean(
                          resolvedLifecycleState.snapshot?.processRunning,
                        )}
                        configState={
                          configState ?? {
                            mode: instancesState.mode,
                            loading: false,
                            snapshot: null,
                            error: null,
                          }
                        }
                        saving={configSaving}
                        restoring={configRestoring}
                        lastSaveResult={configLastSaveResult}
                        lastRestoreResult={configLastRestoreResult}
                        actionError={configActionError}
                        onReloadConfig={(id) => onReloadConfig?.(id)}
                        onSaveConfig={async (payload) => {
                          return onSaveConfig?.(payload);
                        }}
                        onRestoreBackup={async (payload) => {
                          return onRestoreConfigBackup?.(payload);
                        }}
                        onClearActionFeedback={onClearConfigFeedback}
                        onDirtyChange={setConfigDirty}
                        startupState={startupConfigState}
                        startupSaving={startupConfigSaving}
                        startupLastSaveResult={startupConfigLastSaveResult}
                        startupActionError={startupConfigActionError}
                        onReloadStartupConfig={onReloadStartupConfig}
                        onSaveStartupConfig={onSaveStartupConfig}
                        onClearStartupFeedback={onClearStartupConfigFeedback}
                      />
                    ) : (
                      <>
                        <InstanceLifecyclePanel
                          mode={instancesState.mode}
                          instance={selectedInstance}
                          lifecycleState={resolvedLifecycleState}
                          downloadState={resolvedDownloadState}
                          consoleState={resolvedConsoleState}
                          paperDetailsState={paperDetailsState}
                      onRefreshLifecycle={(id) => onRefreshLifecycle?.(id)}
                      onFetchVersionBuilds={(ver) =>
                        onFetchVersionBuilds?.(ver)
                      }
                      onStartPaperDownload={async (payload) => {
                        await onStartPaperDownload?.(payload);
                      }}
                      onCancelPaperDownload={async (id) => {
                        await onCancelPaperDownload?.(id);
                      }}
                      onAcceptEula={async (id, accepted) => {
                        await onAcceptEula?.(id, accepted);
                      }}
                      onInitializeServer={async (id) => {
                        await onInitializeServer?.(id);
                      }}
                      onStartServer={async (id) => {
                        await onStartServer?.(id);
                      }}
                      onStopServer={async (id) => {
                        await onStopServer?.(id);
                      }}
                      onForceStopServer={async (id, confirmed) => {
                        await onForceStopServer?.(id, confirmed);
                      }}
                      onRefreshConsole={(id) => onRefreshConsole?.(id)}
                      onOpenConsole={() => onSelectSection('console')}
                      onScanJava={onScanJava}
                      onOpenJavaInstaller={onOpenJavaInstaller}
                    />

                    <dl className="divide-y divide-[#262B31] border border-[#30363D] rounded-[3px] bg-[#171A1E] px-3.5">
                      <div className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <dt className="text-[#9AA3AD]">Instance ID</dt>
                        <dd className="font-mono-tabular text-[11px] text-[#E6E8EB]">
                          {selectedInstance.instanceId}
                        </dd>
                      </div>
                      <div className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <dt className="text-[#9AA3AD]">
                          Server Software &amp; Version
                        </dt>
                        <dd className="font-mono-tabular text-[#E6E8EB]">
                          PaperMC {selectedInstance.minecraftVersion}
                          {selectedInstance.paperBuildId
                            ? ` (Build #${selectedInstance.paperBuildId})`
                            : ''}
                        </dd>
                      </div>
                      <div className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <dt className="text-[#9AA3AD]">Memory Allocation</dt>
                        <dd className="font-mono-tabular text-[#E6E8EB]">
                          {formatMemoryAllocation(
                            selectedInstance.memoryMinMb,
                            selectedInstance.memoryMaxMb,
                          )}
                        </dd>
                      </div>
                      <div className="py-2 flex flex-col gap-0.5">
                        <dt className="text-[#9AA3AD] flex items-center gap-1.5">
                          <Coffee className="w-3.5 h-3.5" />
                          <span>Assigned Java Runtime</span>
                        </dt>
                        <dd className="font-mono-tabular text-[11px] text-[#E6E8EB] break-all">
                          {selectedInstance.selectedJavaPath
                            ? `Java ${selectedInstance.selectedJavaMajor ?? '?'} · ${selectedInstance.selectedJavaPath}`
                            : 'Not yet assigned'}
                        </dd>
                      </div>
                    </dl>

                    <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#9AA3AD]">
                        <HardDrive className="w-3.5 h-3.5" />
                        <span>Managed Directory Structure</span>
                      </div>
                      <div className="space-y-1 font-mono-tabular text-[11px] text-[#9AA3AD] break-all">
                        <p>
                          <span className="text-[#707984]">Root: </span>
                          {selectedInstance.instanceDirectory}
                        </p>
                        <p>
                          <span className="text-[#707984]">Server: </span>
                          {selectedInstance.serverDirectory}
                        </p>
                        <p>
                          <span className="text-[#707984]">Logs: </span>
                          {selectedInstance.logsDirectory}
                        </p>
                        <p>
                          <span className="text-[#707984]">Backups: </span>
                          {selectedInstance.backupsDirectory}
                        </p>
                      </div>
                    </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Creation Wizard Modal */}
      {wizardOpen && (
        <InstanceWizardModal
          mode={instancesState.mode}
          instancesRoot={instancesState.report?.instancesRoot ?? null}
          existingInstances={instances}
          paperCatalogState={paperCatalogState}
          paperDetailsState={paperDetailsState}
          paperCompatibilityState={paperCompatibilityState}
          javaScanState={javaScanState}
          selectedPaperVersion={selectedPaperVersion}
          defaultIncludePrereleases={defaultIncludePrereleases}
          defaultMemoryMinMb={defaultMemoryMinMb}
          defaultMemoryMaxMb={defaultMemoryMaxMb}
          saving={instancesState.mutating}
          submitError={instancesState.error?.message ?? null}
          onFetchPaperVersions={onFetchPaperVersions}
          onSelectPaperVersion={onSelectPaperVersion}
          onScanJava={onScanJava}
          onOpenJavaInstaller={onOpenJavaInstaller}
          onCreateInstance={onCreateInstance}
          onClose={() => {
            setWizardOpen(false);
            onClearInstancesError?.();
          }}
        />
      )}

      {/* Safe Deletion Confirmation Dialog */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-instance-heading"
        >
          <div className="w-full max-w-[480px] desktop-panel rounded-[4px] border-[#5A2D2D] overflow-hidden">
            <div className="desktop-panel-header px-4 py-2.5 flex items-center gap-2 text-[#F85149]">
              <Trash2 className="w-4 h-4 shrink-0" />
              <h2
                id="delete-instance-heading"
                className="text-[12px] font-semibold uppercase tracking-[0.04em]"
              >
                Confirm Server Instance Deletion
              </h2>
            </div>

            <form
              onSubmit={(e) => void handleConfirmDelete(e)}
              className="p-4 space-y-3 text-[12px]"
            >
              <p className="text-[#E6E8EB] leading-relaxed">
                This will permanently remove{' '}
                <span className="font-semibold">{deleteTarget.name}</span> and
                all files inside its managed instance folder (
                <span className="font-mono-tabular">
                  server/, logs/, backups/, instance.json
                </span>
                ).
              </p>
              <p className="text-[11px] font-mono-tabular text-[#9AA3AD] break-all">
                {deleteTarget.instanceDirectory}
              </p>

              <div className="space-y-1.5">
                <label
                  htmlFor="delete-instance-confirm-input"
                  className="block text-[12px] font-medium text-[#E6E8EB]"
                >
                  Type <span className="font-mono-tabular">{deleteTarget.name}</span>{' '}
                  to confirm
                </label>
                <input
                  id="delete-instance-confirm-input"
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder={deleteTarget.name}
                  className="w-full px-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[12px] text-[#E6E8EB]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#262B31]">
                <button
                  type="button"
                  onClick={() => {
                    setDeleteTarget(null);
                    onClearInstancesError?.();
                  }}
                  disabled={instancesState.mutating}
                  className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    instancesState.mutating ||
                    deleteConfirmText.trim() !== deleteTarget.name
                  }
                  className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#F85149] hover:bg-[#ff665e] text-[#101214] border border-[#F85149] disabled:opacity-40"
                >
                  {instancesState.mutating
                    ? 'Deleting...'
                    : 'Delete Instance Permanently'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {pendingLeaveAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-config-leave-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#30363D] bg-[#171A1E] shadow-2xl overflow-hidden text-[12px]">
            <div className="px-4 py-3 border-b border-[#262B31] bg-[#121518] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0" />
              <h3
                id="unsaved-config-leave-title"
                className="text-[13px] font-semibold text-[#E6E8EB]"
              >
                Unsaved Configuration Changes
              </h3>
            </div>
            <div className="p-4 space-y-4">
              <p className="text-[#9AA3AD] leading-relaxed">
                You have unsaved edits to server configuration or startup settings.
                If you {pendingLeaveAction.label}, those changes will be discarded.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#262B31]">
                <button
                  type="button"
                  onClick={() => setPendingLeaveAction(null)}
                  className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = pendingLeaveAction;
                    setPendingLeaveAction(null);
                    setConfigDirty(false);
                    next.run();
                  }}
                  className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#F59E0B] hover:bg-[#D97706] text-[#101214]"
                >
                  Discard &amp; Continue
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
