import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Info,
  RefreshCw,
  Save,
  ShieldAlert,
  Sliders,
} from 'lucide-react';
import {
  MAX_MEMORY_MB,
  MIN_MEMORY_MB,
  parseAndValidateMemoryDraftStrings,
} from '../lib/instances';
import {
  BALANCED_PRESET_FLAGS,
  DEFAULT_PRESET_DESCRIPTORS,
  InstanceStartupConfigSnapshot,
  SaveInstanceStartupConfigPayload,
  SaveInstanceStartupConfigResult,
  StartupPreset,
  assessHostMemoryWarning,
  buildEffectiveLaunchArgs,
  formatMiBAsGiB,
  getEffectiveJvmFlags,
  parseJvmArgsText,
  validateJvmArgsList,
} from '../lib/startupConfig';
import {
  RuntimeMode,
  StartupConfigLoadState,
  StartupConfigSaveState,
} from '../lib/tauriBridge';

export interface StartupSettingsSectionProps {
  mode: RuntimeMode;
  instanceId: string;
  instanceName: string;
  serverRunning: boolean;
  startupState: StartupConfigLoadState;
  saving?: boolean;
  lastSaveResult?: SaveInstanceStartupConfigResult | null;
  actionError?: string | null;
  onReloadStartupConfig: (instanceId: string) => void | Promise<void>;
  onSaveStartupConfig: (
    payload: SaveInstanceStartupConfigPayload,
  ) => Promise<StartupConfigSaveState | void>;
  onClearFeedback?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const MEMORY_QUICK_PRESETS: readonly { label: string; minMb: number; maxMb: number }[] = [
  { label: '1–2 GiB', minMb: 1024, maxMb: 2048 },
  { label: '2–4 GiB', minMb: 2048, maxMb: 4096 },
  { label: '4–6 GiB', minMb: 4096, maxMb: 6144 },
  { label: '4–8 GiB', minMb: 4096, maxMb: 8192 },
];

export const StartupSettingsSection: React.FC<StartupSettingsSectionProps> = ({
  mode,
  instanceId,
  instanceName,
  serverRunning,
  startupState,
  saving = false,
  lastSaveResult = null,
  actionError = null,
  onReloadStartupConfig,
  onSaveStartupConfig,
  onClearFeedback,
  onDirtyChange,
}) => {
  const snapshot: InstanceStartupConfigSnapshot | null = startupState.snapshot;

  const [minDraft, setMinDraft] = useState('1024');
  const [maxDraft, setMaxDraft] = useState('2048');
  const [preset, setPreset] = useState<StartupPreset>('conservative');
  const [customArgsText, setCustomArgsText] = useState('');
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [pendingReloadConfirm, setPendingReloadConfirm] = useState(false);

  useEffect(() => {
    if (!snapshot) {
      return;
    }
    setMinDraft(String(snapshot.memoryMinMb));
    setMaxDraft(String(snapshot.memoryMaxMb));
    setPreset(snapshot.startupPreset);
    setCustomArgsText(snapshot.jvmArgs.join(' '));
    setReviewConfirmed(false);
    setPendingReloadConfirm(false);
  }, [snapshot, instanceId]);

  const parsedMemory = useMemo(
    () => parseAndValidateMemoryDraftStrings(minDraft, maxDraft),
    [minDraft, maxDraft],
  );

  const parsedCustomArgs = useMemo(
    () => parseJvmArgsText(customArgsText),
    [customArgsText],
  );

  const customArgsValidation = useMemo(() => {
    if (preset !== 'custom') {
      return { valid: true, args: [] as string[], error: null as string | null };
    }
    return validateJvmArgsList(parsedCustomArgs);
  }, [preset, parsedCustomArgs]);

  const effectiveCustomArgs =
    preset === 'custom' ? parsedCustomArgs : [];

  const baselineArgs = snapshot?.jvmArgs ?? [];
  const hasChanges = useMemo(() => {
    if (!snapshot) {
      return false;
    }
    const minChanged = minDraft.trim() !== String(snapshot.memoryMinMb);
    const maxChanged = maxDraft.trim() !== String(snapshot.memoryMaxMb);
    const presetChanged = preset !== snapshot.startupPreset;
    const argsChanged =
      preset === 'custom' &&
      (parsedCustomArgs.length !== baselineArgs.length ||
        parsedCustomArgs.some((arg, i) => arg !== baselineArgs[i]));
    return minChanged || maxChanged || presetChanged || argsChanged;
  }, [snapshot, minDraft, maxDraft, preset, parsedCustomArgs, baselineArgs]);

  const isDirty = mode === 'tauri-desktop' && snapshot !== null && hasChanges;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const hostMemoryWarning = useMemo(() => {
    if (!parsedMemory.valid || parsedMemory.maxMb === null) {
      return null;
    }
    return assessHostMemoryWarning(parsedMemory.maxMb, snapshot?.hostMemory ?? null);
  }, [parsedMemory, snapshot?.hostMemory]);

  const presets = snapshot?.presets.length
    ? snapshot.presets
    : DEFAULT_PRESET_DESCRIPTORS;

  const previewJarName = snapshot?.serverJarName ?? 'paper.jar';
  const effectiveFlags = useMemo(
    () => getEffectiveJvmFlags(preset, effectiveCustomArgs),
    [preset, effectiveCustomArgs],
  );

  const previewArgs = useMemo(() => {
    const minVal = parsedMemory.minMb ?? snapshot?.memoryMinMb ?? 1024;
    const maxVal = parsedMemory.maxMb ?? snapshot?.memoryMaxMb ?? 2048;
    return buildEffectiveLaunchArgs(
      minVal,
      maxVal,
      preset,
      effectiveCustomArgs,
      previewJarName,
    );
  }, [parsedMemory, snapshot, preset, effectiveCustomArgs, previewJarName]);

  const isServerActive = Boolean(snapshot?.serverRunning || serverRunning);
  const canSubmit =
    mode === 'tauri-desktop' &&
    snapshot !== null &&
    hasChanges &&
    parsedMemory.valid &&
    customArgsValidation.valid &&
    reviewConfirmed &&
    !saving;

  const handleDiscard = () => {
    if (!snapshot) {
      return;
    }
    setMinDraft(String(snapshot.memoryMinMb));
    setMaxDraft(String(snapshot.memoryMaxMb));
    setPreset(snapshot.startupPreset);
    setCustomArgsText(snapshot.jvmArgs.join(' '));
    setReviewConfirmed(false);
    setPendingReloadConfirm(false);
    onClearFeedback?.();
  };

  const handleSave = async () => {
    if (!canSubmit || !snapshot || parsedMemory.minMb === null || parsedMemory.maxMb === null) {
      return;
    }
    const outcome = await onSaveStartupConfig({
      instanceId,
      memoryMinMb: parsedMemory.minMb,
      memoryMaxMb: parsedMemory.maxMb,
      startupPreset: preset,
      jvmArgs: preset === 'custom' ? customArgsValidation.args : [],
      expectedUpdatedAtEpochMs: snapshot.updatedAtEpochMs,
      userConfirmed: true,
    });
    if (outcome && outcome.error) {
      setReviewConfirmed(false);
    }
  };

  const pendingChangesSummary = useMemo(() => {
    if (!snapshot) {
      return [] as { label: string; before: string; after: string }[];
    }
    const items: { label: string; before: string; after: string }[] = [];
    if (minDraft.trim() !== String(snapshot.memoryMinMb)) {
      items.push({
        label: 'Minimum RAM (-Xms)',
        before: `${snapshot.memoryMinMb} MiB`,
        after: `${minDraft.trim() || '—'} MiB`,
      });
    }
    if (maxDraft.trim() !== String(snapshot.memoryMaxMb)) {
      items.push({
        label: 'Maximum RAM (-Xmx)',
        before: `${snapshot.memoryMaxMb} MiB`,
        after: `${maxDraft.trim() || '—'} MiB`,
      });
    }
    if (preset !== snapshot.startupPreset) {
      items.push({
        label: 'Performance preset',
        before: snapshot.startupPreset,
        after: preset,
      });
    }
    const beforeFlags = getEffectiveJvmFlags(snapshot.startupPreset, snapshot.jvmArgs).join(' ');
    const afterFlags = effectiveFlags.join(' ');
    if (beforeFlags !== afterFlags) {
      items.push({
        label: 'Effective JVM flags',
        before: beforeFlags || '(none)',
        after: afterFlags || '(none)',
      });
    }
    return items;
  }, [snapshot, minDraft, maxDraft, preset, effectiveFlags]);

  if (mode !== 'tauri-desktop') {
    return (
      <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-4 space-y-2.5 text-[12px]">
        <div className="flex items-start gap-2.5">
          <Info className="w-4 h-4 text-[#9AA3AD] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="text-[13px] font-semibold text-[#E6E8EB]">
              Startup &amp; Memory Settings Require Desktop Runtime
            </h4>
            <p className="text-[#9AA3AD] leading-relaxed">
              Reading host RAM limits, validating JVM arguments in Rust, and persisting
              per-instance startup settings for{' '}
              <span className="text-[#E6E8EB] font-medium">{instanceName}</span> run
              inside the Windows Tauri desktop app. Browser preview never modifies
              instance files or simulates native memory detection.
            </p>
          </div>
        </div>
        <div className="pt-2 border-t border-[#262B31] text-[11px] text-[#707984]">
          Startup settings (memory limits and JVM flags) are saved separately from{' '}
          <span className="font-mono-tabular">server.properties</span>.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-[12px]">
      {/* Header & Reload */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#262B31]">
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold text-[#E6E8EB] flex items-center gap-1.5">
            <Cpu className="w-4 h-4 text-[#10B981] shrink-0" />
            <span>Startup &amp; JVM Memory Settings</span>
          </h4>
          <p className="text-[11px] text-[#9AA3AD]">
            Saved per instance in <span className="font-mono-tabular">instance.json</span>.
            Does not modify <span className="font-mono-tabular">server.properties</span>.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (isDirty) {
              setPendingReloadConfirm(true);
              return;
            }
            void onReloadStartupConfig(instanceId);
          }}
          disabled={startupState.loading || saving}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${startupState.loading ? 'animate-spin' : ''}`}
          />
          <span>Reload</span>
        </button>
      </div>

      {pendingReloadConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="startup-reload-confirm-title"
          className="rounded-[3px] border border-[#F59E0B]/50 bg-[#1A1610] p-3 flex flex-wrap items-center justify-between gap-3 text-[11px]"
        >
          <div className="space-y-0.5 text-[#FCD34D]">
            <div id="startup-reload-confirm-title" className="font-semibold">
              Discard unsaved startup edits and reload?
            </div>
            <p className="text-[#E5C97B]">
              Reloading replaces your pending memory and JVM flag changes with saved values.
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
                void onReloadStartupConfig(instanceId);
              }}
              className="px-2.5 py-1 rounded-[3px] font-semibold bg-[#F59E0B] hover:bg-[#D97706] text-[#101214]"
            >
              Discard &amp; Reload
            </button>
          </div>
        </div>
      )}

      {startupState.error && (
        <div
          role="alert"
          className="rounded-[3px] border border-[#F85149]/50 bg-[#F85149]/10 px-3 py-2 flex items-start gap-2 text-[11px] text-[#FCA5A5]"
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F85149]" />
          <p>{startupState.error.message}</p>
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

      {lastSaveResult && (
        <div
          role="status"
          className="rounded-[3px] border border-[#10B981]/40 bg-[#10B981]/10 px-3 py-2 flex items-start gap-2 text-[11px] text-[#6EE7B7]"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#10B981]" />
          <p>{lastSaveResult.summary}</p>
        </div>
      )}

      {startupState.loading && !snapshot && (
        <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-6 text-center text-[#9AA3AD]">
          Loading startup settings for this instance...
        </div>
      )}

      {snapshot && (
        <>
          {/* Assigned Java Runtime Summary */}
          <section className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#9AA3AD]">
                Assigned Java Runtime
              </span>
              <span className="text-[11px] font-mono-tabular text-[#E6E8EB]">
                {snapshot.selectedJavaMajor
                  ? `Java ${snapshot.selectedJavaMajor}`
                  : 'Unassigned'}
              </span>
            </div>
            <p className="text-[11px] font-mono-tabular text-[#9AA3AD] break-all">
              {snapshot.selectedJavaPath ??
                'No Java runtime is assigned yet. Assign one under Edit Settings before starting this server.'}
            </p>
          </section>

          {/* Beginner Memory Allocation */}
          <section className="rounded-[3px] border border-[#30363D] bg-[#121518] overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[#262B31] bg-[#171A1E] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h5 className="text-[12px] font-semibold text-[#E6E8EB]">
                  Memory Allocation (RAM)
                </h5>
                <p className="text-[11px] text-[#9AA3AD]">
                  Set how much memory Java reserves at startup (-Xms) and can grow up to (-Xmx).
                </p>
              </div>
              {snapshot.hostMemory && (
                <div className="text-[10px] font-mono-tabular text-[#9AA3AD] text-right">
                  <div>System RAM: {formatMiBAsGiB(snapshot.hostMemory.totalMb)}</div>
                  {snapshot.hostMemory.availableMb !== null && (
                    <div>
                      Currently free: {formatMiBAsGiB(snapshot.hostMemory.availableMb)}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="startup-memory-min"
                    className="block text-[11px] font-medium text-[#E6E8EB]"
                  >
                    Minimum Memory (MiB)
                  </label>
                  <input
                    id="startup-memory-min"
                    type="text"
                    inputMode="numeric"
                    value={minDraft}
                    disabled={saving}
                    onChange={(e) => {
                      setMinDraft(e.target.value);
                      setReviewConfirmed(false);
                      onClearFeedback?.();
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-[3px] bg-[#171A1E] border font-mono-tabular text-[12px] text-[#E6E8EB] focus:outline-none focus:border-[#10B981] ${
                      !parsedMemory.valid && minDraft.trim() !== ''
                        ? 'border-[#F85149]'
                        : 'border-[#30363D]'
                    }`}
                  />
                  {parsedMemory.minMb !== null && parsedMemory.valid && (
                    <p className="text-[10px] text-[#707984]">
                      ≈ {formatMiBAsGiB(parsedMemory.minMb)} starting heap (-Xms{parsedMemory.minMb}M)
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="startup-memory-max"
                    className="block text-[11px] font-medium text-[#E6E8EB]"
                  >
                    Maximum Memory (MiB)
                  </label>
                  <input
                    id="startup-memory-max"
                    type="text"
                    inputMode="numeric"
                    value={maxDraft}
                    disabled={saving}
                    onChange={(e) => {
                      setMaxDraft(e.target.value);
                      setReviewConfirmed(false);
                      onClearFeedback?.();
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-[3px] bg-[#171A1E] border font-mono-tabular text-[12px] text-[#E6E8EB] focus:outline-none focus:border-[#10B981] ${
                      !parsedMemory.valid && maxDraft.trim() !== ''
                        ? 'border-[#F85149]'
                        : 'border-[#30363D]'
                    }`}
                  />
                  {parsedMemory.maxMb !== null && parsedMemory.valid && (
                    <p className="text-[10px] text-[#707984]">
                      ≈ {formatMiBAsGiB(parsedMemory.maxMb)} maximum heap (-Xmx{parsedMemory.maxMb}M)
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-[#707984] mr-1">Quick ranges:</span>
                {MEMORY_QUICK_PRESETS.map((q) => {
                  const exceedsTotal =
                    snapshot.hostMemory !== null &&
                    q.maxMb > Math.floor(snapshot.hostMemory.totalMb * 0.75);
                  return (
                    <button
                      key={q.label}
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setMinDraft(String(q.minMb));
                        setMaxDraft(String(q.maxMb));
                        setReviewConfirmed(false);
                        onClearFeedback?.();
                      }}
                      title={
                        exceedsTotal
                          ? 'Exceeds 75% of detected system RAM'
                          : `${q.minMb}–${q.maxMb} MiB`
                      }
                      className={`px-2 py-1 rounded-[3px] text-[10px] font-mono-tabular border transition-colors ${
                        exceedsTotal
                          ? 'border-[#30363D] bg-[#171A1E] text-[#707984] hover:text-[#FCD34D]'
                          : 'border-[#30363D] bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB]'
                      }`}
                    >
                      {q.label}
                    </button>
                  );
                })}
              </div>

              <p className="text-[11px] text-[#9AA3AD] leading-relaxed">
                Allowed range: {MIN_MEMORY_MB}–{MAX_MEMORY_MB} MiB. Do not assign all of your
                PC&apos;s RAM to Minecraft—Windows, graphics drivers, and background apps need
                headroom to avoid slowdowns or crashes.
              </p>

              {!parsedMemory.valid && (
                <p role="alert" className="text-[11px] text-[#F85149]">
                  {parsedMemory.error}
                </p>
              )}

              {hostMemoryWarning && (
                <div
                  role="status"
                  className="rounded-[3px] border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2.5 py-2 flex items-start gap-2 text-[11px] text-[#FCD34D]"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F59E0B]" />
                  <p>{hostMemoryWarning}</p>
                </div>
              )}
            </div>
          </section>

          {/* Performance Presets */}
          <section className="rounded-[3px] border border-[#30363D] bg-[#121518] overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[#262B31] bg-[#171A1E]">
              <h5 className="text-[12px] font-semibold text-[#E6E8EB] flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-[#9AA3AD]" />
                <span>JVM Performance Preset</span>
              </h5>
              <p className="text-[11px] text-[#9AA3AD]">
                Choose a transparent baseline. No single flag set is optimal for every PC or
                Minecraft version.
              </p>
            </div>

            <div className="p-3.5 space-y-2.5">
              <div className="grid grid-cols-1 gap-2">
                {presets.map((item) => {
                  const selected = preset === item.id;
                  return (
                    <label
                      key={item.id}
                      className={`block rounded-[3px] border p-2.5 cursor-pointer transition-colors ${
                        selected
                          ? 'border-[#10B981]/60 bg-[#10B981]/10'
                          : 'border-[#30363D] bg-[#171A1E] hover:bg-[#1E2329]'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="radio"
                          name="startup-preset"
                          value={item.id}
                          checked={selected}
                          disabled={saving}
                          onChange={() => {
                            if (item.id === 'custom' && preset === 'balanced' && customArgsText.trim() === '') {
                              setCustomArgsText(BALANCED_PRESET_FLAGS.join(' '));
                            }
                            setPreset(item.id);
                            setReviewConfirmed(false);
                            onClearFeedback?.();
                          }}
                          className="mt-0.5 accent-[#10B981]"
                        />
                        <div className="space-y-1 min-w-0">
                          <div className="text-[12px] font-semibold text-[#E6E8EB]">
                            {item.label}
                          </div>
                          <p className="text-[11px] text-[#9AA3AD]">{item.description}</p>
                          <p className="text-[10px] text-[#707984]">
                            {item.compatibilityNote}
                          </p>
                          {item.flags.length > 0 && (
                            <p className="font-mono-tabular text-[10px] text-[#6EE7B7] break-all pt-0.5">
                              {item.flags.join(' ')}
                            </p>
                          )}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Advanced JVM Arguments */}
          <section className="rounded-[3px] border border-[#30363D] bg-[#121518] overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[#262B31] bg-[#171A1E] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h5 className="text-[12px] font-semibold text-[#E6E8EB]">
                  Advanced: Additional JVM Arguments
                </h5>
                <p className="text-[11px] text-[#9AA3AD]">
                  Space-separated flags passed directly to Java without a shell. Agents,
                  arg-files (<span className="font-mono-tabular">@file</span>), classpath
                  overrides, and duplicate <span className="font-mono-tabular">-Xms/-Xmx</span>{' '}
                  flags are blocked.
                </p>
              </div>
              {preset === 'balanced' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setPreset('custom');
                    setCustomArgsText(BALANCED_PRESET_FLAGS.join(' '));
                    setReviewConfirmed(false);
                    onClearFeedback?.();
                  }}
                  className="px-2 py-1 rounded-[3px] text-[10px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                >
                  Copy Balanced flags to Custom
                </button>
              )}
            </div>

            <div className="p-3.5 space-y-2">
              <label htmlFor="startup-custom-jvm-args" className="sr-only">
                Additional JVM startup arguments
              </label>
              <textarea
                id="startup-custom-jvm-args"
                rows={3}
                value={
                  preset === 'custom'
                    ? customArgsText
                    : effectiveFlags.join(' ')
                }
                readOnly={preset !== 'custom'}
                disabled={saving || preset !== 'custom'}
                placeholder="-XX:+UseG1GC -XX:MaxGCPauseMillis=200 -Dfile.encoding=UTF-8"
                onChange={(e) => {
                  setCustomArgsText(e.target.value);
                  setReviewConfirmed(false);
                  onClearFeedback?.();
                }}
                className={`w-full px-2.5 py-2 rounded-[3px] bg-[#171A1E] border font-mono-tabular text-[11px] text-[#E6E8EB] focus:outline-none focus:border-[#10B981] disabled:opacity-65 ${
                  preset === 'custom' && !customArgsValidation.valid
                    ? 'border-[#F85149]'
                    : 'border-[#30363D]'
                }`}
              />
              {preset !== 'custom' && (
                <p className="text-[10px] text-[#707984]">
                  Switch to <span className="text-[#E6E8EB]">Advanced / Custom</span> above
                  to edit individual JVM flags.
                </p>
              )}
              {preset === 'custom' && !customArgsValidation.valid && (
                <p role="alert" className="text-[11px] text-[#F85149]">
                  {customArgsValidation.error}
                </p>
              )}
              {preset === 'custom' && customArgsValidation.valid && (
                <p className="text-[10px] text-[#707984]">
                  Allowed families: <span className="font-mono-tabular">-XX:</span> (non-experimental),{' '}
                  <span className="font-mono-tabular">-Xss</span>,{' '}
                  <span className="font-mono-tabular">-Xmn</span>,{' '}
                  <span className="font-mono-tabular">-server</span>,{' '}
                  <span className="font-mono-tabular">-Xnoclassgc</span>, and approved{' '}
                  <span className="font-mono-tabular">-D</span> properties.
                </p>
              )}
            </div>
          </section>

          {/* Effective Launch Preview */}
          <section className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#9AA3AD]">
                Effective Startup Arguments (Next Launch)
              </span>
              {!snapshot.serverJarName && (
                <span className="text-[10px] text-[#707984]">
                  paper.jar placeholder until PaperMC JAR is downloaded
                </span>
              )}
            </div>
            <pre className="rounded-[3px] border border-[#262B31] bg-[#0E1114] px-3 py-2 text-[11px] font-mono-tabular text-[#D1D5DB] overflow-x-auto whitespace-pre-wrap break-all">
              {`${snapshot.selectedJavaPath ?? 'java'} ${previewArgs.join(' ')}`}
            </pre>
          </section>

          {/* Review & Save */}
          {hasChanges && (
            <section
              aria-label="Review pending startup changes"
              className="rounded-[3px] border border-[#10B981]/40 bg-[#171A1E] p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="text-[12px] font-semibold text-[#E6E8EB]">
                  Pending Startup Changes ({pendingChangesSummary.length})
                </h5>
                <button
                  type="button"
                  onClick={handleDiscard}
                  disabled={saving}
                  className="text-[11px] text-[#9AA3AD] hover:text-[#E6E8EB] hover:underline"
                >
                  Discard Changes
                </button>
              </div>

              <div className="overflow-x-auto rounded-[3px] border border-[#262B31] bg-[#121518]">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-[#1A1E24] text-[#9AA3AD] border-b border-[#262B31]">
                    <tr>
                      <th className="px-2.5 py-1.5 font-medium">Setting</th>
                      <th className="px-2.5 py-1.5 font-medium">Saved</th>
                      <th className="px-2.5 py-1.5 font-medium">New</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262B31] font-mono-tabular">
                    {pendingChangesSummary.map((item) => (
                      <tr key={item.label}>
                        <td className="px-2.5 py-1.5 text-[#E6E8EB] align-top">
                          {item.label}
                        </td>
                        <td className="px-2.5 py-1.5 text-[#9AA3AD] break-all align-top">
                          {item.before}
                        </td>
                        <td className="px-2.5 py-1.5 text-[#34D399] break-all align-top">
                          {item.after}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <label className="flex items-start gap-2 text-[11px] text-[#E6E8EB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={reviewConfirmed}
                  disabled={!parsedMemory.valid || !customArgsValidation.valid || saving}
                  onChange={(e) => setReviewConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[#10B981]"
                />
                <span>
                  I reviewed these startup settings for{' '}
                  <span className="font-medium">{instanceName}</span>.
                  {isServerActive
                    ? ' The running server will not be restarted automatically; restart it to apply changes.'
                    : ' Changes apply the next time this server starts.'}
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-[#262B31]">
                <button
                  type="button"
                  onClick={handleDiscard}
                  disabled={saving}
                  className="px-3 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[11px] font-semibold bg-[#10B981] hover:bg-[#059669] text-[#0B0D0F] disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : 'Save Startup Settings'}</span>
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
