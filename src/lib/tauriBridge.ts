import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  JavaInstallation,
  JavaScanReport,
  validateJavaScanReport,
} from './javaRuntime';
import {
  PaperJavaCompatibilityReport,
  PaperVersionBuildsReport,
  PaperVersionsCatalog,
  validatePaperCompatibilityReport,
  validatePaperVersionBuildsReport,
  validatePaperVersionsCatalog,
} from './papermc';
import {
  AppPreferences,
  NetworkAvailabilityReport,
  OnboardingStepId,
  PROFILE_SCHEMA_VERSION,
  PreferredLanguageId,
  ProfileAvatarId,
  StartupProfileState,
  SystemReadinessSnapshot,
  createDefaultPreferences,
  isValidProfileId,
  validateDisplayName,
  validateDraftDisplayName,
  validateNetworkAvailabilityReport,
  validateStartupProfileState,
  validateSystemReadinessSnapshot,
} from './profile';
import {
  APPROVED_JAVA_MAJORS,
  ApprovedJavaMajor,
  JavaInstallJobStatus,
  JavaInstallOptionsReport,
  OFFICIAL_ADOPTIUM_URL,
  PrerequisitesReport,
  isActiveJavaInstallPhase,
  validateJavaInstallJobStatus,
  validateJavaInstallOptionsReport,
  validatePrerequisitesReport,
} from './prerequisites';
import {
  ConsoleOutputReport,
  DeleteServerInstanceResult,
  INSTANCE_SCHEMA_VERSION,
  InstanceLifecycleSnapshot,
  MINECRAFT_EULA_URL,
  PaperDownloadProgress,
  ServerInstanceMutationResult,
  ServerInstanceRecord,
  ServerInstancesListReport,
  ServerSoftwareKind,
  isValidInstanceId,
  validateConsoleOutputReport,
  validateDeleteServerInstanceResult,
  validateInstanceLifecycleSnapshot,
  validateInstanceName,
  validateMemoryAllocation,
  validateMinecraftVersionInput,
  validatePaperDownloadProgress,
  validateServerInstanceMutationResult,
  validateServerInstancesListReport,
} from './instances';
import {
  InstanceLogContentReport,
  InstanceLogFilesReport,
  SendServerCommandResult,
  validateConsoleCommandClient,
  validateInstanceLogContentReport,
  validateInstanceLogFilesReport,
  validateLogFileNameClient,
  validateSendServerCommandResult,
} from './console';
import {
  InstanceStartupConfigSnapshot,
  SaveInstanceStartupConfigPayload,
  SaveInstanceStartupConfigResult,
  validateInstanceStartupConfigSnapshot,
  validateSaveInstanceStartupConfigResult,
  validateStartupConfigDraft,
} from './startupConfig';
import {
  ConfigBackupEntry,
  PropertyUpdateItem,
  RestoreServerPropertiesResult,
  SaveServerPropertiesResult,
  ServerPropertiesSnapshot,
  isValidBackupId,
  validateConfigBackupEntry,
  validatePropertyDraft,
  validateRestoreServerPropertiesResult,
  validateSaveServerPropertiesResult,
  validateServerPropertiesSnapshot,
} from './serverConfig';
import {
  NetworkConnectivitySnapshot,
  validateNetworkConnectivitySnapshot,
} from './connectivity';
import {
  BanActionKind,
  OperatorActionKind,
  PlayerActionResult,
  PlayerAdminSnapshot,
  WhitelistActionKind,
  validatePlayerActionResult,
  validatePlayerAdminSnapshot,
  validatePlayerNameClient,
  validatePlayerReasonClient,
  validatePlayerUuidClient,
} from './players';
import {
  BackupDetails,
  BackupOverviewSnapshot,
  BackupPreferences,
  BackupVerificationResult,
  CreateBackupResult,
  DeleteBackupResult,
  RecoveryStatusReport,
  RestoreBackupResult,
  ScheduleFrequency,
  ScheduledBackupOutcome,
  isValidBackupId as isValidFullBackupId,
  validateBackupDetails,
  validateBackupOverviewSnapshot,
  validateBackupPreferences,
  validateBackupPreferencesInput,
  validateBackupVerificationResult,
  validateCreateBackupResult,
  validateDeleteBackupResult,
  validateRecoveryStatusReport,
  validateRestoreBackupResult,
  validateScheduledBackupOutcome,
} from './backups';
import { sanitizeDiagnosticText } from './errors';
import {
  ExtensionDiscoveryReport,
  validateExtensionDiscoveryReport,
} from './extensions';
import {
  AppSettingsSnapshot,
  SaveAppSettingsInput,
  validateAppSettingsSnapshot,
  validateSaveAppSettingsInput,
} from './appSettings';

export interface AppFoundationInfo {
  appName: string;
  appVersion: string;
  runtimeFramework: string;
  targetServerSoftware: string;
  hostOs: string;
  hostArch: string;
}

export interface CommandError {
  code: string;
  message: string;
}

export type RuntimeMode = 'tauri-desktop' | 'browser-preview';

export interface RuntimeBridgeState {
  mode: RuntimeMode;
  connected: boolean;
  loading: boolean;
  info: AppFoundationInfo | null;
  error: CommandError | null;
  checkedAt: string | null;
}

export interface JavaScanState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  hasScanned: boolean;
  report: JavaScanReport | null;
  error: CommandError | null;
  checkedAt: string | null;
}

export interface PaperCatalogState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  hasFetched: boolean;
  catalog: PaperVersionsCatalog | null;
  error: CommandError | null;
  checkedAt: string | null;
}

export interface PaperVersionDetailsState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  requestedVersion: string | null;
  report: PaperVersionBuildsReport | null;
  error: CommandError | null;
  checkedAt: string | null;
}

export interface PaperCompatibilityState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  report: PaperJavaCompatibilityReport | null;
  error: CommandError | null;
}

export interface ProfilePersistenceState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  saving: boolean;
  startup: StartupProfileState | null;
  error: CommandError | null;
}

export interface SystemReadinessState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  snapshot: SystemReadinessSnapshot | null;
  error: CommandError | null;
}

export interface NetworkAvailabilityState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  hasChecked: boolean;
  report: NetworkAvailabilityReport | null;
  error: CommandError | null;
}

export interface PrerequisitesState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  report: PrerequisitesReport | null;
  error: CommandError | null;
}

export interface JavaInstallOptionsState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  requestedMajor: number | null;
  report: JavaInstallOptionsReport | null;
  error: CommandError | null;
}

export interface JavaInstallJobState {
  mode: 'tauri-desktop' | 'browser-preview';
  starting: boolean;
  cancelling: boolean;
  job: JavaInstallJobStatus | null;
  error: CommandError | null;
}

export interface EvaluatePrerequisitesPayload {
  selectedPaperVersion: string | null;
  minimumJavaVersion: number | null;
  javaScanRun: boolean;
  installations: readonly JavaInstallation[];
  networkChecked: boolean;
  networkReachable: boolean | null;
}

export interface SaveOnboardingDraftPayload {
  currentStep: OnboardingStepId;
  profileId?: string | null;
  displayName: string;
  avatarId: ProfileAvatarId;
  preferredLanguage: PreferredLanguageId;
  preferences: AppPreferences;
  javaCheckedDuringOnboarding: boolean;
}

export interface CompleteOnboardingPayload {
  profileId?: string | null;
  displayName: string;
  avatarId: ProfileAvatarId;
  preferredLanguage: PreferredLanguageId;
  preferences: AppPreferences;
}

export interface UpdateLocalProfilePayload {
  displayName: string;
  avatarId: ProfileAvatarId;
  preferredLanguage: PreferredLanguageId;
  preferences: AppPreferences;
}

export interface ServerInstancesState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  mutating: boolean;
  report: ServerInstancesListReport | null;
  error: CommandError | null;
}

export interface CreateServerInstancePayload {
  name: string;
  minecraftVersion: string;
  serverSoftware: ServerSoftwareKind;
  paperBuildId: number | null;
  selectedJavaId: string | null;
  selectedJavaPath: string | null;
  selectedJavaMajor: number | null;
  memoryMinMb: number;
  memoryMaxMb: number;
}

export interface UpdateServerInstancePayload {
  instanceId: string;
  name: string;
  minecraftVersion: string;
  paperBuildId: number | null;
  selectedJavaId: string | null;
  selectedJavaPath: string | null;
  selectedJavaMajor: number | null;
  memoryMinMb: number;
  memoryMaxMb: number;
}

export interface DeleteServerInstancePayload {
  instanceId: string;
  confirmDelete: boolean;
  confirmName: string;
}

export function parseTauriCommandError(err: unknown): CommandError {
  if (typeof err === 'object' && err !== null) {
    const record = err as Record<string, unknown>;
    if (typeof record.code === 'string' && typeof record.message === 'string') {
      return {
        code: record.code,
        message: sanitizeDiagnosticText(record.message),
      };
    }
    if (typeof record.message === 'string') {
      return {
        code: 'COMMAND_ERROR',
        message: sanitizeDiagnosticText(record.message),
      };
    }
  }
  if (typeof err === 'string' && err.trim().length > 0) {
    return { code: 'COMMAND_ERROR', message: sanitizeDiagnosticText(err) };
  }
  return {
    code: 'UNKNOWN_ERROR',
    message: 'An unexpected error occurred while contacting the desktop backend.',
  };
}

export function validateFoundationInfo(raw: unknown): AppFoundationInfo | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const keys: Array<keyof AppFoundationInfo> = [
    'appName',
    'appVersion',
    'runtimeFramework',
    'targetServerSoftware',
    'hostOs',
    'hostArch',
  ];
  for (const key of keys) {
    if (typeof obj[key] !== 'string' || obj[key].trim().length === 0) {
      return null;
    }
  }
  return {
    appName: obj.appName as string,
    appVersion: obj.appVersion as string,
    runtimeFramework: obj.runtimeFramework as string,
    targetServerSoftware: obj.targetServerSoftware as string,
    hostOs: obj.hostOs as string,
    hostArch: obj.hostArch as string,
  };
}

export function isTauriRuntime(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}

export interface TauriBridgeAdapter {
  isTauri: () => boolean;
  invokeCmd: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

const DEFAULT_ADAPTER: TauriBridgeAdapter = {
  isTauri: isTauriRuntime,
  invokeCmd: (cmd: string, args?: Record<string, unknown>) =>
    invoke<unknown>(cmd, args),
};

function formatCheckTimestamp(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export async function fetchRuntimeBridgeState(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<RuntimeBridgeState> {
  const checkedAt = formatCheckTimestamp();

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      connected: false,
      loading: false,
      info: null,
      error: null,
      checkedAt,
    };
  }

  try {
    const raw = await adapter.invokeCmd('get_app_foundation_info');
    const info = validateFoundationInfo(raw);
    if (!info) {
      return {
        mode: 'tauri-desktop',
        connected: false,
        loading: false,
        info: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected foundation info payload.',
        },
        checkedAt,
      };
    }
    return {
      mode: 'tauri-desktop',
      connected: true,
      loading: false,
      info,
      error: null,
      checkedAt,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      connected: false,
      loading: false,
      info: null,
      error: parseTauriCommandError(err),
      checkedAt,
    };
  }
}

export async function scanJavaInstallations(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<JavaScanState> {
  const checkedAt = formatCheckTimestamp();

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      hasScanned: false,
      report: null,
      error: null,
      checkedAt,
    };
  }

  try {
    const raw = await adapter.invokeCmd('scan_java_installations');
    const report = validateJavaScanReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        hasScanned: true,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected Java scan report payload.',
        },
        checkedAt,
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      hasScanned: true,
      report,
      error: null,
      checkedAt,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      hasScanned: true,
      report: null,
      error: parseTauriCommandError(err),
      checkedAt,
    };
  }
}

export async function fetchPaperVersions(
  forceRefresh = false,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PaperCatalogState> {
  const checkedAt = formatCheckTimestamp();

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      hasFetched: false,
      catalog: null,
      error: null,
      checkedAt,
    };
  }

  try {
    const raw = await adapter.invokeCmd('get_papermc_versions', {
      forceRefresh,
    });
    const catalog = validatePaperVersionsCatalog(raw);
    if (!catalog) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        hasFetched: true,
        catalog: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected PaperMC versions payload.',
        },
        checkedAt,
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      hasFetched: true,
      catalog,
      error: null,
      checkedAt,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      hasFetched: true,
      catalog: null,
      error: parseTauriCommandError(err),
      checkedAt,
    };
  }
}

export async function fetchPaperVersionDetails(
  version: string,
  forceRefresh = false,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PaperVersionDetailsState> {
  const checkedAt = formatCheckTimestamp();

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      requestedVersion: version,
      report: null,
      error: null,
      checkedAt,
    };
  }

  try {
    const raw = await adapter.invokeCmd('get_papermc_version_details', {
      version,
      forceRefresh,
    });
    const report = validatePaperVersionBuildsReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        requestedVersion: version,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected PaperMC build details payload.',
        },
        checkedAt,
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      requestedVersion: version,
      report,
      error: null,
      checkedAt,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      requestedVersion: version,
      report: null,
      error: parseTauriCommandError(err),
      checkedAt,
    };
  }
}

export async function assessPaperJavaCompatibility(
  version: string,
  minimumJavaVersion: number | null,
  installations: readonly JavaInstallation[],
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PaperCompatibilityState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      report: null,
      error: null,
    };
  }

  try {
    const candidates = installations.map((item) => ({
      id: item.id,
      executablePath: item.executablePath,
      validationStatus: item.validationStatus,
      rawVersion: item.rawVersion,
      majorVersion: item.majorVersion,
      vendor: item.vendor,
    }));

    const raw = await adapter.invokeCmd('assess_papermc_java_compatibility', {
      version,
      minimumJavaVersion,
      installations: candidates,
    });
    const report = validatePaperCompatibilityReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected Java compatibility payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      report,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}

const PREVIEW_STORAGE_KEY = 'shadow_mc_host_preview_profile_v1';

function createInitialPreviewStartupState(): StartupProfileState {
  return {
    status: 'first_launch',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    storageReady: false,
    storageDirectory: 'Browser Preview Session (Tauri desktop required for Windows disk storage)',
    profileFilePath: 'Session only (not written to Windows AppData)',
    profile: null,
    onboardingDraft: null,
    corruptionError: null,
  };
}

function readPreviewStartupState(): StartupProfileState {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      return createInitialPreviewStartupState();
    }
    const raw = window.sessionStorage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) {
      return createInitialPreviewStartupState();
    }
    const parsed = JSON.parse(raw) as unknown;
    const validated = validateStartupProfileState(parsed);
    return validated ?? createInitialPreviewStartupState();
  } catch {
    return createInitialPreviewStartupState();
  }
}

function writePreviewStartupState(state: StartupProfileState): StartupProfileState {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage failures in restricted browser preview environments.
  }
  return state;
}

export function resetPreviewProfileSession(): StartupProfileState {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(PREVIEW_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures in restricted browser preview environments.
  }
  return createInitialPreviewStartupState();
}

export async function loadOnboardingProfileState(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ProfilePersistenceState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      saving: false,
      startup: readPreviewStartupState(),
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('load_onboarding_profile_state');
    const startup = validateStartupProfileState(raw);
    if (!startup) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        saving: false,
        startup: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected startup profile payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      startup,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      startup: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function saveOnboardingDraft(
  payload: SaveOnboardingDraftPayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ProfilePersistenceState> {
  const nameCheck =
    payload.currentStep === 'readiness' || payload.currentStep === 'summary'
      ? validateDisplayName(payload.displayName)
      : validateDraftDisplayName(payload.displayName);

  if (!nameCheck.valid) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      saving: false,
      startup: null,
      error: {
        code: 'INVALID_INPUT',
        message: nameCheck.error ?? 'Invalid display name.',
      },
    };
  }

  const trimmedProfileId =
    typeof payload.profileId === 'string' ? payload.profileId.trim() : '';
  if (trimmedProfileId.length > 0 && !isValidProfileId(trimmedProfileId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      saving: false,
      startup: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Local profile identifier format is invalid.',
      },
    };
  }

  if (!adapter.isTauri()) {
    const existing = readPreviewStartupState();
    const profileId =
      trimmedProfileId.length > 0
        ? trimmedProfileId
        : existing.onboardingDraft?.profileId ?? 'prof_preview_local';
    const nextState: StartupProfileState = {
      ...createInitialPreviewStartupState(),
      status: 'interrupted_onboarding',
      onboardingDraft: {
        schemaVersion: PROFILE_SCHEMA_VERSION,
        currentStep: payload.currentStep,
        profileId,
        displayName: nameCheck.normalized,
        avatarId: payload.avatarId,
        preferredLanguage: payload.preferredLanguage,
        preferences: payload.preferences ?? createDefaultPreferences(),
        javaCheckedDuringOnboarding: payload.javaCheckedDuringOnboarding,
        updatedAtEpochMs: Date.now(),
      },
    };
    return {
      mode: 'browser-preview',
      loading: false,
      saving: false,
      startup: writePreviewStartupState(nextState),
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('save_onboarding_draft', {
      draft: {
        currentStep: payload.currentStep,
        profileId: trimmedProfileId.length > 0 ? trimmedProfileId : null,
        displayName: nameCheck.normalized,
        avatarId: payload.avatarId,
        preferredLanguage: payload.preferredLanguage,
        preferences: payload.preferences,
        javaCheckedDuringOnboarding: payload.javaCheckedDuringOnboarding,
      },
    });
    const startup = validateStartupProfileState(raw);
    if (!startup) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        saving: false,
        startup: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected onboarding draft payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      startup,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      startup: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function completeOnboardingProfile(
  payload: CompleteOnboardingPayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ProfilePersistenceState> {
  const nameCheck = validateDisplayName(payload.displayName);
  if (!nameCheck.valid) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      saving: false,
      startup: null,
      error: {
        code: 'INVALID_INPUT',
        message: nameCheck.error ?? 'Invalid display name.',
      },
    };
  }

  const trimmedProfileId =
    typeof payload.profileId === 'string' ? payload.profileId.trim() : '';
  if (trimmedProfileId.length > 0 && !isValidProfileId(trimmedProfileId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      saving: false,
      startup: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Local profile identifier format is invalid.',
      },
    };
  }

  if (!adapter.isTauri()) {
    const existing = readPreviewStartupState();
    const now = Date.now();
    const profileId =
      trimmedProfileId.length > 0
        ? trimmedProfileId
        : existing.onboardingDraft?.profileId ??
          existing.profile?.profileId ??
          'prof_preview_local';
    const nextState: StartupProfileState = {
      ...createInitialPreviewStartupState(),
      status: 'returning_user',
      profile: {
        schemaVersion: PROFILE_SCHEMA_VERSION,
        profileId,
        displayName: nameCheck.normalized,
        avatarId: payload.avatarId,
        preferredLanguage: payload.preferredLanguage,
        preferences: payload.preferences,
        createdAtEpochMs: existing.profile?.createdAtEpochMs ?? now,
        updatedAtEpochMs: now,
      },
      onboardingDraft: null,
    };
    return {
      mode: 'browser-preview',
      loading: false,
      saving: false,
      startup: writePreviewStartupState(nextState),
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('complete_onboarding_profile', {
      input: {
        profileId: trimmedProfileId.length > 0 ? trimmedProfileId : null,
        displayName: nameCheck.normalized,
        avatarId: payload.avatarId,
        preferredLanguage: payload.preferredLanguage,
        preferences: payload.preferences,
      },
    });
    const startup = validateStartupProfileState(raw);
    if (!startup) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        saving: false,
        startup: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected completed profile payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      startup,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      startup: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function updateLocalProfile(
  payload: UpdateLocalProfilePayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ProfilePersistenceState> {
  const nameCheck = validateDisplayName(payload.displayName);
  if (!nameCheck.valid) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      saving: false,
      startup: null,
      error: {
        code: 'INVALID_INPUT',
        message: nameCheck.error ?? 'Invalid display name.',
      },
    };
  }

  if (!adapter.isTauri()) {
    const existing = readPreviewStartupState();
    if (!existing.profile) {
      return {
        mode: 'browser-preview',
        loading: false,
        saving: false,
        startup: existing,
        error: {
          code: 'INVALID_INPUT',
          message: 'No completed local profile exists to update.',
        },
      };
    }
    const nextState: StartupProfileState = {
      ...existing,
      status: 'returning_user',
      profile: {
        ...existing.profile,
        displayName: nameCheck.normalized,
        avatarId: payload.avatarId,
        preferredLanguage: payload.preferredLanguage,
        preferences: payload.preferences,
        updatedAtEpochMs: Date.now(),
      },
    };
    return {
      mode: 'browser-preview',
      loading: false,
      saving: false,
      startup: writePreviewStartupState(nextState),
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('update_local_profile', {
      input: {
        displayName: nameCheck.normalized,
        avatarId: payload.avatarId,
        preferredLanguage: payload.preferredLanguage,
        preferences: payload.preferences,
      },
    });
    const startup = validateStartupProfileState(raw);
    if (!startup) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        saving: false,
        startup: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected profile update payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      startup,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      startup: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function resetCorruptedProfile(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ProfilePersistenceState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      saving: false,
      startup: resetPreviewProfileSession(),
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('reset_corrupted_profile');
    const startup = validateStartupProfileState(raw);
    if (!startup) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        saving: false,
        startup: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected profile reset payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      startup,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      startup: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function fetchSystemReadinessSnapshot(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<SystemReadinessState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      snapshot: null,
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('get_system_readiness_snapshot');
    const snapshot = validateSystemReadinessSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected system readiness payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      snapshot,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function checkPaperMcNetworkAvailability(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<NetworkAvailabilityState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      hasChecked: false,
      report: null,
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('check_papermc_network_availability');
    const report = validateNetworkAvailabilityReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        hasChecked: true,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected network availability payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      hasChecked: true,
      report,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      hasChecked: true,
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function evaluatePrerequisites(
  payload: EvaluatePrerequisitesPayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PrerequisitesState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      report: null,
      error: null,
    };
  }

  try {
    const candidates = payload.installations.map((item) => ({
      id: item.id,
      executablePath: item.executablePath,
      validationStatus: item.validationStatus,
      rawVersion: item.rawVersion,
      majorVersion: item.majorVersion,
      vendor: item.vendor,
    }));

    const raw = await adapter.invokeCmd('evaluate_prerequisites', {
      input: {
        selectedPaperVersion: payload.selectedPaperVersion,
        minimumJavaVersion: payload.minimumJavaVersion,
        javaScanRun: payload.javaScanRun,
        installations: candidates,
        networkChecked: payload.networkChecked,
        networkReachable: payload.networkReachable,
      },
    });

    const report = validatePrerequisitesReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected prerequisites evaluation payload.',
        },
      };
    }

    return {
      mode: 'tauri-desktop',
      loading: false,
      report,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function fetchJavaInstallOptions(
  targetMajorVersion: number,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<JavaInstallOptionsState> {
  if (!APPROVED_JAVA_MAJORS.includes(targetMajorVersion as ApprovedJavaMajor)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      requestedMajor: targetMajorVersion,
      report: null,
      error: {
        code: 'INVALID_INPUT',
        message:
          'Unsupported Java version requested. Supported Adoptium targets are 8, 11, 17, 21, and 25.',
      },
    };
  }

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      requestedMajor: targetMajorVersion,
      report: {
        checkedAtEpochMs: Date.now(),
        hostOs: 'browser-preview',
        hostArch: 'unavailable',
        targetMajorVersion,
        guidedSupported: false,
        plan: null,
        unavailableReason:
          'Live Adoptium metadata lookup and guided Java installation run inside the Windows Tauri desktop runtime. Use official Adoptium downloads or open the Windows desktop app.',
        manualInstructionsUrl: OFFICIAL_ADOPTIUM_URL,
      },
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('get_java_install_options', {
      input: { targetMajorVersion },
    });
    const report = validateJavaInstallOptionsReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        requestedMajor: targetMajorVersion,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or unverified Java installation plan payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      requestedMajor: targetMajorVersion,
      report,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      requestedMajor: targetMajorVersion,
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function startManagedJavaInstall(
  planId: string,
  userConfirmed: boolean,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<JavaInstallJobState> {
  if (!userConfirmed) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      starting: false,
      cancelling: false,
      job: null,
      error: {
        code: 'INVALID_INPUT',
        message:
          'Explicit user consent is required before starting a Java download or installation.',
      },
    };
  }

  const trimmedPlanId = planId.trim();
  if (trimmedPlanId.length === 0) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      starting: false,
      cancelling: false,
      job: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Installation plan identifier is missing.',
      },
    };
  }

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      starting: false,
      cancelling: false,
      job: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Guided Java download and extraction only executes inside the native Windows Tauri desktop app.',
      },
    };
  }

  try {
    const raw = await adapter.invokeCmd('start_managed_java_install', {
      input: {
        planId: trimmedPlanId,
        userConfirmed: true,
      },
    });
    const job = validateJavaInstallJobStatus(raw);
    if (!job) {
      return {
        mode: 'tauri-desktop',
        starting: false,
        cancelling: false,
        job: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected Java installation status payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      starting: false,
      cancelling: false,
      job,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      starting: false,
      cancelling: false,
      job: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function fetchJavaInstallProgress(
  operationId: string | null = null,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<JavaInstallJobState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      starting: false,
      cancelling: false,
      job: null,
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('get_java_install_progress', {
      operationId,
    });
    if (raw === null || raw === undefined) {
      return {
        mode: 'tauri-desktop',
        starting: false,
        cancelling: false,
        job: null,
        error: null,
      };
    }
    const job = validateJavaInstallJobStatus(raw);
    if (!job) {
      return {
        mode: 'tauri-desktop',
        starting: false,
        cancelling: false,
        job: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected installation progress payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      starting: false,
      cancelling: false,
      job,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      starting: false,
      cancelling: false,
      job: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function cancelManagedJavaInstall(
  operationId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<JavaInstallJobState> {
  const trimmed = operationId.trim();
  if (trimmed.length === 0) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      starting: false,
      cancelling: false,
      job: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Operation ID is required to cancel a Java installation.',
      },
    };
  }

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      starting: false,
      cancelling: false,
      job: null,
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('cancel_managed_java_install', {
      input: { operationId: trimmed },
    });
    const job = validateJavaInstallJobStatus(raw);
    if (!job) {
      return {
        mode: 'tauri-desktop',
        starting: false,
        cancelling: false,
        job: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected cancellation payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      starting: false,
      cancelling: isActiveJavaInstallPhase(job.phase),
      job,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      starting: false,
      cancelling: false,
      job: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function resetJavaInstallState(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<CommandError | null> {
  if (!adapter.isTauri()) {
    return null;
  }
  try {
    await adapter.invokeCmd('reset_java_install_state');
    return null;
  } catch (err) {
    return parseTauriCommandError(err);
  }
}

const PREVIEW_INSTANCES_STORAGE_KEY = 'shadow_mc_host_preview_instances_v1';
let previewFallbackMemoryReport: ServerInstancesListReport | null = null;
let previewInstanceCounter = 0;

function createInitialPreviewInstancesReport(): ServerInstancesListReport {
  return {
    instancesRoot:
      'Browser Preview Session (no local Windows AppData folders created)',
    instances: [],
    corruptedEntries: [],
  };
}

function readPreviewInstancesReport(): ServerInstancesListReport {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(PREVIEW_INSTANCES_STORAGE_KEY);
      if (!raw) {
        return createInitialPreviewInstancesReport();
      }
      const parsed = JSON.parse(raw) as unknown;
      const validated = validateServerInstancesListReport(parsed);
      return validated ?? createInitialPreviewInstancesReport();
    }
  } catch {
    // Ignore storage read errors in restricted contexts.
  }
  return previewFallbackMemoryReport ?? createInitialPreviewInstancesReport();
}

function writePreviewInstancesReport(
  report: ServerInstancesListReport,
): ServerInstancesListReport {
  previewFallbackMemoryReport = report;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(
        PREVIEW_INSTANCES_STORAGE_KEY,
        JSON.stringify(report),
      );
    }
  } catch {
    // Ignore storage write errors in restricted contexts.
  }
  return report;
}

export function resetPreviewInstancesSession(): ServerInstancesListReport {
  previewFallbackMemoryReport = null;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(PREVIEW_INSTANCES_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
  return createInitialPreviewInstancesReport();
}

export async function listServerInstances(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ServerInstancesState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      mutating: false,
      report: readPreviewInstancesReport(),
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('list_server_instances');
    const report = validateServerInstancesListReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        mutating: false,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected server instances payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      report,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}

export interface InstanceMutationOutcome {
  ok: boolean;
  result: ServerInstanceMutationResult | null;
  error: CommandError | null;
}

export async function createServerInstance(
  payload: CreateServerInstancePayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceMutationOutcome> {
  const nameCheck = validateInstanceName(payload.name);
  if (!nameCheck.valid) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: nameCheck.error ?? 'Invalid server instance name.',
      },
    };
  }
  const versionCheck = validateMinecraftVersionInput(payload.minecraftVersion);
  if (!versionCheck.valid) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: versionCheck.error ?? 'Invalid Minecraft version.',
      },
    };
  }
  const memCheck = validateMemoryAllocation(
    payload.memoryMinMb,
    payload.memoryMaxMb,
  );
  if (!memCheck.valid) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: memCheck.error ?? 'Invalid memory allocation.',
      },
    };
  }

  if (!adapter.isTauri()) {
    const current = readPreviewInstancesReport();
    const dupCheck = validateInstanceName(nameCheck.normalized, current.instances);
    if (!dupCheck.valid) {
      return {
        ok: false,
        result: null,
        error: {
          code: 'INVALID_INPUT',
          message: dupCheck.error ?? 'Duplicate instance name.',
        },
      };
    }
    const now = Date.now();
    let instanceId = '';
    do {
      previewInstanceCounter += 1;
      const seq = previewInstanceCounter.toString(16).padStart(4, '0');
      instanceId = `inst_preview_${now.toString(16)}_${seq}`;
    } while (current.instances.some((inst) => inst.instanceId === instanceId));
    const baseLabel = `Preview Session · ${instanceId}`;
    const record: ServerInstanceRecord = {
      schemaVersion: INSTANCE_SCHEMA_VERSION,
      instanceId,
      name: nameCheck.normalized,
      minecraftVersion: versionCheck.normalized,
      serverSoftware: payload.serverSoftware,
      paperBuildId: payload.paperBuildId,
      selectedJavaId: payload.selectedJavaId,
      selectedJavaPath: payload.selectedJavaPath,
      selectedJavaMajor: payload.selectedJavaMajor,
      memoryMinMb: payload.memoryMinMb,
      memoryMaxMb: payload.memoryMaxMb,
      lifecycleState: 'instance_created',
      instanceDirectory: baseLabel,
      serverDirectory: `${baseLabel}\\server`,
      logsDirectory: `${baseLabel}\\logs`,
      backupsDirectory: `${baseLabel}\\backups`,
      createdAtEpochMs: now,
      updatedAtEpochMs: now,
    };
    const nextReport = writePreviewInstancesReport({
      ...current,
      instances: [record, ...current.instances],
    });
    return {
      ok: true,
      result: { instance: record, report: nextReport },
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('create_server_instance', {
      input: {
        name: nameCheck.normalized,
        minecraftVersion: versionCheck.normalized,
        serverSoftware: payload.serverSoftware,
        paperBuildId: payload.paperBuildId,
        selectedJavaId: payload.selectedJavaId,
        selectedJavaPath: payload.selectedJavaPath,
        selectedJavaMajor: payload.selectedJavaMajor,
        memoryMinMb: payload.memoryMinMb,
        memoryMaxMb: payload.memoryMaxMb,
      },
    });
    const parsed = validateServerInstanceMutationResult(raw);
    if (!parsed) {
      return {
        ok: false,
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected instance creation payload.',
        },
      };
    }
    return { ok: true, result: parsed, error: null };
  } catch (err) {
    return { ok: false, result: null, error: parseTauriCommandError(err) };
  }
}

export async function updateServerInstance(
  payload: UpdateServerInstancePayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceMutationOutcome> {
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  const nameCheck = validateInstanceName(payload.name);
  if (!nameCheck.valid) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: nameCheck.error ?? 'Invalid server instance name.',
      },
    };
  }
  const versionCheck = validateMinecraftVersionInput(payload.minecraftVersion);
  if (!versionCheck.valid) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: versionCheck.error ?? 'Invalid Minecraft version.',
      },
    };
  }
  const memCheck = validateMemoryAllocation(
    payload.memoryMinMb,
    payload.memoryMaxMb,
  );
  if (!memCheck.valid) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: memCheck.error ?? 'Invalid memory allocation.',
      },
    };
  }

  if (!adapter.isTauri()) {
    const current = readPreviewInstancesReport();
    const idx = current.instances.findIndex(
      (i) => i.instanceId === payload.instanceId.trim(),
    );
    if (idx === -1) {
      return {
        ok: false,
        result: null,
        error: {
          code: 'INVALID_INPUT',
          message: 'Requested preview instance was not found.',
        },
      };
    }
    const dupCheck = validateInstanceName(
      nameCheck.normalized,
      current.instances,
      payload.instanceId.trim(),
    );
    if (!dupCheck.valid) {
      return {
        ok: false,
        result: null,
        error: {
          code: 'INVALID_INPUT',
          message: dupCheck.error ?? 'Duplicate instance name.',
        },
      };
    }
    const updated: ServerInstanceRecord = {
      ...current.instances[idx],
      name: nameCheck.normalized,
      minecraftVersion: versionCheck.normalized,
      paperBuildId: payload.paperBuildId,
      selectedJavaId: payload.selectedJavaId,
      selectedJavaPath: payload.selectedJavaPath,
      selectedJavaMajor: payload.selectedJavaMajor,
      memoryMinMb: payload.memoryMinMb,
      memoryMaxMb: payload.memoryMaxMb,
      updatedAtEpochMs: Date.now(),
    };
    const nextList = [...current.instances];
    nextList[idx] = updated;
    const nextReport = writePreviewInstancesReport({
      ...current,
      instances: nextList,
    });
    return {
      ok: true,
      result: { instance: updated, report: nextReport },
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('update_server_instance', {
      input: {
        instanceId: payload.instanceId.trim(),
        name: nameCheck.normalized,
        minecraftVersion: versionCheck.normalized,
        paperBuildId: payload.paperBuildId,
        selectedJavaId: payload.selectedJavaId,
        selectedJavaPath: payload.selectedJavaPath,
        selectedJavaMajor: payload.selectedJavaMajor,
        memoryMinMb: payload.memoryMinMb,
        memoryMaxMb: payload.memoryMaxMb,
      },
    });
    const parsed = validateServerInstanceMutationResult(raw);
    if (!parsed) {
      return {
        ok: false,
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected instance update payload.',
        },
      };
    }
    return { ok: true, result: parsed, error: null };
  } catch (err) {
    return { ok: false, result: null, error: parseTauriCommandError(err) };
  }
}

export interface InstanceDeleteOutcome {
  ok: boolean;
  result: DeleteServerInstanceResult | null;
  error: CommandError | null;
}

export async function deleteServerInstance(
  payload: DeleteServerInstancePayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceDeleteOutcome> {
  if (!payload.confirmDelete) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Explicit deletion confirmation is required.',
      },
    };
  }
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  const confirmName = payload.confirmName.trim();
  if (confirmName.length === 0) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Enter the exact instance name to confirm deletion.',
      },
    };
  }

  if (!adapter.isTauri()) {
    const current = readPreviewInstancesReport();
    const target = current.instances.find(
      (i) => i.instanceId === payload.instanceId.trim(),
    );
    if (!target) {
      return {
        ok: false,
        result: null,
        error: {
          code: 'INVALID_INPUT',
          message: 'Requested preview instance was not found.',
        },
      };
    }
    if (confirmName !== target.name) {
      return {
        ok: false,
        result: null,
        error: {
          code: 'INVALID_INPUT',
          message: `Confirmation name did not match "${target.name}".`,
        },
      };
    }
    const nextReport = writePreviewInstancesReport({
      ...current,
      instances: current.instances.filter(
        (i) => i.instanceId !== target.instanceId,
      ),
    });
    return {
      ok: true,
      result: {
        deletedInstanceId: target.instanceId,
        deletedName: target.name,
        removedDirectory: target.instanceDirectory,
        report: nextReport,
      },
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('delete_server_instance', {
      input: {
        instanceId: payload.instanceId.trim(),
        confirmDelete: true,
        confirmName,
      },
    });
    const parsed = validateDeleteServerInstanceResult(raw);
    if (!parsed) {
      return {
        ok: false,
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected instance deletion payload.',
        },
      };
    }
    return { ok: true, result: parsed, error: null };
  } catch (err) {
    return { ok: false, result: null, error: parseTauriCommandError(err) };
  }
}

export async function openInstanceFolder(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<{ ok: boolean; path: string | null; error: CommandError | null }> {
  if (!isValidInstanceId(instanceId)) {
    return {
      ok: false,
      path: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      ok: false,
      path: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Opening managed instance directories in Windows Explorer only works inside the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('open_instance_folder', {
      input: { instanceId: instanceId.trim() },
    });
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      return {
        ok: false,
        path: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Unexpected response when opening instance folder.',
        },
      };
    }
    return { ok: true, path: raw, error: null };
  } catch (err) {
    return { ok: false, path: null, error: parseTauriCommandError(err) };
  }
}

export async function recoverInstanceMetadata(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceMutationOutcome> {
  if (!isValidInstanceId(instanceId)) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      ok: false,
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Metadata rollback recovery only applies to managed local folders inside the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('recover_instance_metadata', {
      input: { instanceId: instanceId.trim() },
    });
    const parsed = validateServerInstanceMutationResult(raw);
    if (!parsed) {
      return {
        ok: false,
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected metadata recovery payload.',
        },
      };
    }
    return { ok: true, result: parsed, error: null };
  } catch (err) {
    return { ok: false, result: null, error: parseTauriCommandError(err) };
  }
}

export interface InstanceLifecycleStateBundle {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  mutating: boolean;
  snapshot: InstanceLifecycleSnapshot | null;
  error: CommandError | null;
}

export interface PaperServerDownloadState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  cancelling: boolean;
  progress: PaperDownloadProgress | null;
  error: CommandError | null;
}

export interface InstanceConsoleState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  report: ConsoleOutputReport | null;
  error: CommandError | null;
}

export interface StartPaperDownloadPayload {
  instanceId: string;
  buildId: number | null;
  confirmReplaceExistingJar: boolean;
}

function buildBrowserPreviewLifecycleSnapshot(
  instanceId: string,
): InstanceLifecycleSnapshot {
  const report = readPreviewInstancesReport();
  const inst = report.instances.find((item) => item.instanceId === instanceId);
  return {
    instanceId,
    lifecycleState: inst?.lifecycleState ?? 'instance_created',
    installedJarName: null,
    installedPaperVersion: inst?.minecraftVersion ?? null,
    installedPaperBuildId: inst?.paperBuildId ?? null,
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
      selectedJavaMajor: inst?.selectedJavaMajor ?? null,
      selectedJavaPath: inst?.selectedJavaPath ?? null,
      detectedActualMajor: null,
      summary:
        'Local Java execution and PaperMC server launch run only inside the Windows Tauri desktop app.',
      guidance:
        'Open the compiled Windows desktop build to download PaperMC, validate Java, accept the EULA, and start the server.',
    },
    processRunning: false,
    processPid: null,
    stopTimedOut: false,
    canDownload: false,
    canAcceptEula: false,
    canInitialize: false,
    canStart: false,
    canStop: false,
    canForceStop: false,
    lastExitCode: null,
    lastError: null,
    blockingReason:
      'Browser Preview cannot download server JAR files or launch local Java processes.',
  };
}

export async function fetchInstanceLifecycleStatus(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceLifecycleStateBundle> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  const validId = instanceId.trim();
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: buildBrowserPreviewLifecycleSnapshot(validId),
      error: null,
    };
  }
  try {
    const raw = await adapter.invokeCmd('get_instance_lifecycle_status', {
      input: { instanceId: validId },
    });
    const snapshot = validateInstanceLifecycleSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        mutating: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected instance lifecycle payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function startPaperMcServerDownload(
  payload: StartPaperDownloadPayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PaperServerDownloadState> {
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      cancelling: false,
      progress: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      cancelling: false,
      progress: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Downloading and verifying PaperMC server JARs is only available inside the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('start_papermc_server_download', {
      input: {
        instanceId: payload.instanceId.trim(),
        buildId: payload.buildId,
        confirmReplaceExistingJar: payload.confirmReplaceExistingJar,
      },
    });
    const progress = validatePaperDownloadProgress(raw);
    if (!progress) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        cancelling: false,
        progress: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected PaperMC download progress payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      cancelling: false,
      progress,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      cancelling: false,
      progress: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function fetchPaperMcDownloadProgress(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PaperServerDownloadState> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      cancelling: false,
      progress: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      cancelling: false,
      progress: null,
      error: null,
    };
  }
  try {
    const raw = await adapter.invokeCmd('get_papermc_download_progress', {
      instanceId: instanceId.trim(),
    });
    if (raw === null) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        cancelling: false,
        progress: null,
        error: null,
      };
    }
    const progress = validatePaperDownloadProgress(raw);
    if (!progress) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        cancelling: false,
        progress: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned malformed PaperMC download progress.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      cancelling: false,
      progress,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      cancelling: false,
      progress: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function cancelPaperMcDownload(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PaperServerDownloadState> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      cancelling: false,
      progress: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      cancelling: false,
      progress: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Cancelling PaperMC downloads only applies inside the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('cancel_papermc_download', {
      input: { instanceId: instanceId.trim() },
    });
    if (raw === null) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        cancelling: false,
        progress: null,
        error: null,
      };
    }
    const progress = validatePaperDownloadProgress(raw);
    if (!progress) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        cancelling: false,
        progress: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an invalid cancellation payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      cancelling:
        progress.phase === 'downloading' ||
        progress.phase === 'verifying' ||
        progress.phase === 'installing',
      progress,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      cancelling: false,
      progress: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function acceptInstanceEula(
  instanceId: string,
  accepted: boolean,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceLifecycleStateBundle> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!accepted) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message:
          'You must explicitly accept the Minecraft EULA before saving eula.txt.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Writing server/eula.txt is only supported inside the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('accept_instance_eula', {
      input: { instanceId: instanceId.trim(), accepted: true },
    });
    const snapshot = validateInstanceLifecycleSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        mutating: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an invalid EULA status payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function initializeServerInstance(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceLifecycleStateBundle> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Server initialization is only supported inside the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('initialize_server_instance', {
      input: { instanceId: instanceId.trim() },
    });
    const snapshot = validateInstanceLifecycleSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        mutating: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an invalid server initialization payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function startServerInstance(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceLifecycleStateBundle> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Starting a real Minecraft server process requires the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('start_server_instance', {
      input: { instanceId: instanceId.trim() },
    });
    const snapshot = validateInstanceLifecycleSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        mutating: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an invalid server start payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function stopServerInstance(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceLifecycleStateBundle> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Stopping server processes requires the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('stop_server_instance', {
      input: { instanceId: instanceId.trim() },
    });
    const snapshot = validateInstanceLifecycleSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        mutating: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an invalid server stop payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function forceStopServerInstance(
  instanceId: string,
  confirmForceStop: boolean,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceLifecycleStateBundle> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!confirmForceStop) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message:
          'Explicit confirmation is required before force-stopping a server process.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      mutating: false,
      snapshot: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Force-stopping server processes requires the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('force_stop_server_instance', {
      input: { instanceId: instanceId.trim(), confirmForceStop: true },
    });
    const snapshot = validateInstanceLifecycleSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        mutating: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an invalid force-stop payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export interface FetchConsoleOptions {
  sinceSeq?: number | null;
  runId?: number | null;
}

export async function fetchInstanceConsoleOutput(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
  options?: FetchConsoleOptions,
): Promise<InstanceConsoleState> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      report: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  const validId = instanceId.trim();
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      report: {
        instanceId: validId,
        lifecycleState: 'instance_created',
        processRunning: false,
        processPid: null,
        stopTimedOut: false,
        lastExitCode: null,
        lastError: null,
        runId: null,
        latestSeq: 0,
        oldestSeq: null,
        truncatedCount: 0,
        bufferCapacity: 1000,
        isIncremental: false,
        gapDetected: false,
        stdinAvailable: false,
        hasInMemoryBuffer: false,
        lines: [],
      },
      error: null,
    };
  }
  try {
    const input: {
      instanceId: string;
      sinceSeq?: number;
      runId?: number;
    } = { instanceId: validId };
    if (
      options?.sinceSeq !== undefined &&
      options.sinceSeq !== null &&
      Number.isInteger(options.sinceSeq) &&
      options.sinceSeq >= 0
    ) {
      input.sinceSeq = options.sinceSeq;
    }
    if (
      options?.runId !== undefined &&
      options.runId !== null &&
      Number.isInteger(options.runId) &&
      options.runId >= 1
    ) {
      input.runId = options.runId;
    }
    const raw = await adapter.invokeCmd('get_instance_console_output', {
      input,
    });
    const report = validateConsoleOutputReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an invalid console output payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      report,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}

export interface SendCommandOutcome {
  mode: RuntimeMode;
  result: SendServerCommandResult | null;
  error: CommandError | null;
}

export async function sendServerConsoleCommand(
  instanceId: string,
  command: string,
  expectedRunId: number | null,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<SendCommandOutcome> {
  const mode: RuntimeMode = adapter.isTauri()
    ? 'tauri-desktop'
    : 'browser-preview';
  if (!isValidInstanceId(instanceId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  const cmdCheck = validateConsoleCommandClient(command);
  if (!cmdCheck.valid) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: cmdCheck.error,
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'UNAVAILABLE',
        message:
          'Direct server commands are only available in the Windows Tauri desktop app with a running PaperMC process.',
      },
    };
  }
  try {
    const input: {
      instanceId: string;
      command: string;
      expectedRunId?: number;
    } = {
      instanceId: instanceId.trim(),
      command: cmdCheck.command,
    };
    if (
      expectedRunId !== null &&
      Number.isInteger(expectedRunId) &&
      expectedRunId >= 1
    ) {
      input.expectedRunId = expectedRunId;
    }
    const raw = await adapter.invokeCmd('send_server_command', { input });
    const result = validateSendServerCommandResult(raw);
    if (!result) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an invalid command submission confirmation.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      result,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      result: null,
      error: parseTauriCommandError(err),
    };
  }
}

export interface InstanceLogFilesState {
  mode: RuntimeMode;
  loading: boolean;
  report: InstanceLogFilesReport | null;
  error: CommandError | null;
}

export async function fetchInstanceLogFiles(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceLogFilesState> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      report: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  const validId = instanceId.trim();
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      report: {
        instanceId: validId,
        logsDirExists: false,
        truncatedList: false,
        files: [],
      },
      error: null,
    };
  }
  try {
    const raw = await adapter.invokeCmd('list_instance_log_files', {
      input: { instanceId: validId },
    });
    const report = validateInstanceLogFilesReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an invalid log file listing payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      report,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}

export interface ReadInstanceLogFilePayload {
  instanceId: string;
  fileName: string;
  offsetBytes?: number | null;
  maxLines?: number | null;
}

export interface InstanceLogContentState {
  mode: RuntimeMode;
  loading: boolean;
  report: InstanceLogContentReport | null;
  error: CommandError | null;
}

export async function readInstanceLogFile(
  payload: ReadInstanceLogFilePayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<InstanceLogContentState> {
  const mode: RuntimeMode = adapter.isTauri()
    ? 'tauri-desktop'
    : 'browser-preview';
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      loading: false,
      report: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!validateLogFileNameClient(payload.fileName)) {
    return {
      mode,
      loading: false,
      report: null,
      error: {
        code: 'INVALID_INPUT',
        message:
          'Log file name is invalid. Only .log and .log.gz files inside the instance logs folder are permitted.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      report: null,
      error: {
        code: 'UNAVAILABLE',
        message:
          'Historical PaperMC log files can only be read inside the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const input: {
      instanceId: string;
      fileName: string;
      offsetBytes?: number;
      maxLines?: number;
    } = {
      instanceId: payload.instanceId.trim(),
      fileName: payload.fileName.trim(),
    };
    if (
      payload.offsetBytes !== undefined &&
      payload.offsetBytes !== null &&
      Number.isInteger(payload.offsetBytes) &&
      payload.offsetBytes >= 0
    ) {
      input.offsetBytes = payload.offsetBytes;
    }
    if (
      payload.maxLines !== undefined &&
      payload.maxLines !== null &&
      Number.isInteger(payload.maxLines) &&
      payload.maxLines >= 1
    ) {
      input.maxLines = Math.min(payload.maxLines, 500);
    }
    const raw = await adapter.invokeCmd('read_instance_log_file', { input });
    const report = validateInstanceLogContentReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an invalid log file content payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      report,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}

export interface ServerConfigLoadState {
  mode: RuntimeMode;
  loading: boolean;
  snapshot: ServerPropertiesSnapshot | null;
  error: CommandError | null;
}

export interface ServerConfigSaveState {
  mode: RuntimeMode;
  result: SaveServerPropertiesResult | null;
  error: CommandError | null;
}

export interface ServerConfigRestoreState {
  mode: RuntimeMode;
  result: RestoreServerPropertiesResult | null;
  error: CommandError | null;
}

export interface ServerConfigBackupsState {
  mode: RuntimeMode;
  backups: ConfigBackupEntry[];
  error: CommandError | null;
}

export async function loadServerPropertiesConfig(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ServerConfigLoadState> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      snapshot: null,
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('load_server_properties', {
      input: { instanceId: instanceId.trim() },
    });
    const snapshot = validateServerPropertiesSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an unexpected server.properties payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      snapshot,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function saveServerPropertiesConfig(
  payload: {
    instanceId: string;
    updates: PropertyUpdateItem[];
    expectedFileSha256: string | null;
    userConfirmed: boolean;
  },
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ServerConfigSaveState> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';

  if (!payload.userConfirmed) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Explicit confirmation is required before saving server.properties.',
      },
    };
  }
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (payload.updates.length === 0) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'No property changes were provided to save.',
      },
    };
  }
  for (const item of payload.updates) {
    const validationError = validatePropertyDraft(item.key, item.value);
    if (validationError) {
      return {
        mode,
        result: null,
        error: {
          code: 'INVALID_INPUT',
          message: validationError,
        },
      };
    }
  }

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Editing and backing up local server.properties files requires the Windows Tauri desktop app.',
      },
    };
  }

  try {
    const raw = await adapter.invokeCmd('save_server_properties', {
      input: {
        instanceId: payload.instanceId.trim(),
        updates: payload.updates.map((u) => ({ key: u.key, value: u.value })),
        expectedFileSha256: payload.expectedFileSha256,
        userConfirmed: true,
      },
    });
    const result = validateSaveServerPropertiesResult(raw);
    if (!result) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an unexpected save result payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      result,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      result: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function listServerConfigBackups(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ServerConfigBackupsState> {
  if (!isValidInstanceId(instanceId)) {
    return {
      mode: adapter.isTauri() ? 'tauri-desktop' : 'browser-preview',
      backups: [],
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      backups: [],
      error: null,
    };
  }

  try {
    const raw = await adapter.invokeCmd('list_server_config_backups', {
      input: { instanceId: instanceId.trim() },
    });
    if (!Array.isArray(raw)) {
      return {
        mode: 'tauri-desktop',
        backups: [],
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an unexpected backups list payload.',
        },
      };
    }
    const backups: ConfigBackupEntry[] = [];
    for (const item of raw) {
      const validated = validateConfigBackupEntry(item);
      if (!validated) {
        return {
          mode: 'tauri-desktop',
          backups: [],
          error: {
            code: 'INVALID_PAYLOAD',
            message: 'Desktop backend returned an invalid backup entry.',
          },
        };
      }
      backups.push(validated);
    }
    return {
      mode: 'tauri-desktop',
      backups,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      backups: [],
      error: parseTauriCommandError(err),
    };
  }
}

export async function restoreServerPropertiesBackup(
  payload: {
    instanceId: string;
    backupId: string;
    expectedFileSha256?: string | null;
    userConfirmed: boolean;
  },
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ServerConfigRestoreState> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';

  if (!payload.userConfirmed) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Explicit confirmation is required before restoring a backup.',
      },
    };
  }
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!isValidBackupId(payload.backupId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Selected backup identifier is invalid.',
      },
    };
  }
  const expectedFileSha256 = payload.expectedFileSha256 ?? null;
  if (
    expectedFileSha256 !== null &&
    !/^[0-9a-fA-F]{64}$/.test(expectedFileSha256)
  ) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Current server.properties fingerprint is invalid. Reload before restoring.',
      },
    };
  }

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Restoring local server.properties backups requires the Windows Tauri desktop app.',
      },
    };
  }

  try {
    const raw = await adapter.invokeCmd('restore_server_properties_backup', {
      input: {
        instanceId: payload.instanceId.trim(),
        backupId: payload.backupId.trim(),
        expectedFileSha256,
        userConfirmed: true,
      },
    });
    const result = validateRestoreServerPropertiesResult(raw);
    if (!result) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an unexpected restore result payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      result,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      result: null,
      error: parseTauriCommandError(err),
    };
  }
}

export interface StartupConfigLoadState {
  mode: RuntimeMode;
  loading: boolean;
  snapshot: InstanceStartupConfigSnapshot | null;
  error: CommandError | null;
}

export interface StartupConfigSaveState {
  mode: RuntimeMode;
  result: SaveInstanceStartupConfigResult | null;
  error: CommandError | null;
}

export async function getInstanceStartupConfig(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<StartupConfigLoadState> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(instanceId)) {
    return {
      mode,
      loading: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      snapshot: null,
      error: null,
    };
  }
  try {
    const raw = await adapter.invokeCmd('get_instance_startup_config', {
      input: { instanceId: instanceId.trim() },
    });
    const snapshot = validateInstanceStartupConfigSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an unexpected startup config payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      snapshot,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function saveInstanceStartupConfig(
  payload: SaveInstanceStartupConfigPayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<StartupConfigSaveState> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!payload.userConfirmed) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Explicit confirmation is required before saving startup settings.',
      },
    };
  }
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  const validationErr = validateStartupConfigDraft(
    payload.memoryMinMb,
    payload.memoryMaxMb,
    payload.startupPreset,
    payload.jvmArgs,
  );
  if (validationErr) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: validationErr,
      },
    };
  }
  if (
    !Number.isInteger(payload.expectedUpdatedAtEpochMs) ||
    payload.expectedUpdatedAtEpochMs < 0
  ) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Startup settings timestamp is invalid. Reload before saving.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Saving per-instance startup settings requires the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('save_instance_startup_config', {
      input: {
        instanceId: payload.instanceId.trim(),
        memoryMinMb: payload.memoryMinMb,
        memoryMaxMb: payload.memoryMaxMb,
        startupPreset: payload.startupPreset,
        jvmArgs: payload.jvmArgs.map((a) => a.trim()),
        expectedUpdatedAtEpochMs: payload.expectedUpdatedAtEpochMs,
        userConfirmed: true,
      },
    });
    const result = validateSaveInstanceStartupConfigResult(raw);
    if (!result) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an unexpected startup save payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      result,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      result: null,
      error: parseTauriCommandError(err),
    };
  }
}

export interface PlayerAdminSnapshotState {
  mode: RuntimeMode;
  loading: boolean;
  snapshot: PlayerAdminSnapshot | null;
  error: CommandError | null;
}

export interface PlayerActionOutcomeBundle {
  mode: RuntimeMode;
  result: PlayerActionResult | null;
  error: CommandError | null;
}

export async function fetchPlayerAdminSnapshot(
  instanceId: string,
  refreshOnline = false,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PlayerAdminSnapshotState> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(instanceId)) {
    return {
      mode,
      loading: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      snapshot: null,
      error: null,
    };
  }
  try {
    const raw = await adapter.invokeCmd('get_player_admin_snapshot', {
      input: {
        instanceId: instanceId.trim(),
        refreshOnline,
      },
    });
    const snapshot = validatePlayerAdminSnapshot(raw);
    if (!snapshot || snapshot.instanceId !== instanceId.trim()) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched player administration payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', loading: false, snapshot, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function queryOnlinePlayers(
  instanceId: string,
  expectedRunId: number | null,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PlayerAdminSnapshotState> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(instanceId)) {
    return {
      mode,
      loading: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      snapshot: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Querying live PaperMC players requires the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('query_online_players', {
      input: {
        instanceId: instanceId.trim(),
        expectedRunId,
      },
    });
    const snapshot = validatePlayerAdminSnapshot(raw);
    if (!snapshot || snapshot.instanceId !== instanceId.trim()) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched online player query payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', loading: false, snapshot, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function manageWhitelist(
  payload: {
    instanceId: string;
    action: WhitelistActionKind;
    playerName: string;
    playerUuid?: string | null;
    expectedRunId?: number | null;
    expectedFileSha256?: string | null;
    userConfirmed: boolean;
  },
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PlayerActionOutcomeBundle> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!payload.userConfirmed) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Explicit confirmation is required before changing the whitelist.',
      },
    };
  }
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      result: null,
      error: { code: 'INVALID_INPUT', message: 'Server instance identifier is invalid.' },
    };
  }
  const nameCheck = validatePlayerNameClient(payload.playerName);
  if (!nameCheck.valid) {
    return {
      mode,
      result: null,
      error: { code: 'INVALID_INPUT', message: nameCheck.error },
    };
  }
  let normalizedUuid: string | null = null;
  if (payload.playerUuid && payload.playerUuid.trim().length > 0) {
    const uuidCheck = validatePlayerUuidClient(payload.playerUuid);
    if (!uuidCheck.valid) {
      return {
        mode,
        result: null,
        error: { code: 'INVALID_INPUT', message: uuidCheck.error },
      };
    }
    normalizedUuid = uuidCheck.uuid;
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Whitelist changes require the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('manage_whitelist', {
      input: {
        instanceId: payload.instanceId.trim(),
        action: payload.action,
        playerName: nameCheck.name,
        playerUuid: normalizedUuid,
        expectedRunId: payload.expectedRunId ?? null,
        expectedFileSha256: payload.expectedFileSha256 ?? null,
        userConfirmed: true,
      },
    });
    const result = validatePlayerActionResult(raw);
    if (
      !result ||
      result.instanceId !== payload.instanceId.trim() ||
      result.snapshot.instanceId !== payload.instanceId.trim()
    ) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched whitelist result payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', result, error: null };
  } catch (err) {
    return { mode: 'tauri-desktop', result: null, error: parseTauriCommandError(err) };
  }
}

export async function manageOperator(
  payload: {
    instanceId: string;
    action: OperatorActionKind;
    playerName: string;
    playerUuid?: string | null;
    expectedRunId?: number | null;
    expectedFileSha256?: string | null;
    userConfirmed: boolean;
  },
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PlayerActionOutcomeBundle> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!payload.userConfirmed) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message:
          'Explicit confirmation is required before granting or removing operator privileges.',
      },
    };
  }
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      result: null,
      error: { code: 'INVALID_INPUT', message: 'Server instance identifier is invalid.' },
    };
  }
  const nameCheck = validatePlayerNameClient(payload.playerName);
  if (!nameCheck.valid) {
    return {
      mode,
      result: null,
      error: { code: 'INVALID_INPUT', message: nameCheck.error },
    };
  }
  let normalizedUuid: string | null = null;
  if (payload.playerUuid && payload.playerUuid.trim().length > 0) {
    const uuidCheck = validatePlayerUuidClient(payload.playerUuid);
    if (!uuidCheck.valid) {
      return {
        mode,
        result: null,
        error: { code: 'INVALID_INPUT', message: uuidCheck.error },
      };
    }
    normalizedUuid = uuidCheck.uuid;
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Operator management requires the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('manage_operator', {
      input: {
        instanceId: payload.instanceId.trim(),
        action: payload.action,
        playerName: nameCheck.name,
        playerUuid: normalizedUuid,
        expectedRunId: payload.expectedRunId ?? null,
        expectedFileSha256: payload.expectedFileSha256 ?? null,
        userConfirmed: true,
      },
    });
    const result = validatePlayerActionResult(raw);
    if (
      !result ||
      result.instanceId !== payload.instanceId.trim() ||
      result.snapshot.instanceId !== payload.instanceId.trim()
    ) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched operator result payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', result, error: null };
  } catch (err) {
    return { mode: 'tauri-desktop', result: null, error: parseTauriCommandError(err) };
  }
}

export async function kickOnlinePlayer(
  payload: {
    instanceId: string;
    playerName: string;
    reason?: string | null;
    expectedRunId?: number | null;
    userConfirmed: boolean;
  },
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PlayerActionOutcomeBundle> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!payload.userConfirmed) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Explicit confirmation is required before kicking a player.',
      },
    };
  }
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      result: null,
      error: { code: 'INVALID_INPUT', message: 'Server instance identifier is invalid.' },
    };
  }
  const nameCheck = validatePlayerNameClient(payload.playerName);
  if (!nameCheck.valid) {
    return {
      mode,
      result: null,
      error: { code: 'INVALID_INPUT', message: nameCheck.error },
    };
  }
  const reasonCheck = validatePlayerReasonClient(payload.reason ?? '');
  if (!reasonCheck.valid) {
    return {
      mode,
      result: null,
      error: { code: 'INVALID_INPUT', message: reasonCheck.error },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message: 'Kicking online players requires the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('kick_online_player', {
      input: {
        instanceId: payload.instanceId.trim(),
        playerName: nameCheck.name,
        reason: reasonCheck.reason,
        expectedRunId: payload.expectedRunId ?? null,
        userConfirmed: true,
      },
    });
    const result = validatePlayerActionResult(raw);
    if (
      !result ||
      result.instanceId !== payload.instanceId.trim() ||
      result.snapshot.instanceId !== payload.instanceId.trim()
    ) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched kick result payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', result, error: null };
  } catch (err) {
    return { mode: 'tauri-desktop', result: null, error: parseTauriCommandError(err) };
  }
}

export async function managePlayerBan(
  payload: {
    instanceId: string;
    action: BanActionKind;
    playerName: string;
    playerUuid?: string | null;
    reason?: string | null;
    expectedRunId?: number | null;
    expectedFileSha256?: string | null;
    userConfirmed: boolean;
  },
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PlayerActionOutcomeBundle> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!payload.userConfirmed) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message:
          'Explicit confirmation is required before banning or unbanning a player.',
      },
    };
  }
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      result: null,
      error: { code: 'INVALID_INPUT', message: 'Server instance identifier is invalid.' },
    };
  }
  const nameCheck = validatePlayerNameClient(payload.playerName);
  if (!nameCheck.valid) {
    return {
      mode,
      result: null,
      error: { code: 'INVALID_INPUT', message: nameCheck.error },
    };
  }
  let normalizedUuid: string | null = null;
  if (payload.playerUuid && payload.playerUuid.trim().length > 0) {
    const uuidCheck = validatePlayerUuidClient(payload.playerUuid);
    if (!uuidCheck.valid) {
      return {
        mode,
        result: null,
        error: { code: 'INVALID_INPUT', message: uuidCheck.error },
      };
    }
    normalizedUuid = uuidCheck.uuid;
  }
  const reasonCheck = validatePlayerReasonClient(payload.reason ?? '');
  if (!reasonCheck.valid) {
    return {
      mode,
      result: null,
      error: { code: 'INVALID_INPUT', message: reasonCheck.error },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message: 'Ban and unban management requires the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('manage_player_ban', {
      input: {
        instanceId: payload.instanceId.trim(),
        action: payload.action,
        playerName: nameCheck.name,
        playerUuid: normalizedUuid,
        reason: reasonCheck.reason,
        expectedRunId: payload.expectedRunId ?? null,
        expectedFileSha256: payload.expectedFileSha256 ?? null,
        userConfirmed: true,
      },
    });
    const result = validatePlayerActionResult(raw);
    if (
      !result ||
      result.instanceId !== payload.instanceId.trim() ||
      result.snapshot.instanceId !== payload.instanceId.trim()
    ) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched ban result payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', result, error: null };
  } catch (err) {
    return { mode: 'tauri-desktop', result: null, error: parseTauriCommandError(err) };
  }
}

export interface NetworkConnectivitySnapshotState {
  mode: RuntimeMode;
  loading: boolean;
  snapshot: NetworkConnectivitySnapshot | null;
  error: CommandError | null;
}

export async function fetchNetworkConnectivitySnapshot(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<NetworkConnectivitySnapshotState> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(instanceId)) {
    return {
      mode,
      loading: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      snapshot: null,
      error: null,
    };
  }
  const trimmedId = instanceId.trim();
  try {
    const raw = await adapter.invokeCmd('get_network_connectivity_snapshot', {
      input: {
        instanceId: trimmedId,
      },
    });
    const snapshot = validateNetworkConnectivitySnapshot(raw, trimmedId);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched connectivity diagnostics payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', loading: false, snapshot, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

// =============================================================================
// Stage 14 — Verified Backup and Restore Bridge
// =============================================================================

export interface BackupOverviewState {
  mode: RuntimeMode;
  loading: boolean;
  snapshot: BackupOverviewSnapshot | null;
  error: CommandError | null;
}

export interface BackupDetailsOutcome {
  mode: RuntimeMode;
  details: BackupDetails | null;
  error: CommandError | null;
}

export interface CreateBackupPayload {
  instanceId: string;
  label?: string | null;
  stopRunningServerConfirmed: boolean;
  restartAfterBackup: boolean;
}

export interface CreateBackupOutcome {
  mode: RuntimeMode;
  result: CreateBackupResult | null;
  error: CommandError | null;
}

export interface VerifyBackupOutcome {
  mode: RuntimeMode;
  result: BackupVerificationResult | null;
  error: CommandError | null;
}

export interface DeleteBackupPayload {
  instanceId: string;
  backupId: string;
  userConfirmed: boolean;
}

export interface DeleteBackupOutcome {
  mode: RuntimeMode;
  result: DeleteBackupResult | null;
  error: CommandError | null;
}

export interface UpdateBackupPreferencesPayload {
  instanceId: string;
  retentionKeepCount: number;
  pruneUnverifiedBackups: boolean;
  scheduleEnabled: boolean;
  scheduleFrequency: ScheduleFrequency;
  schedulePreferredHour: number;
  schedulePreferredMinute: number;
}

export interface UpdateBackupPreferencesOutcome {
  mode: RuntimeMode;
  preferences: BackupPreferences | null;
  error: CommandError | null;
}

export interface ScheduledBackupOutcomeState {
  mode: RuntimeMode;
  outcome: ScheduledBackupOutcome | null;
  error: CommandError | null;
}

export interface RestoreBackupPayload {
  instanceId: string;
  backupId: string;
  userConfirmed: boolean;
  expectedManifestDigest?: string | null;
}

export interface RestoreBackupOutcome {
  mode: RuntimeMode;
  result: RestoreBackupResult | null;
  error: CommandError | null;
}

export interface RecoveryStatusOutcome {
  mode: RuntimeMode;
  report: RecoveryStatusReport | null;
  error: CommandError | null;
}

export async function fetchBackupOverview(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<BackupOverviewState> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(instanceId)) {
    return {
      mode,
      loading: false,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      snapshot: null,
      error: null,
    };
  }
  const trimmedId = instanceId.trim();
  try {
    const raw = await adapter.invokeCmd('get_backup_overview', {
      input: { instanceId: trimmedId },
    });
    const snapshot = validateBackupOverviewSnapshot(raw, trimmedId);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched backup overview payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', loading: false, snapshot, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function createInstanceBackup(
  payload: CreateBackupPayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<CreateBackupOutcome> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  const trimmedLabel = payload.label?.trim() ?? '';
  if (trimmedLabel.length > 64) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Backup label must be 64 characters or fewer.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Creating verified local server backups requires the Windows Tauri desktop app.',
      },
    };
  }
  const trimmedId = payload.instanceId.trim();
  try {
    const raw = await adapter.invokeCmd('create_instance_backup', {
      input: {
        instanceId: trimmedId,
        label: trimmedLabel.length > 0 ? trimmedLabel : null,
        stopRunningServerConfirmed: payload.stopRunningServerConfirmed === true,
        restartAfterBackup: payload.restartAfterBackup === true,
      },
    });
    const result = validateCreateBackupResult(raw, trimmedId);
    if (!result) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched backup creation payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', result, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      result: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function fetchBackupDetails(
  instanceId: string,
  backupId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<BackupDetailsOutcome> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(instanceId)) {
    return {
      mode,
      details: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!isValidFullBackupId(backupId)) {
    return {
      mode,
      details: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Backup identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      details: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Inspecting backup manifests requires the Windows Tauri desktop app.',
      },
    };
  }
  const trimmedId = instanceId.trim();
  const trimmedBackupId = backupId.trim();
  try {
    const raw = await adapter.invokeCmd('get_backup_details', {
      input: { instanceId: trimmedId, backupId: trimmedBackupId },
    });
    const details = validateBackupDetails(raw, trimmedId, trimmedBackupId);
    if (!details) {
      return {
        mode: 'tauri-desktop',
        details: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched backup details payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', details, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      details: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function verifyInstanceBackup(
  instanceId: string,
  backupId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<VerifyBackupOutcome> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(instanceId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!isValidFullBackupId(backupId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Backup identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Verifying local backup integrity requires the Windows Tauri desktop app.',
      },
    };
  }
  const trimmedId = instanceId.trim();
  const trimmedBackupId = backupId.trim();
  try {
    const raw = await adapter.invokeCmd('verify_instance_backup', {
      input: { instanceId: trimmedId, backupId: trimmedBackupId },
    });
    const result = validateBackupVerificationResult(raw, trimmedId, trimmedBackupId);
    if (!result) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched verification payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', result, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      result: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function deleteInstanceBackup(
  payload: DeleteBackupPayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<DeleteBackupOutcome> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (payload.userConfirmed !== true) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Explicit confirmation is required before deleting a backup.',
      },
    };
  }
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!isValidFullBackupId(payload.backupId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Backup identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message: 'Deleting local backups requires the Windows Tauri desktop app.',
      },
    };
  }
  const trimmedId = payload.instanceId.trim();
  const trimmedBackupId = payload.backupId.trim();
  try {
    const raw = await adapter.invokeCmd('delete_instance_backup', {
      input: {
        instanceId: trimmedId,
        backupId: trimmedBackupId,
        userConfirmed: true,
      },
    });
    const result = validateDeleteBackupResult(raw, trimmedId, trimmedBackupId);
    if (!result) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched backup deletion payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', result, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      result: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function updateBackupPreferences(
  payload: UpdateBackupPreferencesPayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<UpdateBackupPreferencesOutcome> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      preferences: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  const validationError = validateBackupPreferencesInput(payload);
  if (validationError) {
    return {
      mode,
      preferences: null,
      error: {
        code: 'INVALID_INPUT',
        message: validationError,
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      preferences: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Saving backup retention and schedule preferences requires the Windows Tauri desktop app.',
      },
    };
  }
  const trimmedId = payload.instanceId.trim();
  try {
    const raw = await adapter.invokeCmd('update_backup_preferences', {
      input: {
        instanceId: trimmedId,
        retentionKeepCount: payload.retentionKeepCount,
        pruneUnverifiedBackups: payload.pruneUnverifiedBackups,
        scheduleEnabled: payload.scheduleEnabled,
        scheduleFrequency: payload.scheduleFrequency,
        schedulePreferredHour: payload.schedulePreferredHour,
        schedulePreferredMinute: payload.schedulePreferredMinute,
      },
    });
    const preferences = validateBackupPreferences(raw, trimmedId);
    if (!preferences) {
      return {
        mode: 'tauri-desktop',
        preferences: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched backup preferences payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', preferences, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      preferences: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function runScheduledBackup(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ScheduledBackupOutcomeState> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(instanceId)) {
    return {
      mode,
      outcome: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      outcome: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Running scheduled backups requires the Windows Tauri desktop app.',
      },
    };
  }
  const trimmedId = instanceId.trim();
  try {
    const raw = await adapter.invokeCmd('run_scheduled_backup', {
      input: { instanceId: trimmedId },
    });
    const outcome = validateScheduledBackupOutcome(raw, trimmedId);
    if (!outcome) {
      return {
        mode: 'tauri-desktop',
        outcome: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched scheduled backup payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', outcome, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      outcome: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function restoreInstanceBackup(
  payload: RestoreBackupPayload,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<RestoreBackupOutcome> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (payload.userConfirmed !== true) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Explicit confirmation is required before restoring a backup.',
      },
    };
  }
  if (!isValidInstanceId(payload.instanceId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!isValidFullBackupId(payload.backupId)) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Backup identifier is invalid.',
      },
    };
  }
  if (
    payload.expectedManifestDigest !== undefined &&
    payload.expectedManifestDigest !== null &&
    !/^[0-9a-fA-F]{64}$/.test(payload.expectedManifestDigest)
  ) {
    return {
      mode,
      result: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Expected manifest digest format is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      result: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Restoring local server backups requires the Windows Tauri desktop app.',
      },
    };
  }
  const trimmedId = payload.instanceId.trim();
  const trimmedBackupId = payload.backupId.trim();
  try {
    const raw = await adapter.invokeCmd('restore_instance_backup', {
      input: {
        instanceId: trimmedId,
        backupId: trimmedBackupId,
        userConfirmed: true,
        expectedManifestDigest: payload.expectedManifestDigest ?? null,
      },
    });
    const result = validateRestoreBackupResult(raw, trimmedId, trimmedBackupId);
    if (!result) {
      return {
        mode: 'tauri-desktop',
        result: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched restore result payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', result, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      result: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function fetchBackupRecoveryStatus(
  instanceId: string,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<RecoveryStatusOutcome> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (!isValidInstanceId(instanceId)) {
    return {
      mode,
      report: null,
      error: {
        code: 'INVALID_INPUT',
        message: 'Server instance identifier is invalid.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      report: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Checking backup recovery transactions requires the Windows Tauri desktop app.',
      },
    };
  }
  const trimmedId = instanceId.trim();
  try {
    const raw = await adapter.invokeCmd('get_backup_recovery_status', {
      input: { instanceId: trimmedId },
    });
    const report = validateRecoveryStatusReport(raw, trimmedId);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected or mismatched recovery status payload.',
        },
      };
    }
    return { mode: 'tauri-desktop', report, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}

export interface ExtensionDiscoveryState {
  mode: RuntimeMode;
  loading: boolean;
  report: ExtensionDiscoveryReport | null;
  error: CommandError | null;
}

export async function discoverExtensions(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<ExtensionDiscoveryState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      report: null,
      error: null,
    };
  }
  try {
    const raw = await adapter.invokeCmd('discover_extensions', {});
    const report = validateExtensionDiscoveryReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an invalid or unsafe extension discovery payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      report,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}

export interface AppSettingsState {
  mode: RuntimeMode;
  loading: boolean;
  saving: boolean;
  resetting: boolean;
  snapshot: AppSettingsSnapshot | null;
  error: CommandError | null;
}

export interface AppSettingsMutationOutcome {
  mode: RuntimeMode;
  snapshot: AppSettingsSnapshot | null;
  error: CommandError | null;
}

export async function fetchAppSettings(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<AppSettingsState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      saving: false,
      resetting: false,
      snapshot: null,
      error: null,
    };
  }
  try {
    const raw = await adapter.invokeCmd('load_app_settings', {});
    const snapshot = validateAppSettingsSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        saving: false,
        resetting: false,
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an invalid application settings payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      resetting: false,
      snapshot,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      resetting: false,
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function saveAppSettings(
  input: SaveAppSettingsInput,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<AppSettingsMutationOutcome> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  const validationErr = validateSaveAppSettingsInput(input);
  if (validationErr) {
    return {
      mode,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message: validationErr,
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      snapshot: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Saving persistent application settings requires the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('save_app_settings', {
      input: {
        defaultWorkspaceMode: input.defaultWorkspaceMode,
        defaultLaunchSection: input.defaultLaunchSection,
        defaultMemoryMinMb: input.defaultMemoryMinMb,
        defaultMemoryMaxMb: input.defaultMemoryMaxMb,
        showDiagnosticsByDefault: input.showDiagnosticsByDefault,
        expectedUpdatedAtEpochMs: input.expectedUpdatedAtEpochMs,
      },
    });
    const snapshot = validateAppSettingsSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an invalid application settings payload after saving.',
        },
      };
    }
    return { mode: 'tauri-desktop', snapshot, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

export async function resetAppSettings(
  userConfirmed: boolean,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<AppSettingsMutationOutcome> {
  const mode: RuntimeMode = adapter.isTauri() ? 'tauri-desktop' : 'browser-preview';
  if (userConfirmed !== true) {
    return {
      mode,
      snapshot: null,
      error: {
        code: 'INVALID_INPUT',
        message:
          'Explicit confirmation is required before resetting application settings to defaults.',
      },
    };
  }
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      snapshot: null,
      error: {
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message:
          'Resetting persistent application settings requires the Windows Tauri desktop app.',
      },
    };
  }
  try {
    const raw = await adapter.invokeCmd('reset_app_settings', {
      input: { userConfirmed: true },
    });
    const snapshot = validateAppSettingsSnapshot(raw);
    if (!snapshot) {
      return {
        mode: 'tauri-desktop',
        snapshot: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an invalid application settings payload after reset.',
        },
      };
    }
    return { mode: 'tauri-desktop', snapshot, error: null };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      snapshot: null,
      error: parseTauriCommandError(err),
    };
  }
}

