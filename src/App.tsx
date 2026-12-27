import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import {
  DEFAULT_SECTION_ID,
  WorkspaceSectionId,
  getSectionById,
} from './lib/navigation';
import {
  OnboardingStepId,
  ProfileFormValues,
  shouldShowOnboardingOnStartup,
} from './lib/profile';
import {
  ApprovedJavaMajor,
  isActiveJavaInstallPhase,
} from './lib/prerequisites';
import {
  isActivePaperDownloadPhase,
  isActiveServerLifecycleState,
} from './lib/instances';
import {
  PropertyUpdateItem,
  RestoreServerPropertiesResult,
  SaveServerPropertiesResult,
} from './lib/serverConfig';
import {
  SaveInstanceStartupConfigPayload,
  SaveInstanceStartupConfigResult,
} from './lib/startupConfig';
import {
  BanActionKind,
  OperatorActionKind,
  WhitelistActionKind,
} from './lib/players';
import {
  CreateServerInstancePayload,
  DeleteServerInstancePayload,
  InstanceConsoleState,
  InstanceLifecycleStateBundle,
  InstanceLogContentState,
  InstanceLogFilesState,
  JavaInstallJobState,
  JavaInstallOptionsState,
  JavaScanState,
  NetworkAvailabilityState,
  PaperCatalogState,
  PaperCompatibilityState,
  PaperServerDownloadState,
  PaperVersionDetailsState,
  PlayerAdminSnapshotState,
  PrerequisitesState,
  ProfilePersistenceState,
  RuntimeBridgeState,
  ServerConfigLoadState,
  ServerInstancesState,
  StartPaperDownloadPayload,
  StartupConfigLoadState,
  SystemReadinessState,
  UpdateServerInstancePayload,
  acceptInstanceEula,
  assessPaperJavaCompatibility,
  cancelManagedJavaInstall,
  cancelPaperMcDownload,
  checkPaperMcNetworkAvailability,
  completeOnboardingProfile,
  createServerInstance,
  deleteServerInstance,
  evaluatePrerequisites,
  fetchInstanceConsoleOutput,
  fetchInstanceLifecycleStatus,
  fetchInstanceLogFiles,
  fetchJavaInstallOptions,
  fetchJavaInstallProgress,
  fetchPaperMcDownloadProgress,
  fetchPaperVersionDetails,
  fetchPaperVersions,
  fetchPlayerAdminSnapshot,
  fetchRuntimeBridgeState,
  fetchSystemReadinessSnapshot,
  forceStopServerInstance,
  getInstanceStartupConfig,
  initializeServerInstance,
  isTauriRuntime,
  kickOnlinePlayer,
  listServerInstances,
  loadOnboardingProfileState,
  loadServerPropertiesConfig,
  manageOperator,
  managePlayerBan,
  manageWhitelist,
  openInstanceFolder,
  queryOnlinePlayers,
  readInstanceLogFile,
  recoverInstanceMetadata,
  resetCorruptedProfile,
  resetJavaInstallState,
  restoreServerPropertiesBackup,
  saveInstanceStartupConfig,
  saveOnboardingDraft,
  saveServerPropertiesConfig,
  scanJavaInstallations,
  sendServerConsoleCommand,
  startManagedJavaInstall,
  startPaperMcServerDownload,
  startServerInstance,
  stopServerInstance,
  updateLocalProfile,
  updateServerInstance,
} from './lib/tauriBridge';
import { mergeIncrementalConsoleReport } from './lib/console';
import { BrandMark } from './components/BrandMark';
import { DesktopSidebar } from './components/DesktopSidebar';
import { DesktopHeader } from './components/DesktopHeader';
import { DashboardView } from './components/DashboardView';
import { InstancesView } from './components/InstancesView';
import { JavaRuntimeView } from './components/JavaRuntimeView';
import { JavaInstallModal } from './components/JavaInstallModal';
import { PaperMcView } from './components/PaperMcView';
import { ServerConsoleView } from './components/ServerConsoleView';
import { PlayerAdminView } from './components/PlayerAdminView';
import { PlannedModuleView } from './components/PlannedModuleView';
import { OnboardingFlow } from './components/OnboardingFlow';
import { ProfileEditorDialog } from './components/ProfileEditorDialog';
import { SystemReadinessDialog } from './components/SystemReadinessDialog';

export default function App() {
  const [activeSectionId, setActiveSectionId] =
    useState<WorkspaceSectionId>(DEFAULT_SECTION_ID);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [revisitingOnboarding, setRevisitingOnboarding] = useState(false);
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [readinessDialogOpen, setReadinessDialogOpen] = useState(false);
  const [javaInstallerModalOpen, setJavaInstallerModalOpen] = useState(false);

  const bridgeSeqRef = useRef(0);
  const scanSeqRef = useRef(0);
  const paperCatalogSeqRef = useRef(0);
  const paperDetailsSeqRef = useRef(0);
  const paperCompatSeqRef = useRef(0);
  const profileSeqRef = useRef(0);
  const readinessSeqRef = useRef(0);
  const networkSeqRef = useRef(0);
  const prereqSeqRef = useRef(0);
  const javaOptionsSeqRef = useRef(0);
  const javaJobSeqRef = useRef(0);
  const javaCancellingRef = useRef(false);
  const instancesSeqRef = useRef(0);
  const lifecycleSeqRef = useRef(0);
  const paperDownloadSeqRef = useRef(0);
  const paperDownloadCancellingRef = useRef(false);
  const consoleSeqRef = useRef(0);
  const consoleCursorRef = useRef<{
    instanceId: string;
    runId: number | null;
    latestSeq: number;
  } | null>(null);
  const logFilesSeqRef = useRef(0);
  const logContentSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const [bridgeState, setBridgeState] = useState<RuntimeBridgeState>(() => ({
    mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
    connected: false,
    loading: true,
    info: null,
    error: null,
    checkedAt: null,
  }));

  const [profileState, setProfileState] = useState<ProfilePersistenceState>(
    () => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: true,
      saving: false,
      startup: null,
      error: null,
    }),
  );

  const [readinessState, setReadinessState] = useState<SystemReadinessState>(
    () => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      snapshot: null,
      error: null,
    }),
  );

  const [networkState, setNetworkState] = useState<NetworkAvailabilityState>(
    () => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      hasChecked: false,
      report: null,
      error: null,
    }),
  );

  const [javaScanState, setJavaScanState] = useState<JavaScanState>(() => ({
    mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
    loading: false,
    hasScanned: false,
    report: null,
    error: null,
    checkedAt: null,
  }));

  const [paperCatalogState, setPaperCatalogState] = useState<PaperCatalogState>(
    () => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      hasFetched: false,
      catalog: null,
      error: null,
      checkedAt: null,
    }),
  );

  const [selectedPaperVersion, setSelectedPaperVersion] = useState<
    string | null
  >(null);

  const [paperDetailsState, setPaperDetailsState] =
    useState<PaperVersionDetailsState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      requestedVersion: null,
      report: null,
      error: null,
      checkedAt: null,
    }));

  const [paperCompatibilityState, setPaperCompatibilityState] =
    useState<PaperCompatibilityState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      report: null,
      error: null,
    }));

  const [prerequisitesState, setPrerequisitesState] =
    useState<PrerequisitesState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      report: null,
      error: null,
    }));

  const [javaOptionsState, setJavaOptionsState] =
    useState<JavaInstallOptionsState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      requestedMajor: null,
      report: null,
      error: null,
    }));

  const [javaInstallJobState, setJavaInstallJobState] =
    useState<JavaInstallJobState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      starting: false,
      cancelling: false,
      job: null,
      error: null,
    }));

  const [instancesState, setInstancesState] = useState<ServerInstancesState>(
    () => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      mutating: false,
      report: null,
      error: null,
    }),
  );

  const [folderOpenMessage, setFolderOpenMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [selectedLifecycleInstanceId, setSelectedLifecycleInstanceId] =
    useState<string | null>(null);

  const [instanceLifecycleState, setInstanceLifecycleState] =
    useState<InstanceLifecycleStateBundle>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: null,
    }));

  const [paperDownloadState, setPaperDownloadState] =
    useState<PaperServerDownloadState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      cancelling: false,
      progress: null,
      error: null,
    }));

  const [instanceConsoleState, setInstanceConsoleState] =
    useState<InstanceConsoleState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      report: null,
      error: null,
    }));

  const [logFilesState, setLogFilesState] = useState<InstanceLogFilesState>(
    () => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      report: null,
      error: null,
    }),
  );

  const [logContentState, setLogContentState] =
    useState<InstanceLogContentState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      report: null,
      error: null,
    }));

  const serverConfigSeqRef = useRef(0);
  const [serverConfigState, setServerConfigState] =
    useState<ServerConfigLoadState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      snapshot: null,
      error: null,
    }));
  const [serverConfigSaving, setServerConfigSaving] = useState(false);
  const [serverConfigRestoring, setServerConfigRestoring] = useState(false);
  const [serverConfigLastSave, setServerConfigLastSave] =
    useState<SaveServerPropertiesResult | null>(null);
  const [serverConfigLastRestore, setServerConfigLastRestore] =
    useState<RestoreServerPropertiesResult | null>(null);
  const [serverConfigActionError, setServerConfigActionError] = useState<
    string | null
  >(null);
  const [serverConfigDirty, setServerConfigDirty] = useState(false);

  const startupConfigSeqRef = useRef(0);
  const [startupConfigState, setStartupConfigState] =
    useState<StartupConfigLoadState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      snapshot: null,
      error: null,
    }));
  const [startupConfigSaving, setStartupConfigSaving] = useState(false);
  const [startupConfigLastSave, setStartupConfigLastSave] =
    useState<SaveInstanceStartupConfigResult | null>(null);
  const [startupConfigActionError, setStartupConfigActionError] = useState<
    string | null
  >(null);

  const playerAdminSeqRef = useRef(0);
  const [playerAdminState, setPlayerAdminState] =
    useState<PlayerAdminSnapshotState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      snapshot: null,
      error: null,
    }));

  const [pendingSectionSwitch, setPendingSectionSwitch] =
    useState<WorkspaceSectionId | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshBridge = useCallback(async () => {
    const seq = ++bridgeSeqRef.current;
    setBridgeState((prev) => ({ ...prev, loading: true }));
    const nextState = await fetchRuntimeBridgeState();
    if (!mountedRef.current || seq !== bridgeSeqRef.current) {
      return;
    }
    setBridgeState(nextState);
  }, []);

  const refreshProfileState = useCallback(async () => {
    const seq = ++profileSeqRef.current;
    setProfileState((prev) => ({ ...prev, loading: true, error: null }));
    const nextState = await loadOnboardingProfileState();
    if (!mountedRef.current || seq !== profileSeqRef.current) {
      return;
    }
    setProfileState(nextState);
  }, []);

  const refreshReadinessSnapshot = useCallback(async () => {
    const seq = ++readinessSeqRef.current;
    setReadinessState((prev) => ({ ...prev, loading: true, error: null }));
    const nextSnapshot = await fetchSystemReadinessSnapshot();
    if (!mountedRef.current || seq !== readinessSeqRef.current) {
      return;
    }
    setReadinessState(nextSnapshot);
  }, []);

  const runNetworkCheck = useCallback(async () => {
    const seq = ++networkSeqRef.current;
    setNetworkState((prev) => ({
      ...prev,
      loading: true,
      error: null,
    }));
    const nextNetwork = await checkPaperMcNetworkAvailability();
    if (!mountedRef.current || seq !== networkSeqRef.current) {
      return;
    }
    setNetworkState(nextNetwork);
  }, []);

  const runJavaScan = useCallback(async () => {
    const seq = ++scanSeqRef.current;
    setJavaScanState((prev) => ({
      ...prev,
      loading: true,
      report: null,
      error: null,
    }));
    const nextScan = await scanJavaInstallations();
    if (!mountedRef.current || seq !== scanSeqRef.current) {
      return;
    }
    setJavaScanState(nextScan);
  }, []);

  const handleFetchJavaOptions = useCallback(async (major: ApprovedJavaMajor) => {
    const seq = ++javaOptionsSeqRef.current;
    setJavaOptionsState((prev) => ({
      ...prev,
      loading: true,
      requestedMajor: major,
      error: null,
    }));
    const next = await fetchJavaInstallOptions(major);
    if (!mountedRef.current || seq !== javaOptionsSeqRef.current) {
      return;
    }
    setJavaOptionsState(next);
  }, []);

  const handleStartJavaInstall = useCallback(
    async (planId: string, userConfirmed: boolean) => {
      const seq = ++javaJobSeqRef.current;
      javaCancellingRef.current = false;
      setJavaInstallJobState((prev) => ({
        ...prev,
        starting: true,
        cancelling: false,
        error: null,
      }));
      const next = await startManagedJavaInstall(planId, userConfirmed);
      if (!mountedRef.current || seq !== javaJobSeqRef.current) {
        return;
      }
      setJavaInstallJobState(next);
    },
    [],
  );

  const handleCancelJavaInstall = useCallback(async (operationId: string) => {
    if (javaCancellingRef.current) {
      return;
    }
    const epochAtCancel = javaJobSeqRef.current;
    javaCancellingRef.current = true;
    setJavaInstallJobState((prev) => ({
      ...prev,
      cancelling: true,
      error: null,
    }));
    const next = await cancelManagedJavaInstall(operationId);
    if (!mountedRef.current || epochAtCancel !== javaJobSeqRef.current) {
      javaCancellingRef.current = false;
      return;
    }
    if (next.error) {
      javaCancellingRef.current = false;
      setJavaInstallJobState((prev) => ({
        ...prev,
        cancelling: false,
        job: next.job ?? prev.job,
        error: next.error,
      }));
      return;
    }
    javaCancellingRef.current = next.cancelling;
    setJavaInstallJobState(next);
  }, []);

  const handleResetJavaInstall = useCallback(async () => {
    const seq = ++javaJobSeqRef.current;
    javaCancellingRef.current = false;
    await resetJavaInstallState();
    if (!mountedRef.current || seq !== javaJobSeqRef.current) {
      return;
    }
    setJavaInstallJobState((prev) => ({
      ...prev,
      starting: false,
      cancelling: false,
      job: null,
      error: null,
    }));
  }, []);

  const refreshInstances = useCallback(async () => {
    const seq = ++instancesSeqRef.current;
    setInstancesState((prev) => ({ ...prev, loading: true, error: null }));
    const next = await listServerInstances();
    if (!mountedRef.current || seq !== instancesSeqRef.current) {
      return;
    }
    setInstancesState(next);
  }, []);

  const syncInstanceLifecycleInState = useCallback(
    (
      instanceId: string,
      nextLifecycleState: NonNullable<
        InstanceLifecycleStateBundle['snapshot']
      >['lifecycleState'],
    ) => {
      setInstancesState((prev) => {
        if (!prev.report) {
          return prev;
        }
        let changed = false;
        const nextInstances = prev.report.instances.map((item) => {
          if (
            item.instanceId === instanceId &&
            item.lifecycleState !== nextLifecycleState
          ) {
            changed = true;
            return { ...item, lifecycleState: nextLifecycleState };
          }
          return item;
        });
        if (!changed) {
          return prev;
        }
        return {
          ...prev,
          report: {
            ...prev.report,
            instances: nextInstances,
          },
        };
      });
    },
    [],
  );

  const refreshInstanceLifecycle = useCallback(
    async (instanceId: string) => {
      const seq = ++lifecycleSeqRef.current;
      setInstanceLifecycleState((prev) => ({
        ...prev,
        loading: true,
        error: null,
      }));
      const next = await fetchInstanceLifecycleStatus(instanceId);
      if (!mountedRef.current || seq !== lifecycleSeqRef.current) {
        return;
      }
      setInstanceLifecycleState(next);
      if (next.snapshot) {
        syncInstanceLifecycleInState(
          next.snapshot.instanceId,
          next.snapshot.lifecycleState,
        );
      }
    },
    [syncInstanceLifecycleInState],
  );

  const refreshInstanceConsole = useCallback(
    async (instanceId: string) => {
      const seq = ++consoleSeqRef.current;
      setInstanceConsoleState((prev) => ({
        ...prev,
        loading: true,
        error: null,
      }));
      const next = await fetchInstanceConsoleOutput(instanceId);
      if (!mountedRef.current || seq !== consoleSeqRef.current) {
        return;
      }
      if (next.report) {
        if (next.report.instanceId !== instanceId) {
          return;
        }
        consoleCursorRef.current = {
          instanceId: next.report.instanceId,
          runId: next.report.runId ?? null,
          latestSeq: next.report.latestSeq ?? 0,
        };
        setInstanceConsoleState((prev) => ({
          ...next,
          report: mergeIncrementalConsoleReport(
            prev.report?.instanceId === next.report!.instanceId
              ? prev.report
              : null,
            next.report!,
          ),
        }));
        syncInstanceLifecycleInState(
          next.report.instanceId,
          next.report.lifecycleState,
        );
      } else {
        setInstanceConsoleState(next);
      }
    },
    [syncInstanceLifecycleInState],
  );

  const handleSendServerCommand = useCallback(
    async (
      instanceId: string,
      command: string,
      expectedRunId: number | null,
    ) => {
      return sendServerConsoleCommand(instanceId, command, expectedRunId);
    },
    [],
  );

  const handleRefreshLogFiles = useCallback(async (instanceId: string) => {
    const seq = ++logFilesSeqRef.current;
    setLogFilesState((prev) => ({
      ...prev,
      loading: true,
      error: null,
    }));
    const next = await fetchInstanceLogFiles(instanceId);
    if (!mountedRef.current || seq !== logFilesSeqRef.current) {
      return;
    }
    if (next.report && next.report.instanceId !== instanceId) {
      return;
    }
    setLogFilesState(next);
  }, []);

  const handleReadLogFile = useCallback(
    async (
      instanceId: string,
      fileName: string,
      offsetBytes: number | null,
    ) => {
      const seq = ++logContentSeqRef.current;
      setLogContentState((prev) => ({
        ...prev,
        loading: true,
        error: null,
      }));
      const next = await readInstanceLogFile({
        instanceId,
        fileName,
        offsetBytes,
      });
      if (!mountedRef.current || seq !== logContentSeqRef.current) {
        return;
      }
      if (next.report && next.report.instanceId !== instanceId) {
        return;
      }
      setLogContentState(next);
    },
    [],
  );

  const handleReloadServerConfig = useCallback(async (instanceId: string) => {
    const seq = ++serverConfigSeqRef.current;
    setServerConfigState((prev) => ({
      ...prev,
      loading: true,
      error: null,
    }));
    const next = await loadServerPropertiesConfig(instanceId);
    if (!mountedRef.current || seq !== serverConfigSeqRef.current) {
      return;
    }
    setServerConfigState(next);
  }, []);

  const handleSaveServerConfig = useCallback(
    async (payload: {
      instanceId: string;
      updates: PropertyUpdateItem[];
      expectedFileSha256: string | null;
      userConfirmed: boolean;
    }) => {
      const seq = ++serverConfigSeqRef.current;
      setServerConfigSaving(true);
      setServerConfigActionError(null);
      setServerConfigLastSave(null);
      setServerConfigLastRestore(null);
      const outcome = await saveServerPropertiesConfig(payload);
      if (!mountedRef.current || seq !== serverConfigSeqRef.current) {
        return outcome;
      }
      setServerConfigSaving(false);
      if (outcome.error || !outcome.result) {
        setServerConfigActionError(
          outcome.error?.message ?? 'Could not save server.properties.',
        );
        return outcome;
      }
      setServerConfigLastSave(outcome.result);
      setServerConfigState({
        mode: outcome.mode,
        loading: false,
        snapshot: outcome.result.snapshot,
        error: null,
      });
      return outcome;
    },
    [],
  );

  const handleRestoreServerConfigBackup = useCallback(
    async (payload: {
      instanceId: string;
      backupId: string;
      expectedFileSha256: string | null;
      userConfirmed: boolean;
    }) => {
      const seq = ++serverConfigSeqRef.current;
      setServerConfigRestoring(true);
      setServerConfigActionError(null);
      setServerConfigLastSave(null);
      setServerConfigLastRestore(null);
      const outcome = await restoreServerPropertiesBackup(payload);
      if (!mountedRef.current || seq !== serverConfigSeqRef.current) {
        return outcome;
      }
      setServerConfigRestoring(false);
      if (outcome.error || !outcome.result) {
        setServerConfigActionError(
          outcome.error?.message ?? 'Could not restore configuration backup.',
        );
        return outcome;
      }
      setServerConfigLastRestore(outcome.result);
      setServerConfigState({
        mode: outcome.mode,
        loading: false,
        snapshot: outcome.result.snapshot,
        error: null,
      });
      return outcome;
    },
    [],
  );

  const handleReloadStartupConfig = useCallback(async (instanceId: string) => {
    const seq = ++startupConfigSeqRef.current;
    setStartupConfigState((prev) => ({
      ...prev,
      loading: true,
      error: null,
    }));
    const next = await getInstanceStartupConfig(instanceId);
    if (!mountedRef.current || seq !== startupConfigSeqRef.current) {
      return;
    }
    setStartupConfigState(next);
  }, []);

  const handleSaveStartupConfig = useCallback(
    async (payload: SaveInstanceStartupConfigPayload) => {
      const seq = ++startupConfigSeqRef.current;
      setStartupConfigSaving(true);
      setStartupConfigActionError(null);
      setStartupConfigLastSave(null);
      const outcome = await saveInstanceStartupConfig(payload);
      if (!mountedRef.current || seq !== startupConfigSeqRef.current) {
        return outcome;
      }
      setStartupConfigSaving(false);
      if (outcome.error || !outcome.result) {
        setStartupConfigActionError(
          outcome.error?.message ?? 'Could not save startup settings.',
        );
        return outcome;
      }
      setStartupConfigLastSave(outcome.result);
      setStartupConfigState({
        mode: outcome.mode,
        loading: false,
        snapshot: outcome.result.snapshot,
        error: null,
      });
      setInstancesState((prev) => ({
        ...prev,
        mode: outcome.mode,
        report: outcome.result!.report,
      }));
      if (selectedLifecycleInstanceId === payload.instanceId) {
        void refreshInstanceLifecycle(payload.instanceId);
      }
      return outcome;
    },
    [refreshInstanceLifecycle, selectedLifecycleInstanceId],
  );

  const handleSelectInstanceForLifecycle = useCallback(
    (instanceId: string | null) => {
      setSelectedLifecycleInstanceId((prev) =>
        prev === instanceId ? prev : instanceId,
      );
    },
    [],
  );

  const handleRefreshPlayerAdmin = useCallback(
    async (instanceId: string, refreshOnline: boolean) => {
      const seq = ++playerAdminSeqRef.current;
      setPlayerAdminState((prev) => ({
        ...prev,
        loading: true,
        error: null,
      }));
      const next = await fetchPlayerAdminSnapshot(instanceId, refreshOnline);
      if (!mountedRef.current || seq !== playerAdminSeqRef.current) {
        return;
      }
      if (next.snapshot && next.snapshot.instanceId !== instanceId) {
        return;
      }
      setPlayerAdminState(next);
    },
    [],
  );

  const handleQueryOnlinePlayers = useCallback(
    async (instanceId: string, expectedRunId: number | null) => {
      const seq = ++playerAdminSeqRef.current;
      setPlayerAdminState((prev) => ({
        ...prev,
        loading: true,
        error: null,
      }));
      const next = await queryOnlinePlayers(instanceId, expectedRunId);
      if (!mountedRef.current || seq !== playerAdminSeqRef.current) {
        return;
      }
      if (next.snapshot && next.snapshot.instanceId !== instanceId) {
        return;
      }
      setPlayerAdminState(next);
    },
    [],
  );

  const handleManageWhitelist = useCallback(
    async (payload: {
      instanceId: string;
      action: WhitelistActionKind;
      playerName: string;
      playerUuid?: string | null;
      expectedRunId?: number | null;
      expectedFileSha256?: string | null;
      userConfirmed: boolean;
    }) => {
      const seq = ++playerAdminSeqRef.current;
      const outcome = await manageWhitelist(payload);
      if (
        mountedRef.current &&
        seq === playerAdminSeqRef.current &&
        outcome.result &&
        outcome.result.snapshot.instanceId === payload.instanceId
      ) {
        setPlayerAdminState({
          mode: outcome.mode,
          loading: false,
          snapshot: outcome.result.snapshot,
          error: null,
        });
      }
      return outcome;
    },
    [],
  );

  const handleManageOperator = useCallback(
    async (payload: {
      instanceId: string;
      action: OperatorActionKind;
      playerName: string;
      playerUuid?: string | null;
      expectedRunId?: number | null;
      expectedFileSha256?: string | null;
      userConfirmed: boolean;
    }) => {
      const seq = ++playerAdminSeqRef.current;
      const outcome = await manageOperator(payload);
      if (
        mountedRef.current &&
        seq === playerAdminSeqRef.current &&
        outcome.result &&
        outcome.result.snapshot.instanceId === payload.instanceId
      ) {
        setPlayerAdminState({
          mode: outcome.mode,
          loading: false,
          snapshot: outcome.result.snapshot,
          error: null,
        });
      }
      return outcome;
    },
    [],
  );

  const handleKickPlayer = useCallback(
    async (payload: {
      instanceId: string;
      playerName: string;
      reason?: string | null;
      expectedRunId?: number | null;
      userConfirmed: boolean;
    }) => {
      const seq = ++playerAdminSeqRef.current;
      const outcome = await kickOnlinePlayer(payload);
      if (
        mountedRef.current &&
        seq === playerAdminSeqRef.current &&
        outcome.result &&
        outcome.result.snapshot.instanceId === payload.instanceId
      ) {
        setPlayerAdminState({
          mode: outcome.mode,
          loading: false,
          snapshot: outcome.result.snapshot,
          error: null,
        });
      }
      return outcome;
    },
    [],
  );

  const handleManageBan = useCallback(
    async (payload: {
      instanceId: string;
      action: BanActionKind;
      playerName: string;
      playerUuid?: string | null;
      reason?: string | null;
      expectedRunId?: number | null;
      expectedFileSha256?: string | null;
      userConfirmed: boolean;
    }) => {
      const seq = ++playerAdminSeqRef.current;
      const outcome = await managePlayerBan(payload);
      if (
        mountedRef.current &&
        seq === playerAdminSeqRef.current &&
        outcome.result &&
        outcome.result.snapshot.instanceId === payload.instanceId
      ) {
        setPlayerAdminState({
          mode: outcome.mode,
          loading: false,
          snapshot: outcome.result.snapshot,
          error: null,
        });
      }
      return outcome;
    },
    [],
  );

  useEffect(() => {
    serverConfigSeqRef.current += 1;
    startupConfigSeqRef.current += 1;
    playerAdminSeqRef.current += 1;
    setServerConfigSaving(false);
    setServerConfigRestoring(false);
    setServerConfigLastSave(null);
    setServerConfigLastRestore(null);
    setServerConfigActionError(null);
    setServerConfigDirty(false);
    setServerConfigState((cfgPrev) => ({
      ...cfgPrev,
      loading: false,
      snapshot: null,
      error: null,
    }));
    setStartupConfigSaving(false);
    setStartupConfigLastSave(null);
    setStartupConfigActionError(null);
    setStartupConfigState((stPrev) => ({
      ...stPrev,
      loading: false,
      snapshot: null,
      error: null,
    }));
    setPlayerAdminState((paPrev) => ({
      ...paPrev,
      loading: false,
      snapshot: null,
      error: null,
    }));
  }, [selectedLifecycleInstanceId]);

  useEffect(() => {
    if (
      activeSectionId === 'players' &&
      selectedLifecycleInstanceId &&
      isTauriRuntime()
    ) {
      void handleRefreshPlayerAdmin(selectedLifecycleInstanceId, false);
    }
  }, [activeSectionId, handleRefreshPlayerAdmin, selectedLifecycleInstanceId]);

  const handleSelectSection = useCallback(
    (nextSectionId: WorkspaceSectionId) => {
      if (
        activeSectionId === 'instances' &&
        nextSectionId !== 'instances' &&
        serverConfigDirty
      ) {
        setPendingSectionSwitch(nextSectionId);
        return;
      }
      setActiveSectionId(nextSectionId);
    },
    [activeSectionId, serverConfigDirty],
  );

  const handleStartPaperDownload = useCallback(
    async (payload: StartPaperDownloadPayload) => {
      const seq = ++paperDownloadSeqRef.current;
      paperDownloadCancellingRef.current = false;
      setPaperDownloadState((prev) => ({
        ...prev,
        loading: true,
        cancelling: false,
        error: null,
      }));
      const next = await startPaperMcServerDownload(payload);
      if (!mountedRef.current || seq !== paperDownloadSeqRef.current) {
        return;
      }
      setPaperDownloadState(next);
      if (
        next.error ||
        (next.progress && !isActivePaperDownloadPhase(next.progress.phase))
      ) {
        void refreshInstanceLifecycle(payload.instanceId);
        void refreshInstances();
      }
    },
    [refreshInstanceLifecycle, refreshInstances],
  );

  const handleCancelPaperDownload = useCallback(async (instanceId: string) => {
    if (paperDownloadCancellingRef.current) {
      return;
    }
    const epochAtCancel = paperDownloadSeqRef.current;
    paperDownloadCancellingRef.current = true;
    setPaperDownloadState((prev) => ({
      ...prev,
      cancelling: true,
      error: null,
    }));
    const next = await cancelPaperMcDownload(instanceId);
    if (!mountedRef.current || epochAtCancel !== paperDownloadSeqRef.current) {
      paperDownloadCancellingRef.current = false;
      return;
    }
    if (next.error) {
      paperDownloadCancellingRef.current = false;
      setPaperDownloadState((prev) => ({
        ...prev,
        cancelling: false,
        progress: next.progress ?? prev.progress,
        error: next.error,
      }));
      return;
    }
    paperDownloadCancellingRef.current = next.cancelling;
    setPaperDownloadState(next);
  }, []);

  const runLifecycleMutation = useCallback(
    async (
      instanceId: string,
      action: () => Promise<InstanceLifecycleStateBundle>,
      options: { refreshConsole?: boolean; refreshList?: boolean } = {},
    ) => {
      const seq = ++lifecycleSeqRef.current;
      setInstanceLifecycleState((prev) => ({
        ...prev,
        mutating: true,
        error: null,
      }));
      const next = await action();
      if (!mountedRef.current || seq !== lifecycleSeqRef.current) {
        return;
      }
      if (next.error) {
        setInstanceLifecycleState((prev) => ({
          ...prev,
          mutating: false,
          snapshot: next.snapshot ?? prev.snapshot,
          error: next.error,
        }));
      } else {
        setInstanceLifecycleState(next);
        if (next.snapshot) {
          syncInstanceLifecycleInState(
            next.snapshot.instanceId,
            next.snapshot.lifecycleState,
          );
        }
      }
      if (options.refreshConsole) {
        void refreshInstanceConsole(instanceId);
      }
      if (options.refreshList) {
        void refreshInstances();
      }
    },
    [refreshInstanceConsole, refreshInstances, syncInstanceLifecycleInState],
  );

  const handleAcceptEula = useCallback(
    async (instanceId: string, accepted: boolean) => {
      await runLifecycleMutation(
        instanceId,
        () => acceptInstanceEula(instanceId, accepted),
        { refreshList: true },
      );
    },
    [runLifecycleMutation],
  );

  const handleInitializeServer = useCallback(
    async (instanceId: string) => {
      await runLifecycleMutation(
        instanceId,
        () => initializeServerInstance(instanceId),
        { refreshList: true },
      );
    },
    [runLifecycleMutation],
  );

  const handleStartServer = useCallback(
    async (instanceId: string) => {
      await runLifecycleMutation(
        instanceId,
        () => startServerInstance(instanceId),
        { refreshConsole: true, refreshList: true },
      );
    },
    [runLifecycleMutation],
  );

  const handleStopServer = useCallback(
    async (instanceId: string) => {
      await runLifecycleMutation(
        instanceId,
        () => stopServerInstance(instanceId),
        { refreshConsole: true, refreshList: true },
      );
    },
    [runLifecycleMutation],
  );

  const handleForceStopServer = useCallback(
    async (instanceId: string, confirmForceStop: boolean) => {
      await runLifecycleMutation(
        instanceId,
        () => forceStopServerInstance(instanceId, confirmForceStop),
        { refreshConsole: true, refreshList: true },
      );
    },
    [runLifecycleMutation],
  );

  const handleCreateInstance = useCallback(
    async (payload: CreateServerInstancePayload): Promise<boolean> => {
      const seq = ++instancesSeqRef.current;
      setInstancesState((prev) => ({ ...prev, mutating: true, error: null }));
      const outcome = await createServerInstance(payload);
      if (!mountedRef.current || seq !== instancesSeqRef.current) {
        return false;
      }
      if (!outcome.ok || !outcome.result) {
        setInstancesState((prev) => ({
          ...prev,
          mutating: false,
          error: outcome.error,
        }));
        return false;
      }
      setInstancesState((prev) => ({
        ...prev,
        mutating: false,
        report: outcome.result?.report ?? prev.report,
        error: null,
      }));
      return true;
    },
    [],
  );

  const handleUpdateInstance = useCallback(
    async (payload: UpdateServerInstancePayload): Promise<boolean> => {
      const seq = ++instancesSeqRef.current;
      setInstancesState((prev) => ({ ...prev, mutating: true, error: null }));
      const outcome = await updateServerInstance(payload);
      if (!mountedRef.current || seq !== instancesSeqRef.current) {
        return false;
      }
      if (!outcome.ok || !outcome.result) {
        setInstancesState((prev) => ({
          ...prev,
          mutating: false,
          error: outcome.error,
        }));
        return false;
      }
      setInstancesState((prev) => ({
        ...prev,
        mutating: false,
        report: outcome.result?.report ?? prev.report,
        error: null,
      }));
      if (selectedLifecycleInstanceId === payload.instanceId) {
        void refreshInstanceLifecycle(payload.instanceId);
      }
      return true;
    },
    [refreshInstanceLifecycle, selectedLifecycleInstanceId],
  );

  const handleDeleteInstance = useCallback(
    async (payload: DeleteServerInstancePayload): Promise<boolean> => {
      const seq = ++instancesSeqRef.current;
      setInstancesState((prev) => ({ ...prev, mutating: true, error: null }));
      const outcome = await deleteServerInstance(payload);
      if (!mountedRef.current || seq !== instancesSeqRef.current) {
        return false;
      }
      if (!outcome.ok || !outcome.result) {
        setInstancesState((prev) => ({
          ...prev,
          mutating: false,
          error: outcome.error,
        }));
        return false;
      }
      setFolderOpenMessage(null);
      setInstancesState((prev) => ({
        ...prev,
        mutating: false,
        report: outcome.result?.report ?? prev.report,
        error: null,
      }));
      return true;
    },
    [],
  );

  const handleOpenInstanceFolder = useCallback(async (instanceId: string) => {
    const res = await openInstanceFolder(instanceId);
    if (!mountedRef.current) {
      return;
    }
    if (res.ok && res.path) {
      setFolderOpenMessage({
        ok: true,
        text: `Opened managed directory: ${res.path}`,
      });
    } else {
      setFolderOpenMessage({
        ok: false,
        text:
          res.error?.message ??
          'Could not open the selected instance directory.',
      });
    }
  }, []);

  const handleRecoverInstanceMetadata = useCallback(
    async (instanceId: string): Promise<boolean> => {
      const seq = ++instancesSeqRef.current;
      setInstancesState((prev) => ({ ...prev, mutating: true, error: null }));
      const outcome = await recoverInstanceMetadata(instanceId);
      if (!mountedRef.current || seq !== instancesSeqRef.current) {
        return false;
      }
      if (!outcome.ok || !outcome.result) {
        setInstancesState((prev) => ({
          ...prev,
          mutating: false,
          error: outcome.error,
        }));
        return false;
      }
      setInstancesState((prev) => ({
        ...prev,
        mutating: false,
        report: outcome.result?.report ?? prev.report,
        error: null,
      }));
      return true;
    },
    [],
  );

  const handleSaveOnboardingDraft = useCallback(
    async (
      currentStep: OnboardingStepId,
      values: ProfileFormValues,
    ): Promise<boolean> => {
      const seq = ++profileSeqRef.current;
      setProfileState((prev) => ({ ...prev, saving: true, error: null }));
      const existingProfileId =
        profileState.startup?.onboardingDraft?.profileId ??
        profileState.startup?.profile?.profileId ??
        null;
      const next = await saveOnboardingDraft({
        currentStep,
        profileId: existingProfileId,
        displayName: values.displayName,
        avatarId: values.avatarId,
        preferredLanguage: values.preferredLanguage,
        preferences: values.preferences,
        javaCheckedDuringOnboarding: javaScanState.hasScanned,
      });
      if (!mountedRef.current || seq !== profileSeqRef.current) {
        return false;
      }
      if (next.error) {
        setProfileState((prev) => ({
          ...prev,
          saving: false,
          error: next.error,
        }));
        return false;
      }
      setProfileState(next);
      return true;
    },
    [
      javaScanState.hasScanned,
      profileState.startup?.onboardingDraft?.profileId,
      profileState.startup?.profile?.profileId,
    ],
  );

  const handleCompleteOnboarding = useCallback(
    async (values: ProfileFormValues): Promise<boolean> => {
      const seq = ++profileSeqRef.current;
      setProfileState((prev) => ({ ...prev, saving: true, error: null }));
      const existingProfileId =
        profileState.startup?.onboardingDraft?.profileId ??
        profileState.startup?.profile?.profileId ??
        null;
      const next = await completeOnboardingProfile({
        profileId: existingProfileId,
        displayName: values.displayName,
        avatarId: values.avatarId,
        preferredLanguage: values.preferredLanguage,
        preferences: values.preferences,
      });
      if (!mountedRef.current || seq !== profileSeqRef.current) {
        return false;
      }
      if (next.error) {
        setProfileState((prev) => ({
          ...prev,
          saving: false,
          error: next.error,
        }));
        return false;
      }
      setProfileState(next);
      setRevisitingOnboarding(false);
      setActiveSectionId('dashboard');
      return true;
    },
    [
      profileState.startup?.onboardingDraft?.profileId,
      profileState.startup?.profile?.profileId,
    ],
  );

  const handleUpdateProfile = useCallback(
    async (values: ProfileFormValues): Promise<boolean> => {
      const seq = ++profileSeqRef.current;
      setProfileState((prev) => ({ ...prev, saving: true, error: null }));
      const next = await updateLocalProfile({
        displayName: values.displayName,
        avatarId: values.avatarId,
        preferredLanguage: values.preferredLanguage,
        preferences: values.preferences,
      });
      if (!mountedRef.current || seq !== profileSeqRef.current) {
        return false;
      }
      if (next.error) {
        setProfileState((prev) => ({
          ...prev,
          saving: false,
          error: next.error,
        }));
        return false;
      }
      setProfileState(next);
      return true;
    },
    [],
  );

  const handleResetCorruptedProfile = useCallback(async () => {
    const seq = ++profileSeqRef.current;
    setProfileState((prev) => ({ ...prev, saving: true, error: null }));
    const next = await resetCorruptedProfile();
    if (!mountedRef.current || seq !== profileSeqRef.current) {
      return;
    }
    if (next.error) {
      setProfileState((prev) => ({
        ...prev,
        saving: false,
        error: next.error,
      }));
      return;
    }
    setProfileState(next);
  }, []);

  const selectPaperVersion = useCallback(
    async (version: string, forceRefresh = false) => {
      setSelectedPaperVersion(version);
      const seq = ++paperDetailsSeqRef.current;
      setPaperDetailsState((prev) => ({
        ...prev,
        loading: true,
        requestedVersion: version,
        report: null,
        error: null,
      }));
      const nextDetails = await fetchPaperVersionDetails(version, forceRefresh);
      if (!mountedRef.current || seq !== paperDetailsSeqRef.current) {
        return;
      }
      setPaperDetailsState(nextDetails);
    },
    [],
  );

  const loadPaperVersions = useCallback(
    async (forceRefresh = false) => {
      const seq = ++paperCatalogSeqRef.current;
      setPaperCatalogState((prev) => ({
        ...prev,
        loading: true,
        error: null,
      }));
      const nextCatalog = await fetchPaperVersions(forceRefresh);
      if (!mountedRef.current || seq !== paperCatalogSeqRef.current) {
        return;
      }
      setPaperCatalogState(nextCatalog);

      if (nextCatalog.catalog && nextCatalog.catalog.versions.length > 0) {
        const defaultTarget =
          selectedPaperVersion &&
          nextCatalog.catalog.versions.includes(selectedPaperVersion)
            ? selectedPaperVersion
            : (nextCatalog.catalog.latestVersion ??
              nextCatalog.catalog.versions[0]);
        if (defaultTarget) {
          void selectPaperVersion(defaultTarget, forceRefresh);
        }
      }
    },
    [selectedPaperVersion, selectPaperVersion],
  );

  // Run Java compatibility assessment whenever the selected version details or Java scan results change.
  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    if (!selectedPaperVersion || !javaScanState.hasScanned || !javaScanState.report) {
      setPaperCompatibilityState((prev) => ({
        ...prev,
        loading: false,
        report: null,
        error: null,
      }));
      return;
    }
    if (
      paperDetailsState.loading ||
      paperDetailsState.requestedVersion !== selectedPaperVersion ||
      !paperDetailsState.report
    ) {
      return;
    }

    const seq = ++paperCompatSeqRef.current;
    setPaperCompatibilityState((prev) => ({
      ...prev,
      loading: true,
      error: null,
    }));

    void assessPaperJavaCompatibility(
      selectedPaperVersion,
      paperDetailsState.report.minimumJavaVersion,
      javaScanState.report.installations,
    ).then((nextCompat) => {
      if (!mountedRef.current || seq !== paperCompatSeqRef.current) {
        return;
      }
      setPaperCompatibilityState(nextCompat);
    });
  }, [
    selectedPaperVersion,
    paperDetailsState.loading,
    paperDetailsState.requestedVersion,
    paperDetailsState.report,
    javaScanState.hasScanned,
    javaScanState.report,
  ]);

  // Evaluate Stage 05 prerequisite status summary cleanly from existing known inputs.
  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    const seq = ++prereqSeqRef.current;
    const minimumJavaVersion =
      paperDetailsState.requestedVersion === selectedPaperVersion
        ? paperDetailsState.report?.minimumJavaVersion ?? null
        : null;
    const networkReachable =
      networkState.hasChecked && networkState.report
        ? networkState.report.status === 'ready'
        : null;

    setPrerequisitesState((prev) => ({ ...prev, loading: true }));
    void evaluatePrerequisites({
      selectedPaperVersion,
      minimumJavaVersion,
      javaScanRun: javaScanState.hasScanned,
      installations: javaScanState.report?.installations ?? [],
      networkChecked: networkState.hasChecked,
      networkReachable,
    }).then((next) => {
      if (!mountedRef.current || seq !== prereqSeqRef.current) {
        return;
      }
      setPrerequisitesState(next);
    });
  }, [
    profileState.startup?.status,
    readinessState.snapshot,
    selectedPaperVersion,
    paperDetailsState.requestedVersion,
    paperDetailsState.report,
    javaScanState.hasScanned,
    javaScanState.report,
    networkState.hasChecked,
    networkState.report,
    javaInstallJobState.job?.phase,
  ]);

  // Poll active Java installation progress while downloading/verifying/extracting.
  const activeJobId = javaInstallJobState.job?.operationId ?? null;
  const activeJobPhase = javaInstallJobState.job?.phase ?? null;
  useEffect(() => {
    if (
      !isTauriRuntime() ||
      !activeJobId ||
      !activeJobPhase ||
      !isActiveJavaInstallPhase(activeJobPhase)
    ) {
      return;
    }

    let effectCancelled = false;
    const pollEpoch = javaJobSeqRef.current;
    let pollInFlight = false;

    const timer = window.setInterval(() => {
      if (pollInFlight) {
        return;
      }
      pollInFlight = true;
      void fetchJavaInstallProgress(activeJobId)
        .then((next) => {
          if (
            !mountedRef.current ||
            effectCancelled ||
            pollEpoch !== javaJobSeqRef.current
          ) {
            return;
          }
          if (next.job && next.job.operationId !== activeJobId) {
            return;
          }
          setJavaInstallJobState((prev) => {
            const nextCancelling =
              next.job && isActiveJavaInstallPhase(next.job.phase)
                ? prev.cancelling
                : false;
            javaCancellingRef.current = nextCancelling;
            return {
              ...next,
              cancelling: nextCancelling,
            };
          });
          if (next.job?.phase === 'completed_verified') {
            if (next.job.updatedScanReport) {
              setJavaScanState({
                mode: 'tauri-desktop',
                loading: false,
                hasScanned: true,
                report: next.job.updatedScanReport,
                error: null,
                checkedAt: new Date().toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                }),
              });
            } else {
              void runJavaScan();
            }
          }
        })
        .finally(() => {
          pollInFlight = false;
        });
    }, 250);

    return () => {
      effectCancelled = true;
      window.clearInterval(timer);
    };
  }, [activeJobId, activeJobPhase, runJavaScan]);

  // Refresh selected instance lifecycle, console, and any in-flight PaperMC download when selection changes.
  useEffect(() => {
    logFilesSeqRef.current += 1;
    logContentSeqRef.current += 1;
    setLogFilesState({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      report: null,
      error: null,
    });
    setLogContentState({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      report: null,
      error: null,
    });
    if (!selectedLifecycleInstanceId) {
      lifecycleSeqRef.current += 1;
      consoleSeqRef.current += 1;
      consoleCursorRef.current = null;
      setInstanceLifecycleState({
        mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
        loading: false,
        mutating: false,
        snapshot: null,
        error: null,
      });
      setInstanceConsoleState({
        mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
        loading: false,
        report: null,
        error: null,
      });
      return;
    }

    consoleCursorRef.current = null;
    void refreshInstanceLifecycle(selectedLifecycleInstanceId);
    void refreshInstanceConsole(selectedLifecycleInstanceId);

    if (isTauriRuntime()) {
      const seq = ++paperDownloadSeqRef.current;
      void fetchPaperMcDownloadProgress(selectedLifecycleInstanceId).then(
        (dlState) => {
          if (!mountedRef.current || seq !== paperDownloadSeqRef.current) {
            return;
          }
          setPaperDownloadState((prev) => ({
            ...dlState,
            cancelling:
              dlState.progress &&
              isActivePaperDownloadPhase(dlState.progress.phase)
                ? prev.cancelling
                : false,
          }));
        },
      );
    }
  }, [
    refreshInstanceConsole,
    refreshInstanceLifecycle,
    selectedLifecycleInstanceId,
  ]);

  // Poll active PaperMC JAR download progress while downloading/verifying/installing.
  const activePaperDlInstanceId =
    paperDownloadState.progress?.instanceId ?? null;
  const activePaperDlPhase = paperDownloadState.progress?.phase ?? null;
  useEffect(() => {
    if (
      !isTauriRuntime() ||
      !activePaperDlInstanceId ||
      !activePaperDlPhase ||
      !isActivePaperDownloadPhase(activePaperDlPhase)
    ) {
      return;
    }

    let effectCancelled = false;
    const pollEpoch = paperDownloadSeqRef.current;
    let pollInFlight = false;

    const timer = window.setInterval(() => {
      if (pollInFlight) {
        return;
      }
      pollInFlight = true;
      void fetchPaperMcDownloadProgress(activePaperDlInstanceId)
        .then((next) => {
          if (
            !mountedRef.current ||
            effectCancelled ||
            pollEpoch !== paperDownloadSeqRef.current
          ) {
            return;
          }
          setPaperDownloadState((prev) => {
            const nextCancelling =
              next.progress && isActivePaperDownloadPhase(next.progress.phase)
                ? prev.cancelling
                : false;
            paperDownloadCancellingRef.current = nextCancelling;
            return {
              ...next,
              cancelling: nextCancelling,
            };
          });
          if (
            next.progress &&
            !isActivePaperDownloadPhase(next.progress.phase)
          ) {
            void refreshInstanceLifecycle(activePaperDlInstanceId);
            void refreshInstances();
          }
        })
        .finally(() => {
          pollInFlight = false;
        });
    }, 250);

    return () => {
      effectCancelled = true;
      window.clearInterval(timer);
    };
  }, [
    activePaperDlInstanceId,
    activePaperDlPhase,
    refreshInstanceLifecycle,
    refreshInstances,
  ]);

  // Poll live lifecycle snapshot and stdout/stderr console while the selected server process is active.
  const selectedInstanceRecord =
    instancesState.report?.instances.find(
      (item) => item.instanceId === selectedLifecycleInstanceId,
    ) ?? null;
  const effectiveSelectedLifecycle =
    instanceLifecycleState.snapshot?.instanceId === selectedLifecycleInstanceId
      ? instanceLifecycleState.snapshot.lifecycleState
      : selectedInstanceRecord?.lifecycleState ?? null;
  const selectedProcessActive = Boolean(
    selectedLifecycleInstanceId &&
      ((instanceLifecycleState.snapshot?.instanceId ===
        selectedLifecycleInstanceId &&
        instanceLifecycleState.snapshot.processRunning) ||
        (effectiveSelectedLifecycle !== null &&
          isActiveServerLifecycleState(effectiveSelectedLifecycle))),
  );

  useEffect(() => {
    if (
      !isTauriRuntime() ||
      !selectedLifecycleInstanceId ||
      !selectedProcessActive
    ) {
      return;
    }

    let effectCancelled = false;
    const targetId = selectedLifecycleInstanceId;
    let pollInFlight = false;

    const pollIntervalMs =
      effectiveSelectedLifecycle === 'running' ? 2000 : 1000;

    const timer = window.setInterval(() => {
      if (pollInFlight) {
        return;
      }
      pollInFlight = true;
      // Capture current request sequence counters without incrementing so an active
      // Start/Stop/ForceStop mutation is never cancelled by a background poll.
      const lifeSeqAtPoll = lifecycleSeqRef.current;
      const conSeqAtPoll = consoleSeqRef.current;
      const cursor =
        consoleCursorRef.current &&
        consoleCursorRef.current.instanceId === targetId
          ? consoleCursorRef.current
          : null;
      const consoleOptions =
        cursor && cursor.runId !== null
          ? { sinceSeq: cursor.latestSeq, runId: cursor.runId }
          : undefined;
      void Promise.all([
        fetchInstanceLifecycleStatus(targetId),
        fetchInstanceConsoleOutput(targetId, undefined, consoleOptions),
      ])
        .then(([lifeRes, consoleRes]) => {
          if (!mountedRef.current || effectCancelled) {
            return;
          }
          const lifeCurrent = lifeSeqAtPoll === lifecycleSeqRef.current;
          const conCurrent = conSeqAtPoll === consoleSeqRef.current;

          if (
            lifeCurrent &&
            (!lifeRes.snapshot || lifeRes.snapshot.instanceId === targetId)
          ) {
            setInstanceLifecycleState((prev) => {
              if (lifeRes.error && !lifeRes.snapshot) {
                return prev;
              }
              return {
                ...lifeRes,
                mutating: prev.mutating,
              };
            });
            if (lifeRes.snapshot) {
              syncInstanceLifecycleInState(
                lifeRes.snapshot.instanceId,
                lifeRes.snapshot.lifecycleState,
              );
              if (!lifeRes.snapshot.processRunning) {
                void refreshInstances();
              }
            }
          }

          if (
            conCurrent &&
            (!consoleRes.report || consoleRes.report.instanceId === targetId)
          ) {
            if (consoleRes.report) {
              const incomingReport = consoleRes.report;
              consoleCursorRef.current = {
                instanceId: incomingReport.instanceId,
                runId: incomingReport.runId ?? null,
                latestSeq: incomingReport.latestSeq ?? 0,
              };
              setInstanceConsoleState((prev) => ({
                ...consoleRes,
                report: mergeIncrementalConsoleReport(
                  prev.report?.instanceId === incomingReport.instanceId
                    ? prev.report
                    : null,
                  incomingReport,
                ),
              }));
            } else if (!consoleRes.error) {
              setInstanceConsoleState(consoleRes);
            }
          }
        })
        .finally(() => {
          pollInFlight = false;
        });
    }, pollIntervalMs);

    return () => {
      effectCancelled = true;
      window.clearInterval(timer);
    };
  }, [
    effectiveSelectedLifecycle,
    refreshInstances,
    selectedLifecycleInstanceId,
    selectedProcessActive,
    syncInstanceLifecycleInState,
  ]);

  // Startup initialization: verify desktop bridge, profile state, and non-invasive storage snapshot.
  // Never triggers Java installation scans or external network checks automatically.
  useEffect(() => {
    void refreshBridge();
    void refreshProfileState();
    void refreshReadinessSnapshot();
    void refreshInstances();
  }, [
    refreshBridge,
    refreshProfileState,
    refreshReadinessSnapshot,
    refreshInstances,
  ]);

  const activeSection = getSectionById(activeSectionId);
  const localProfile = profileState.startup?.profile ?? null;
  const compactDensity = Boolean(
    localProfile?.preferences.compactWorkspaceDensity,
  );

  if (profileState.loading) {
    return (
      <div className="min-h-screen w-full bg-[#101214] text-[#E6E8EB] flex items-center justify-center p-6">
        <div className="w-full max-w-[420px] desktop-panel rounded-[4px] p-5 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <BrandMark className="w-7 h-7 shrink-0" />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#E6E8EB]">
                SHADOW MC HOST
              </p>
              <p className="text-[11px] text-[#707984]">
                Checking local profile &amp; application storage...
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-[12px] text-[#9AA3AD] pt-1">
            <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>Loading local desktop workspace</span>
          </div>
        </div>
      </div>
    );
  }

  if (profileState.error && !profileState.startup) {
    return (
      <div className="min-h-screen w-full bg-[#101214] text-[#E6E8EB] flex items-center justify-center p-6">
        <div className="w-full max-w-[500px] desktop-panel rounded-[4px] border-[#5A2D2D] overflow-hidden">
          <div className="desktop-panel-header px-4 py-2.5 flex items-center gap-2 text-[#F85149]">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <h1 className="text-[13px] font-semibold">
              Failed to load local profile state ({profileState.error.code})
            </h1>
          </div>
          <div className="p-4 space-y-3">
            <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
              {profileState.error.message}
            </p>
            <button
              type="button"
              onClick={() => void refreshProfileState()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#9AA3AD]" />
              <span>Retry Startup Load</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const recommendedJavaMajor =
    prerequisitesState.report?.recommendedJavaMajor ??
    paperCompatibilityState.report?.documentedRecommendedJava ??
    (paperDetailsState.requestedVersion === selectedPaperVersion
      ? paperDetailsState.report?.minimumJavaVersion ?? null
      : null);

  const renderJavaInstallModal = () =>
    javaInstallerModalOpen ? (
      <JavaInstallModal
        mode={bridgeState.mode}
        selectedPaperVersion={selectedPaperVersion}
        recommendedJavaMajor={recommendedJavaMajor}
        optionsState={javaOptionsState}
        jobState={javaInstallJobState}
        onFetchOptions={(major) => void handleFetchJavaOptions(major)}
        onStartInstall={(planId, confirmed) =>
          void handleStartJavaInstall(planId, confirmed)
        }
        onCancelInstall={(opId) => void handleCancelJavaInstall(opId)}
        onResetInstall={() => void handleResetJavaInstall()}
        onClose={() => setJavaInstallerModalOpen(false)}
      />
    ) : null;

  const previewAutostartSkipped =
    !isTauriRuntime() &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  if (
    !previewAutostartSkipped &&
    (shouldShowOnboardingOnStartup(profileState.startup) ||
      revisitingOnboarding)
  ) {
    return (
      <>
        <OnboardingFlow
          mode={profileState.mode}
          startupState={profileState.startup}
          saving={profileState.saving}
          persistenceError={profileState.error?.message ?? null}
          bridgeState={bridgeState}
          readinessState={readinessState}
          javaScanState={javaScanState}
          networkState={networkState}
          selectedPaperVersion={selectedPaperVersion}
          compatibilityState={paperCompatibilityState}
          prerequisitesState={prerequisitesState}
          onSaveDraft={handleSaveOnboardingDraft}
          onCompleteOnboarding={handleCompleteOnboarding}
          onResetCorruptedProfile={handleResetCorruptedProfile}
          onScanJava={runJavaScan}
          onCheckNetwork={runNetworkCheck}
          onRefreshReadiness={refreshReadinessSnapshot}
          onOpenJavaInstaller={() => setJavaInstallerModalOpen(true)}
          canCancelToDashboard={
            revisitingOnboarding &&
            profileState.startup?.status === 'returning_user'
          }
          onCancelToDashboard={() => setRevisitingOnboarding(false)}
        />
        {renderJavaInstallModal()}
      </>
    );
  }

  return (
    <div
      data-density={compactDensity ? 'compact' : 'standard'}
      className="h-screen w-full overflow-hidden flex bg-[#101214] text-[#E6E8EB]"
    >
      <DesktopSidebar
        activeSectionId={activeSectionId}
        onSelectSection={handleSelectSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <DesktopHeader
          activeSection={activeSection}
          bridgeState={bridgeState}
          localProfile={localProfile}
          onOpenProfileEditor={() => {
            setProfileState((prev) => ({ ...prev, error: null }));
            setProfileEditorOpen(true);
          }}
          onRefreshBridge={refreshBridge}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 overflow-y-auto bg-[#101214]">
          {activeSection.id === 'dashboard' ? (
            <DashboardView
              section={activeSection}
              bridgeState={bridgeState}
              javaScanState={javaScanState}
              paperCatalogState={paperCatalogState}
              instancesState={instancesState}
              selectedPaperVersion={selectedPaperVersion}
              localProfile={localProfile}
              startupStoragePath={
                profileState.startup?.profileFilePath ?? null
              }
              readinessState={readinessState}
              networkState={networkState}
              onSelectSection={setActiveSectionId}
              onOpenProfileEditor={() => {
                setProfileState((prev) => ({ ...prev, error: null }));
                setProfileEditorOpen(true);
              }}
              onOpenSystemReadiness={() => setReadinessDialogOpen(true)}
              onRevisitSetup={() => {
                setProfileState((prev) => ({ ...prev, error: null }));
                setRevisitingOnboarding(true);
              }}
            />
          ) : activeSection.id === 'java' ? (
            <JavaRuntimeView
              section={activeSection}
              javaScanState={javaScanState}
              onScanJava={runJavaScan}
              onOpenPaperMc={() => setActiveSectionId('papermc')}
              onOpenJavaInstaller={() => setJavaInstallerModalOpen(true)}
            />
          ) : activeSection.id === 'papermc' ? (
            <PaperMcView
              section={activeSection}
              catalogState={paperCatalogState}
              detailsState={paperDetailsState}
              compatibilityState={paperCompatibilityState}
              javaScanState={javaScanState}
              selectedVersion={selectedPaperVersion}
              defaultIncludePrereleases={Boolean(
                localProfile?.preferences.showPrereleasePapermc,
              )}
              onFetchVersions={loadPaperVersions}
              onSelectVersion={selectPaperVersion}
              onScanJava={runJavaScan}
              onSelectSection={setActiveSectionId}
            />
          ) : activeSection.id === 'instances' ? (
            <InstancesView
              section={activeSection}
              instancesState={instancesState}
              paperCatalogState={paperCatalogState}
              paperDetailsState={paperDetailsState}
              paperCompatibilityState={paperCompatibilityState}
              javaScanState={javaScanState}
              selectedPaperVersion={selectedPaperVersion}
              defaultIncludePrereleases={Boolean(
                localProfile?.preferences.showPrereleasePapermc,
              )}
              lifecycleState={instanceLifecycleState}
              paperDownloadState={paperDownloadState}
              consoleState={instanceConsoleState}
              onSelectInstanceForLifecycle={handleSelectInstanceForLifecycle}
              onRefreshLifecycle={(id) => void refreshInstanceLifecycle(id)}
              onFetchVersionBuilds={(ver) => void selectPaperVersion(ver, false)}
              onStartPaperDownload={handleStartPaperDownload}
              onCancelPaperDownload={handleCancelPaperDownload}
              onAcceptEula={handleAcceptEula}
              onInitializeServer={handleInitializeServer}
              onStartServer={handleStartServer}
              onStopServer={handleStopServer}
              onForceStopServer={handleForceStopServer}
              onRefreshConsole={(id) => void refreshInstanceConsole(id)}
              configState={serverConfigState}
              configSaving={serverConfigSaving}
              configRestoring={serverConfigRestoring}
              configLastSaveResult={serverConfigLastSave}
              configLastRestoreResult={serverConfigLastRestore}
              configActionError={serverConfigActionError}
              onReloadConfig={handleReloadServerConfig}
              onSaveConfig={handleSaveServerConfig}
              onRestoreConfigBackup={handleRestoreServerConfigBackup}
              onClearConfigFeedback={() => {
                setServerConfigActionError(null);
                setServerConfigLastSave(null);
                setServerConfigLastRestore(null);
              }}
              onConfigDirtyChange={setServerConfigDirty}
              startupConfigState={startupConfigState}
              startupConfigSaving={startupConfigSaving}
              startupConfigLastSaveResult={startupConfigLastSave}
              startupConfigActionError={startupConfigActionError}
              onReloadStartupConfig={handleReloadStartupConfig}
              onSaveStartupConfig={handleSaveStartupConfig}
              onClearStartupConfigFeedback={() => {
                setStartupConfigActionError(null);
                setStartupConfigLastSave(null);
              }}
              onRefreshInstances={refreshInstances}
              onCreateInstance={handleCreateInstance}
              onUpdateInstance={handleUpdateInstance}
              onDeleteInstance={handleDeleteInstance}
              onOpenInstanceFolder={handleOpenInstanceFolder}
              onRecoverInstanceMetadata={handleRecoverInstanceMetadata}
              folderOpenMessage={folderOpenMessage}
              onClearFolderMessage={() => setFolderOpenMessage(null)}
              onClearInstancesError={() =>
                setInstancesState((prev) => ({ ...prev, error: null }))
              }
              onFetchPaperVersions={loadPaperVersions}
              onSelectPaperVersion={selectPaperVersion}
              onScanJava={runJavaScan}
              onOpenJavaInstaller={() => setJavaInstallerModalOpen(true)}
              onSelectSection={handleSelectSection}
            />
          ) : activeSection.id === 'console' ? (
            <ServerConsoleView
              section={activeSection}
              instancesState={instancesState}
              selectedInstanceId={selectedLifecycleInstanceId}
              lifecycleState={instanceLifecycleState}
              consoleState={instanceConsoleState}
              logFilesState={logFilesState}
              logContentState={logContentState}
              onSelectInstance={handleSelectInstanceForLifecycle}
              onStartServer={handleStartServer}
              onStopServer={handleStopServer}
              onForceStopServer={handleForceStopServer}
              onRefreshConsole={(id) => void refreshInstanceConsole(id)}
              onSendCommand={handleSendServerCommand}
              onRefreshLogFiles={(id) => void handleRefreshLogFiles(id)}
              onReadLogFile={(id, fileName, offsetBytes) =>
                void handleReadLogFile(id, fileName, offsetBytes)
              }
              onOpenInstances={() => handleSelectSection('instances')}
            />
          ) : activeSection.id === 'players' ? (
            <PlayerAdminView
              section={activeSection}
              instancesState={instancesState}
              selectedInstanceId={selectedLifecycleInstanceId}
              playerState={playerAdminState}
              onSelectInstance={handleSelectInstanceForLifecycle}
              onRefreshSnapshot={(id, refreshOnline) =>
                void handleRefreshPlayerAdmin(id, refreshOnline)
              }
              onQueryOnline={(id, runId) =>
                void handleQueryOnlinePlayers(id, runId)
              }
              onManageWhitelist={handleManageWhitelist}
              onManageOperator={handleManageOperator}
              onKickPlayer={handleKickPlayer}
              onManageBan={handleManageBan}
              onOpenInstances={() => handleSelectSection('instances')}
            />
          ) : (
            <PlannedModuleView
              section={activeSection}
              onReturnToDashboard={setActiveSectionId}
            />
          )}
        </main>
      </div>

      {profileEditorOpen && localProfile && (
        <ProfileEditorDialog
          profile={localProfile}
          saving={profileState.saving}
          serverError={profileState.error?.message ?? null}
          storageFilePath={
            profileState.startup?.profileFilePath ?? 'Local application storage'
          }
          onSave={handleUpdateProfile}
          onClose={() => {
            setProfileState((prev) => ({ ...prev, error: null }));
            setProfileEditorOpen(false);
          }}
        />
      )}

      {readinessDialogOpen && (
        <SystemReadinessDialog
          bridgeState={bridgeState}
          readinessState={readinessState}
          javaScanState={javaScanState}
          networkState={networkState}
          selectedPaperVersion={selectedPaperVersion}
          compatibilityState={paperCompatibilityState}
          prerequisitesState={prerequisitesState}
          onScanJava={runJavaScan}
          onCheckNetwork={runNetworkCheck}
          onRefreshSnapshot={refreshReadinessSnapshot}
          onOpenJavaInstaller={() => setJavaInstallerModalOpen(true)}
          onClose={() => setReadinessDialogOpen(false)}
        />
      )}

      {pendingSectionSwitch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="app-unsaved-config-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#30363D] bg-[#171A1E] shadow-2xl overflow-hidden text-[12px]">
            <div className="px-4 py-3 border-b border-[#262B31] bg-[#121518]">
              <h3
                id="app-unsaved-config-title"
                className="text-[13px] font-semibold text-[#E6E8EB]"
              >
                Unsaved Configuration Changes
              </h3>
            </div>
            <div className="p-4 space-y-4">
              <p className="text-[#9AA3AD] leading-relaxed">
                You have unsaved edits in server configuration or startup settings.
                Leaving Server Instances will discard those edits.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#262B31]">
                <button
                  type="button"
                  onClick={() => setPendingSectionSwitch(null)}
                  className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                >
                  Keep Editing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = pendingSectionSwitch;
                    setPendingSectionSwitch(null);
                    setServerConfigDirty(false);
                    setActiveSectionId(target);
                  }}
                  className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#F59E0B] hover:bg-[#D97706] text-[#101214]"
                >
                  Discard &amp; Leave
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {renderJavaInstallModal()}
    </div>
  );
}
