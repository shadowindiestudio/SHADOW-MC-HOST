import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  History,
  Info,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BEGINNER_SETTING_DEFINITIONS,
  BeginnerSettingDefinition,
  ConfigBackupEntry,
  PropertyUpdateItem,
  RestoreServerPropertiesResult,
  SaveServerPropertiesResult,
  ServerPropertiesSnapshot,
  SettingCategory,
  buildPropertyMapFromSnapshot,
  computePropertyDiff,
  formatBackupSize,
  formatBackupTimestamp,
  validatePropertyDraft,
  validatePropertyKey,
} from '../lib/serverConfig';
import {
  SaveInstanceStartupConfigPayload,
  SaveInstanceStartupConfigResult,
} from '../lib/startupConfig';
import {
  RuntimeMode,
  ServerConfigLoadState,
  ServerConfigRestoreState,
  ServerConfigSaveState,
  StartupConfigLoadState,
  StartupConfigSaveState,
} from '../lib/tauriBridge';
import { StartupSettingsSection } from './StartupSettingsSection';

type ConfigSubTab = 'beginner' | 'advanced' | 'backups' | 'startup';

export interface ServerConfigPanelProps {
  mode: RuntimeMode;
  instanceId: string;
  instanceName: string;
  serverRunning: boolean;
  configState: ServerConfigLoadState;
  saving?: boolean;
  restoring?: boolean;
  lastSaveResult?: SaveServerPropertiesResult | null;
  lastRestoreResult?: RestoreServerPropertiesResult | null;
  actionError?: string | null;
  onReloadConfig: (instanceId: string) => void | Promise<void>;
  onSaveConfig: (payload: {
    instanceId: string;
    updates: PropertyUpdateItem[];
    expectedFileSha256: string | null;
    userConfirmed: boolean;
  }) => Promise<ServerConfigSaveState | void>;
  onRestoreBackup: (payload: {
    instanceId: string;
    backupId: string;
    expectedFileSha256: string | null;
    userConfirmed: boolean;
  }) => Promise<ServerConfigRestoreState | void>;
  onClearActionFeedback?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  startupState?: StartupConfigLoadState;
  startupSaving?: boolean;
  startupLastSaveResult?: SaveInstanceStartupConfigResult | null;
  startupActionError?: string | null;
  onReloadStartupConfig?: (instanceId: string) => void | Promise<void>;
  onSaveStartupConfig?: (
    payload: SaveInstanceStartupConfigPayload,
  ) => Promise<StartupConfigSaveState | void>;
  onClearStartupFeedback?: () => void;
}

const CATEGORY_ORDER: readonly { id: SettingCategory; title: string; subtitle: string }[] = [
  {
    id: 'identity',
    title: 'Identity & World',
    subtitle: 'Server list description, default game mode, difficulty, and world selection.',
  },
  {
    id: 'players',
    title: 'Players & Safety',
    subtitle: 'Player capacity, combat, account verification, and spawn protection.',
  },
  {
    id: 'gameplay',
    title: 'Performance & Gameplay',
    subtitle: 'Chunk distances, mob spawning, and hardcore mode.',
  },
  {
    id: 'local_network',
    title: 'Local Port',
    subtitle:
      'Local listening port only. Router port forwarding and public internet exposure are intentionally not managed here.',
  },
];

function renderBeginnerControl(
  def: BeginnerSettingDefinition,
  value: string,
  disabled: boolean,
  error: string | null,
  onChange: (nextVal: string) => void,
) {
  const inputId = `cfg-beginner-${def.key}`;
  const baseClass = `w-full px-2.5 py-1.5 rounded-[3px] bg-[#171A1E] border text-[12px] text-[#E6E8EB] focus:outline-none focus:border-[#10B981] disabled:opacity-50 ${
    error ? 'border-[#F85149]' : 'border-[#30363D]'
  }`;

  if (def.inputType === 'boolean') {
    const enabled = value === 'true';
    return (
      <div className="flex items-center gap-2 shrink-0">
        <button
          id={inputId}
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={def.label}
          disabled={disabled}
          onClick={() => onChange(enabled ? 'false' : 'true')}
          className={`px-2.5 py-1 rounded-[3px] text-[11px] font-semibold border transition-colors disabled:opacity-50 ${
            enabled
              ? 'bg-[#10B981]/15 border-[#10B981]/50 text-[#34D399]'
              : 'bg-[#22272D] border-[#30363D] text-[#9AA3AD]'
          }`}
        >
          {enabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>
    );
  }

  if (def.inputType === 'select' && def.options) {
    return (
      <select
        id={inputId}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={`${baseClass} sm:max-w-[200px]`}
      >
        {!def.options.some((o) => o.value === value) && (
          <option value={value}>{value} (current)</option>
        )}
        {def.options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }

  if (def.inputType === 'number') {
    return (
      <input
        id={inputId}
        type="text"
        inputMode="numeric"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={`${baseClass} font-mono-tabular sm:max-w-[140px]`}
      />
    );
  }

  return (
    <input
      id={inputId}
      type="text"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      maxLength={def.maxLength ? def.maxLength + 10 : undefined}
      className={baseClass}
    />
  );
}

export const ServerConfigPanel: React.FC<ServerConfigPanelProps> = ({
  mode,
  instanceId,
  instanceName,
  serverRunning,
  configState,
  saving = false,
  restoring = false,
  lastSaveResult = null,
  lastRestoreResult = null,
  actionError = null,
  onReloadConfig,
  onSaveConfig,
  onRestoreBackup,
  onClearActionFeedback,
  onDirtyChange,
  startupState,
  startupSaving = false,
  startupLastSaveResult = null,
  startupActionError = null,
  onReloadStartupConfig,
  onSaveStartupConfig,
  onClearStartupFeedback,
}) => {
  const [subTab, setSubTab] = useState<ConfigSubTab>('beginner');
  const [draftMap, setDraftMap] = useState<Record<string, string>>({});
  const [advancedFilter, setAdvancedFilter] = useState('');
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newEntryError, setNewEntryError] = useState<string | null>(null);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<ConfigBackupEntry | null>(null);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [pendingReloadConfirm, setPendingReloadConfirm] = useState(false);
  const [startupDirty, setStartupDirty] = useState(false);
  const [pendingSubTabSwitch, setPendingSubTabSwitch] = useState<ConfigSubTab | null>(null);

  const snapshot: ServerPropertiesSnapshot | null = configState.snapshot;
  const baselineMap = useMemo(
    () => (snapshot ? buildPropertyMapFromSnapshot(snapshot) : {}),
    [snapshot],
  );
  const duplicateKeySet = useMemo(
    () => new Set(snapshot?.duplicateKeys ?? []),
    [snapshot],
  );
  const isMalformed = snapshot?.status === 'malformed';
  const isServerActive = Boolean(snapshot?.serverRunning || serverRunning);

  useEffect(() => {
    setDraftMap(baselineMap);
    setReviewConfirmed(false);
    setRestoreTarget(null);
    setRestoreConfirmed(false);
    setNewEntryError(null);
    setPendingReloadConfirm(false);
  }, [baselineMap, instanceId]);

  useEffect(() => {
    setSubTab('beginner');
    setAdvancedFilter('');
    setNewKey('');
    setNewValue('');
    setNewEntryError(null);
    setPendingReloadConfirm(false);
    setStartupDirty(false);
    setPendingSubTabSwitch(null);
  }, [instanceId]);

  const diffs = useMemo(
    () => computePropertyDiff(baselineMap, draftMap),
    [baselineMap, draftMap],
  );
  const isDirty = mode === 'tauri-desktop' && snapshot !== null && diffs.length > 0;
  const anyDirty = isDirty || (mode === 'tauri-desktop' && startupDirty);

  useEffect(() => {
    onDirtyChange?.(anyDirty);
  }, [anyDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const validationErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    for (const diff of diffs) {
      const err = validatePropertyDraft(diff.key, diff.after);
      if (err) {
        errors[diff.key] = err;
      } else if (duplicateKeySet.has(diff.key)) {
        errors[diff.key] =
          'This key appears multiple times in server.properties and cannot be updated automatically.';
      }
    }
    return errors;
  }, [diffs, duplicateKeySet]);

  const hasValidationErrors = Object.keys(validationErrors).length > 0;
  const canSubmitSave =
    mode === 'tauri-desktop' &&
    snapshot !== null &&
    !isMalformed &&
    diffs.length > 0 &&
    !hasValidationErrors &&
    reviewConfirmed &&
    !saving &&
    !restoring;

  const setDraftValue = (key: string, value: string) => {
    setDraftMap((prev) => ({ ...prev, [key]: value }));
    setReviewConfirmed(false);
    onClearActionFeedback?.();
  };

  const handleAddAdvancedProperty = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedKey = newKey.trim();
    const keyErr = validatePropertyKey(trimmedKey);
    if (keyErr) {
      setNewEntryError(keyErr);
      return;
    }
    if (trimmedKey in draftMap) {
      setNewEntryError(
        `Property '${trimmedKey}' already exists. Edit it directly in the list below.`,
      );
      return;
    }
    const valErr = validatePropertyDraft(trimmedKey, newValue);
    if (valErr) {
      setNewEntryError(valErr);
      return;
    }
    setNewEntryError(null);
    setDraftValue(trimmedKey, newValue);
    setNewKey('');
    setNewValue('');
  };

  const handleDiscard = () => {
    setDraftMap(baselineMap);
    setReviewConfirmed(false);
    setNewEntryError(null);
    onClearActionFeedback?.();
  };

  const handleSave = async () => {
    if (!canSubmitSave || !snapshot) {
      return;
    }
    const updates: PropertyUpdateItem[] = diffs.map((d) => ({
      key: d.key,
      value: d.after,
    }));
    await onSaveConfig({
      instanceId,
      updates,
      expectedFileSha256: snapshot.fileSha256,
      userConfirmed: true,
    });
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget || !restoreConfirmed || restoring || mode !== 'tauri-desktop') {
      return;
    }
    const outcome = await onRestoreBackup({
      instanceId,
      backupId: restoreTarget.backupId,
      expectedFileSha256: snapshot?.fileSha256 ?? null,
      userConfirmed: true,
    });
    if (outcome && outcome.error) {
      setRestoreConfirmed(false);
      return;
    }
    setRestoreTarget(null);
    setRestoreConfirmed(false);
  };

  const handleRequestReload = () => {
    if (isDirty) {
      setPendingReloadConfirm(true);
      return;
    }
    void onReloadConfig(instanceId);
  };

  const allAdvancedKeys = useMemo(() => {
    const keys = Array.from(new Set([...Object.keys(baselineMap), ...Object.keys(draftMap)]));
    keys.sort();
    const q = advancedFilter.trim().toLowerCase();
    if (!q) {
      return keys;
    }
    return keys.filter((k) => {
      const val = draftMap[k] ?? baselineMap[k] ?? '';
      return k.toLowerCase().includes(q) || val.toLowerCase().includes(q);
    });
  }, [baselineMap, draftMap, advancedFilter]);

  if (mode !== 'tauri-desktop') {
    return (
      <div className="space-y-3 text-[12px]">
        <div
          role="tablist"
          aria-label="Configuration sections"
          className="flex flex-wrap items-center gap-1 border-b border-[#262B31] pb-2"
        >
          {(
            [
              { id: 'beginner', label: 'Beginner Settings', icon: SlidersHorizontal },
              { id: 'advanced', label: 'Advanced Properties', icon: Settings2 },
              { id: 'backups', label: 'Backups (0)', icon: History },
              { id: 'startup', label: 'Startup & Memory', icon: Cpu },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = subTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium border transition-colors ${
                  active
                    ? 'bg-[#22272D] border-[#10B981]/50 text-[#E6E8EB]'
                    : 'bg-transparent border-transparent text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#171A1E]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {subTab === 'startup' ? (
          <StartupSettingsSection
            mode={mode}
            instanceId={instanceId}
            instanceName={instanceName}
            serverRunning={isServerActive}
            startupState={
              startupState ?? {
                mode,
                loading: false,
                snapshot: null,
                error: null,
              }
            }
            saving={false}
            lastSaveResult={null}
            actionError={null}
            onReloadStartupConfig={(id) => onReloadStartupConfig?.(id)}
            onSaveStartupConfig={async (payload) => onSaveStartupConfig?.(payload)}
            onClearFeedback={onClearStartupFeedback}
            onDirtyChange={setStartupDirty}
          />
        ) : (
          <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-4 space-y-2.5 text-[12px]">
            <div className="flex items-start gap-2.5">
              <Info className="w-4 h-4 text-[#9AA3AD] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-[13px] font-semibold text-[#E6E8EB]">
                  Server Configuration Requires Desktop Runtime
                </h3>
                <p className="text-[#9AA3AD] leading-relaxed">
                  Reading, validating, backing up, and writing{' '}
                  <span className="font-mono-tabular text-[#E6E8EB]">
                    server/server.properties
                  </span>{' '}
                  for <span className="text-[#E6E8EB] font-medium">{instanceName}</span>{' '}
                  executes through the Rust backend inside the Windows Tauri desktop
                  application. Browser preview never modifies or simulates server files on
                  disk.
                </p>
              </div>
            </div>
            <div className="pt-2 border-t border-[#262B31] text-[11px] text-[#707984]">
              This tab manages local <span className="font-mono-tabular">server.properties</span>{' '}
              editing with automatic non-overwriting backups. Read-only connection guidance is
              available in the Connectivity Assistant module.
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 text-[12px]">
      {/* Header & Reload */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#262B31]">
        <div className="min-w-0">
          <h3 className="text-[13px] font-semibold text-[#E6E8EB] flex items-center gap-1.5">
            <Settings2 className="w-4 h-4 text-[#10B981] shrink-0" />
            <span>server.properties Configuration</span>
          </h3>
          <p className="text-[11px] text-[#9AA3AD]">
            {snapshot?.status === 'present' &&
              `${snapshot.properties.length} properties loaded · ${snapshot.backups.length} backup(s) saved`}
            {snapshot?.status === 'missing' &&
              'server.properties has not been created yet. Saving creates it safely.'}
            {snapshot?.status === 'malformed' &&
              'File contains malformed lines — editing disabled until restored or fixed.'}
            {!snapshot && configState.loading && 'Loading server.properties...'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRequestReload}
          disabled={configState.loading || saving || restoring}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${configState.loading ? 'animate-spin' : ''}`}
          />
          <span>Reload</span>
        </button>
      </div>

      {pendingReloadConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cfg-reload-confirm-title"
          className="rounded-[3px] border border-[#F59E0B]/50 bg-[#1A1610] p-3 flex flex-wrap items-center justify-between gap-3 text-[11px]"
        >
          <div className="space-y-0.5 text-[#FCD34D]">
            <div id="cfg-reload-confirm-title" className="font-semibold">
              Discard {diffs.length} unsaved change(s) and reload?
            </div>
            <p className="text-[#E5C97B]">
              Reloading replaces your current edits with the latest values from disk.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPendingReloadConfirm(false)}
              className="px-2.5 py-1 rounded-[3px] bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
            >
              Keep Editing
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingReloadConfirm(false);
                void onReloadConfig(instanceId);
              }}
              className="px-2.5 py-1 rounded-[3px] font-semibold bg-[#F59E0B] hover:bg-[#D97706] text-[#101214]"
            >
              Discard &amp; Reload
            </button>
          </div>
        </div>
      )}

      {/* Restart-Required Notice */}
      {isServerActive && (
        <div
          role="status"
          className="rounded-[3px] border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 py-2 flex items-start gap-2 text-[11px] text-[#FCD34D]"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F59E0B]" />
          <p>
            This server is currently running. Saved configuration changes are written to
            disk safely and will apply the next time you restart the server.
          </p>
        </div>
      )}

      {/* Load or Action Errors */}
      {configState.error && (
        <div
          role="alert"
          className="rounded-[3px] border border-[#F85149]/50 bg-[#F85149]/10 px-3 py-2 flex items-start gap-2 text-[11px] text-[#FCA5A5]"
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F85149]" />
          <p>{configState.error.message}</p>
        </div>
      )}
      {actionError && (
        <div
          role="alert"
          className="rounded-[3px] border border-[#F85149]/50 bg-[#F85149]/10 px-3 py-2 flex items-start gap-2 text-[11px] text-[#FCA5A5]"
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F85149]" />
          <p>{actionError}</p>
        </div>
      )}

      {/* Save / Restore Confirmation Banners */}
      {lastSaveResult && (
        <div
          role="status"
          className="rounded-[3px] border border-[#10B981]/40 bg-[#10B981]/10 px-3 py-2 flex items-start gap-2 text-[11px] text-[#6EE7B7]"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#10B981]" />
          <div className="space-y-0.5 min-w-0">
            <p className="font-medium">{lastSaveResult.summary}</p>
            {lastSaveResult.backupCreated && (
              <p className="font-mono-tabular text-[10px] text-[#9AA3AD] break-all">
                Backup saved: {lastSaveResult.backupCreated.backupId}
              </p>
            )}
          </div>
        </div>
      )}

      {lastRestoreResult && (
        <div
          role="status"
          className="rounded-[3px] border border-[#10B981]/40 bg-[#10B981]/10 px-3 py-2 flex items-start gap-2 text-[11px] text-[#6EE7B7]"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#10B981]" />
          <div className="space-y-0.5 min-w-0">
            <p className="font-medium">{lastRestoreResult.summary}</p>
            {lastRestoreResult.preRestoreBackup && (
              <p className="font-mono-tabular text-[10px] text-[#9AA3AD] break-all">
                Previous file preserved as: {lastRestoreResult.preRestoreBackup.backupId}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Malformed / Duplicate Key Warnings */}
      {snapshot && isMalformed && (
        <div
          role="alert"
          className="rounded-[3px] border border-[#F85149]/50 bg-[#F85149]/10 p-3 space-y-1.5 text-[11px] text-[#FCA5A5]"
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <ShieldAlert className="w-4 h-4 text-[#F85149] shrink-0" />
            <span>Malformed server.properties detected — saving is blocked</span>
          </div>
          <p className="text-[#E6E8EB]/90">
            To avoid losing custom lines or comments, SHADOW MC HOST will not overwrite a
            malformed file automatically. Restore a clean backup in the Backups tab or
            fix the listed line(s) manually.
          </p>
          <ul className="list-disc pl-5 space-y-0.5 font-mono-tabular text-[10px]">
            {snapshot.malformedLines.map((issue, idx) => (
              <li key={`${issue.lineNumber ?? 'x'}-${idx}`}>{issue.message}</li>
            ))}
          </ul>
        </div>
      )}

      {snapshot && snapshot.duplicateKeys.length > 0 && (
        <div
          role="status"
          className="rounded-[3px] border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-2.5 text-[11px] text-[#FCD34D] space-y-1"
        >
          <p className="font-medium">
            Duplicate property key(s) detected: {snapshot.duplicateKeys.join(', ')}
          </p>
          <p className="text-[#9AA3AD]">
            Those entries are locked read-only so duplicate values are never silently
            dropped. All other properties remain safely editable.
          </p>
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div
        role="tablist"
        aria-label="Configuration sections"
        className="flex flex-wrap items-center gap-1 border-b border-[#262B31] pb-2"
      >
        {(
          [
            { id: 'beginner', label: 'Beginner Settings', icon: SlidersHorizontal },
            { id: 'advanced', label: 'Advanced Properties', icon: Settings2 },
            {
              id: 'backups',
              label: `Backups (${snapshot?.backups.length ?? 0})`,
              icon: History,
            },
            { id: 'startup', label: 'Startup & Memory', icon: Cpu },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                if (id === subTab) {
                  return;
                }
                if (subTab === 'startup' && startupDirty) {
                  setPendingSubTabSwitch(id);
                  return;
                }
                setSubTab(id);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium border transition-colors ${
                active
                  ? 'bg-[#22272D] border-[#10B981]/50 text-[#E6E8EB]'
                  : 'bg-transparent border-transparent text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#171A1E]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {pendingSubTabSwitch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cfg-startup-subtab-confirm-title"
          className="rounded-[3px] border border-[#F59E0B]/50 bg-[#1A1610] p-3 flex flex-wrap items-center justify-between gap-3 text-[11px]"
        >
          <div className="space-y-0.5 text-[#FCD34D]">
            <div id="cfg-startup-subtab-confirm-title" className="font-semibold">
              Discard unsaved Startup &amp; Memory changes?
            </div>
            <p className="text-[#E5C97B]">
              Switching tabs will discard your pending memory and JVM argument edits.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPendingSubTabSwitch(null)}
              className="px-2.5 py-1 rounded-[3px] bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
            >
              Keep Editing
            </button>
            <button
              type="button"
              onClick={() => {
                const target = pendingSubTabSwitch;
                setPendingSubTabSwitch(null);
                setStartupDirty(false);
                setSubTab(target);
              }}
              className="px-2.5 py-1 rounded-[3px] font-semibold bg-[#F59E0B] hover:bg-[#D97706] text-[#101214]"
            >
              Discard &amp; Switch
            </button>
          </div>
        </div>
      )}

      {/* Startup & Memory Tab (Stage 09 — logically separate from server.properties) */}
      {subTab === 'startup' && (
        <StartupSettingsSection
          mode={mode}
          instanceId={instanceId}
          instanceName={instanceName}
          serverRunning={isServerActive}
          startupState={
            startupState ?? {
              mode,
              loading: false,
              snapshot: null,
              error: null,
            }
          }
          saving={startupSaving}
          lastSaveResult={startupLastSaveResult}
          actionError={startupActionError}
          onReloadStartupConfig={(id) => onReloadStartupConfig?.(id)}
          onSaveStartupConfig={async (payload) => onSaveStartupConfig?.(payload)}
          onClearFeedback={onClearStartupFeedback}
          onDirtyChange={setStartupDirty}
        />
      )}

      {/* Loading placeholder */}
      {subTab !== 'startup' && configState.loading && !snapshot && (
        <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-6 text-center text-[#9AA3AD]">
          Loading configuration from managed server folder...
        </div>
      )}

      {/* Beginner Settings Tab */}
      {snapshot && subTab === 'beginner' && (
        <div className="space-y-4">
          {CATEGORY_ORDER.map((cat) => {
            const defs = BEGINNER_SETTING_DEFINITIONS.filter((d) => d.category === cat.id);
            return (
              <section
                key={cat.id}
                className="rounded-[3px] border border-[#30363D] bg-[#121518] overflow-hidden"
              >
                <div className="px-3.5 py-2 border-b border-[#262B31] bg-[#171A1E]">
                  <h4 className="text-[12px] font-semibold text-[#E6E8EB]">
                    {cat.title}
                  </h4>
                  <p className="text-[11px] text-[#9AA3AD]">{cat.subtitle}</p>
                </div>

                <div className="divide-y divide-[#262B31]">
                  {defs.map((def) => {
                    const isDuplicate = duplicateKeySet.has(def.key);
                    const disabled = isMalformed || isDuplicate || saving || restoring;
                    const value = draftMap[def.key] ?? def.defaultValue;
                    const err = validationErrors[def.key] ?? null;
                    const isModified =
                      (def.key in baselineMap && baselineMap[def.key] !== draftMap[def.key]) ||
                      (!(def.key in baselineMap) && def.key in draftMap);

                    return (
                      <div key={def.key} className="px-3.5 py-2.5 space-y-1.5">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <label
                                htmlFor={`cfg-beginner-${def.key}`}
                                className="text-[12px] font-medium text-[#E6E8EB]"
                              >
                                {def.label}
                              </label>
                              <span className="text-[10px] font-mono-tabular text-[#707984]">
                                {def.key}
                              </span>
                              {isModified && (
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-[2px] bg-[#10B981]/15 text-[#34D399] border border-[#10B981]/30">
                                  Modified
                                </span>
                              )}
                              {isDuplicate && (
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-[2px] bg-[#F59E0B]/15 text-[#FCD34D] border border-[#F59E0B]/30">
                                  Duplicate — locked
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#9AA3AD] leading-snug">
                              {def.description}
                            </p>
                          </div>

                          <div className="sm:w-[220px] flex sm:justify-end">
                            {renderBeginnerControl(def, value, disabled, err, (nextVal) =>
                              setDraftValue(def.key, nextVal),
                            )}
                          </div>
                        </div>

                        {def.warningNote && (
                          <p className="text-[11px] text-[#F59E0B]/90 flex items-start gap-1.5">
                            <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{def.warningNote}</span>
                          </p>
                        )}
                        {err && (
                          <p className="text-[11px] text-[#F85149]" role="alert">
                            {err}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Advanced Properties Tab */}
      {snapshot && subTab === 'advanced' && (
        <div className="space-y-3">
          <div className="rounded-[3px] border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-3 py-2 flex items-start gap-2 text-[11px] text-[#FCD34D]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F59E0B]" />
            <p>
              Advanced editor shows all keys in{' '}
              <span className="font-mono-tabular">server.properties</span>, including
              unknown plugin or PaperMC settings. Existing comments and untouched entries
              are preserved verbatim on save.
            </p>
          </div>

          {/* Search filter */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#707984] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Filter properties"
              value={advancedFilter}
              onChange={(e) => setAdvancedFilter(e.target.value)}
              placeholder="Filter by key or value..."
              className="w-full pl-8 pr-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[12px] text-[#E6E8EB] focus:outline-none focus:border-[#10B981]"
            />
          </div>

          {/* All properties table */}
          <div className="rounded-[3px] border border-[#30363D] bg-[#121518] divide-y divide-[#262B31]">
            {allAdvancedKeys.length === 0 ? (
              <div className="p-4 text-center text-[11px] text-[#9AA3AD]">
                No properties match your filter.
              </div>
            ) : (
              allAdvancedKeys.map((key) => {
                const value = draftMap[key] ?? '';
                const isDuplicate = duplicateKeySet.has(key);
                const disabled = isMalformed || isDuplicate || saving || restoring;
                const err = validationErrors[key] ?? null;
                const existed = key in baselineMap;
                const modified = !existed || baselineMap[key] !== value;

                return (
                  <div key={key} className="px-3 py-2 space-y-1">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <div className="sm:w-[44%] min-w-0 flex flex-wrap items-center gap-1.5">
                        <label
                          htmlFor={`cfg-adv-${key}`}
                          className="font-mono-tabular text-[11px] text-[#E6E8EB] break-all"
                        >
                          {key}
                        </label>
                        {isDuplicate && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-[2px] bg-[#F59E0B]/15 text-[#FCD34D] border border-[#F59E0B]/30">
                            Duplicate
                          </span>
                        )}
                        {!existed && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-[2px] bg-[#10B981]/15 text-[#34D399] border border-[#10B981]/30">
                            New
                          </span>
                        )}
                        {existed && modified && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-[2px] bg-[#10B981]/15 text-[#34D399] border border-[#10B981]/30">
                            Changed
                          </span>
                        )}
                      </div>
                      <input
                        id={`cfg-adv-${key}`}
                        type="text"
                        value={value}
                        disabled={disabled}
                        onChange={(e) => setDraftValue(key, e.target.value)}
                        className={`flex-1 min-w-0 px-2.5 py-1 rounded-[3px] bg-[#171A1E] border font-mono-tabular text-[11px] text-[#E6E8EB] focus:outline-none focus:border-[#10B981] disabled:opacity-50 ${
                          err ? 'border-[#F85149]' : 'border-[#30363D]'
                        }`}
                      />
                    </div>
                    {err && (
                      <p className="text-[11px] text-[#F85149]" role="alert">
                        {err}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Add new property form */}
          <form
            onSubmit={handleAddAdvancedProperty}
            className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-3 space-y-2"
          >
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#9AA3AD]">
              Add Custom Property
            </h4>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                aria-label="New property key"
                value={newKey}
                disabled={isMalformed || saving || restoring}
                onChange={(e) => {
                  setNewKey(e.target.value);
                  setNewEntryError(null);
                }}
                placeholder="property-key"
                className="sm:w-[40%] px-2.5 py-1.5 rounded-[3px] bg-[#121518] border border-[#30363D] font-mono-tabular text-[11px] text-[#E6E8EB] focus:outline-none focus:border-[#10B981]"
              />
              <input
                type="text"
                aria-label="New property value"
                value={newValue}
                disabled={isMalformed || saving || restoring}
                onChange={(e) => {
                  setNewValue(e.target.value);
                  setNewEntryError(null);
                }}
                placeholder="value"
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-[3px] bg-[#121518] border border-[#30363D] font-mono-tabular text-[11px] text-[#E6E8EB] focus:outline-none focus:border-[#10B981]"
              />
              <button
                type="submit"
                disabled={isMalformed || saving || restoring}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Stage Property</span>
              </button>
            </div>
            {newEntryError && (
              <p className="text-[11px] text-[#F85149]" role="alert">
                {newEntryError}
              </p>
            )}
          </form>
        </div>
      )}

      {/* Backups Tab */}
      {snapshot && subTab === 'backups' && (
        <div className="space-y-3">
          <p className="text-[11px] text-[#9AA3AD] leading-relaxed">
            Every save creates a unique, non-overwriting backup of your previous{' '}
            <span className="font-mono-tabular text-[#E6E8EB]">server.properties</span>{' '}
            inside this instance&apos;s managed backups folder. Restoring also backs up
            your current file first.
          </p>

          {snapshot.backups.length === 0 ? (
            <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-5 text-center space-y-1">
              <History className="w-5 h-5 text-[#707984] mx-auto" />
              <p className="text-[12px] font-medium text-[#E6E8EB]">
                No configuration backups yet
              </p>
              <p className="text-[11px] text-[#9AA3AD]">
                Backups appear automatically the first time you save changes to an
                existing <span className="font-mono-tabular">server.properties</span> file.
              </p>
            </div>
          ) : (
            <div className="rounded-[3px] border border-[#30363D] bg-[#121518] divide-y divide-[#262B31]">
              {snapshot.backups.map((backup) => (
                <div
                  key={backup.backupId}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-mono-tabular text-[11px] text-[#E6E8EB] break-all">
                      {backup.backupId}
                    </p>
                    <p className="text-[10px] text-[#9AA3AD] font-mono-tabular">
                      {formatBackupTimestamp(backup.createdAtEpochMs)} ·{' '}
                      {formatBackupSize(backup.sizeBytes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={saving || restoring}
                    onClick={() => {
                      setRestoreTarget(backup);
                      setRestoreConfirmed(false);
                      onClearActionFeedback?.();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40 shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore</span>
                  </button>
                </div>
              ))}
            </div>
          )}

          {restoreTarget && (
            <div
              role="dialog"
              aria-labelledby="restore-backup-heading"
              className="rounded-[3px] border border-[#F59E0B]/45 bg-[#171A1E] p-3.5 space-y-2.5"
            >
              <h4
                id="restore-backup-heading"
                className="text-[12px] font-semibold text-[#FCD34D] flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Confirm Configuration Restore</span>
              </h4>
              <p className="text-[11px] text-[#E6E8EB] leading-relaxed">
                Restoring{' '}
                <span className="font-mono-tabular break-all">
                  {restoreTarget.backupId}
                </span>{' '}
                will preserve your current{' '}
                <span className="font-mono-tabular">server.properties</span> as a new
                backup first, then replace it with this snapshot.
                {isServerActive
                  ? ' Restart the server afterwards for changes to take effect.'
                  : ''}
              </p>
              <label className="flex items-start gap-2 text-[11px] text-[#E6E8EB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={restoreConfirmed}
                  onChange={(e) => setRestoreConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[#10B981]"
                />
                <span>
                  I confirm restoring this backup over my current server.properties.
                </span>
              </label>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#262B31]">
                <button
                  type="button"
                  onClick={() => {
                    setRestoreTarget(null);
                    setRestoreConfirmed(false);
                  }}
                  disabled={restoring}
                  className="px-3 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!restoreConfirmed || restoring}
                  onClick={() => void handleConfirmRestore()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[11px] font-semibold bg-[#10B981] hover:bg-[#059669] text-[#0B0D0F] disabled:opacity-40"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{restoring ? 'Restoring...' : 'Restore Backup'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Diff Review & Explicit Save Panel */}
      {snapshot && diffs.length > 0 && subTab !== 'backups' && subTab !== 'startup' && (
        <section
          aria-label="Review pending configuration changes"
          className="rounded-[3px] border border-[#10B981]/40 bg-[#171A1E] p-3.5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[12px] font-semibold text-[#E6E8EB]">
              Pending Changes ({diffs.length})
            </h4>
            <button
              type="button"
              onClick={handleDiscard}
              disabled={saving || restoring}
              className="text-[11px] text-[#9AA3AD] hover:text-[#E6E8EB] underline-offset-2 hover:underline"
            >
              Discard Changes
            </button>
          </div>

          <div className="overflow-x-auto rounded-[3px] border border-[#262B31] bg-[#121518]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#1A1E24] text-[#9AA3AD] border-b border-[#262B31]">
                <tr>
                  <th className="px-2.5 py-1.5 font-medium">Property</th>
                  <th className="px-2.5 py-1.5 font-medium">Current</th>
                  <th className="px-2.5 py-1.5 font-medium">New</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262B31] font-mono-tabular">
                {diffs.map((diff) => (
                  <tr key={diff.key}>
                    <td className="px-2.5 py-1.5 text-[#E6E8EB] align-top">
                      <div>{diff.label}</div>
                      {diff.label !== diff.key && (
                        <div className="text-[10px] text-[#707984]">{diff.key}</div>
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-[#9AA3AD] break-all align-top">
                      {diff.isNew ? (
                        <span className="text-[#707984] italic">not set</span>
                      ) : diff.before === '' ? (
                        <span className="text-[#707984] italic">empty</span>
                      ) : (
                        diff.before
                      )}
                    </td>
                    <td
                      className={`px-2.5 py-1.5 break-all align-top ${
                        validationErrors[diff.key] ? 'text-[#F85149]' : 'text-[#34D399]'
                      }`}
                    >
                      {diff.after === '' ? (
                        <span className="italic opacity-75">empty</span>
                      ) : (
                        diff.after
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {hasValidationErrors && (
            <p className="text-[11px] text-[#F85149]" role="alert">
              Fix the highlighted validation error(s) above before saving.
            </p>
          )}

          <label className="flex items-start gap-2 text-[11px] text-[#E6E8EB] cursor-pointer">
            <input
              type="checkbox"
              checked={reviewConfirmed}
              disabled={isMalformed || hasValidationErrors || saving || restoring}
              onChange={(e) => setReviewConfirmed(e.target.checked)}
              className="mt-0.5 accent-[#10B981]"
            />
            <span>
              I reviewed these {diffs.length} change(s) and understand a backup of the
              existing file will be created before saving.
              {isServerActive ? ' Restart is required for changes to apply.' : ''}
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-[#262B31]">
            <button
              type="button"
              onClick={handleDiscard}
              disabled={saving || restoring}
              className="px-3 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSubmitSave}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[11px] font-semibold bg-[#10B981] hover:bg-[#059669] text-[#0B0D0F] disabled:opacity-40"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
