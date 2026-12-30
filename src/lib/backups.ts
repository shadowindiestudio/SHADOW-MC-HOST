import { sanitizeDiagnosticText } from './errors';
import { INSTANCE_LIFECYCLE_STATES, InstanceLifecycleState } from './instances';

export const BACKUP_MANIFEST_SCHEMA_VERSION = 1;
export const BACKUP_PREFS_SCHEMA_VERSION = 1;
export const RESTORE_TX_SCHEMA_VERSION = 1;
export const MAX_RETENTION_KEEP = 100;

export type BackupKind = 'manual' | 'scheduled' | 'pre_restore';
export type BackupConsistencyMode = 'stopped_server_snapshot' | 'controlled_stop_snapshot';
export type BackupVerificationStatus =
  | 'verified'
  | 'verification_failed'
  | 'incomplete'
  | 'unavailable'
  | 'unknown';
export type BackupCompletionStatus = 'completed' | 'incomplete';
export type ScheduleFrequency = 'daily' | 'every6_hours' | 'every12_hours' | 'weekly';
export type RestoreTransactionPhase =
  | 'preparing'
  | 'staging'
  | 'staged_verified'
  | 'preserving_original'
  | 'original_preserved'
  | 'committing'
  | 'verifying_commit'
  | 'completed'
  | 'rolling_back'
  | 'rolled_back'
  | 'needs_manual_recovery';
export type ActiveBackupOpKind = 'creating' | 'verifying' | 'restoring' | 'deleting';

export interface BackupFileEntry {
  relativePath: string;
  sizeBytes: number;
  sha256: string;
}

export interface BackupManifest {
  schemaVersion: number;
  backupId: string;
  instanceId: string;
  instanceName: string;
  label: string;
  backupType: BackupKind;
  consistencyMode: BackupConsistencyMode;
  createdAtEpochMs: number;
  completionStatus: BackupCompletionStatus;
  totalFileCount: number;
  totalSizeBytes: number;
  files: BackupFileEntry[];
}

export interface BackupVerificationResult {
  backupId: string;
  instanceId: string;
  status: BackupVerificationStatus;
  verifiedAtEpochMs: number;
  checkedFileCount: number;
  totalSizeBytes: number;
  mismatchedFiles: string[];
  missingFiles: string[];
  unexpectedFiles: string[];
  invalidPaths: string[];
  summary: string;
}

export interface BackupSummary {
  backupId: string;
  instanceId: string;
  instanceName: string;
  label: string;
  backupType: BackupKind;
  consistencyMode: BackupConsistencyMode;
  createdAtEpochMs: number;
  completionStatus: BackupCompletionStatus;
  verificationStatus: BackupVerificationStatus;
  lastVerifiedEpochMs: number | null;
  totalFileCount: number;
  totalSizeBytes: number;
  storagePath: string;
  statusMessage: string;
}

export interface BackupDetails {
  summary: BackupSummary;
  manifest: BackupManifest | null;
  manifestDigest: string | null;
  previewEntries: BackupFileEntry[];
  previewTruncated: boolean;
  verification: BackupVerificationResult;
}

export interface BackupPreferences {
  schemaVersion: number;
  instanceId: string;
  retentionKeepCount: number;
  pruneUnverifiedBackups: boolean;
  scheduleEnabled: boolean;
  scheduleFrequency: ScheduleFrequency;
  schedulePreferredHour: number;
  schedulePreferredMinute: number;
  lastAttemptedEpochMs: number | null;
  lastSuccessfulEpochMs: number | null;
  nextScheduledEpochMs: number | null;
  lastFailureReason: string | null;
}

export interface RestoreTransactionJournal {
  schemaVersion: number;
  txId: string;
  instanceId: string;
  backupId: string;
  phase: RestoreTransactionPhase;
  startedAtEpochMs: number;
  updatedAtEpochMs: number;
  stagingDir: string;
  preservedOriginalDir: string | null;
  failedCommitDir: string | null;
  lastError: string | null;
}

export interface RecoveryStatusReport {
  instanceId: string;
  hasActiveTransaction: boolean;
  needsManualRecovery: boolean;
  activeTransaction: RestoreTransactionJournal | null;
  recoveryActionTaken: string | null;
  remainingRecoveryPaths: string[];
  summary: string;
}

export interface RetentionResult {
  deletedBackupIds: string[];
  skippedProtectedCount: number;
  errors: string[];
}

export interface BackupOverviewSnapshot {
  instanceId: string;
  instanceName: string;
  serverRunning: boolean;
  lifecycleState: InstanceLifecycleState;
  backupsDirectory: string;
  backups: BackupSummary[];
  incompleteStagingIds: string[];
  preferences: BackupPreferences;
  recovery: RecoveryStatusReport;
  activeOperation: ActiveBackupOpKind | null;
  diskSpaceCheckSupported: boolean;
  scheduleLimitationNote: string;
  s08005Note: string;
}

export interface CreateBackupResult {
  backup: BackupSummary;
  verification: BackupVerificationResult;
  stoppedServerForBackup: boolean;
  restartedServerAfterBackup: boolean;
  restartError: string | null;
  retention: RetentionResult;
}

export interface RestoreBackupResult {
  txId: string;
  instanceId: string;
  backupId: string;
  phase: RestoreTransactionPhase;
  restoredFileCount: number;
  restoredSizeBytes: number;
  verified: boolean;
  rolledBack: boolean;
  remainingRecoveryPaths: string[];
  summary: string;
}

export interface DeleteBackupResult {
  deletedBackupId: string;
  instanceId: string;
  summary: string;
}

export interface ScheduledBackupOutcome {
  executed: boolean;
  skipped: boolean;
  skipOrFailureReason: string | null;
  backup: BackupSummary | null;
  preferences: BackupPreferences;
}

const VALID_KINDS = new Set<BackupKind>(['manual', 'scheduled', 'pre_restore']);
const VALID_CONSISTENCY = new Set<BackupConsistencyMode>([
  'stopped_server_snapshot',
  'controlled_stop_snapshot',
]);
const VALID_VERIFY_STATUS = new Set<BackupVerificationStatus>([
  'verified',
  'verification_failed',
  'incomplete',
  'unavailable',
  'unknown',
]);
const VALID_COMPLETION = new Set<BackupCompletionStatus>(['completed', 'incomplete']);
const VALID_FREQUENCY = new Set<ScheduleFrequency>([
  'daily',
  'every6_hours',
  'every12_hours',
  'weekly',
]);
const VALID_TX_PHASE = new Set<RestoreTransactionPhase>([
  'preparing',
  'staging',
  'staged_verified',
  'preserving_original',
  'original_preserved',
  'committing',
  'verifying_commit',
  'completed',
  'rolling_back',
  'rolled_back',
  'needs_manual_recovery',
]);
const VALID_OP_KIND = new Set<ActiveBackupOpKind>([
  'creating',
  'verifying',
  'restoring',
  'deleting',
]);
const VALID_LIFECYCLE = new Set<InstanceLifecycleState>(INSTANCE_LIFECYCLE_STATES);

function isNonNegSafeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
}

function isNullableNonNegSafeInt(v: unknown): v is number | null {
  return v === null || isNonNegSafeInt(v);
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function isNullableString(v: unknown): v is string | null {
  return v === null || typeof v === 'string';
}

export function isValidBackupId(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    trimmed.length > 4 &&
    trimmed.length <= 64 &&
    trimmed.startsWith('bkp_') &&
    /^[a-zA-Z0-9_-]+$/.test(trimmed)
  );
}

export function isValidRelativeBackupPathClient(raw: string): boolean {
  if (!raw || raw.length > 240) return false;
  if (raw.startsWith('/') || raw.startsWith('\\') || raw.includes('\\') || raw.includes('\0')) {
    return false;
  }
  if (/^[a-zA-Z]:/.test(raw) || raw.includes(':')) return false;
  const parts = raw.split('/');
  for (const seg of parts) {
    if (!seg || seg === '.' || seg === '..' || seg.endsWith('.') || seg.endsWith(' ')) {
      return false;
    }
    if (/[<>:"|?*]/.test(seg)) return false;
  }
  return true;
}

export function validateBackupPreferencesInput(input: {
  retentionKeepCount: number;
  schedulePreferredHour: number;
  schedulePreferredMinute: number;
  scheduleFrequency: string;
}): string | null {
  if (
    !Number.isInteger(input.retentionKeepCount) ||
    input.retentionKeepCount < 0 ||
    input.retentionKeepCount > MAX_RETENTION_KEEP
  ) {
    return `Retention limit must be a whole number between 0 (disabled) and ${MAX_RETENTION_KEEP}.`;
  }
  if (
    !Number.isInteger(input.schedulePreferredHour) ||
    input.schedulePreferredHour < 0 ||
    input.schedulePreferredHour > 23
  ) {
    return 'Preferred schedule hour must be between 0 and 23.';
  }
  if (
    !Number.isInteger(input.schedulePreferredMinute) ||
    input.schedulePreferredMinute < 0 ||
    input.schedulePreferredMinute > 59
  ) {
    return 'Preferred schedule minute must be between 0 and 59.';
  }
  if (!VALID_FREQUENCY.has(input.scheduleFrequency as ScheduleFrequency)) {
    return 'Schedule frequency selection is invalid.';
  }
  return null;
}

export function validateBackupFileEntry(raw: unknown): BackupFileEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.relativePath !== 'string' ||
    !isValidRelativeBackupPathClient(o.relativePath) ||
    !isNonNegSafeInt(o.sizeBytes) ||
    typeof o.sha256 !== 'string' ||
    !/^[0-9a-fA-F]{64}$/.test(o.sha256)
  ) {
    return null;
  }
  return {
    relativePath: o.relativePath,
    sizeBytes: o.sizeBytes,
    sha256: o.sha256,
  };
}

export function validateBackupVerificationResult(
  raw: unknown,
  expectedInstanceId?: string,
  expectedBackupId?: string,
): BackupVerificationResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.backupId !== 'string' ||
    !isValidBackupId(o.backupId) ||
    typeof o.instanceId !== 'string' ||
    !o.instanceId.trim() ||
    !VALID_VERIFY_STATUS.has(o.status as BackupVerificationStatus) ||
    !isNonNegSafeInt(o.verifiedAtEpochMs) ||
    !isNonNegSafeInt(o.checkedFileCount) ||
    !isNonNegSafeInt(o.totalSizeBytes) ||
    !isStringArray(o.mismatchedFiles) ||
    !isStringArray(o.missingFiles) ||
    !isStringArray(o.unexpectedFiles) ||
    !isStringArray(o.invalidPaths) ||
    typeof o.summary !== 'string'
  ) {
    return null;
  }
  if (expectedInstanceId && o.instanceId !== expectedInstanceId) return null;
  if (expectedBackupId && o.backupId !== expectedBackupId) return null;
  return {
    backupId: o.backupId,
    instanceId: o.instanceId,
    status: o.status as BackupVerificationStatus,
    verifiedAtEpochMs: o.verifiedAtEpochMs,
    checkedFileCount: o.checkedFileCount,
    totalSizeBytes: o.totalSizeBytes,
    mismatchedFiles: o.mismatchedFiles,
    missingFiles: o.missingFiles,
    unexpectedFiles: o.unexpectedFiles,
    invalidPaths: o.invalidPaths,
    summary: o.summary,
  };
}

export function validateBackupSummary(
  raw: unknown,
  expectedInstanceId?: string,
): BackupSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.backupId !== 'string' ||
    !isValidBackupId(o.backupId) ||
    typeof o.instanceId !== 'string' ||
    !o.instanceId.trim() ||
    typeof o.instanceName !== 'string' ||
    typeof o.label !== 'string' ||
    !VALID_KINDS.has(o.backupType as BackupKind) ||
    !VALID_CONSISTENCY.has(o.consistencyMode as BackupConsistencyMode) ||
    !isNonNegSafeInt(o.createdAtEpochMs) ||
    !VALID_COMPLETION.has(o.completionStatus as BackupCompletionStatus) ||
    !VALID_VERIFY_STATUS.has(o.verificationStatus as BackupVerificationStatus) ||
    !isNullableNonNegSafeInt(o.lastVerifiedEpochMs) ||
    !isNonNegSafeInt(o.totalFileCount) ||
    !isNonNegSafeInt(o.totalSizeBytes) ||
    typeof o.storagePath !== 'string' ||
    typeof o.statusMessage !== 'string'
  ) {
    return null;
  }
  if (expectedInstanceId && o.instanceId !== expectedInstanceId) return null;
  return {
    backupId: o.backupId,
    instanceId: o.instanceId,
    instanceName: o.instanceName,
    label: o.label,
    backupType: o.backupType as BackupKind,
    consistencyMode: o.consistencyMode as BackupConsistencyMode,
    createdAtEpochMs: o.createdAtEpochMs,
    completionStatus: o.completionStatus as BackupCompletionStatus,
    verificationStatus: o.verificationStatus as BackupVerificationStatus,
    lastVerifiedEpochMs: o.lastVerifiedEpochMs,
    totalFileCount: o.totalFileCount,
    totalSizeBytes: o.totalSizeBytes,
    storagePath: o.storagePath,
    statusMessage: o.statusMessage,
  };
}

export function validateBackupPreferences(
  raw: unknown,
  expectedInstanceId?: string,
): BackupPreferences | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (
    o.schemaVersion !== BACKUP_PREFS_SCHEMA_VERSION ||
    typeof o.instanceId !== 'string' ||
    !o.instanceId.trim() ||
    !isNonNegSafeInt(o.retentionKeepCount) ||
    o.retentionKeepCount > MAX_RETENTION_KEEP ||
    typeof o.pruneUnverifiedBackups !== 'boolean' ||
    typeof o.scheduleEnabled !== 'boolean' ||
    !VALID_FREQUENCY.has(o.scheduleFrequency as ScheduleFrequency) ||
    !isNonNegSafeInt(o.schedulePreferredHour) ||
    o.schedulePreferredHour > 23 ||
    !isNonNegSafeInt(o.schedulePreferredMinute) ||
    o.schedulePreferredMinute > 59 ||
    !isNullableNonNegSafeInt(o.lastAttemptedEpochMs) ||
    !isNullableNonNegSafeInt(o.lastSuccessfulEpochMs) ||
    !isNullableNonNegSafeInt(o.nextScheduledEpochMs) ||
    !isNullableString(o.lastFailureReason)
  ) {
    return null;
  }
  if (expectedInstanceId && o.instanceId !== expectedInstanceId) return null;
  return {
    schemaVersion: o.schemaVersion,
    instanceId: o.instanceId,
    retentionKeepCount: o.retentionKeepCount,
    pruneUnverifiedBackups: o.pruneUnverifiedBackups,
    scheduleEnabled: o.scheduleEnabled,
    scheduleFrequency: o.scheduleFrequency as ScheduleFrequency,
    schedulePreferredHour: o.schedulePreferredHour,
    schedulePreferredMinute: o.schedulePreferredMinute,
    lastAttemptedEpochMs: o.lastAttemptedEpochMs,
    lastSuccessfulEpochMs: o.lastSuccessfulEpochMs,
    nextScheduledEpochMs: o.nextScheduledEpochMs,
    lastFailureReason:
      o.lastFailureReason === null
        ? null
        : sanitizeDiagnosticText(o.lastFailureReason),
  };
}

function validateRestoreTransactionJournal(
  raw: unknown,
  expectedInstanceId?: string,
): RestoreTransactionJournal | null {
  if (raw === null) return null;
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (
    o.schemaVersion !== RESTORE_TX_SCHEMA_VERSION ||
    typeof o.txId !== 'string' ||
    typeof o.instanceId !== 'string' ||
    typeof o.backupId !== 'string' ||
    !VALID_TX_PHASE.has(o.phase as RestoreTransactionPhase) ||
    !isNonNegSafeInt(o.startedAtEpochMs) ||
    !isNonNegSafeInt(o.updatedAtEpochMs) ||
    typeof o.stagingDir !== 'string' ||
    !isNullableString(o.preservedOriginalDir) ||
    !isNullableString(o.failedCommitDir) ||
    !isNullableString(o.lastError)
  ) {
    return null;
  }
  if (expectedInstanceId && o.instanceId !== expectedInstanceId) return null;
  return {
    schemaVersion: o.schemaVersion,
    txId: o.txId,
    instanceId: o.instanceId,
    backupId: o.backupId,
    phase: o.phase as RestoreTransactionPhase,
    startedAtEpochMs: o.startedAtEpochMs,
    updatedAtEpochMs: o.updatedAtEpochMs,
    stagingDir: o.stagingDir,
    preservedOriginalDir: o.preservedOriginalDir,
    failedCommitDir: o.failedCommitDir,
    lastError: o.lastError,
  };
}

export function validateRecoveryStatusReport(
  raw: unknown,
  expectedInstanceId?: string,
): RecoveryStatusReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.instanceId !== 'string' ||
    typeof o.hasActiveTransaction !== 'boolean' ||
    typeof o.needsManualRecovery !== 'boolean' ||
    !isNullableString(o.recoveryActionTaken) ||
    !isStringArray(o.remainingRecoveryPaths) ||
    typeof o.summary !== 'string'
  ) {
    return null;
  }
  if (expectedInstanceId && o.instanceId !== expectedInstanceId) return null;
  let activeTx: RestoreTransactionJournal | null = null;
  if (o.activeTransaction !== null) {
    activeTx = validateRestoreTransactionJournal(o.activeTransaction, expectedInstanceId);
    if (!activeTx) return null;
  }
  return {
    instanceId: o.instanceId,
    hasActiveTransaction: o.hasActiveTransaction,
    needsManualRecovery: o.needsManualRecovery,
    activeTransaction: activeTx,
    recoveryActionTaken: o.recoveryActionTaken,
    remainingRecoveryPaths: o.remainingRecoveryPaths,
    summary: o.summary,
  };
}

export function validateBackupOverviewSnapshot(
  raw: unknown,
  expectedInstanceId?: string,
): BackupOverviewSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.instanceId !== 'string' ||
    !o.instanceId.trim() ||
    typeof o.instanceName !== 'string' ||
    typeof o.serverRunning !== 'boolean' ||
    !VALID_LIFECYCLE.has(o.lifecycleState as InstanceLifecycleState) ||
    typeof o.backupsDirectory !== 'string' ||
    !Array.isArray(o.backups) ||
    !isStringArray(o.incompleteStagingIds) ||
    (o.activeOperation !== null && !VALID_OP_KIND.has(o.activeOperation as ActiveBackupOpKind)) ||
    typeof o.diskSpaceCheckSupported !== 'boolean' ||
    typeof o.scheduleLimitationNote !== 'string' ||
    typeof o.s08005Note !== 'string'
  ) {
    return null;
  }
  if (expectedInstanceId && o.instanceId !== expectedInstanceId) return null;

  const backups: BackupSummary[] = [];
  for (const b of o.backups) {
    const valid = validateBackupSummary(b, o.instanceId);
    if (!valid) return null;
    backups.push(valid);
  }
  const preferences = validateBackupPreferences(o.preferences, o.instanceId);
  const recovery = validateRecoveryStatusReport(o.recovery, o.instanceId);
  if (!preferences || !recovery) return null;

  return {
    instanceId: o.instanceId,
    instanceName: o.instanceName,
    serverRunning: o.serverRunning,
    lifecycleState: o.lifecycleState as InstanceLifecycleState,
    backupsDirectory: o.backupsDirectory,
    backups,
    incompleteStagingIds: o.incompleteStagingIds,
    preferences,
    recovery,
    activeOperation: o.activeOperation as ActiveBackupOpKind | null,
    diskSpaceCheckSupported: o.diskSpaceCheckSupported,
    scheduleLimitationNote: o.scheduleLimitationNote,
    s08005Note: o.s08005Note,
  };
}

export function validateBackupDetails(
  raw: unknown,
  expectedInstanceId?: string,
  expectedBackupId?: string,
): BackupDetails | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const summary = validateBackupSummary(o.summary, expectedInstanceId);
  const verification = validateBackupVerificationResult(
    o.verification,
    expectedInstanceId,
    expectedBackupId,
  );
  if (
    !summary ||
    !verification ||
    (expectedBackupId && summary.backupId !== expectedBackupId) ||
    !isNullableString(o.manifestDigest) ||
    !Array.isArray(o.previewEntries) ||
    typeof o.previewTruncated !== 'boolean'
  ) {
    return null;
  }
  if (
    o.manifestDigest !== null &&
    !/^[0-9a-fA-F]{64}$/.test(o.manifestDigest)
  ) {
    return null;
  }
  const previewEntries: BackupFileEntry[] = [];
  for (const entry of o.previewEntries) {
    const valid = validateBackupFileEntry(entry);
    if (!valid) return null;
    previewEntries.push(valid);
  }

  let manifest: BackupManifest | null = null;
  if (o.manifest !== null) {
    if (typeof o.manifest !== 'object') return null;
    const m = o.manifest as Record<string, unknown>;
    if (
      m.schemaVersion !== BACKUP_MANIFEST_SCHEMA_VERSION ||
      typeof m.backupId !== 'string' ||
      m.backupId !== summary.backupId ||
      typeof m.instanceId !== 'string' ||
      m.instanceId !== summary.instanceId ||
      typeof m.instanceName !== 'string' ||
      typeof m.label !== 'string' ||
      !VALID_KINDS.has(m.backupType as BackupKind) ||
      !VALID_CONSISTENCY.has(m.consistencyMode as BackupConsistencyMode) ||
      !isNonNegSafeInt(m.createdAtEpochMs) ||
      !VALID_COMPLETION.has(m.completionStatus as BackupCompletionStatus) ||
      !isNonNegSafeInt(m.totalFileCount) ||
      !isNonNegSafeInt(m.totalSizeBytes) ||
      !Array.isArray(m.files)
    ) {
      return null;
    }
    const files: BackupFileEntry[] = [];
    for (const f of m.files) {
      const valid = validateBackupFileEntry(f);
      if (!valid) return null;
      files.push(valid);
    }
    manifest = {
      schemaVersion: m.schemaVersion,
      backupId: m.backupId,
      instanceId: m.instanceId,
      instanceName: m.instanceName,
      label: m.label,
      backupType: m.backupType as BackupKind,
      consistencyMode: m.consistencyMode as BackupConsistencyMode,
      createdAtEpochMs: m.createdAtEpochMs,
      completionStatus: m.completionStatus as BackupCompletionStatus,
      totalFileCount: m.totalFileCount,
      totalSizeBytes: m.totalSizeBytes,
      files,
    };
  }

  return {
    summary,
    manifest,
    manifestDigest: o.manifestDigest,
    previewEntries,
    previewTruncated: o.previewTruncated,
    verification,
  };
}

export function validateCreateBackupResult(
  raw: unknown,
  expectedInstanceId?: string,
): CreateBackupResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const backup = validateBackupSummary(o.backup, expectedInstanceId);
  const verification = validateBackupVerificationResult(
    o.verification,
    expectedInstanceId,
    backup?.backupId,
  );
  if (
    !backup ||
    !verification ||
    typeof o.stoppedServerForBackup !== 'boolean' ||
    typeof o.restartedServerAfterBackup !== 'boolean' ||
    !isNullableString(o.restartError) ||
    !o.retention ||
    typeof o.retention !== 'object'
  ) {
    return null;
  }
  const ret = o.retention as Record<string, unknown>;
  if (
    !isStringArray(ret.deletedBackupIds) ||
    !isNonNegSafeInt(ret.skippedProtectedCount) ||
    !isStringArray(ret.errors)
  ) {
    return null;
  }
  return {
    backup,
    verification,
    stoppedServerForBackup: o.stoppedServerForBackup,
    restartedServerAfterBackup: o.restartedServerAfterBackup,
    restartError:
      o.restartError === null ? null : sanitizeDiagnosticText(o.restartError),
    retention: {
      deletedBackupIds: ret.deletedBackupIds,
      skippedProtectedCount: ret.skippedProtectedCount,
      errors: ret.errors.map((e) => sanitizeDiagnosticText(e)),
    },
  };
}

export function validateRestoreBackupResult(
  raw: unknown,
  expectedInstanceId?: string,
  expectedBackupId?: string,
): RestoreBackupResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.txId !== 'string' ||
    typeof o.instanceId !== 'string' ||
    typeof o.backupId !== 'string' ||
    !VALID_TX_PHASE.has(o.phase as RestoreTransactionPhase) ||
    !isNonNegSafeInt(o.restoredFileCount) ||
    !isNonNegSafeInt(o.restoredSizeBytes) ||
    typeof o.verified !== 'boolean' ||
    typeof o.rolledBack !== 'boolean' ||
    !isStringArray(o.remainingRecoveryPaths) ||
    typeof o.summary !== 'string'
  ) {
    return null;
  }
  if (expectedInstanceId && o.instanceId !== expectedInstanceId) return null;
  if (expectedBackupId && o.backupId !== expectedBackupId) return null;
  return {
    txId: o.txId,
    instanceId: o.instanceId,
    backupId: o.backupId,
    phase: o.phase as RestoreTransactionPhase,
    restoredFileCount: o.restoredFileCount,
    restoredSizeBytes: o.restoredSizeBytes,
    verified: o.verified,
    rolledBack: o.rolledBack,
    remainingRecoveryPaths: o.remainingRecoveryPaths,
    summary: sanitizeDiagnosticText(o.summary),
  };
}

export function validateDeleteBackupResult(
  raw: unknown,
  expectedInstanceId?: string,
  expectedBackupId?: string,
): DeleteBackupResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.deletedBackupId !== 'string' ||
    typeof o.instanceId !== 'string' ||
    typeof o.summary !== 'string'
  ) {
    return null;
  }
  if (expectedInstanceId && o.instanceId !== expectedInstanceId) return null;
  if (expectedBackupId && o.deletedBackupId !== expectedBackupId) return null;
  return {
    deletedBackupId: o.deletedBackupId,
    instanceId: o.instanceId,
    summary: o.summary,
  };
}

export function validateScheduledBackupOutcome(
  raw: unknown,
  expectedInstanceId?: string,
): ScheduledBackupOutcome | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const preferences = validateBackupPreferences(o.preferences, expectedInstanceId);
  if (
    !preferences ||
    typeof o.executed !== 'boolean' ||
    typeof o.skipped !== 'boolean' ||
    !isNullableString(o.skipOrFailureReason)
  ) {
    return null;
  }
  let backup: BackupSummary | null = null;
  if (o.backup !== null) {
    backup = validateBackupSummary(o.backup, expectedInstanceId);
    if (!backup) return null;
  }
  return {
    executed: o.executed,
    skipped: o.skipped,
    skipOrFailureReason:
      o.skipOrFailureReason === null
        ? null
        : sanitizeDiagnosticText(o.skipOrFailureReason),
    backup,
    preferences,
  };
}

export function formatVerificationStatusLabel(status: BackupVerificationStatus): string {
  switch (status) {
    case 'verified':
      return 'Verified';
    case 'verification_failed':
      return 'Verification failed';
    case 'incomplete':
      return 'Incomplete';
    case 'unavailable':
      return 'Unavailable';
    case 'unknown':
      return 'Not yet verified';
  }
}

export function formatBackupKindLabel(kind: BackupKind): string {
  switch (kind) {
    case 'manual':
      return 'Manual';
    case 'scheduled':
      return 'Scheduled';
    case 'pre_restore':
      return 'Pre-Restore';
  }
}

export function formatScheduleFrequencyLabel(freq: ScheduleFrequency): string {
  switch (freq) {
    case 'every6_hours':
      return 'Every 6 hours';
    case 'every12_hours':
      return 'Every 12 hours';
    case 'daily':
      return 'Daily';
    case 'weekly':
      return 'Weekly';
  }
}

export function formatBackupBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return idx === 0 ? `${Math.round(val)} B` : `${val.toFixed(1)} ${units[idx]}`;
}

export function formatEpochTimestamp(epochMs: number | null): string {
  if (epochMs === null || epochMs <= 0) return 'Never';
  try {
    return new Date(epochMs).toLocaleString();
  } catch {
    return 'Unknown time';
  }
}
