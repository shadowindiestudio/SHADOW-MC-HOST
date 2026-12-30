import { sanitizeDiagnosticText } from './errors';
import { WorkspaceSectionId } from './navigation';

export const APP_SETTINGS_SCHEMA_VERSION = 1;
export const MIN_DEFAULT_MEMORY_MB = 512;
export const MAX_DEFAULT_MEMORY_MB = 65_536;
export const DEFAULT_MEMORY_MIN_MB = 1024;
export const DEFAULT_MEMORY_MAX_MB = 2048;

export type DefaultWorkspaceMode = 'simple' | 'advanced';
export type DefaultLaunchSection =
  | 'dashboard'
  | 'instances'
  | 'java'
  | 'papermc'
  | 'configuration'
  | 'backups';
export type AppSettingsLoadStatus =
  | 'default_not_yet_saved'
  | 'loaded'
  | 'corrupted';

export interface AppSettings {
  schemaVersion: number;
  defaultWorkspaceMode: DefaultWorkspaceMode;
  defaultLaunchSection: DefaultLaunchSection;
  defaultMemoryMinMb: number;
  defaultMemoryMaxMb: number;
  showDiagnosticsByDefault: boolean;
  updatedAtEpochMs: number;
}

export interface AppSettingsStoragePaths {
  appDataDirectory: string;
  settingsFilePath: string;
  profileDirectory: string;
  instancesDirectory: string;
  modulesDirectory: string;
}

export interface AppSettingsSnapshot {
  status: AppSettingsLoadStatus;
  schemaVersion: number;
  storageReady: boolean;
  settings: AppSettings;
  storagePaths: AppSettingsStoragePaths;
  corruptionError: string | null;
}

export interface SaveAppSettingsInput {
  defaultWorkspaceMode: DefaultWorkspaceMode;
  defaultLaunchSection: DefaultLaunchSection;
  defaultMemoryMinMb: number;
  defaultMemoryMaxMb: number;
  showDiagnosticsByDefault: boolean;
  expectedUpdatedAtEpochMs: number;
}

export const DEFAULT_WORKSPACE_MODES: readonly DefaultWorkspaceMode[] = [
  'simple',
  'advanced',
];

export const DEFAULT_LAUNCH_SECTIONS: readonly DefaultLaunchSection[] = [
  'dashboard',
  'instances',
  'java',
  'papermc',
  'configuration',
  'backups',
];

export const LAUNCH_SECTION_LABELS: Record<DefaultLaunchSection, string> = {
  dashboard: 'Dashboard',
  instances: 'Server Instances',
  java: 'Java Runtime',
  papermc: 'PaperMC Versions',
  configuration: 'Server Configuration',
  backups: 'Backups & Restoration',
};

const VALID_LOAD_STATUSES = new Set<AppSettingsLoadStatus>([
  'default_not_yet_saved',
  'loaded',
  'corrupted',
]);

const VALID_MODES = new Set<DefaultWorkspaceMode>(DEFAULT_WORKSPACE_MODES);
const VALID_SECTIONS = new Set<DefaultLaunchSection>(DEFAULT_LAUNCH_SECTIONS);

const ALLOWED_SETTINGS_KEYS = new Set([
  'schemaVersion',
  'defaultWorkspaceMode',
  'defaultLaunchSection',
  'defaultMemoryMinMb',
  'defaultMemoryMaxMb',
  'showDiagnosticsByDefault',
  'updatedAtEpochMs',
]);

export function createDefaultAppSettings(): AppSettings {
  return {
    schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
    defaultWorkspaceMode: 'simple',
    defaultLaunchSection: 'dashboard',
    defaultMemoryMinMb: DEFAULT_MEMORY_MIN_MB,
    defaultMemoryMaxMb: DEFAULT_MEMORY_MAX_MB,
    showDiagnosticsByDefault: false,
    updatedAtEpochMs: 0,
  };
}

function isNonNegSafeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
}

export function validateAppSettingsMemoryRange(
  minMb: number,
  maxMb: number,
): string | null {
  if (
    !Number.isInteger(minMb) ||
    minMb < MIN_DEFAULT_MEMORY_MB ||
    minMb > MAX_DEFAULT_MEMORY_MB
  ) {
    return `Default minimum memory must be between ${MIN_DEFAULT_MEMORY_MB} MiB and ${MAX_DEFAULT_MEMORY_MB} MiB.`;
  }
  if (
    !Number.isInteger(maxMb) ||
    maxMb < MIN_DEFAULT_MEMORY_MB ||
    maxMb > MAX_DEFAULT_MEMORY_MB
  ) {
    return `Default maximum memory must be between ${MIN_DEFAULT_MEMORY_MB} MiB and ${MAX_DEFAULT_MEMORY_MB} MiB.`;
  }
  if (minMb > maxMb) {
    return 'Default minimum memory cannot exceed default maximum memory.';
  }
  return null;
}

export function validateAppSettingsRecord(raw: unknown): AppSettings | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_SETTINGS_KEYS.has(key)) {
      return null;
    }
  }
  if (
    obj.schemaVersion !== APP_SETTINGS_SCHEMA_VERSION ||
    !VALID_MODES.has(obj.defaultWorkspaceMode as DefaultWorkspaceMode) ||
    !VALID_SECTIONS.has(obj.defaultLaunchSection as DefaultLaunchSection) ||
    !isNonNegSafeInt(obj.defaultMemoryMinMb) ||
    !isNonNegSafeInt(obj.defaultMemoryMaxMb) ||
    typeof obj.showDiagnosticsByDefault !== 'boolean' ||
    !isNonNegSafeInt(obj.updatedAtEpochMs)
  ) {
    return null;
  }
  if (
    validateAppSettingsMemoryRange(
      obj.defaultMemoryMinMb,
      obj.defaultMemoryMaxMb,
    ) !== null
  ) {
    return null;
  }
  return {
    schemaVersion: obj.schemaVersion,
    defaultWorkspaceMode: obj.defaultWorkspaceMode as DefaultWorkspaceMode,
    defaultLaunchSection: obj.defaultLaunchSection as DefaultLaunchSection,
    defaultMemoryMinMb: obj.defaultMemoryMinMb,
    defaultMemoryMaxMb: obj.defaultMemoryMaxMb,
    showDiagnosticsByDefault: obj.showDiagnosticsByDefault,
    updatedAtEpochMs: obj.updatedAtEpochMs,
  };
}

export function validateAppSettingsSnapshot(raw: unknown): AppSettingsSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !VALID_LOAD_STATUSES.has(obj.status as AppSettingsLoadStatus) ||
    obj.schemaVersion !== APP_SETTINGS_SCHEMA_VERSION ||
    typeof obj.storageReady !== 'boolean' ||
    !obj.storagePaths ||
    typeof obj.storagePaths !== 'object' ||
    Array.isArray(obj.storagePaths) ||
    (obj.corruptionError !== null && typeof obj.corruptionError !== 'string')
  ) {
    return null;
  }
  const settings = validateAppSettingsRecord(obj.settings);
  if (!settings) {
    return null;
  }
  const p = obj.storagePaths as Record<string, unknown>;
  if (
    typeof p.appDataDirectory !== 'string' ||
    typeof p.settingsFilePath !== 'string' ||
    typeof p.profileDirectory !== 'string' ||
    typeof p.instancesDirectory !== 'string' ||
    typeof p.modulesDirectory !== 'string'
  ) {
    return null;
  }
  return {
    status: obj.status as AppSettingsLoadStatus,
    schemaVersion: obj.schemaVersion,
    storageReady: obj.storageReady,
    settings,
    storagePaths: {
      appDataDirectory: p.appDataDirectory,
      settingsFilePath: p.settingsFilePath,
      profileDirectory: p.profileDirectory,
      instancesDirectory: p.instancesDirectory,
      modulesDirectory: p.modulesDirectory,
    },
    corruptionError:
      obj.corruptionError === null
        ? null
        : sanitizeDiagnosticText(obj.corruptionError),
  };
}

export function validateSaveAppSettingsInput(
  input: SaveAppSettingsInput,
): string | null {
  if (!VALID_MODES.has(input.defaultWorkspaceMode)) {
    return 'Select a valid default workspace view mode.';
  }
  if (!VALID_SECTIONS.has(input.defaultLaunchSection)) {
    return 'Select a valid default launch section.';
  }
  if (!isNonNegSafeInt(input.expectedUpdatedAtEpochMs)) {
    return 'Invalid settings version timestamp. Reload Settings and try again.';
  }
  if (typeof input.showDiagnosticsByDefault !== 'boolean') {
    return 'Diagnostics preference must be a boolean value.';
  }
  return validateAppSettingsMemoryRange(
    input.defaultMemoryMinMb,
    input.defaultMemoryMaxMb,
  );
}

export function areAppSettingsEqual(
  a: Pick<
    AppSettings,
    | 'defaultWorkspaceMode'
    | 'defaultLaunchSection'
    | 'defaultMemoryMinMb'
    | 'defaultMemoryMaxMb'
    | 'showDiagnosticsByDefault'
  >,
  b: Pick<
    AppSettings,
    | 'defaultWorkspaceMode'
    | 'defaultLaunchSection'
    | 'defaultMemoryMinMb'
    | 'defaultMemoryMaxMb'
    | 'showDiagnosticsByDefault'
  >,
): boolean {
  return (
    a.defaultWorkspaceMode === b.defaultWorkspaceMode &&
    a.defaultLaunchSection === b.defaultLaunchSection &&
    a.defaultMemoryMinMb === b.defaultMemoryMinMb &&
    a.defaultMemoryMaxMb === b.defaultMemoryMaxMb &&
    a.showDiagnosticsByDefault === b.showDiagnosticsByDefault
  );
}

export function toWorkspaceSectionId(
  section: DefaultLaunchSection,
): WorkspaceSectionId {
  return section;
}
