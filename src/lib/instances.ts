import { sanitizeDiagnosticText } from './errors';

export const INSTANCE_SCHEMA_VERSION = 1;
export const MIN_INSTANCE_NAME_LENGTH = 2;
export const MAX_INSTANCE_NAME_LENGTH = 48;
export const MIN_MEMORY_MB = 512;
export const MAX_MEMORY_MB = 65_536;
export const DEFAULT_MEMORY_MIN_MB = 1024;
export const DEFAULT_MEMORY_MAX_MB = 2048;

export type ServerSoftwareKind = 'papermc';

export type InstanceLifecycleState =
  | 'instance_created'
  | 'papermc_downloaded'
  | 'eula_required'
  | 'eula_accepted'
  | 'server_initialized'
  | 'ready_to_start'
  | 'starting'
  | 'running'
  | 'stopping'
  | 'stopped'
  | 'failed';

export const INSTANCE_LIFECYCLE_STATES: readonly InstanceLifecycleState[] = [
  'instance_created',
  'papermc_downloaded',
  'eula_required',
  'eula_accepted',
  'server_initialized',
  'ready_to_start',
  'starting',
  'running',
  'stopping',
  'stopped',
  'failed',
];

export const MINECRAFT_EULA_URL = 'https://aka.ms/MinecraftEULA';

export function isActiveServerLifecycleState(
  state: InstanceLifecycleState,
): boolean {
  return state === 'starting' || state === 'running' || state === 'stopping';
}

export interface ServerInstanceRecord {
  schemaVersion: number;
  instanceId: string;
  name: string;
  minecraftVersion: string;
  serverSoftware: ServerSoftwareKind;
  paperBuildId: number | null;
  selectedJavaId: string | null;
  selectedJavaPath: string | null;
  selectedJavaMajor: number | null;
  memoryMinMb: number;
  memoryMaxMb: number;
  startupPreset?: 'conservative' | 'balanced' | 'custom';
  jvmArgs?: string[];
  lifecycleState: InstanceLifecycleState;
  instanceDirectory: string;
  serverDirectory: string;
  logsDirectory: string;
  backupsDirectory: string;
  createdAtEpochMs: number;
  updatedAtEpochMs: number;
}

export interface CorruptedInstanceEntry {
  folderName: string;
  instanceDirectory: string;
  error: string;
  recoverableRollback?: boolean;
}

export interface ServerInstancesListReport {
  instancesRoot: string;
  instances: ServerInstanceRecord[];
  corruptedEntries: CorruptedInstanceEntry[];
}

export interface ServerInstanceMutationResult {
  instance: ServerInstanceRecord;
  report: ServerInstancesListReport;
}

export interface DeleteServerInstanceResult {
  deletedInstanceId: string;
  deletedName: string;
  removedDirectory: string;
  report: ServerInstancesListReport;
}

export interface MemoryPresetOption {
  id: string;
  label: string;
  description: string;
  minMb: number;
  maxMb: number;
}

export const MEMORY_PRESETS: readonly MemoryPresetOption[] = [
  {
    id: 'light',
    label: 'Light / Testing (1–2 GiB)',
    description: 'Suitable for solo testing or 1–3 friends with minimal plugins.',
    minMb: 1024,
    maxMb: 2048,
  },
  {
    id: 'standard',
    label: 'Standard Survival (2–4 GiB)',
    description: 'Balanced allocation for small survival SMP groups and Paper plugins.',
    minMb: 2048,
    maxMb: 4096,
  },
  {
    id: 'community',
    label: 'Larger World (4–8 GiB)',
    description: 'For 10+ concurrent players or heavier view-distance worlds.',
    minMb: 4096,
    maxMb: 8192,
  },
];

export interface ValidationResult {
  valid: boolean;
  normalized: string;
  error: string | null;
}

export interface MemoryValidationResult {
  valid: boolean;
  error: string | null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isOptionalNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isPositiveIntOrNull(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === 'number' && Number.isInteger(value) && value >= 1)
  );
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if ((code >= 0x00 && code <= 0x1f) || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function isValidInstanceId(raw: unknown): raw is string {
  if (typeof raw !== 'string') {
    return false;
  }
  const trimmed = raw.trim();
  if (trimmed.length < 4 || trimmed.length > 64) {
    return false;
  }
  if (trimmed.startsWith('.') || trimmed === '.' || trimmed === '..') {
    return false;
  }
  return /^[A-Za-z0-9_-]+$/.test(trimmed);
}

export function validateInstanceName(
  raw: string,
  existingInstances: readonly Pick<ServerInstanceRecord, 'instanceId' | 'name'>[] = [],
  ignoreInstanceId: string | null = null,
): ValidationResult {
  const normalized = raw.trim();
  if (normalized.length === 0) {
    return {
      valid: false,
      normalized,
      error: 'Instance name is required.',
    };
  }
  if (hasControlCharacters(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Instance name cannot contain control characters.',
    };
  }
  if (normalized.includes('/') || normalized.includes('\\')) {
    return {
      valid: false,
      normalized,
      error: 'Instance name cannot contain slash characters.',
    };
  }
  const charCount = [...normalized].length;
  if (charCount < MIN_INSTANCE_NAME_LENGTH) {
    return {
      valid: false,
      normalized,
      error: `Instance name must be at least ${MIN_INSTANCE_NAME_LENGTH} characters long.`,
    };
  }
  if (charCount > MAX_INSTANCE_NAME_LENGTH) {
    return {
      valid: false,
      normalized,
      error: `Instance name must be ${MAX_INSTANCE_NAME_LENGTH} characters or fewer.`,
    };
  }

  const lower = normalized.toLowerCase();
  const duplicate = existingInstances.some(
    (item) =>
      item.instanceId !== ignoreInstanceId && item.name.trim().toLowerCase() === lower,
  );
  if (duplicate) {
    return {
      valid: false,
      normalized,
      error: `An instance named "${normalized}" already exists.`,
    };
  }

  return {
    valid: true,
    normalized,
    error: null,
  };
}

export function validateMinecraftVersionInput(raw: string): ValidationResult {
  const normalized = raw.trim();
  if (normalized.length === 0 || normalized.length > 32) {
    return {
      valid: false,
      normalized,
      error: 'Minecraft version is required (1–32 characters).',
    };
  }
  if (
    normalized.includes('..') ||
    normalized.includes('/') ||
    normalized.includes('\\') ||
    !/^[0-9][A-Za-z0-9._-]*$/.test(normalized)
  ) {
    return {
      valid: false,
      normalized,
      error:
        'Enter a valid Minecraft version such as 1.21.11, 1.21.4, or 26.1.',
    };
  }
  return {
    valid: true,
    normalized,
    error: null,
  };
}

export function validateMemoryAllocation(
  minMb: number,
  maxMb: number,
): MemoryValidationResult {
  if (!Number.isInteger(minMb) || minMb < MIN_MEMORY_MB || minMb > MAX_MEMORY_MB) {
    return {
      valid: false,
      error: `Minimum memory must be an integer between ${MIN_MEMORY_MB} MiB and ${MAX_MEMORY_MB} MiB.`,
    };
  }
  if (!Number.isInteger(maxMb) || maxMb < MIN_MEMORY_MB || maxMb > MAX_MEMORY_MB) {
    return {
      valid: false,
      error: `Maximum memory must be an integer between ${MIN_MEMORY_MB} MiB and ${MAX_MEMORY_MB} MiB.`,
    };
  }
  if (minMb > maxMb) {
    return {
      valid: false,
      error: 'Minimum memory cannot exceed maximum memory.',
    };
  }
  return {
    valid: true,
    error: null,
  };
}

export interface MemoryDraftParseResult {
  valid: boolean;
  minMb: number | null;
  maxMb: number | null;
  error: string | null;
}

export function parseAndValidateMemoryDraftStrings(
  minRaw: string,
  maxRaw: string,
): MemoryDraftParseResult {
  const minTrimmed = minRaw.trim();
  const maxTrimmed = maxRaw.trim();

  if (minTrimmed.length === 0) {
    return {
      valid: false,
      minMb: null,
      maxMb: null,
      error: `Enter minimum memory in MiB (${MIN_MEMORY_MB}–${MAX_MEMORY_MB}).`,
    };
  }
  if (maxTrimmed.length === 0) {
    return {
      valid: false,
      minMb: null,
      maxMb: null,
      error: `Enter maximum memory in MiB (${MIN_MEMORY_MB}–${MAX_MEMORY_MB}).`,
    };
  }
  if (!/^\d+$/.test(minTrimmed)) {
    return {
      valid: false,
      minMb: null,
      maxMb: null,
      error: 'Minimum memory must be a whole number in MiB.',
    };
  }
  if (!/^\d+$/.test(maxTrimmed)) {
    return {
      valid: false,
      minMb: null,
      maxMb: null,
      error: 'Maximum memory must be a whole number in MiB.',
    };
  }

  const minMb = Number.parseInt(minTrimmed, 10);
  const maxMb = Number.parseInt(maxTrimmed, 10);
  const bounds = validateMemoryAllocation(minMb, maxMb);
  if (!bounds.valid) {
    return {
      valid: false,
      minMb,
      maxMb,
      error: bounds.error,
    };
  }

  return {
    valid: true,
    minMb,
    maxMb,
    error: null,
  };
}

export interface WizardJavaSelectionInput {
  currentSelectedJavaId: string | null;
  autoSelectedJavaId: string | null;
  javaManuallySelected: boolean;
  recommendedJavaId: string | null;
  firstValidJavaId: string | null;
}

export interface WizardJavaSelectionResolution {
  selectedJavaId: string | null;
  autoSelectedJavaId: string | null;
}

export function resolveWizardJavaSelection(
  input: WizardJavaSelectionInput,
): WizardJavaSelectionResolution {
  if (input.javaManuallySelected) {
    return {
      selectedJavaId: input.currentSelectedJavaId,
      autoSelectedJavaId: input.autoSelectedJavaId,
    };
  }

  const canReplaceAuto =
    input.currentSelectedJavaId === null ||
    input.currentSelectedJavaId === input.autoSelectedJavaId;

  if (!canReplaceAuto) {
    return {
      selectedJavaId: input.currentSelectedJavaId,
      autoSelectedJavaId: input.autoSelectedJavaId,
    };
  }

  if (input.recommendedJavaId) {
    return {
      selectedJavaId: input.recommendedJavaId,
      autoSelectedJavaId: input.recommendedJavaId,
    };
  }

  if (input.currentSelectedJavaId === null && input.firstValidJavaId) {
    return {
      selectedJavaId: input.firstValidJavaId,
      autoSelectedJavaId: input.firstValidJavaId,
    };
  }

  return {
    selectedJavaId: input.currentSelectedJavaId,
    autoSelectedJavaId: input.autoSelectedJavaId,
  };
}

export function validateServerInstanceRecord(
  raw: unknown,
): ServerInstanceRecord | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    obj.schemaVersion !== INSTANCE_SCHEMA_VERSION ||
    !isValidInstanceId(obj.instanceId) ||
    !isNonEmptyString(obj.name) ||
    !isNonEmptyString(obj.minecraftVersion) ||
    obj.serverSoftware !== 'papermc' ||
    !isPositiveIntOrNull(obj.paperBuildId) ||
    !isOptionalNullableString(obj.selectedJavaId) ||
    !isOptionalNullableString(obj.selectedJavaPath) ||
    !isPositiveIntOrNull(obj.selectedJavaMajor) ||
    typeof obj.memoryMinMb !== 'number' ||
    typeof obj.memoryMaxMb !== 'number' ||
    !INSTANCE_LIFECYCLE_STATES.includes(
      obj.lifecycleState as InstanceLifecycleState,
    ) ||
    !isNonEmptyString(obj.instanceDirectory) ||
    !isNonEmptyString(obj.serverDirectory) ||
    !isNonEmptyString(obj.logsDirectory) ||
    !isNonEmptyString(obj.backupsDirectory) ||
    !isNonNegativeInt(obj.createdAtEpochMs) ||
    !isNonNegativeInt(obj.updatedAtEpochMs)
  ) {
    return null;
  }

  const normalizedJavaId =
    typeof obj.selectedJavaId === 'string' && obj.selectedJavaId.trim().length > 0
      ? obj.selectedJavaId.trim()
      : null;
  const normalizedJavaPath =
    typeof obj.selectedJavaPath === 'string' &&
    obj.selectedJavaPath.trim().length > 0
      ? obj.selectedJavaPath.trim()
      : null;
  const normalizedJavaMajor = obj.selectedJavaMajor;

  const allJavaPresent =
    normalizedJavaId !== null &&
    normalizedJavaPath !== null &&
    normalizedJavaMajor !== null;
  const allJavaAbsent =
    normalizedJavaId === null &&
    normalizedJavaPath === null &&
    normalizedJavaMajor === null;

  if (!allJavaPresent && !allJavaAbsent) {
    return null;
  }

  if (normalizedJavaPath !== null) {
    if (
      hasControlCharacters(normalizedJavaPath) ||
      normalizedJavaPath.split(/[/\\]/).includes('..') ||
      normalizedJavaPath.toLowerCase().includes('\\microsoft\\windowsapps\\') ||
      normalizedJavaPath.toLowerCase().includes('/microsoft/windowsapps/')
    ) {
      return null;
    }
  }

  const nameCheck = validateInstanceName(obj.name);
  const versionCheck = validateMinecraftVersionInput(obj.minecraftVersion);
  const memCheck = validateMemoryAllocation(obj.memoryMinMb, obj.memoryMaxMb);
  if (!nameCheck.valid || !versionCheck.valid || !memCheck.valid) {
    return null;
  }

  const startupPreset =
    obj.startupPreset === undefined
      ? 'conservative'
      : obj.startupPreset === 'conservative' ||
          obj.startupPreset === 'balanced' ||
          obj.startupPreset === 'custom'
        ? obj.startupPreset
        : null;
  if (startupPreset === null) {
    return null;
  }
  let jvmArgs: string[] = [];
  if (obj.jvmArgs !== undefined) {
    if (
      !Array.isArray(obj.jvmArgs) ||
      !obj.jvmArgs.every((a) => typeof a === 'string')
    ) {
      return null;
    }
    jvmArgs = [...obj.jvmArgs];
  }
  if (startupPreset !== 'custom' && jvmArgs.length > 0) {
    return null;
  }

  return {
    schemaVersion: INSTANCE_SCHEMA_VERSION,
    instanceId: obj.instanceId.trim(),
    name: nameCheck.normalized,
    minecraftVersion: versionCheck.normalized,
    serverSoftware: 'papermc',
    paperBuildId: obj.paperBuildId,
    selectedJavaId: normalizedJavaId,
    selectedJavaPath: normalizedJavaPath,
    selectedJavaMajor: normalizedJavaMajor,
    memoryMinMb: obj.memoryMinMb,
    memoryMaxMb: obj.memoryMaxMb,
    startupPreset,
    jvmArgs,
    lifecycleState: obj.lifecycleState as InstanceLifecycleState,
    instanceDirectory: obj.instanceDirectory,
    serverDirectory: obj.serverDirectory,
    logsDirectory: obj.logsDirectory,
    backupsDirectory: obj.backupsDirectory,
    createdAtEpochMs: obj.createdAtEpochMs,
    updatedAtEpochMs: obj.updatedAtEpochMs,
  };
}

export function validateServerInstancesListReport(
  raw: unknown,
): ServerInstancesListReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(obj.instancesRoot) ||
    !Array.isArray(obj.instances) ||
    !Array.isArray(obj.corruptedEntries)
  ) {
    return null;
  }

  const instances: ServerInstanceRecord[] = [];
  for (const item of obj.instances) {
    const validated = validateServerInstanceRecord(item);
    if (!validated) {
      return null;
    }
    instances.push(validated);
  }

  const corruptedEntries: CorruptedInstanceEntry[] = [];
  for (const item of obj.corruptedEntries) {
    if (typeof item !== 'object' || item === null) {
      return null;
    }
    const c = item as Record<string, unknown>;
    if (
      !isNonEmptyString(c.folderName) ||
      !isNonEmptyString(c.instanceDirectory) ||
      !isNonEmptyString(c.error) ||
      (c.recoverableRollback !== undefined &&
        typeof c.recoverableRollback !== 'boolean')
    ) {
      return null;
    }
    corruptedEntries.push({
      folderName: c.folderName,
      instanceDirectory: c.instanceDirectory,
      error: c.error,
      recoverableRollback: Boolean(c.recoverableRollback),
    });
  }

  return {
    instancesRoot: obj.instancesRoot,
    instances,
    corruptedEntries,
  };
}

export function validateServerInstanceMutationResult(
  raw: unknown,
): ServerInstanceMutationResult | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const instance = validateServerInstanceRecord(obj.instance);
  const report = validateServerInstancesListReport(obj.report);
  if (!instance || !report) {
    return null;
  }
  return { instance, report };
}

export function validateDeleteServerInstanceResult(
  raw: unknown,
): DeleteServerInstanceResult | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const report = validateServerInstancesListReport(obj.report);
  if (
    !isValidInstanceId(obj.deletedInstanceId) ||
    !isNonEmptyString(obj.deletedName) ||
    !isNonEmptyString(obj.removedDirectory) ||
    !report
  ) {
    return null;
  }
  return {
    deletedInstanceId: obj.deletedInstanceId.trim(),
    deletedName: obj.deletedName,
    removedDirectory: obj.removedDirectory,
    report,
  };
}

export function formatLifecycleStateLabel(state: InstanceLifecycleState): string {
  switch (state) {
    case 'instance_created':
      return 'Instance Created';
    case 'papermc_downloaded':
      return 'PaperMC Downloaded';
    case 'eula_required':
      return 'EULA Required';
    case 'eula_accepted':
      return 'EULA Accepted';
    case 'server_initialized':
      return 'Server Initialized';
    case 'ready_to_start':
      return 'Ready to Start';
    case 'starting':
      return 'Starting';
    case 'running':
      return 'Running';
    case 'stopping':
      return 'Stopping';
    case 'stopped':
      return 'Stopped';
    case 'failed':
      return 'Failed';
  }
}

export function formatLifecycleStateGuidance(
  state: InstanceLifecycleState,
): string {
  switch (state) {
    case 'instance_created':
      return 'Instance folders and metadata exist. Download and verify a PaperMC server JAR to continue.';
    case 'papermc_downloaded':
      return 'PaperMC JAR is downloaded and verified. Review and accept the Minecraft EULA to proceed.';
    case 'eula_required':
      return 'Minecraft EULA acceptance is required before the server can be initialized or started.';
    case 'eula_accepted':
      return 'Minecraft EULA accepted. Run Initialize Server to verify Java compatibility and baseline configuration.';
    case 'server_initialized':
      return 'Server configuration initialized. Completing final readiness checks.';
    case 'ready_to_start':
      return 'PaperMC JAR, Minecraft EULA, baseline config, and Java pre-flight checks are verified. Ready to start.';
    case 'starting':
      return 'PaperMC JVM process is starting up and streaming console output.';
    case 'running':
      return 'PaperMC server is running locally. Use Stop Server for a clean shutdown.';
    case 'stopping':
      return 'Graceful stop command sent to the server. Wait for shutdown or use Force Stop if it stops responding.';
    case 'stopped':
      return 'Server is not running. Start the server again or inspect recent console output.';
    case 'failed':
      return 'Last server startup or process run exited with an error. Inspect the console log and Java readiness before retrying.';
  }
}

export type ServerDownloadPhase =
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'completed'
  | 'failed'
  | 'cancelled';

const SERVER_DOWNLOAD_PHASES: readonly ServerDownloadPhase[] = [
  'idle',
  'downloading',
  'verifying',
  'installing',
  'completed',
  'failed',
  'cancelled',
];

export type ServerReadinessState =
  | 'not_running'
  | 'starting'
  | 'ready'
  | 'unknown_timed_out'
  | 'failed';

export const SERVER_READINESS_STATES: readonly ServerReadinessState[] = [
  'not_running',
  'starting',
  'ready',
  'unknown_timed_out',
  'failed',
];

export function formatReadinessStateLabel(state: ServerReadinessState): string {
  switch (state) {
    case 'not_running':
      return 'Not Running';
    case 'starting':
      return 'Starting Up';
    case 'ready':
      return 'Ready';
    case 'unknown_timed_out':
      return 'Unknown (Timed Out)';
    case 'failed':
      return 'Failed';
  }
}

export function formatReadinessStateGuidance(
  state: ServerReadinessState,
  timeoutSecs?: number,
): string {
  switch (state) {
    case 'not_running':
      return 'No server process is currently active.';
    case 'starting':
      return 'Waiting for PaperMC to finish loading and log its startup completion line.';
    case 'ready':
      return 'PaperMC logged its startup completion line and is ready for players.';
    case 'unknown_timed_out':
      return `Startup readiness could not be confirmed${
        timeoutSecs ? ` within ${timeoutSecs}s` : ''
      }. The Java server process is still alive and was not stopped automatically. Check console output or stop it manually if needed.`;
    case 'failed':
      return 'The server failed to launch or exited before confirming readiness.';
  }
}

export type EulaStatusKind = 'missing' | 'accepted' | 'declined' | 'malformed';

const EULA_STATUS_KINDS: readonly EulaStatusKind[] = [
  'missing',
  'accepted',
  'declined',
  'malformed',
];

export type ConsoleStreamKind = 'stdout' | 'stderr' | 'system';

const CONSOLE_STREAM_KINDS: readonly ConsoleStreamKind[] = [
  'stdout',
  'stderr',
  'system',
];

export interface ConsoleLogLine {
  seq: number;
  timestampEpochMs: number;
  stream: ConsoleStreamKind;
  line: string;
}

export interface JavaPreflightReport {
  valid: boolean;
  compatible: boolean;
  requiredMinimumJava: number | null;
  documentedRecommendedJava: number | null;
  selectedJavaMajor: number | null;
  selectedJavaPath: string | null;
  detectedActualMajor: number | null;
  summary: string;
  guidance: string | null;
}

export interface PaperDownloadProgress {
  operationId: string;
  instanceId: string;
  minecraftVersion: string;
  buildId: number;
  fileName: string;
  phase: ServerDownloadPhase;
  bytesDownloaded: number;
  totalBytes: number | null;
  message: string;
  verificationSummary: string | null;
  errorDetail: string | null;
  updatedAtEpochMs: number;
}

export interface InstanceLifecycleSnapshot {
  instanceId: string;
  lifecycleState: InstanceLifecycleState;
  installedJarName: string | null;
  installedPaperVersion: string | null;
  installedPaperBuildId: number | null;
  installedJarSha256: string | null;
  installedJarVerified: boolean;
  jarVerificationNote: string | null;
  eulaStatus: EulaStatusKind;
  eulaUrl: string;
  eulaAcceptedAtEpochMs: number | null;
  serverInitialized: boolean;
  serverPropertiesExists: boolean;
  javaPreflight: JavaPreflightReport;
  processRunning: boolean;
  processPid: number | null;
  stopTimedOut: boolean;
  readinessState?: ServerReadinessState;
  readinessTimedOut?: boolean;
  readinessTimeoutSecs?: number;
  startupElapsedMs?: number | null;
  unexpectedExit?: boolean;
  restartRequired?: boolean;
  restartRequiredReason?: string | null;
  effectiveLaunchArgs?: string[];
  canDownload: boolean;
  canAcceptEula: boolean;
  canInitialize: boolean;
  canStart: boolean;
  canStop: boolean;
  canForceStop: boolean;
  lastExitCode: number | null;
  lastError: string | null;
  blockingReason: string | null;
}

export interface ConsoleOutputReport {
  instanceId: string;
  lifecycleState: InstanceLifecycleState;
  processRunning: boolean;
  processPid: number | null;
  stopTimedOut: boolean;
  readinessState?: ServerReadinessState;
  readinessTimedOut?: boolean;
  unexpectedExit?: boolean;
  lastExitCode: number | null;
  lastError: string | null;
  runId?: number | null;
  latestSeq?: number;
  oldestSeq?: number | null;
  truncatedCount?: number;
  bufferCapacity?: number;
  isIncremental?: boolean;
  gapDetected?: boolean;
  stdinAvailable?: boolean;
  hasInMemoryBuffer?: boolean;
  lines: ConsoleLogLine[];
}

export function isActivePaperDownloadPhase(phase: ServerDownloadPhase): boolean {
  return (
    phase === 'downloading' ||
    phase === 'verifying' ||
    phase === 'installing'
  );
}

export function validatePaperDownloadProgress(
  raw: unknown,
): PaperDownloadProgress | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(obj.operationId) ||
    !isValidInstanceId(obj.instanceId) ||
    !isNonEmptyString(obj.minecraftVersion) ||
    typeof obj.buildId !== 'number' ||
    !Number.isInteger(obj.buildId) ||
    obj.buildId < 1 ||
    !isNonEmptyString(obj.fileName) ||
    !SERVER_DOWNLOAD_PHASES.includes(obj.phase as ServerDownloadPhase) ||
    !isNonNegativeInt(obj.bytesDownloaded) ||
    (obj.totalBytes !== null && !isNonNegativeInt(obj.totalBytes)) ||
    !isNonEmptyString(obj.message) ||
    !isOptionalNullableString(obj.verificationSummary) ||
    !isOptionalNullableString(obj.errorDetail) ||
    !isNonNegativeInt(obj.updatedAtEpochMs)
  ) {
    return null;
  }
  return {
    operationId: obj.operationId,
    instanceId: obj.instanceId.trim(),
    minecraftVersion: obj.minecraftVersion,
    buildId: obj.buildId,
    fileName: obj.fileName,
    phase: obj.phase as ServerDownloadPhase,
    bytesDownloaded: obj.bytesDownloaded,
    totalBytes: obj.totalBytes,
    message: obj.message,
    verificationSummary: obj.verificationSummary,
    errorDetail:
      obj.errorDetail === null
        ? null
        : sanitizeDiagnosticText(obj.errorDetail),
    updatedAtEpochMs: obj.updatedAtEpochMs,
  };
}

function validateJavaPreflightReport(raw: unknown): JavaPreflightReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.valid !== 'boolean' ||
    typeof obj.compatible !== 'boolean' ||
    !isPositiveIntOrNull(obj.requiredMinimumJava) ||
    !isPositiveIntOrNull(obj.documentedRecommendedJava) ||
    !isPositiveIntOrNull(obj.selectedJavaMajor) ||
    !isOptionalNullableString(obj.selectedJavaPath) ||
    !isPositiveIntOrNull(obj.detectedActualMajor) ||
    !isNonEmptyString(obj.summary) ||
    !isOptionalNullableString(obj.guidance)
  ) {
    return null;
  }
  return {
    valid: obj.valid,
    compatible: obj.compatible,
    requiredMinimumJava: obj.requiredMinimumJava,
    documentedRecommendedJava: obj.documentedRecommendedJava,
    selectedJavaMajor: obj.selectedJavaMajor,
    selectedJavaPath: obj.selectedJavaPath,
    detectedActualMajor: obj.detectedActualMajor,
    summary: obj.summary,
    guidance: obj.guidance,
  };
}

export function validateInstanceLifecycleSnapshot(
  raw: unknown,
): InstanceLifecycleSnapshot | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const javaPreflight = validateJavaPreflightReport(obj.javaPreflight);
  if (
    !javaPreflight ||
    !isValidInstanceId(obj.instanceId) ||
    !INSTANCE_LIFECYCLE_STATES.includes(
      obj.lifecycleState as InstanceLifecycleState,
    ) ||
    !isOptionalNullableString(obj.installedJarName) ||
    !isOptionalNullableString(obj.installedPaperVersion) ||
    !isPositiveIntOrNull(obj.installedPaperBuildId) ||
    !isOptionalNullableString(obj.installedJarSha256) ||
    typeof obj.installedJarVerified !== 'boolean' ||
    !isOptionalNullableString(obj.jarVerificationNote) ||
    !EULA_STATUS_KINDS.includes(obj.eulaStatus as EulaStatusKind) ||
    !isNonEmptyString(obj.eulaUrl) ||
    (obj.eulaAcceptedAtEpochMs !== null &&
      !isNonNegativeInt(obj.eulaAcceptedAtEpochMs)) ||
    typeof obj.serverInitialized !== 'boolean' ||
    typeof obj.serverPropertiesExists !== 'boolean' ||
    typeof obj.processRunning !== 'boolean' ||
    !isPositiveIntOrNull(obj.processPid) ||
    typeof obj.stopTimedOut !== 'boolean' ||
    typeof obj.canDownload !== 'boolean' ||
    typeof obj.canAcceptEula !== 'boolean' ||
    typeof obj.canInitialize !== 'boolean' ||
    typeof obj.canStart !== 'boolean' ||
    typeof obj.canStop !== 'boolean' ||
    typeof obj.canForceStop !== 'boolean' ||
    (obj.lastExitCode !== null &&
      (typeof obj.lastExitCode !== 'number' ||
        !Number.isInteger(obj.lastExitCode))) ||
    !isOptionalNullableString(obj.lastError) ||
    !isOptionalNullableString(obj.blockingReason)
  ) {
    return null;
  }

  if (
    obj.readinessState !== undefined &&
    !SERVER_READINESS_STATES.includes(
      obj.readinessState as ServerReadinessState,
    )
  ) {
    return null;
  }
  if (
    (obj.readinessTimedOut !== undefined &&
      typeof obj.readinessTimedOut !== 'boolean') ||
    (obj.readinessTimeoutSecs !== undefined &&
      !isNonNegativeInt(obj.readinessTimeoutSecs)) ||
    (obj.startupElapsedMs !== undefined &&
      obj.startupElapsedMs !== null &&
      !isNonNegativeInt(obj.startupElapsedMs)) ||
    (obj.unexpectedExit !== undefined &&
      typeof obj.unexpectedExit !== 'boolean') ||
    (obj.restartRequired !== undefined &&
      typeof obj.restartRequired !== 'boolean') ||
    (obj.restartRequiredReason !== undefined &&
      !isOptionalNullableString(obj.restartRequiredReason)) ||
    (obj.effectiveLaunchArgs !== undefined &&
      (!Array.isArray(obj.effectiveLaunchArgs) ||
        !obj.effectiveLaunchArgs.every((arg) => typeof arg === 'string')))
  ) {
    return null;
  }

  const defaultReadiness: ServerReadinessState =
    obj.lifecycleState === 'running'
      ? 'ready'
      : obj.lifecycleState === 'starting'
        ? 'starting'
        : obj.lifecycleState === 'failed'
          ? 'failed'
          : 'not_running';

  return {
    instanceId: obj.instanceId.trim(),
    lifecycleState: obj.lifecycleState as InstanceLifecycleState,
    installedJarName: obj.installedJarName,
    installedPaperVersion: obj.installedPaperVersion,
    installedPaperBuildId: obj.installedPaperBuildId,
    installedJarSha256: obj.installedJarSha256,
    installedJarVerified: obj.installedJarVerified,
    jarVerificationNote: obj.jarVerificationNote,
    eulaStatus: obj.eulaStatus as EulaStatusKind,
    eulaUrl: obj.eulaUrl,
    eulaAcceptedAtEpochMs: obj.eulaAcceptedAtEpochMs,
    serverInitialized: obj.serverInitialized,
    serverPropertiesExists: obj.serverPropertiesExists,
    javaPreflight,
    processRunning: obj.processRunning,
    processPid: obj.processPid,
    stopTimedOut: obj.stopTimedOut,
    readinessState: (obj.readinessState as ServerReadinessState | undefined) ?? defaultReadiness,
    readinessTimedOut: (obj.readinessTimedOut as boolean | undefined) ?? false,
    readinessTimeoutSecs: (obj.readinessTimeoutSecs as number | undefined) ?? 120,
    startupElapsedMs: (obj.startupElapsedMs as number | null | undefined) ?? null,
    unexpectedExit: (obj.unexpectedExit as boolean | undefined) ?? false,
    restartRequired: (obj.restartRequired as boolean | undefined) ?? false,
    restartRequiredReason:
      (obj.restartRequiredReason as string | null | undefined) ?? null,
    effectiveLaunchArgs:
      (obj.effectiveLaunchArgs as string[] | undefined) ?? [],
    canDownload: obj.canDownload,
    canAcceptEula: obj.canAcceptEula,
    canInitialize: obj.canInitialize,
    canStart: obj.canStart,
    canStop: obj.canStop,
    canForceStop: obj.canForceStop,
    lastExitCode: obj.lastExitCode,
    lastError: obj.lastError,
    blockingReason: obj.blockingReason,
  };
}

export function validateConsoleOutputReport(
  raw: unknown,
): ConsoleOutputReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isValidInstanceId(obj.instanceId) ||
    !INSTANCE_LIFECYCLE_STATES.includes(
      obj.lifecycleState as InstanceLifecycleState,
    ) ||
    typeof obj.processRunning !== 'boolean' ||
    !isPositiveIntOrNull(obj.processPid) ||
    typeof obj.stopTimedOut !== 'boolean' ||
    (obj.lastExitCode !== null &&
      (typeof obj.lastExitCode !== 'number' ||
        !Number.isInteger(obj.lastExitCode))) ||
    !isOptionalNullableString(obj.lastError) ||
    !Array.isArray(obj.lines)
  ) {
    return null;
  }

  const lines: ConsoleLogLine[] = [];
  for (const item of obj.lines) {
    if (typeof item !== 'object' || item === null) {
      return null;
    }
    const l = item as Record<string, unknown>;
    if (
      !isNonNegativeInt(l.seq) ||
      !isNonNegativeInt(l.timestampEpochMs) ||
      !CONSOLE_STREAM_KINDS.includes(l.stream as ConsoleStreamKind) ||
      typeof l.line !== 'string'
    ) {
      return null;
    }
    lines.push({
      seq: l.seq,
      timestampEpochMs: l.timestampEpochMs,
      stream: l.stream as ConsoleStreamKind,
      line: l.line,
    });
  }

  if (
    (obj.readinessState !== undefined &&
      !SERVER_READINESS_STATES.includes(
        obj.readinessState as ServerReadinessState,
      )) ||
    (obj.readinessTimedOut !== undefined &&
      typeof obj.readinessTimedOut !== 'boolean') ||
    (obj.unexpectedExit !== undefined &&
      typeof obj.unexpectedExit !== 'boolean') ||
    (obj.runId !== undefined && !isPositiveIntOrNull(obj.runId)) ||
    (obj.latestSeq !== undefined && !isNonNegativeInt(obj.latestSeq)) ||
    (obj.oldestSeq !== undefined &&
      obj.oldestSeq !== null &&
      !isNonNegativeInt(obj.oldestSeq)) ||
    (obj.truncatedCount !== undefined &&
      !isNonNegativeInt(obj.truncatedCount)) ||
    (obj.bufferCapacity !== undefined &&
      !isNonNegativeInt(obj.bufferCapacity)) ||
    (obj.isIncremental !== undefined &&
      typeof obj.isIncremental !== 'boolean') ||
    (obj.gapDetected !== undefined && typeof obj.gapDetected !== 'boolean') ||
    (obj.stdinAvailable !== undefined &&
      typeof obj.stdinAvailable !== 'boolean') ||
    (obj.hasInMemoryBuffer !== undefined &&
      typeof obj.hasInMemoryBuffer !== 'boolean')
  ) {
    return null;
  }

  const defaultConsoleReadiness: ServerReadinessState =
    obj.lifecycleState === 'running'
      ? 'ready'
      : obj.lifecycleState === 'starting'
        ? 'starting'
        : obj.lifecycleState === 'failed'
          ? 'failed'
          : 'not_running';

  return {
    instanceId: obj.instanceId.trim(),
    lifecycleState: obj.lifecycleState as InstanceLifecycleState,
    processRunning: obj.processRunning,
    processPid: obj.processPid,
    stopTimedOut: obj.stopTimedOut,
    readinessState:
      (obj.readinessState as ServerReadinessState | undefined) ??
      defaultConsoleReadiness,
    readinessTimedOut: (obj.readinessTimedOut as boolean | undefined) ?? false,
    unexpectedExit: (obj.unexpectedExit as boolean | undefined) ?? false,
    lastExitCode: obj.lastExitCode,
    lastError: obj.lastError,
    runId: (obj.runId as number | null | undefined) ?? null,
    latestSeq:
      (obj.latestSeq as number | undefined) ??
      (lines.length > 0 ? lines[lines.length - 1].seq : 0),
    oldestSeq:
      (obj.oldestSeq as number | null | undefined) ??
      (lines.length > 0 ? lines[0].seq : null),
    truncatedCount: (obj.truncatedCount as number | undefined) ?? 0,
    bufferCapacity: (obj.bufferCapacity as number | undefined) ?? 1000,
    isIncremental: (obj.isIncremental as boolean | undefined) ?? false,
    gapDetected: (obj.gapDetected as boolean | undefined) ?? false,
    stdinAvailable: (obj.stdinAvailable as boolean | undefined) ?? false,
    hasInMemoryBuffer:
      (obj.hasInMemoryBuffer as boolean | undefined) ?? lines.length > 0,
    lines,
  };
}

export function formatMemoryAllocation(minMb: number, maxMb: number): string {
  const minGib = (minMb / 1024).toFixed(1);
  const maxGib = (maxMb / 1024).toFixed(1);
  return `${minMb}–${maxMb} MiB (${minGib}–${maxGib} GiB)`;
}

export function buildProposedInstancePathPreview(
  instancesRoot: string | null,
  mode: 'tauri-desktop' | 'browser-preview',
): string {
  if (mode === 'browser-preview' || !instancesRoot) {
    return 'Created in Windows AppData\\SHADOW MC HOST\\instances\\<instance-id>\\ inside the desktop app';
  }
  const sep = instancesRoot.includes('\\') ? '\\' : '/';
  const cleaned = instancesRoot.replace(/[/\\]+$/, '');
  return `${cleaned}${sep}inst_<generated-id>`;
}
