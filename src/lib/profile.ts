export const PROFILE_SCHEMA_VERSION = 1;
export const MIN_DISPLAY_NAME_LENGTH = 2;
export const MAX_DISPLAY_NAME_LENGTH = 32;

export type ProfileAvatarId =
  | 'cube'
  | 'terminal'
  | 'shield'
  | 'server'
  | 'compass'
  | 'layers';

export type PreferredLanguageId = 'en';

export type OnboardingStepId = 'welcome' | 'profile' | 'readiness' | 'summary';

export type StartupProfileStatus =
  | 'first_launch'
  | 'interrupted_onboarding'
  | 'returning_user'
  | 'corrupted';

export type ReadinessCheckStatus =
  | 'ready'
  | 'missing'
  | 'incompatible'
  | 'unknown'
  | 'action_required'
  | 'not_checked';

export interface AppPreferences {
  showPrereleasePapermc: boolean;
  compactWorkspaceDensity: boolean;
}

export interface LocalProfile {
  schemaVersion: number;
  profileId: string;
  displayName: string;
  avatarId: ProfileAvatarId;
  preferredLanguage: PreferredLanguageId;
  preferences: AppPreferences;
  createdAtEpochMs: number;
  updatedAtEpochMs: number;
}

export interface OnboardingDraft {
  schemaVersion: number;
  currentStep: OnboardingStepId;
  profileId: string;
  displayName: string;
  avatarId: ProfileAvatarId;
  preferredLanguage: PreferredLanguageId;
  preferences: AppPreferences;
  javaCheckedDuringOnboarding: boolean;
  updatedAtEpochMs: number;
}

export interface StartupProfileState {
  status: StartupProfileStatus;
  schemaVersion: number;
  storageReady: boolean;
  storageDirectory: string;
  profileFilePath: string;
  profile: LocalProfile | null;
  onboardingDraft: OnboardingDraft | null;
  corruptionError: string | null;
}

export type WebView2DetectionState =
  | 'detected'
  | 'missing'
  | 'unknown'
  | 'unverified';

export interface SystemReadinessSnapshot {
  checkedAtEpochMs: number;
  hostOs: string;
  hostArch: string;
  appVersion: string;
  targetServerSoftware: string;
  storageStatus: ReadinessCheckStatus;
  storageDirectory: string;
  storageMessage: string;
  webview2Status: ReadinessCheckStatus;
  webview2Message: string;
  webview2Version?: string | null;
  webview2DetectionState?: WebView2DetectionState;
}

export interface NetworkAvailabilityReport {
  checkedAtEpochMs: number;
  status: ReadinessCheckStatus;
  endpoint: string;
  message: string;
}

export interface ProfileFormValues {
  displayName: string;
  avatarId: ProfileAvatarId;
  preferredLanguage: PreferredLanguageId;
  preferences: AppPreferences;
}

export const PROFILE_AVATARS: ReadonlyArray<{
  id: ProfileAvatarId;
  label: string;
}> = [
  { id: 'cube', label: 'Block' },
  { id: 'terminal', label: 'Console' },
  { id: 'shield', label: 'Shield' },
  { id: 'server', label: 'Host' },
  { id: 'compass', label: 'Compass' },
  { id: 'layers', label: 'Stack' },
];

export const PREFERRED_LANGUAGES: ReadonlyArray<{
  id: PreferredLanguageId;
  label: string;
}> = [{ id: 'en', label: 'English' }];

export const ONBOARDING_STEPS: ReadonlyArray<{
  id: OnboardingStepId;
  stepNumber: number;
  label: string;
}> = [
  { id: 'welcome', stepNumber: 1, label: 'Welcome' },
  { id: 'profile', stepNumber: 2, label: 'Local Profile' },
  { id: 'readiness', stepNumber: 3, label: 'System Readiness' },
  { id: 'summary', stepNumber: 4, label: 'Review & Enter' },
];

export const MISSING_JAVA_FUTURE_GUIDANCE =
  'Java was not found. SHADOW MC HOST will help you install a compatible version in a future guided setup step.';

const AVATAR_IDS: readonly ProfileAvatarId[] = [
  'cube',
  'terminal',
  'shield',
  'server',
  'compass',
  'layers',
];

const LANGUAGE_IDS: readonly PreferredLanguageId[] = ['en'];

const ONBOARDING_STEP_IDS: readonly OnboardingStepId[] = [
  'welcome',
  'profile',
  'readiness',
  'summary',
];

const STARTUP_STATUSES: readonly StartupProfileStatus[] = [
  'first_launch',
  'interrupted_onboarding',
  'returning_user',
  'corrupted',
];

const READINESS_STATUSES: readonly ReadinessCheckStatus[] = [
  'ready',
  'missing',
  'incompatible',
  'unknown',
  'action_required',
  'not_checked',
];

export function createDefaultPreferences(): AppPreferences {
  return {
    showPrereleasePapermc: false,
    compactWorkspaceDensity: false,
  };
}

export function createDefaultProfileFormValues(): ProfileFormValues {
  return {
    displayName: '',
    avatarId: 'cube',
    preferredLanguage: 'en',
    preferences: createDefaultPreferences(),
  };
}

export interface DisplayNameValidationResult {
  valid: boolean;
  normalized: string;
  error: string | null;
}

export function validateDisplayName(raw: string): DisplayNameValidationResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      valid: false,
      normalized: '',
      error: 'Display name is required and cannot be empty or whitespace only.',
    };
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 32 || code === 127) {
      return {
        valid: false,
        normalized: trimmed,
        error: 'Display name cannot contain control characters.',
      };
    }
  }
  const length = Array.from(trimmed).length;
  if (length < MIN_DISPLAY_NAME_LENGTH) {
    return {
      valid: false,
      normalized: trimmed,
      error: `Display name must be at least ${MIN_DISPLAY_NAME_LENGTH} characters long.`,
    };
  }
  if (length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      valid: false,
      normalized: trimmed,
      error: `Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`,
    };
  }
  return {
    valid: true,
    normalized: trimmed,
    error: null,
  };
}

export function validateDraftDisplayName(
  raw: string,
): DisplayNameValidationResult {
  const trimmed = raw.trim();
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 32 || code === 127) {
      return {
        valid: false,
        normalized: trimmed,
        error: 'Display name cannot contain control characters.',
      };
    }
  }
  const length = Array.from(trimmed).length;
  if (length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      valid: false,
      normalized: trimmed,
      error: `Display name must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`,
    };
  }
  return {
    valid: true,
    normalized: trimmed,
    error: null,
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isValidProfileId(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  return (
    trimmed.length >= 4 &&
    trimmed.length <= 64 &&
    /^[A-Za-z0-9_-]+$/.test(trimmed)
  );
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function validatePreferences(raw: unknown): AppPreferences | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.showPrereleasePapermc !== 'boolean' ||
    typeof obj.compactWorkspaceDensity !== 'boolean'
  ) {
    return null;
  }
  return {
    showPrereleasePapermc: obj.showPrereleasePapermc,
    compactWorkspaceDensity: obj.compactWorkspaceDensity,
  };
}

export function validateLocalProfile(raw: unknown): LocalProfile | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    obj.schemaVersion !== PROFILE_SCHEMA_VERSION ||
    !isValidProfileId(obj.profileId) ||
    typeof obj.displayName !== 'string' ||
    !AVATAR_IDS.includes(obj.avatarId as ProfileAvatarId) ||
    !LANGUAGE_IDS.includes(obj.preferredLanguage as PreferredLanguageId) ||
    !isNonNegativeInt(obj.createdAtEpochMs) ||
    !isNonNegativeInt(obj.updatedAtEpochMs)
  ) {
    return null;
  }
  const nameCheck = validateDisplayName(obj.displayName);
  if (!nameCheck.valid) {
    return null;
  }
  const preferences = validatePreferences(obj.preferences);
  if (!preferences) {
    return null;
  }
  return {
    schemaVersion: obj.schemaVersion,
    profileId: obj.profileId.trim(),
    displayName: nameCheck.normalized,
    avatarId: obj.avatarId as ProfileAvatarId,
    preferredLanguage: obj.preferredLanguage as PreferredLanguageId,
    preferences,
    createdAtEpochMs: obj.createdAtEpochMs,
    updatedAtEpochMs: obj.updatedAtEpochMs,
  };
}

export function validateOnboardingDraft(raw: unknown): OnboardingDraft | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    obj.schemaVersion !== PROFILE_SCHEMA_VERSION ||
    !ONBOARDING_STEP_IDS.includes(obj.currentStep as OnboardingStepId) ||
    !isValidProfileId(obj.profileId) ||
    typeof obj.displayName !== 'string' ||
    !AVATAR_IDS.includes(obj.avatarId as ProfileAvatarId) ||
    !LANGUAGE_IDS.includes(obj.preferredLanguage as PreferredLanguageId) ||
    typeof obj.javaCheckedDuringOnboarding !== 'boolean' ||
    !isNonNegativeInt(obj.updatedAtEpochMs)
  ) {
    return null;
  }
  const nameCheck = validateDraftDisplayName(obj.displayName);
  if (!nameCheck.valid) {
    return null;
  }
  const preferences = validatePreferences(obj.preferences);
  if (!preferences) {
    return null;
  }
  return {
    schemaVersion: obj.schemaVersion,
    currentStep: obj.currentStep as OnboardingStepId,
    profileId: obj.profileId.trim(),
    displayName: nameCheck.normalized,
    avatarId: obj.avatarId as ProfileAvatarId,
    preferredLanguage: obj.preferredLanguage as PreferredLanguageId,
    preferences,
    javaCheckedDuringOnboarding: obj.javaCheckedDuringOnboarding,
    updatedAtEpochMs: obj.updatedAtEpochMs,
  };
}

export function validateStartupProfileState(
  raw: unknown,
): StartupProfileState | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !STARTUP_STATUSES.includes(obj.status as StartupProfileStatus) ||
    obj.schemaVersion !== PROFILE_SCHEMA_VERSION ||
    typeof obj.storageReady !== 'boolean' ||
    typeof obj.storageDirectory !== 'string' ||
    typeof obj.profileFilePath !== 'string' ||
    (obj.corruptionError !== null && typeof obj.corruptionError !== 'string')
  ) {
    return null;
  }

  let profile: LocalProfile | null = null;
  if (obj.profile !== null) {
    profile = validateLocalProfile(obj.profile);
    if (!profile) {
      return null;
    }
  }

  let onboardingDraft: OnboardingDraft | null = null;
  if (obj.onboardingDraft !== null) {
    onboardingDraft = validateOnboardingDraft(obj.onboardingDraft);
    if (!onboardingDraft) {
      return null;
    }
  }

  if (obj.status === 'returning_user' && !profile) {
    return null;
  }
  if (obj.status === 'interrupted_onboarding' && !onboardingDraft) {
    return null;
  }

  return {
    status: obj.status as StartupProfileStatus,
    schemaVersion: obj.schemaVersion,
    storageReady: obj.storageReady,
    storageDirectory: obj.storageDirectory,
    profileFilePath: obj.profileFilePath,
    profile,
    onboardingDraft,
    corruptionError: obj.corruptionError as string | null,
  };
}

const WEBVIEW2_DETECTION_STATES: readonly WebView2DetectionState[] = [
  'detected',
  'missing',
  'unknown',
  'unverified',
];

export function validateSystemReadinessSnapshot(
  raw: unknown,
): SystemReadinessSnapshot | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isNonNegativeInt(obj.checkedAtEpochMs) ||
    !isNonEmptyString(obj.hostOs) ||
    !isNonEmptyString(obj.hostArch) ||
    !isNonEmptyString(obj.appVersion) ||
    !isNonEmptyString(obj.targetServerSoftware) ||
    !READINESS_STATUSES.includes(obj.storageStatus as ReadinessCheckStatus) ||
    typeof obj.storageDirectory !== 'string' ||
    !isNonEmptyString(obj.storageMessage) ||
    !READINESS_STATUSES.includes(obj.webview2Status as ReadinessCheckStatus) ||
    !isNonEmptyString(obj.webview2Message)
  ) {
    return null;
  }

  let webview2Version: string | null = null;
  if (obj.webview2Version !== undefined && obj.webview2Version !== null) {
    if (typeof obj.webview2Version !== 'string') {
      return null;
    }
    webview2Version = obj.webview2Version;
  }

  let webview2DetectionState: WebView2DetectionState | undefined;
  if (obj.webview2DetectionState !== undefined) {
    if (
      !WEBVIEW2_DETECTION_STATES.includes(
        obj.webview2DetectionState as WebView2DetectionState,
      )
    ) {
      return null;
    }
    webview2DetectionState =
      obj.webview2DetectionState as WebView2DetectionState;
  }

  return {
    checkedAtEpochMs: obj.checkedAtEpochMs,
    hostOs: obj.hostOs,
    hostArch: obj.hostArch,
    appVersion: obj.appVersion,
    targetServerSoftware: obj.targetServerSoftware,
    storageStatus: obj.storageStatus as ReadinessCheckStatus,
    storageDirectory: obj.storageDirectory,
    storageMessage: obj.storageMessage,
    webview2Status: obj.webview2Status as ReadinessCheckStatus,
    webview2Message: obj.webview2Message,
    webview2Version,
    webview2DetectionState,
  };
}

export function validateNetworkAvailabilityReport(
  raw: unknown,
): NetworkAvailabilityReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isNonNegativeInt(obj.checkedAtEpochMs) ||
    !READINESS_STATUSES.includes(obj.status as ReadinessCheckStatus) ||
    !isNonEmptyString(obj.endpoint) ||
    !isNonEmptyString(obj.message)
  ) {
    return null;
  }

  return {
    checkedAtEpochMs: obj.checkedAtEpochMs,
    status: obj.status as ReadinessCheckStatus,
    endpoint: obj.endpoint,
    message: obj.message,
  };
}

export function shouldShowOnboardingOnStartup(
  state: StartupProfileState | null,
): boolean {
  if (!state) {
    return true;
  }
  return state.status !== 'returning_user';
}

export function formatLanguageLabel(id: PreferredLanguageId): string {
  return PREFERRED_LANGUAGES.find((lang) => lang.id === id)?.label ?? 'English';
}

export function formatAvatarLabel(id: ProfileAvatarId): string {
  return PROFILE_AVATARS.find((avatar) => avatar.id === id)?.label ?? 'Block';
}

export function formatReadinessStatusLabel(
  status: ReadinessCheckStatus,
): string {
  switch (status) {
    case 'ready':
      return 'Ready';
    case 'missing':
      return 'Missing';
    case 'incompatible':
      return 'Incompatible';
    case 'unknown':
      return 'Unknown';
    case 'action_required':
      return 'Action required';
    case 'not_checked':
      return 'Not checked';
  }
}
