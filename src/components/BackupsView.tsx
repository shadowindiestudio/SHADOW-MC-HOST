import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Eye,
  HardDrive,
  Info,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  BackupDetails,
  BackupSummary,
  BackupVerificationStatus,
  MAX_RETENTION_KEEP,
  ScheduleFrequency,
  formatBackupBytes,
  formatBackupKindLabel,
  formatEpochTimestamp,
  formatScheduleFrequencyLabel,
  formatVerificationStatusLabel,
  validateBackupPreferencesInput,
} from '../lib/backups';
import { formatLifecycleStateLabel } from '../lib/instances';
import { classifyCommandError, sanitizeDiagnosticText } from '../lib/errors';
import { WorkspaceSection } from '../lib/navigation';
import {
  BackupDetailsOutcome,
  BackupOverviewState,
  CreateBackupOutcome,
  CreateBackupPayload,
  DeleteBackupOutcome,
  DeleteBackupPayload,
  RestoreBackupOutcome,
  RestoreBackupPayload,
  ScheduledBackupOutcomeState,
  ServerInstancesState,
  UpdateBackupPreferencesOutcome,
  UpdateBackupPreferencesPayload,
  VerifyBackupOutcome,
} from '../lib/tauriBridge';

export interface BackupsViewProps {
  section: WorkspaceSection;
  instancesState: ServerInstancesState;
  selectedInstanceId: string | null;
  backupsState: BackupOverviewState;
  actionBusy: boolean;
  onSelectInstance: (instanceId: string | null) => void;
  onRefreshOverview: (instanceId: string) => void;
  onCreateBackup: (payload: CreateBackupPayload) => Promise<CreateBackupOutcome>;
  onInspectBackup: (
    instanceId: string,
    backupId: string,
  ) => Promise<BackupDetailsOutcome>;
  onVerifyBackup: (
    instanceId: string,
    backupId: string,
  ) => Promise<VerifyBackupOutcome>;
  onDeleteBackup: (payload: DeleteBackupPayload) => Promise<DeleteBackupOutcome>;
  onUpdatePreferences: (
    payload: UpdateBackupPreferencesPayload,
  ) => Promise<UpdateBackupPreferencesOutcome>;
  onRunScheduledNow: (
    instanceId: string,
  ) => Promise<ScheduledBackupOutcomeState>;
  onRestoreBackup: (
    payload: RestoreBackupPayload,
  ) => Promise<RestoreBackupOutcome>;
  onOpenInstances: () => void;
  defaultAdvancedMode?: boolean;
}

function verificationBadgeClasses(status: BackupVerificationStatus): string {
  switch (status) {
    case 'verified':
      return 'bg-[#3FB950]/15 text-[#3FB950] border-[#3FB950]/30';
    case 'verification_failed':
      return 'bg-[#F85149]/15 text-[#FF7B72] border-[#F85149]/30';
    case 'incomplete':
      return 'bg-[#D29922]/15 text-[#E3B341] border-[#D29922]/30';
    case 'unavailable':
      return 'bg-[#22272D] text-[#9AA3AD] border-[#30363D]';
    case 'unknown':
      return 'bg-[#22272D] text-[#9AA3AD] border-[#30363D]';
  }
}

export const BackupsView: React.FC<BackupsViewProps> = ({
  section,
  instancesState,
  selectedInstanceId,
  backupsState,
  actionBusy,
  onSelectInstance,
  onRefreshOverview,
  onCreateBackup,
  onInspectBackup,
  onVerifyBackup,
  onDeleteBackup,
  onUpdatePreferences,
  onRunScheduledNow,
  onRestoreBackup,
  onOpenInstances,
  defaultAdvancedMode = false,
}) => {
  const [advancedMode, setAdvancedMode] = useState(defaultAdvancedMode);
  useEffect(() => {
    setAdvancedMode(defaultAdvancedMode);
  }, [defaultAdvancedMode]);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createLabel, setCreateLabel] = useState('');
  const [stopConfirmed, setStopConfirmed] = useState(false);
  const [restartAfter, setRestartAfter] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Inspect modal state
  const [inspectTarget, setInspectTarget] = useState<BackupSummary | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectDetails, setInspectDetails] = useState<BackupDetails | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);

  // Restore modal state
  const [restoreTarget, setRestoreTarget] = useState<BackupSummary | null>(null);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [restoreDetails, setRestoreDetails] = useState<BackupDetails | null>(null);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [restoreInFlight, setRestoreInFlight] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState<BackupSummary | null>(null);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Preferences draft state
  const [retentionDraft, setRetentionDraft] = useState('5');
  const [pruneUnverifiedDraft, setPruneUnverifiedDraft] = useState(false);
  const [scheduleEnabledDraft, setScheduleEnabledDraft] = useState(false);
  const [scheduleFreqDraft, setScheduleFreqDraft] =
    useState<ScheduleFrequency>('daily');
  const [scheduleHourDraft, setScheduleHourDraft] = useState('3');
  const [scheduleMinuteDraft, setScheduleMinuteDraft] = useState('0');
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const [prefsSaving, setPrefsSaving] = useState(false);

  const mountedRef = useRef(true);
  const restoreInspectSeqRef = useRef(0);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const instances = instancesState.report?.instances ?? [];
  const selectedInstance =
    instances.find((item) => item.instanceId === selectedInstanceId) ??
    instances[0] ??
    null;

  // Strictly refuse to display a stale snapshot when an error is active or instance mismatches.
  const snapshot =
    !backupsState.error &&
    selectedInstance &&
    backupsState.snapshot &&
    backupsState.snapshot.instanceId === selectedInstance.instanceId
      ? backupsState.snapshot
      : null;

  const isPreview = backupsState.mode === 'browser-preview';
  const isBusy =
    actionBusy ||
    restoreInFlight ||
    backupsState.loading ||
    (snapshot?.activeOperation !== null &&
      snapshot?.activeOperation !== undefined);

  // Reset instance-scoped UI state when switching instances.
  useEffect(() => {
    setStatusMessage(null);
    setCreateOpen(false);
    setCreateLabel('');
    setStopConfirmed(false);
    setRestartAfter(false);
    setCreateError(null);
    setInspectTarget(null);
    setInspectDetails(null);
    setInspectError(null);
    restoreInspectSeqRef.current += 1;
    setRestoreTarget(null);
    setRestoreLoading(false);
    setRestoreDetails(null);
    setRestoreConfirmed(false);
    setRestoreError(null);
    setDeleteTarget(null);
    setDeleteConfirmed(false);
    setDeleteError(null);
    setPrefsError(null);
  }, [selectedInstanceId]);

  // Hydrate preferences form from snapshot when loaded.
  useEffect(() => {
    if (!snapshot) return;
    const p = snapshot.preferences;
    setRetentionDraft(String(p.retentionKeepCount));
    setPruneUnverifiedDraft(p.pruneUnverifiedBackups);
    setScheduleEnabledDraft(p.scheduleEnabled);
    setScheduleFreqDraft(p.scheduleFrequency);
    setScheduleHourDraft(String(p.schedulePreferredHour));
    setScheduleMinuteDraft(String(p.schedulePreferredMinute));
  }, [snapshot]);

  const backups = snapshot?.backups ?? [];
  const lastVerifiedBackup =
    backups.find(
      (b) =>
        b.verificationStatus === 'verified' && b.completionStatus === 'completed',
    ) ?? null;

  const handleOpenCreate = () => {
    setCreateLabel('');
    setStopConfirmed(false);
    setRestartAfter(false);
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInstance || isPreview || isBusy) return;
    if (snapshot?.serverRunning && !stopConfirmed) {
      setCreateError(
        'Confirm that SHADOW MC HOST may gracefully stop the running server before creating the backup.',
      );
      return;
    }
    setCreateError(null);
    const outcome = await onCreateBackup({
      instanceId: selectedInstance.instanceId,
      label: createLabel.trim() || null,
      stopRunningServerConfirmed: snapshot?.serverRunning ? stopConfirmed : false,
      restartAfterBackup: snapshot?.serverRunning ? restartAfter : false,
    });
    if (!mountedRef.current) return;
    if (outcome.error || !outcome.result) {
      setCreateError(outcome.error?.message ?? 'Backup creation failed.');
      return;
    }
    const r = outcome.result;
    setCreateOpen(false);
    if (r.verification.status === 'verified') {
      const restartNote = r.restartError
        ? ` Server restart failed: ${sanitizeDiagnosticText(r.restartError)}`
        : r.restartedServerAfterBackup
          ? ' Server was restarted.'
          : '';
      const retNote =
        r.retention.deletedBackupIds.length > 0
          ? ` Retention pruned ${r.retention.deletedBackupIds.length} old backup(s).`
          : '';
      setStatusMessage({
        tone: r.restartError ? 'warning' : 'success',
        text: `Backup "${r.backup.label}" created and verified (${formatBackupBytes(r.backup.totalSizeBytes)}, ${r.backup.totalFileCount} files).${restartNote}${retNote}`,
      });
    } else {
      setStatusMessage({
        tone: 'error',
        text: `Backup "${r.backup.label}" did not pass verification (${formatVerificationStatusLabel(r.verification.status)}): ${r.verification.summary}`,
      });
    }
  };

  const handleOpenInspect = async (item: BackupSummary) => {
    if (!selectedInstance || isPreview) return;
    setInspectTarget(item);
    setInspectDetails(null);
    setInspectError(null);
    setInspectLoading(true);
    const outcome = await onInspectBackup(selectedInstance.instanceId, item.backupId);
    if (!mountedRef.current) return;
    setInspectLoading(false);
    if (outcome.error || !outcome.details) {
      setInspectError(outcome.error?.message ?? 'Failed to load backup details.');
      return;
    }
    setInspectDetails(outcome.details);
  };

  const handleVerify = async (item: BackupSummary) => {
    if (!selectedInstance || isPreview || isBusy) return;
    setStatusMessage({
      tone: 'info',
      text: `Verifying integrity of "${item.label}"...`,
    });
    const outcome = await onVerifyBackup(selectedInstance.instanceId, item.backupId);
    if (!mountedRef.current) return;
    if (outcome.error || !outcome.result) {
      setStatusMessage({
        tone: 'error',
        text: outcome.error?.message ?? 'Backup verification failed.',
      });
      return;
    }
    const v = outcome.result;
    setStatusMessage({
      tone: v.status === 'verified' ? 'success' : 'error',
      text: `Verification for "${item.label}": ${formatVerificationStatusLabel(v.status)} — ${v.summary}`,
    });
  };

  const handleOpenRestore = async (item: BackupSummary) => {
    if (!selectedInstance || isPreview || isBusy) return;
    const seq = ++restoreInspectSeqRef.current;
    setRestoreTarget(item);
    setRestoreLoading(true);
    setRestoreDetails(null);
    setRestoreConfirmed(false);
    setRestoreError(null);
    const outcome = await onInspectBackup(selectedInstance.instanceId, item.backupId);
    if (!mountedRef.current || seq !== restoreInspectSeqRef.current) return;
    setRestoreLoading(false);
    if (outcome.error || !outcome.details) {
      setRestoreError(
        outcome.error?.message ??
          'Could not inspect this backup manifest before restoring.',
      );
      return;
    }
    if (outcome.details.verification.status !== 'verified') {
      setRestoreError(
        `This backup cannot be restored because verification status is ${formatVerificationStatusLabel(outcome.details.verification.status)}.`,
      );
      setRestoreDetails(outcome.details);
      return;
    }
    if (!outcome.details.manifestDigest) {
      setRestoreError(
        'Backup manifest digest is missing; restore cannot proceed safely.',
      );
      setRestoreDetails(outcome.details);
      return;
    }
    setRestoreDetails(outcome.details);
  };

  const handleConfirmRestore = async () => {
    if (
      !selectedInstance ||
      !restoreTarget ||
      !restoreConfirmed ||
      restoreLoading ||
      restoreInFlight ||
      restoreError !== null ||
      !restoreDetails?.manifestDigest ||
      restoreDetails.verification.status !== 'verified'
    ) {
      return;
    }
    setRestoreInFlight(true);
    setRestoreError(null);
    const outcome = await onRestoreBackup({
      instanceId: selectedInstance.instanceId,
      backupId: restoreTarget.backupId,
      userConfirmed: true,
      expectedManifestDigest: restoreDetails.manifestDigest,
    });
    if (!mountedRef.current) return;
    setRestoreInFlight(false);
    if (outcome.error || !outcome.result) {
      setRestoreError(outcome.error?.message ?? 'Backup restoration failed.');
      return;
    }
    const res = outcome.result;
    setRestoreTarget(null);
    setRestoreDetails(null);
    setRestoreConfirmed(false);
    setStatusMessage({
      tone: res.verified ? 'success' : res.rolledBack ? 'warning' : 'error',
      text: res.summary,
    });
  };

  const handleOpenDelete = (item: BackupSummary) => {
    setDeleteTarget(item);
    setDeleteConfirmed(false);
    setDeleteError(null);
  };

  const handleConfirmDelete = async () => {
    if (!selectedInstance || !deleteTarget || !deleteConfirmed || isBusy) return;
    setDeleteError(null);
    const outcome = await onDeleteBackup({
      instanceId: selectedInstance.instanceId,
      backupId: deleteTarget.backupId,
      userConfirmed: true,
    });
    if (!mountedRef.current) return;
    if (outcome.error || !outcome.result) {
      setDeleteError(outcome.error?.message ?? 'Failed to delete backup.');
      return;
    }
    setDeleteTarget(null);
    setDeleteConfirmed(false);
    setStatusMessage({
      tone: 'success',
      text: outcome.result.summary,
    });
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInstance || isPreview || prefsSaving) return;
    const retentionKeepCount = Number(retentionDraft);
    const schedulePreferredHour = Number(scheduleHourDraft);
    const schedulePreferredMinute = Number(scheduleMinuteDraft);
    const err = validateBackupPreferencesInput({
      retentionKeepCount,
      schedulePreferredHour,
      schedulePreferredMinute,
      scheduleFrequency: scheduleFreqDraft,
    });
    if (err) {
      setPrefsError(err);
      return;
    }
    setPrefsError(null);
    setPrefsSaving(true);
    const outcome = await onUpdatePreferences({
      instanceId: selectedInstance.instanceId,
      retentionKeepCount,
      pruneUnverifiedBackups: pruneUnverifiedDraft,
      scheduleEnabled: scheduleEnabledDraft,
      scheduleFrequency: scheduleFreqDraft,
      schedulePreferredHour,
      schedulePreferredMinute,
    });
    if (!mountedRef.current) return;
    setPrefsSaving(false);
    if (outcome.error || !outcome.preferences) {
      setPrefsError(outcome.error?.message ?? 'Failed to save preferences.');
      return;
    }
    setStatusMessage({
      tone: 'success',
      text: 'Backup retention and in-app schedule preferences saved.',
    });
  };

  const handleRunScheduleNow = async () => {
    if (!selectedInstance || isPreview || isBusy) return;
    const outcome = await onRunScheduledNow(selectedInstance.instanceId);
    if (!mountedRef.current) return;
    if (outcome.error || !outcome.outcome) {
      setStatusMessage({
        tone: 'error',
        text: outcome.error?.message ?? 'Scheduled backup check failed.',
      });
      return;
    }
    const o = outcome.outcome;
    if (o.executed && o.backup) {
      setStatusMessage({
        tone: 'success',
        text: `Scheduled backup "${o.backup.label}" completed and verified.`,
      });
    } else {
      setStatusMessage({
        tone: 'warning',
        text: sanitizeDiagnosticText(
          o.skipOrFailureReason ??
            'Scheduled backup was skipped because conditions were not met.',
        ),
      });
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#30363D]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-[#707984] font-medium">
            <Archive className="w-3.5 h-3.5 text-[#58A6FF]" />
            <span>{section.stageLabel}</span>
          </div>
          <h1 className="text-[20px] font-semibold text-[#E6E8EB] tracking-tight mt-0.5">
            {section.label}
          </h1>
          <p className="text-[13px] text-[#9AA3AD] mt-1">
            Create verified local snapshots of your Minecraft server, inspect SHA-256 manifests, and restore safely using a rollback journal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            aria-pressed={advancedMode}
            onClick={() => setAdvancedMode((prev) => !prev)}
            className={`px-3 py-1.5 rounded-[3px] text-[12px] font-medium border transition-colors focus-visible:outline-2 focus-visible:outline-[#9AA3AD] ${
              advancedMode
                ? 'bg-[#58A6FF]/15 text-[#58A6FF] border-[#58A6FF]/40'
                : 'bg-[#1C2025] text-[#9AA3AD] border-[#30363D] hover:text-[#E6E8EB]'
            }`}
          >
            {advancedMode ? 'Advanced Mode: On' : 'Simple Mode'}
          </button>

          <button
            type="button"
            disabled={!selectedInstance || isPreview || backupsState.loading}
            onClick={() =>
              selectedInstance && onRefreshOverview(selectedInstance.instanceId)
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#1C2025] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${backupsState.loading ? 'animate-spin' : ''}`}
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            disabled={!selectedInstance || isPreview || isBusy || !snapshot}
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#238636] hover:bg-[#2EA043] text-[#FFFFFF] border border-[#2EA043]/40 disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#3FB950]"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Create Backup</span>
          </button>
        </div>
      </div>

      {/* Browser preview honest state banner */}
      {isPreview && (
        <div
          role="status"
          className="flex items-start gap-3 p-3.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[12.5px] text-[#9AA3AD]"
        >
          <Info className="w-4 h-4 text-[#58A6FF] shrink-0 mt-0.5" />
          <div>
            <p className="text-[#E6E8EB] font-medium">
              Browser Preview Mode — Native Backup Storage Unavailable
            </p>
            <p className="mt-0.5">
              Verified local backups, SHA-256 manifest checks, retention pruning, and crash-recoverable restoration require the Windows Tauri desktop app. No simulated backups are shown here.
            </p>
          </div>
        </div>
      )}

      {/* Status live announcements */}
      {statusMessage && (
        <div
          role={statusMessage.tone === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`flex items-start justify-between gap-3 p-3 rounded-[3px] border text-[12.5px] ${
            statusMessage.tone === 'success'
              ? 'bg-[#3FB950]/10 border-[#3FB950]/35 text-[#3FB950]'
              : statusMessage.tone === 'warning'
                ? 'bg-[#D29922]/10 border-[#D29922]/35 text-[#E3B341]'
                : statusMessage.tone === 'error'
                  ? 'bg-[#F85149]/10 border-[#F85149]/35 text-[#FF7B72]'
                  : 'bg-[#58A6FF]/10 border-[#58A6FF]/35 text-[#58A6FF]'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button
            type="button"
            aria-label="Dismiss status message"
            onClick={() => setStatusMessage(null)}
            className="text-current opacity-80 hover:opacity-100 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Instance selector */}
      {instances.length === 0 ? (
        <div className="p-6 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-center space-y-3">
          <Archive className="w-8 h-8 text-[#707984] mx-auto" />
          <p className="text-[14px] font-medium text-[#E6E8EB]">
            No Server Instances Yet
          </p>
          <p className="text-[12.5px] text-[#9AA3AD] max-w-md mx-auto">
            Create a PaperMC server instance first before managing local backups and restoration points.
          </p>
          <button
            type="button"
            onClick={onOpenInstances}
            className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#1C2025] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
          >
            Go to Server Instances
          </button>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-[3px] bg-[#171A1E] border border-[#30363D]">
          <label
            htmlFor="backups-instance-select"
            className="text-[12px] font-medium text-[#9AA3AD] shrink-0"
          >
            Server Instance
          </label>
          <select
            id="backups-instance-select"
            value={selectedInstance?.instanceId ?? ''}
            onChange={(e) => onSelectInstance(e.target.value || null)}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-[3px] text-[12.5px] bg-[#101214] text-[#E6E8EB] border border-[#30363D] focus-visible:outline-2 focus-visible:outline-[#58A6FF]"
          >
            {instances.map((inst) => (
              <option key={inst.instanceId} value={inst.instanceId}>
                {inst.name} ({inst.minecraftVersion} ·{' '}
                {formatLifecycleStateLabel(inst.lifecycleState)})
              </option>
            ))}
          </select>
          {snapshot && (
            <span
              className={`px-2 py-0.5 rounded-[3px] text-[11px] font-medium border shrink-0 ${
                snapshot.serverRunning
                  ? 'bg-[#D29922]/15 text-[#E3B341] border-[#D29922]/30'
                  : 'bg-[#22272D] text-[#9AA3AD] border-[#30363D]'
              }`}
            >
              {snapshot.serverRunning ? 'Server Running' : 'Server Stopped'}
            </span>
          )}
        </div>
      )}

      {/* Backend error banner — suppresses stale snapshot */}
      {backupsState.error && (() => {
        const diag = classifyCommandError(backupsState.error);
        return (
          <div
            role="alert"
            className="flex items-start gap-3 p-3.5 rounded-[3px] bg-[#F85149]/10 border border-[#F85149]/35 text-[12.5px] text-[#FF7B72]"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <p className="font-medium">
                Unable to Load Backup Overview — {diag.title}
              </p>
              <p className="text-[#E6E8EB]">{diag.sanitizedDetail}</p>
              <p className="text-[#9AA3AD]">{diag.dataSafetyNote}</p>
              <p className="text-[#9AA3AD]">Next step: {diag.nextStep}</p>
              {advancedMode && (
                <p className="text-[11px] font-mono-tabular text-[#9AA3AD] pt-1 border-t border-[#F85149]/25">
                  Error code: {diag.technicalCode} · Retry safe: {diag.retrySafe ? 'Yes' : 'Inspect first'}
                </p>
              )}
            </div>
          </div>
        );
      })()}

      {/* Active operation indicator (honest, no fake percentage) */}
      {snapshot?.activeOperation && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2.5 p-3 rounded-[3px] bg-[#58A6FF]/10 border border-[#58A6FF]/35 text-[12.5px] text-[#58A6FF]"
        >
          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
          <span>
            Backup operation in progress ({snapshot.activeOperation}). Conflicting actions are paused until it finishes.
          </span>
        </div>
      )}

      {/* Recovery alert banner */}
      {snapshot &&
        (snapshot.recovery.needsManualRecovery ||
          snapshot.recovery.hasActiveTransaction ||
          snapshot.recovery.recoveryActionTaken) && (
          <div
            role="alert"
            className={`flex items-start gap-3 p-3.5 rounded-[3px] border text-[12.5px] ${
              snapshot.recovery.needsManualRecovery
                ? 'bg-[#F85149]/10 border-[#F85149]/40 text-[#FF7B72]'
                : 'bg-[#D29922]/10 border-[#D29922]/40 text-[#E3B341]'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <p className="font-medium">
                {snapshot.recovery.needsManualRecovery
                  ? 'Manual Recovery Required'
                  : 'Restore Transaction Recovery Notice'}
              </p>
              <p className="text-[#E6E8EB]">{snapshot.recovery.summary}</p>
              {snapshot.recovery.remainingRecoveryPaths.length > 0 && (
                <ul className="list-disc list-inside text-[11.5px] font-mono-tabular break-all text-[#9AA3AD]">
                  {snapshot.recovery.remainingRecoveryPaths.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

      {/* Summary strip */}
      {snapshot && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-[3px] bg-[#171A1E] border border-[#30363D]">
            <p className="text-[11px] uppercase tracking-wider text-[#707984] font-medium">
              Last Verified Backup
            </p>
            <p className="text-[14px] font-semibold text-[#E6E8EB] mt-1 truncate">
              {lastVerifiedBackup ? lastVerifiedBackup.label : 'None verified yet'}
            </p>
            <p className="text-[11.5px] text-[#9AA3AD] mt-0.5 font-mono-tabular">
              {lastVerifiedBackup
                ? formatEpochTimestamp(lastVerifiedBackup.createdAtEpochMs)
                : 'Create a backup to protect your world'}
            </p>
          </div>
          <div className="p-3.5 rounded-[3px] bg-[#171A1E] border border-[#30363D]">
            <p className="text-[11px] uppercase tracking-wider text-[#707984] font-medium">
              Stored Backups
            </p>
            <p className="text-[18px] font-semibold text-[#E6E8EB] mt-1 font-mono-tabular">
              {backups.length}
            </p>
            <p className="text-[11.5px] text-[#9AA3AD] mt-0.5">
              {snapshot.incompleteStagingIds.length > 0
                ? `${snapshot.incompleteStagingIds.length} incomplete staging folder(s)`
                : `Keep limit: ${snapshot.preferences.retentionKeepCount === 0 ? 'Unlimited' : snapshot.preferences.retentionKeepCount}`}
            </p>
          </div>
          <div className="p-3.5 rounded-[3px] bg-[#171A1E] border border-[#30363D]">
            <p className="text-[11px] uppercase tracking-wider text-[#707984] font-medium">
              In-App Schedule
            </p>
            <p className="text-[14px] font-semibold text-[#E6E8EB] mt-1">
              {snapshot.preferences.scheduleEnabled
                ? formatScheduleFrequencyLabel(
                    snapshot.preferences.scheduleFrequency,
                  )
                : 'Disabled'}
            </p>
            <p className="text-[11.5px] text-[#9AA3AD] mt-0.5 font-mono-tabular">
              {snapshot.preferences.scheduleEnabled
                ? `Next: ${formatEpochTimestamp(snapshot.preferences.nextScheduledEpochMs)}`
                : 'Runs only while SHADOW MC HOST is open'}
            </p>
          </div>
        </div>
      )}

      {/* Backups List */}
      {snapshot && (
        <section
          aria-label="Backup archives"
          className="rounded-[3px] bg-[#171A1E] border border-[#30363D] overflow-hidden"
        >
          <div className="px-4 py-3 bg-[#1C2025] border-b border-[#30363D] flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
              Backup History
            </h2>
            <span className="text-[11.5px] text-[#707984] font-mono-tabular">
              {backups.length} item(s)
            </span>
          </div>

          {backups.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <Archive className="w-7 h-7 text-[#707984] mx-auto" />
              <p className="text-[13.5px] font-medium text-[#E6E8EB]">
                No backups created for this instance yet
              </p>
              <p className="text-[12px] text-[#9AA3AD]">
                Click <span className="text-[#E6E8EB]">Create Backup</span> to capture a SHA-256 verified local snapshot.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#30363D]">
              {backups.map((item) => {
                const canRestore =
                  item.verificationStatus === 'verified' &&
                  item.completionStatus === 'completed' &&
                  !snapshot.serverRunning &&
                  !snapshot.recovery.needsManualRecovery &&
                  !isBusy;

                return (
                  <div
                    key={item.backupId}
                    className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 hover:bg-[#1C2025]/60 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13.5px] font-semibold text-[#E6E8EB] truncate">
                          {item.label}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-[3px] text-[11px] font-medium border ${verificationBadgeClasses(
                            item.verificationStatus,
                          )}`}
                        >
                          {formatVerificationStatusLabel(item.verificationStatus)}
                        </span>
                        <span className="px-2 py-0.5 rounded-[3px] text-[11px] text-[#9AA3AD] bg-[#22272D] border border-[#30363D]">
                          {formatBackupKindLabel(item.backupType)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[#9AA3AD] font-mono-tabular">
                        <span>{formatEpochTimestamp(item.createdAtEpochMs)}</span>
                        <span>{formatBackupBytes(item.totalSizeBytes)}</span>
                        <span>{item.totalFileCount} files</span>
                        <span className="text-[#707984]">{item.backupId}</span>
                      </div>

                      {item.statusMessage &&
                        item.verificationStatus !== 'verified' && (
                          <p className="text-[11.5px] text-[#E3B341]">
                            {item.statusMessage}
                          </p>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isPreview}
                        onClick={() => void handleOpenInspect(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[3px] text-[11.5px] font-medium bg-[#1C2025] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Inspect</span>
                      </button>

                      <button
                        type="button"
                        disabled={isPreview || isBusy}
                        onClick={() => void handleVerify(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[3px] text-[11.5px] font-medium bg-[#1C2025] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        <span>Verify</span>
                      </button>

                      <button
                        type="button"
                        disabled={!canRestore}
                        title={
                          item.verificationStatus !== 'verified'
                            ? 'Only verified backups can be restored'
                            : snapshot.serverRunning
                              ? 'Stop the server before restoring a backup'
                              : snapshot.recovery.needsManualRecovery
                                ? 'Resolve manual recovery before restoring'
                                : undefined
                        }
                        onClick={() => void handleOpenRestore(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[3px] text-[11.5px] font-medium bg-[#58A6FF]/15 hover:bg-[#58A6FF]/25 text-[#58A6FF] border border-[#58A6FF]/40 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#58A6FF]"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restore</span>
                      </button>

                      <button
                        type="button"
                        disabled={isPreview || isBusy}
                        onClick={() => handleOpenDelete(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[3px] text-[11.5px] font-medium bg-[#F85149]/10 hover:bg-[#F85149]/20 text-[#FF7B72] border border-[#F85149]/35 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#FF7B72]"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Advanced Mode panels */}
      {snapshot && advancedMode && (
        <div className="space-y-4">
          {/* Retention & In-App Schedule */}
          <form
            onSubmit={(e) => void handleSavePreferences(e)}
            className="p-4 rounded-[3px] bg-[#171A1E] border border-[#30363D] space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-2 border-b border-[#30363D]">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#58A6FF]" />
                <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                  Retention Policy &amp; In-App Schedule
                </h2>
              </div>
              <button
                type="button"
                disabled={isPreview || isBusy}
                onClick={() => void handleRunScheduleNow()}
                className="px-2.5 py-1 rounded-[3px] text-[11.5px] font-medium bg-[#1C2025] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                Check Schedule Now
              </button>
            </div>

            <p className="text-[12px] text-[#9AA3AD]">
              {snapshot.scheduleLimitationNote}
            </p>

            {prefsError && (
              <p role="alert" className="text-[12px] text-[#FF7B72]">
                {prefsError}
              </p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3">
                <label className="block">
                  <span className="text-[12px] font-medium text-[#E6E8EB]">
                    Keep newest verified backups (0 = disabled, max {MAX_RETENTION_KEEP})
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={MAX_RETENTION_KEEP}
                    value={retentionDraft}
                    onChange={(e) => setRetentionDraft(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-[3px] text-[12.5px] bg-[#101214] text-[#E6E8EB] border border-[#30363D] font-mono-tabular"
                  />
                </label>

                <label className="flex items-start gap-2 text-[12px] text-[#9AA3AD]">
                  <input
                    type="checkbox"
                    checked={pruneUnverifiedDraft}
                    onChange={(e) => setPruneUnverifiedDraft(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Allow retention to remove unverified or failed backups (off by default to protect evidence for recovery).
                  </span>
                </label>
              </div>

              <div className="space-y-3">
                <label className="flex items-center gap-2 text-[12px] font-medium text-[#E6E8EB]">
                  <input
                    type="checkbox"
                    checked={scheduleEnabledDraft}
                    onChange={(e) => setScheduleEnabledDraft(e.target.checked)}
                  />
                  <span>Enable in-app scheduled backups</span>
                </label>

                <div className="grid grid-cols-3 gap-2">
                  <label className="col-span-3 sm:col-span-1 block">
                    <span className="text-[11px] text-[#9AA3AD]">Frequency</span>
                    <select
                      value={scheduleFreqDraft}
                      onChange={(e) =>
                        setScheduleFreqDraft(e.target.value as ScheduleFrequency)
                      }
                      className="mt-1 w-full px-2 py-1.5 rounded-[3px] text-[12px] bg-[#101214] text-[#E6E8EB] border border-[#30363D]"
                    >
                      <option value="every6_hours">Every 6h</option>
                      <option value="every12_hours">Every 12h</option>
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-[#9AA3AD]">Hour (0–23 UTC)</span>
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={scheduleHourDraft}
                      onChange={(e) => setScheduleHourDraft(e.target.value)}
                      className="mt-1 w-full px-2 py-1.5 rounded-[3px] text-[12px] bg-[#101214] text-[#E6E8EB] border border-[#30363D] font-mono-tabular"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-[#9AA3AD]">Min (0–59 UTC)</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={scheduleMinuteDraft}
                      onChange={(e) => setScheduleMinuteDraft(e.target.value)}
                      className="mt-1 w-full px-2 py-1.5 rounded-[3px] text-[12px] bg-[#101214] text-[#E6E8EB] border border-[#30363D] font-mono-tabular"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[#30363D] text-[11.5px] text-[#9AA3AD] font-mono-tabular">
              <div>
                Last attempted:{' '}
                <span className="text-[#E6E8EB]">
                  {formatEpochTimestamp(snapshot.preferences.lastAttemptedEpochMs)}
                </span>
              </div>
              <div>
                Last successful:{' '}
                <span className="text-[#E6E8EB]">
                  {formatEpochTimestamp(snapshot.preferences.lastSuccessfulEpochMs)}
                </span>
              </div>
              <div>
                Next scheduled:{' '}
                <span className="text-[#E6E8EB]">
                  {formatEpochTimestamp(snapshot.preferences.nextScheduledEpochMs)}
                </span>
              </div>
            </div>

            {snapshot.preferences.lastFailureReason && (
              <p className="text-[11.5px] text-[#E3B341]">
                Last skip/failure:{' '}
                {sanitizeDiagnosticText(snapshot.preferences.lastFailureReason)}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isPreview || prefsSaving}
                className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#1C2025] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {prefsSaving ? 'Saving...' : 'Save Preferences'}
              </button>
            </div>
          </form>

          {/* Storage, Recovery Journal & Reliability Notes */}
          <div className="p-4 rounded-[3px] bg-[#171A1E] border border-[#30363D] space-y-3 text-[12px]">
            <div className="flex items-center gap-2 pb-2 border-b border-[#30363D]">
              <HardDrive className="w-4 h-4 text-[#9AA3AD]" />
              <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                Storage &amp; Recovery Diagnostics
              </h2>
            </div>

            <div className="space-y-1.5">
              <p className="text-[#9AA3AD]">
                Backups directory:{' '}
                <span className="font-mono-tabular text-[#E6E8EB] break-all">
                  {snapshot.backupsDirectory}
                </span>
              </p>
              <p className="text-[#9AA3AD]">
                Pre-flight disk space check:{' '}
                <span className="text-[#E6E8EB]">
                  {snapshot.diskSpaceCheckSupported
                    ? 'Supported on this platform'
                    : 'Not available without extra OS crates — write errors and disk-full conditions are caught explicitly during backup/restore.'}
                </span>
              </p>
              <p className="text-[#9AA3AD]">
                Recovery journal status:{' '}
                <span className="text-[#E6E8EB]">{snapshot.recovery.summary}</span>
              </p>
              {snapshot.recovery.activeTransaction && (
                <div className="p-2.5 rounded-[3px] bg-[#101214] border border-[#30363D] font-mono-tabular text-[11px] text-[#9AA3AD] space-y-0.5 break-all">
                  <div>txId: {snapshot.recovery.activeTransaction.txId}</div>
                  <div>backupId: {snapshot.recovery.activeTransaction.backupId}</div>
                  <div>phase: {snapshot.recovery.activeTransaction.phase}</div>
                  <div>
                    stagingDir: {snapshot.recovery.activeTransaction.stagingDir}
                  </div>
                  {snapshot.recovery.activeTransaction.preservedOriginalDir && (
                    <div>
                      preservedOriginalDir:{' '}
                      {snapshot.recovery.activeTransaction.preservedOriginalDir}
                    </div>
                  )}
                </div>
              )}
              <p className="text-[11.5px] text-[#707984] pt-2 border-t border-[#30363D]">
                {snapshot.s08005Note}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Create Backup Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-backup-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
        >
          <form
            onSubmit={(e) => void handleSubmitCreate(e)}
            className="w-full max-w-md rounded-[3px] bg-[#171A1E] border border-[#30363D] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3
                id="create-backup-title"
                className="text-[15px] font-semibold text-[#E6E8EB]"
              >
                Create Verified Backup
              </h3>
              <button
                type="button"
                disabled={isBusy}
                aria-label="Close create backup dialog"
                onClick={() => setCreateOpen(false)}
                className="text-[#9AA3AD] hover:text-[#E6E8EB] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block">
              <span className="text-[12px] font-medium text-[#E6E8EB]">
                Optional label
              </span>
              <input
                type="text"
                maxLength={64}
                disabled={isBusy}
                value={createLabel}
                onChange={(e) => setCreateLabel(e.target.value)}
                placeholder="e.g., Before plugin update"
                className="mt-1 w-full px-2.5 py-1.5 rounded-[3px] text-[12.5px] bg-[#101214] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
              />
            </label>

            {snapshot?.serverRunning ? (
              <div className="p-3 rounded-[3px] bg-[#D29922]/10 border border-[#D29922]/35 space-y-2.5 text-[12px]">
                <p className="text-[#E3B341] font-medium">
                  Server is currently running
                </p>
                <p className="text-[#E6E8EB]">
                  To keep Minecraft world files consistent, SHADOW MC HOST will gracefully stop the server (never force-kill it), copy and verify every file with SHA-256, and leave it stopped unless you ask to restart.
                </p>
                <label className="flex items-start gap-2 text-[#E6E8EB]">
                  <input
                    type="checkbox"
                    checked={stopConfirmed}
                    onChange={(e) => setStopConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I understand the server will be gracefully stopped during this backup.
                  </span>
                </label>
                <label className="flex items-start gap-2 text-[#9AA3AD]">
                  <input
                    type="checkbox"
                    checked={restartAfter}
                    onChange={(e) => setRestartAfter(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>Restart the server automatically if verification succeeds</span>
                </label>
              </div>
            ) : (
              <p className="text-[12px] text-[#9AA3AD]">
                The server is stopped, so files will be snapshotted directly and verified with SHA-256 read-back checks.
              </p>
            )}

            {createError && (
              <p role="alert" className="text-[12px] text-[#FF7B72]">
                {createError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setCreateOpen(false)}
                className="px-3 py-1.5 rounded-[3px] text-[12px] bg-[#1C2025] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isBusy || (snapshot?.serverRunning ? !stopConfirmed : false)}
                className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#238636] hover:bg-[#2EA043] text-[#FFFFFF] disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {isBusy ? 'Working...' : 'Start Backup'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inspect Manifest Modal */}
      {inspectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="inspect-backup-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
        >
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-[3px] bg-[#171A1E] border border-[#30363D]">
            <div className="p-4 border-b border-[#30363D] flex items-center justify-between">
              <h3
                id="inspect-backup-title"
                className="text-[15px] font-semibold text-[#E6E8EB] truncate"
              >
                Backup Details — {inspectTarget.label}
              </h3>
              <button
                type="button"
                aria-label="Close backup details dialog"
                onClick={() => setInspectTarget(null)}
                className="text-[#9AA3AD] hover:text-[#E6E8EB]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 text-[12px]">
              {inspectLoading && (
                <p className="text-[#9AA3AD]">Loading manifest details...</p>
              )}
              {inspectError && (
                <p role="alert" className="text-[#FF7B72]">
                  {inspectError}
                </p>
              )}
              {inspectDetails && (
                <>
                  <div className="grid grid-cols-2 gap-2 text-[#9AA3AD] font-mono-tabular">
                    <div>ID: {inspectDetails.summary.backupId}</div>
                    <div>
                      Status:{' '}
                      {formatVerificationStatusLabel(
                        inspectDetails.verification.status,
                      )}
                    </div>
                    <div>
                      Files: {inspectDetails.summary.totalFileCount}
                    </div>
                    <div>
                      Size:{' '}
                      {formatBackupBytes(inspectDetails.summary.totalSizeBytes)}
                    </div>
                  </div>
                  {inspectDetails.manifestDigest && (
                    <p className="text-[11px] text-[#707984] font-mono-tabular break-all">
                      Manifest SHA-256: {inspectDetails.manifestDigest}
                    </p>
                  )}
                  <p className="text-[#E6E8EB]">
                    {inspectDetails.verification.summary}
                  </p>

                  {inspectDetails.previewEntries.length > 0 && (
                    <div className="border border-[#30363D] rounded-[3px] overflow-x-auto">
                      <table className="w-full text-left text-[11px] font-mono-tabular">
                        <thead className="bg-[#1C2025] text-[#9AA3AD]">
                          <tr>
                            <th className="px-2.5 py-1.5">Path</th>
                            <th className="px-2.5 py-1.5">Size</th>
                            <th className="px-2.5 py-1.5">SHA-256</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#30363D] text-[#E6E8EB]">
                          {inspectDetails.previewEntries.map((entry) => (
                            <tr key={entry.relativePath}>
                              <td className="px-2.5 py-1 break-all">
                                {entry.relativePath}
                              </td>
                              <td className="px-2.5 py-1 whitespace-nowrap">
                                {formatBackupBytes(entry.sizeBytes)}
                              </td>
                              <td className="px-2.5 py-1 text-[#707984] break-all">
                                {entry.sha256.slice(0, 16)}…
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {inspectDetails.previewTruncated && (
                    <p className="text-[11px] text-[#707984]">
                      Preview list is truncated; full manifest is verified on disk.
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Guided Restore Modal (locked while loading manifest or restoreInFlight) */}
      {restoreTarget && (() => {
        const restoreReady =
          !restoreLoading &&
          Boolean(restoreDetails?.manifestDigest) &&
          restoreDetails?.verification.status === 'verified' &&
          restoreError === null &&
          !restoreInFlight;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="restore-backup-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
          >
            <div className="w-full max-w-md rounded-[3px] bg-[#171A1E] border border-[#30363D] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3
                  id="restore-backup-title"
                  className="text-[15px] font-semibold text-[#E6E8EB]"
                >
                  Restore Backup — {restoreTarget.label}
                </h3>
                <button
                  type="button"
                  disabled={restoreInFlight}
                  aria-label="Close restore backup dialog"
                  onClick={() => {
                    restoreInspectSeqRef.current += 1;
                    setRestoreLoading(false);
                    setRestoreTarget(null);
                  }}
                  className="text-[#9AA3AD] hover:text-[#E6E8EB] disabled:opacity-40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 rounded-[3px] bg-[#58A6FF]/10 border border-[#58A6FF]/30 text-[12px] text-[#E6E8EB] space-y-1.5">
                <p className="flex items-center gap-1.5 font-medium text-[#58A6FF]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Transaction-Journaled Restore</span>
                </p>
                <p className="text-[#9AA3AD]">
                  SHADOW MC HOST will stage and verify all backup files before touching your live server folder, preserve your current server directory for rollback, and verify the committed files again before finishing.
                </p>
                <p className="font-mono-tabular text-[11px] text-[#9AA3AD]">
                  {restoreTarget.totalFileCount} files ·{' '}
                  {formatBackupBytes(restoreTarget.totalSizeBytes)} ·{' '}
                  {formatEpochTimestamp(restoreTarget.createdAtEpochMs)}
                </p>
              </div>

              {restoreLoading && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2 text-[12px] text-[#9AA3AD]"
                >
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Inspecting backup manifest and SHA-256 digest...</span>
                </div>
              )}

              {restoreInFlight && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-center gap-2 text-[12px] text-[#58A6FF]"
                >
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    Restore in progress — do not close this window until verification finishes.
                  </span>
                </div>
              )}

              <label className="flex items-start gap-2 text-[12px] text-[#E6E8EB]">
                <input
                  type="checkbox"
                  disabled={!restoreReady}
                  checked={restoreConfirmed}
                  onChange={(e) => setRestoreConfirmed(e.target.checked)}
                  className="mt-0.5 disabled:opacity-40"
                />
                <span className={!restoreReady ? 'opacity-60' : undefined}>
                  I confirm I want to restore this verified backup and replace the current server directory (the current data will be preserved during commit).
                </span>
              </label>

              {restoreError && (
                <p role="alert" className="text-[12px] text-[#FF7B72]">
                  {restoreError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={restoreInFlight}
                  onClick={() => {
                    restoreInspectSeqRef.current += 1;
                    setRestoreLoading(false);
                    setRestoreTarget(null);
                  }}
                  className="px-3 py-1.5 rounded-[3px] text-[12px] bg-[#1C2025] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!restoreConfirmed || !restoreReady}
                  onClick={() => void handleConfirmRestore()}
                  className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#58A6FF] text-[#101214] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {restoreInFlight ? 'Restoring...' : 'Confirm Restore'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Delete Backup Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-backup-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
        >
          <div className="w-full max-w-md rounded-[3px] bg-[#171A1E] border border-[#30363D] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3
                id="delete-backup-title"
                className="text-[15px] font-semibold text-[#E6E8EB]"
              >
                Delete Backup?
              </h3>
              <button
                type="button"
                aria-label="Close delete backup dialog"
                onClick={() => setDeleteTarget(null)}
                className="text-[#9AA3AD] hover:text-[#E6E8EB]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-[12.5px] text-[#9AA3AD]">
              This permanently removes{' '}
              <span className="text-[#E6E8EB] font-medium">
                {deleteTarget.label}
              </span>{' '}
              ({formatBackupBytes(deleteTarget.totalSizeBytes)}) from local backup storage.
            </p>

            <label className="flex items-start gap-2 text-[12px] text-[#E6E8EB]">
              <input
                type="checkbox"
                checked={deleteConfirmed}
                onChange={(e) => setDeleteConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              <span>I understand this backup cannot be recovered once deleted.</span>
            </label>

            {deleteError && (
              <p role="alert" className="text-[12px] text-[#FF7B72]">
                {deleteError}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3 py-1.5 rounded-[3px] text-[12px] bg-[#1C2025] text-[#E6E8EB] border border-[#30363D]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!deleteConfirmed || isBusy}
                onClick={() => void handleConfirmDelete()}
                className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#F85149] text-[#FFFFFF] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
