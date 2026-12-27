import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  Eraser,
  FileText,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import {
  ConsoleLogLine,
  ServerInstanceRecord,
  ServerReadinessState,
  formatLifecycleStateLabel,
  formatReadinessStateLabel,
  isActiveServerLifecycleState,
} from '../lib/instances';
import { WorkspaceSection } from '../lib/navigation';
import { formatConsoleTimestamp } from '../lib/ansi';
import {
  ConsoleStreamFilter,
  MAX_CONSOLE_COMMAND_LEN,
  MAX_LOG_READ_BYTES,
  SendServerCommandResult,
  filterConsoleLines,
  filterPlainLogLines,
  formatByteSize,
  validateConsoleCommandClient,
} from '../lib/console';
import {
  InstanceConsoleState,
  InstanceLifecycleStateBundle,
  InstanceLogContentState,
  InstanceLogFilesState,
  SendCommandOutcome,
  ServerInstancesState,
} from '../lib/tauriBridge';
import { AnsiText } from './AnsiText';

type ConsoleTabId = 'live' | 'logs';

export interface ServerConsoleViewProps {
  section: WorkspaceSection;
  instancesState: ServerInstancesState;
  selectedInstanceId: string | null;
  lifecycleState: InstanceLifecycleStateBundle;
  consoleState: InstanceConsoleState;
  logFilesState: InstanceLogFilesState;
  logContentState: InstanceLogContentState;
  onSelectInstance: (instanceId: string | null) => void;
  onStartServer: (instanceId: string) => Promise<void>;
  onStopServer: (instanceId: string) => Promise<void>;
  onForceStopServer: (
    instanceId: string,
    confirmForceStop: boolean,
  ) => Promise<void>;
  onRefreshConsole: (instanceId: string) => void;
  onSendCommand: (
    instanceId: string,
    command: string,
    expectedRunId: number | null,
  ) => Promise<SendCommandOutcome>;
  onRefreshLogFiles: (instanceId: string) => void;
  onReadLogFile: (
    instanceId: string,
    fileName: string,
    offsetBytes: number | null,
  ) => void;
  onOpenInstances: () => void;
}

const STREAM_FILTER_OPTIONS: ReadonlyArray<{
  id: ConsoleStreamFilter;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'stdout', label: 'Stdout' },
  { id: 'stderr', label: 'Stderr' },
  { id: 'system', label: 'System' },
];

export const ServerConsoleView: React.FC<ServerConsoleViewProps> = ({
  section,
  instancesState,
  selectedInstanceId,
  lifecycleState,
  consoleState,
  logFilesState,
  logContentState,
  onSelectInstance,
  onStartServer,
  onStopServer,
  onForceStopServer,
  onRefreshConsole,
  onSendCommand,
  onRefreshLogFiles,
  onReadLogFile,
  onOpenInstances,
}) => {
  const instances: ServerInstanceRecord[] =
    instancesState.report?.instances ?? [];
  const selectedInstance =
    instances.find((item) => item.instanceId === selectedInstanceId) ?? null;
  const mode = instancesState.mode;

  const [activeTab, setActiveTab] = useState<ConsoleTabId>('live');
  const [searchQuery, setSearchQuery] = useState('');
  const [streamFilter, setStreamFilter] = useState<ConsoleStreamFilter>('all');
  const [paused, setPaused] = useState(false);
  const [frozenSnapshot, setFrozenSnapshot] = useState<{
    instanceId: string;
    runId: number | null;
    lines: ConsoleLogLine[];
  } | null>(null);
  const [clearedState, setClearedState] = useState<{
    instanceId: string;
    runId: number | null;
    afterSeq: number;
  } | null>(null);
  const [commandDraft, setCommandDraft] = useState('');
  const [commandSubmitting, setCommandSubmitting] = useState(false);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [lastCommandResult, setLastCommandResult] =
    useState<SendServerCommandResult | null>(null);
  const [forceStopConfirmOpen, setForceStopConfirmOpen] = useState(false);

  const [selectedLogFile, setSelectedLogFile] = useState<string>('');
  const [logSearchQuery, setLogSearchQuery] = useState('');

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef<boolean>(true);
  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const mountedRef = useRef<boolean>(true);
  const commandSeqRef = useRef<number>(0);
  const activeContextRef = useRef<{
    instanceId: string | null;
    runId: number | null;
  }>({ instanceId: null, runId: null });

  const matchingReport =
    selectedInstance &&
    consoleState.report &&
    consoleState.report.instanceId === selectedInstance.instanceId
      ? consoleState.report
      : null;

  const matchingSnapshot =
    selectedInstance &&
    lifecycleState.snapshot &&
    lifecycleState.snapshot.instanceId === selectedInstance.instanceId
      ? lifecycleState.snapshot
      : null;

  const currentRunId = matchingReport?.runId ?? null;
  activeContextRef.current = {
    instanceId: selectedInstance?.instanceId ?? null,
    runId: currentRunId,
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const effectiveState =
    matchingSnapshot?.lifecycleState ??
    matchingReport?.lifecycleState ??
    selectedInstance?.lifecycleState ??
    'instance_created';
  const activeProcess =
    matchingSnapshot?.processRunning ??
    matchingReport?.processRunning ??
    isActiveServerLifecycleState(effectiveState);
  const stopTimedOut =
    matchingSnapshot?.stopTimedOut ?? matchingReport?.stopTimedOut ?? false;
  const readinessState: ServerReadinessState =
    matchingSnapshot?.readinessState ??
    matchingReport?.readinessState ??
    (effectiveState === 'running'
      ? 'ready'
      : effectiveState === 'starting'
        ? 'starting'
        : effectiveState === 'failed'
          ? 'failed'
          : 'not_running');

  // Reset transient per-instance view state cleanly when switching instances.
  useEffect(() => {
    commandSeqRef.current += 1;
    setPaused(false);
    setFrozenSnapshot(null);
    setClearedState(null);
    setCommandDraft('');
    setCommandSubmitting(false);
    setCommandError(null);
    setLastCommandResult(null);
    setForceStopConfirmOpen(false);
    setSelectedLogFile('');
    setLogSearchQuery('');
    stickToBottomRef.current = true;
    setIsScrolledUp(false);
  }, [selectedInstanceId]);

  // Clear local pause snapshot if the underlying run session changed.
  useEffect(() => {
    if (
      paused &&
      frozenSnapshot &&
      selectedInstance &&
      (frozenSnapshot.instanceId !== selectedInstance.instanceId ||
        frozenSnapshot.runId !== currentRunId)
    ) {
      setPaused(false);
      setFrozenSnapshot(null);
    }
  }, [currentRunId, frozenSnapshot, paused, selectedInstance]);

  // Auto-select latest.log (or first readable log) when entering Historical Logs tab.
  const matchingLogFilesReport =
    selectedInstance &&
    logFilesState.report &&
    logFilesState.report.instanceId === selectedInstance.instanceId
      ? logFilesState.report
      : null;

  useEffect(() => {
    if (activeTab !== 'logs' || !selectedInstance || !matchingLogFilesReport) {
      return;
    }
    const available = matchingLogFilesReport.files;
    if (available.length === 0) {
      return;
    }
    const stillExists = available.some((f) => f.fileName === selectedLogFile);
    if (!stillExists) {
      const preferred =
        available.find((f) => f.fileName === 'latest.log' && f.readable) ??
        available.find((f) => f.readable) ??
        available[0];
      setSelectedLogFile(preferred.fileName);
      if (preferred.readable && mode === 'tauri-desktop') {
        onReadLogFile(selectedInstance.instanceId, preferred.fileName, null);
      }
    }
  }, [
    activeTab,
    matchingLogFilesReport,
    mode,
    onReadLogFile,
    selectedInstance,
    selectedLogFile,
  ]);

  const rawLiveLines: ConsoleLogLine[] = matchingReport?.lines ?? [];
  const activeClearSeq =
    clearedState &&
    selectedInstance &&
    clearedState.instanceId === selectedInstance.instanceId &&
    clearedState.runId === currentRunId
      ? clearedState.afterSeq
      : null;

  const baseLines = useMemo(() => {
    const source =
      paused &&
      frozenSnapshot &&
      selectedInstance &&
      frozenSnapshot.instanceId === selectedInstance.instanceId &&
      frozenSnapshot.runId === currentRunId
        ? frozenSnapshot.lines
        : rawLiveLines;
    if (activeClearSeq === null) {
      return source;
    }
    return source.filter((line) => line.seq > activeClearSeq);
  }, [activeClearSeq, currentRunId, frozenSnapshot, paused, rawLiveLines, selectedInstance]);

  const pausedNewLineCount = useMemo(() => {
    if (!paused || !frozenSnapshot) {
      return 0;
    }
    const frozenMaxSeq =
      frozenSnapshot.lines.length > 0
        ? frozenSnapshot.lines[frozenSnapshot.lines.length - 1].seq
        : 0;
    return rawLiveLines.filter((line) => line.seq > frozenMaxSeq).length;
  }, [frozenSnapshot, paused, rawLiveLines]);

  const filteredLive = useMemo(
    () => filterConsoleLines(baseLines, searchQuery, streamFilter),
    [baseLines, searchQuery, streamFilter],
  );
  const lastVisibleSeq =
    filteredLive.matches.length > 0
      ? filteredLive.matches[filteredLive.matches.length - 1].seq
      : 0;

  // Smart auto-scroll: follow new output only when user is at the bottom and not paused.
  // Tracks lastVisibleSeq so a full 1000-line ring buffer still auto-scrolls on new arrivals.
  useEffect(() => {
    if (
      activeTab === 'live' &&
      !paused &&
      stickToBottomRef.current &&
      scrollContainerRef.current
    ) {
      scrollContainerRef.current.scrollTop =
        scrollContainerRef.current.scrollHeight;
    }
  }, [activeTab, filteredLive.matchCount, lastVisibleSeq, paused]);

  const handleConsoleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom <= 32;
    stickToBottomRef.current = atBottom;
    setIsScrolledUp(!atBottom);
  };

  const handleJumpToBottom = () => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
    stickToBottomRef.current = true;
    setIsScrolledUp(false);
  };

  const handleTogglePause = () => {
    if (!selectedInstance) return;
    if (!paused) {
      setFrozenSnapshot({
        instanceId: selectedInstance.instanceId,
        runId: currentRunId,
        lines: rawLiveLines.slice(),
      });
      setPaused(true);
    } else {
      setPaused(false);
      setFrozenSnapshot(null);
      stickToBottomRef.current = true;
      setIsScrolledUp(false);
    }
  };

  const handleClearView = () => {
    if (!selectedInstance) return;
    const latestSeq =
      paused && frozenSnapshot && frozenSnapshot.lines.length > 0
        ? frozenSnapshot.lines[frozenSnapshot.lines.length - 1].seq
        : matchingReport?.latestSeq ??
          (rawLiveLines.length > 0 ? rawLiveLines[rawLiveLines.length - 1].seq : 0);
    setClearedState({
      instanceId: selectedInstance.instanceId,
      runId: currentRunId,
      afterSeq: latestSeq,
    });
  };

  const handleRestoreClearedView = () => {
    setClearedState(null);
  };

  const stdinAvailable = matchingReport?.stdinAvailable ?? false;
  const canSubmitCommand =
    mode === 'tauri-desktop' &&
    Boolean(selectedInstance) &&
    (effectiveState === 'starting' || effectiveState === 'running') &&
    stdinAvailable &&
    !commandSubmitting;

  const commandDisabledReason = (() => {
    if (!selectedInstance) return 'Select a server instance to send commands.';
    if (mode !== 'tauri-desktop') {
      return 'Command submission requires the Windows Tauri desktop app with a running PaperMC process.';
    }
    if (effectiveState === 'stopping') {
      return 'Server is currently stopping and cannot accept new console commands.';
    }
    if (effectiveState !== 'starting' && effectiveState !== 'running') {
      return 'Server is not running. Start the server before sending console commands.';
    }
    if (!stdinAvailable) {
      return 'The managed process stdin pipe is unavailable or closed. Refresh console status before retrying.';
    }
    return null;
  })();

  const handleSubmitCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInstance) return;
    setCommandError(null);
    setLastCommandResult(null);

    const check = validateConsoleCommandClient(commandDraft);
    if (!check.valid) {
      setCommandError(check.error);
      return;
    }
    if (!canSubmitCommand) {
      setCommandError(
        commandDisabledReason ??
          'Server process is not ready to accept console commands.',
      );
      return;
    }

    const submittedInstanceId = selectedInstance.instanceId;
    const submittedRunId = currentRunId;
    const reqSeq = ++commandSeqRef.current;

    setCommandSubmitting(true);
    const outcome = await onSendCommand(
      submittedInstanceId,
      check.command,
      submittedRunId,
    );

    if (
      !mountedRef.current ||
      commandSeqRef.current !== reqSeq ||
      activeContextRef.current.instanceId !== submittedInstanceId ||
      activeContextRef.current.runId !== submittedRunId
    ) {
      return;
    }
    setCommandSubmitting(false);

    if (outcome.error || !outcome.result) {
      setCommandError(
        outcome.error?.message ??
          'Command was rejected by the server process.',
      );
      return;
    }
    setLastCommandResult(outcome.result);
    setCommandDraft('');
    onRefreshConsole(submittedInstanceId);
  };

  const handleSwitchTab = (tab: ConsoleTabId) => {
    setActiveTab(tab);
    if (tab === 'logs' && selectedInstance && mode === 'tauri-desktop') {
      onRefreshLogFiles(selectedInstance.instanceId);
    }
  };

  const matchingLogContent =
    selectedInstance &&
    logContentState.report &&
    logContentState.report.instanceId === selectedInstance.instanceId &&
    logContentState.report.fileName === selectedLogFile
      ? logContentState.report
      : null;

  const selectedLogEntry =
    matchingLogFilesReport?.files.find((f) => f.fileName === selectedLogFile) ??
    null;

  const filteredLogLines = useMemo(
    () =>
      matchingLogContent
        ? filterPlainLogLines(matchingLogContent.lines, logSearchQuery)
        : { matches: [], matchCount: 0, totalCount: 0 },
    [logSearchQuery, matchingLogContent],
  );

  const handleLoadOlderLog = () => {
    if (!selectedInstance || !matchingLogContent) return;
    const nextOffset = Math.max(
      0,
      matchingLogContent.startByteOffset - MAX_LOG_READ_BYTES,
    );
    onReadLogFile(
      selectedInstance.instanceId,
      matchingLogContent.fileName,
      nextOffset,
    );
  };

  const handleLoadNewerLog = () => {
    if (!selectedInstance || !matchingLogContent) return;
    onReadLogFile(
      selectedInstance.instanceId,
      matchingLogContent.fileName,
      matchingLogContent.endByteOffset,
    );
  };

  const hasBufferTruncation = (matchingReport?.truncatedCount ?? 0) > 0;
  const hasGap = matchingReport?.gapDetected ?? false;

  return (
    <div className="space-y-4">
      {/* Header & Instance Selector */}
      <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#3FB950]" />
              <h1 className="text-[16px] font-semibold text-[#E6E8EB]">
                {section.label}
              </h1>
              <span className="text-[11px] font-mono-tabular text-[#707984]">
                {section.stageLabel}
              </span>
            </div>
            <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
              {section.summary}
            </p>
          </div>

          {instances.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="console-instance-select"
                className="text-[11px] font-medium text-[#9AA3AD]"
              >
                Instance
              </label>
              <select
                id="console-instance-select"
                value={selectedInstance?.instanceId ?? ''}
                onChange={(e) =>
                  onSelectInstance(e.target.value || null)
                }
                className="min-w-[200px] px-2.5 py-1.5 rounded-[3px] bg-[#121518] border border-[#30363D] text-[12px] text-[#E6E8EB]"
              >
                <option value="">Select a server instance...</option>
                {instances.map((inst) => (
                  <option key={inst.instanceId} value={inst.instanceId}>
                    {inst.name} ({inst.minecraftVersion})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {mode === 'browser-preview' && (
          <div className="rounded-[3px] border border-[#4D3B1D] bg-[#191612] px-3 py-2 text-[11px] text-[#D29922]">
            Browser Preview Mode: Live PaperMC stdout/stderr streaming, stdin
            command submission, and Windows log file reading only operate inside
            the native Windows Tauri desktop app. No console output is simulated.
          </div>
        )}

        {selectedInstance && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#262B31]">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span
                data-testid="console-process-badge"
                className={`px-2 py-0.5 rounded-[3px] border font-medium ${
                  effectiveState === 'running' ||
                  effectiveState === 'ready_to_start'
                    ? 'border-[#2C4A34] bg-[#121915] text-[#3FB950]'
                    : effectiveState === 'failed'
                      ? 'border-[#5A2D2D] bg-[#1A1314] text-[#F85149]'
                      : effectiveState === 'starting' ||
                          effectiveState === 'stopping'
                        ? 'border-[#4D3B1D] bg-[#191612] text-[#D29922]'
                        : 'border-[#30363D] bg-[#121518] text-[#E6E8EB]'
                }`}
              >
                {formatLifecycleStateLabel(effectiveState)}
                {matchingSnapshot?.processPid || matchingReport?.processPid
                  ? ` · PID ${matchingSnapshot?.processPid ?? matchingReport?.processPid}`
                  : ''}
              </span>

              <span className="px-2 py-0.5 rounded-[3px] border border-[#30363D] bg-[#121518] text-[#9AA3AD]">
                Readiness: {formatReadinessStateLabel(readinessState)}
              </span>

              {currentRunId !== null && (
                <span className="font-mono-tabular text-[#707984]">
                  Run #{currentRunId}
                </span>
              )}

              <span className="font-mono-tabular text-[#707984]">
                PaperMC {selectedInstance.minecraftVersion}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void onStartServer(selectedInstance.instanceId)}
                disabled={
                  mode !== 'tauri-desktop' ||
                  !(matchingSnapshot?.canStart ?? false) ||
                  lifecycleState.mutating
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-semibold bg-[#3FB950] hover:bg-[#49c95b] text-[#101214] border border-[#3FB950] disabled:opacity-40"
              >
                <Play className="w-3 h-3" />
                <span>Start</span>
              </button>
              <button
                type="button"
                onClick={() => void onStopServer(selectedInstance.instanceId)}
                disabled={
                  mode !== 'tauri-desktop' ||
                  !(matchingSnapshot?.canStop ?? false) ||
                  lifecycleState.mutating
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40"
              >
                <Square className="w-3 h-3" />
                <span>Stop</span>
              </button>
              {(matchingSnapshot?.canForceStop ?? false) && (
                <button
                  type="button"
                  onClick={() => setForceStopConfirmOpen((prev) => !prev)}
                  disabled={mode !== 'tauri-desktop' || lifecycleState.mutating}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium border ${
                    stopTimedOut
                      ? 'bg-[#F85149] text-[#101214] border-[#F85149] font-semibold'
                      : 'bg-[#1A1314] hover:bg-[#2A1B1D] text-[#F85149] border-[#5A2D2D]'
                  }`}
                >
                  <ShieldAlert className="w-3 h-3" />
                  <span>Force Stop</span>
                </button>
              )}
            </div>
          </div>
        )}

        {forceStopConfirmOpen && (matchingSnapshot?.canForceStop ?? false) && selectedInstance && (
          <div
            role="alert"
            className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
          >
            <p className="text-[#E6E8EB]">
              Force stopping terminates the Java process immediately. Unsaved
              world changes in memory may not be written to disk.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setForceStopConfirmOpen(false);
                  void onForceStopServer(selectedInstance.instanceId, true);
                }}
                className="px-2.5 py-1 rounded-[3px] font-semibold bg-[#F85149] text-[#101214]"
              >
                Confirm Force Stop
              </button>
              <button
                type="button"
                onClick={() => setForceStopConfirmOpen(false)}
                className="px-2.5 py-1 rounded-[3px] bg-[#22272D] text-[#E6E8EB] border border-[#30363D]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Empty state when no instance is selected */}
      {!selectedInstance ? (
        <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-8 text-center space-y-3">
          <Terminal className="w-8 h-8 text-[#707984] mx-auto" />
          <div className="space-y-1">
            <h2 className="text-[14px] font-semibold text-[#E6E8EB]">
              {instances.length === 0
                ? 'No server instances available yet'
                : 'Select a server instance'}
            </h2>
            <p className="text-[12px] text-[#9AA3AD] max-w-md mx-auto">
              {instances.length === 0
                ? 'Create a PaperMC server instance first so you can inspect its live console stream, submit commands, and browse historical log files.'
                : 'Choose a server instance from the dropdown above to open its isolated live console and read-only log viewer.'}
            </p>
          </div>
          {instances.length === 0 && (
            <button
              type="button"
              onClick={onOpenInstances}
              className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214]"
            >
              Open Server Instances
            </button>
          )}
        </section>
      ) : (
        <div className="space-y-3">
          {/* Mode Tabs */}
          <div
            role="tablist"
            aria-label="Console view mode"
            className="flex items-center gap-1 border-b border-[#30363D]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'live'}
              onClick={() => handleSwitchTab('live')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium border-b-2 -mb-px ${
                activeTab === 'live'
                  ? 'border-[#3FB950] text-[#E6E8EB]'
                  : 'border-transparent text-[#9AA3AD] hover:text-[#E6E8EB]'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>Live Console</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'logs'}
              onClick={() => handleSwitchTab('logs')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium border-b-2 -mb-px ${
                activeTab === 'logs'
                  ? 'border-[#3FB950] text-[#E6E8EB]'
                  : 'border-transparent text-[#9AA3AD] hover:text-[#E6E8EB]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Historical Logs</span>
            </button>
          </div>

          {activeTab === 'live' ? (
            <section
              aria-label="Live server console"
              className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-3.5 space-y-3"
            >
              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                  <div className="relative flex-1 min-w-[180px] max-w-sm">
                    <Search className="w-3.5 h-3.5 text-[#707984] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search console output..."
                      aria-label="Search console output"
                      className="w-full pl-8 pr-7 py-1.5 rounded-[3px] bg-[#121518] border border-[#30363D] text-[12px] text-[#E6E8EB] placeholder:text-[#707984]"
                    />
                    {searchQuery.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#707984] hover:text-[#E6E8EB]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center rounded-[3px] border border-[#30363D] bg-[#121518] p-0.5">
                    {STREAM_FILTER_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setStreamFilter(opt.id)}
                        className={`px-2 py-1 rounded-[2px] text-[11px] font-medium ${
                          streamFilter === opt.id
                            ? 'bg-[#22272D] text-[#E6E8EB]'
                            : 'text-[#707984] hover:text-[#E6E8EB]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <span
                    data-testid="console-match-count"
                    className="text-[11px] font-mono-tabular text-[#9AA3AD]"
                  >
                    {searchQuery.trim().length > 0 || streamFilter !== 'all'
                      ? `${filteredLive.matchCount} / ${filteredLive.totalCount} lines`
                      : `${filteredLive.totalCount} lines`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium border ${
                      paused
                        ? 'border-[#4D3B1D] bg-[#191612] text-[#D29922]'
                        : 'border-[#30363D] bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB]'
                    }`}
                  >
                    {paused ? (
                      <>
                        <Play className="w-3 h-3" />
                        <span>Resume Live</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3 h-3" />
                        <span>Pause Display</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleClearView}
                    title="Clears the visible console view only. PaperMC log files and the server buffer remain intact."
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                  >
                    <Eraser className="w-3 h-3" />
                    <span>Clear View</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRefreshConsole(selectedInstance.instanceId)}
                    disabled={consoleState.loading}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${consoleState.loading ? 'animate-spin' : ''}`}
                    />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {/* Status notices (Pause / Cleared / Truncated / Error) */}
              {paused && (
                <div
                  role="status"
                  className="rounded-[3px] border border-[#4D3B1D] bg-[#191612] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#D29922]"
                >
                  <span>
                    Display paused — backend output collection continues
                    normally and the server is NOT paused.
                    {pausedNewLineCount > 0
                      ? ` ${pausedNewLineCount} new line${pausedNewLineCount === 1 ? '' : 's'} arrived while paused.`
                      : ' No new lines since pausing.'}
                  </span>
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    className="px-2 py-0.5 rounded-[3px] bg-[#22272D] text-[#E6E8EB] border border-[#30363D] shrink-0"
                  >
                    Resume Live
                  </button>
                </div>
              )}

              {activeClearSeq !== null && (
                <div
                  role="status"
                  className="rounded-[3px] border border-[#30363D] bg-[#121518] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9AA3AD]"
                >
                  <span>
                    Display cleared locally. PaperMC log files, worlds, and
                    the bounded backend buffer were not deleted or modified.
                  </span>
                  <button
                    type="button"
                    onClick={handleRestoreClearedView}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] bg-[#22272D] text-[#E6E8EB] border border-[#30363D] shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Restore Buffer</span>
                  </button>
                </div>
              )}

              {(hasBufferTruncation || hasGap) && (
                <div className="rounded-[3px] border border-[#4D3B1D] bg-[#191612] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#D29922]">
                  <span>
                    {hasBufferTruncation
                      ? `Older lines evicted from the ${matchingReport?.bufferCapacity ?? 1000}-line in-memory buffer (${matchingReport?.truncatedCount ?? 0} removed during this run).`
                      : 'Console buffer cursor reset after output gap or new run session; showing surviving lines.'}{' '}
                    Open Historical Logs to inspect earlier entries on disk.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSwitchTab('logs')}
                    className="px-2 py-0.5 rounded-[3px] bg-[#22272D] text-[#E6E8EB] border border-[#30363D] shrink-0"
                  >
                    Open Historical Logs
                  </button>
                </div>
              )}

              {consoleState.error && (
                <div
                  role="alert"
                  className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3 py-2.5 text-[11px] space-y-1"
                >
                  <p className="font-semibold text-[#F85149] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Unable to refresh console output</span>
                  </p>
                  <p className="text-[#E6E8EB]">{consoleState.error.message}</p>
                  <p className="text-[#9AA3AD]">
                    Server status:{' '}
                    {activeProcess ? 'still running' : 'not running'}. No server
                    files, worlds, or logs were modified. Click Refresh to retry
                    reading the console buffer.
                  </p>
                </div>
              )}

              {!activeProcess &&
                matchingReport?.hasInMemoryBuffer &&
                rawLiveLines.length > 0 && (
                  <div className="rounded-[3px] border border-[#30363D] bg-[#121518] px-3 py-1.5 text-[11px] text-[#9AA3AD]">
                    Showing retained output from the last run (server is now{' '}
                    {formatLifecycleStateLabel(effectiveState)}). This output is
                    not live.
                  </div>
                )}

              {/* Console Output Stream */}
              <div className="relative">
                <div
                  ref={scrollContainerRef}
                  onScroll={handleConsoleScroll}
                  aria-label="Live server console output stream"
                  data-testid="live-console-stream"
                  className="h-[380px] overflow-y-auto rounded-[3px] border border-[#262B31] bg-[#0C0E10] p-3 font-mono-tabular text-[11px] leading-relaxed space-y-0.5"
                >
                  {consoleState.loading && rawLiveLines.length === 0 ? (
                    <p className="text-[#707984]">
                      Loading console output for {selectedInstance.name}...
                    </p>
                  ) : filteredLive.matches.length === 0 ? (
                    <div className="py-6 space-y-2 text-[#707984]">
                      {mode === 'browser-preview' ? (
                        <p>
                          No live console output in Browser Preview Mode. Open
                          this workspace in the Windows Tauri desktop app to
                          stream real PaperMC server logs.
                        </p>
                      ) : activeClearSeq !== null ? (
                        <div className="space-y-2">
                          <p>
                            Console view is cleared. New incoming lines will
                            appear here automatically.
                          </p>
                          <button
                            type="button"
                            onClick={handleRestoreClearedView}
                            className="px-2.5 py-1 rounded-[3px] bg-[#22272D] text-[#E6E8EB] border border-[#30363D]"
                          >
                            Restore Buffer
                          </button>
                        </div>
                      ) : searchQuery.trim().length > 0 ||
                        streamFilter !== 'all' ? (
                        <div className="space-y-2">
                          <p>
                            No console lines matched the current search or
                            stream filter.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery('');
                              setStreamFilter('all');
                            }}
                            className="px-2.5 py-1 rounded-[3px] bg-[#22272D] text-[#E6E8EB] border border-[#30363D]"
                          >
                            Clear Filters
                          </button>
                        </div>
                      ) : !activeProcess ? (
                        <p>
                          Server is stopped and no in-memory console output is
                          available for this session. Start the server to stream
                          live output, or check Historical Logs for saved{' '}
                          <span className="font-mono-tabular">latest.log</span>{' '}
                          files.
                        </p>
                      ) : (
                        <p>
                          Server process is active. Waiting for stdout/stderr
                          output lines...
                        </p>
                      )}
                    </div>
                  ) : (
                    filteredLive.matches.map((entry) => (
                      <div
                        key={entry.seq}
                        className={`flex items-start gap-2 break-words ${
                          entry.stream === 'stderr'
                            ? 'text-[#F85149]'
                            : entry.stream === 'system'
                              ? 'text-[#9AA3AD]'
                              : 'text-[#E6E8EB]'
                        }`}
                      >
                        <span className="text-[#707984] shrink-0 select-none">
                          {formatConsoleTimestamp(entry.timestampEpochMs)}
                        </span>
                        <span
                          className={`shrink-0 select-none ${
                            entry.stream === 'stderr'
                              ? 'text-[#F85149]'
                              : entry.stream === 'system'
                                ? 'text-[#3FB950]'
                                : 'text-[#707984]'
                          }`}
                        >
                          [{entry.stream.toUpperCase()}]
                        </span>
                        <span className="min-w-0 flex-1 whitespace-pre-wrap">
                          <AnsiText text={entry.line} />
                        </span>
                      </div>
                    ))
                  )}
                </div>

                {isScrolledUp && !paused && filteredLive.matches.length > 0 && (
                  <button
                    type="button"
                    onClick={handleJumpToBottom}
                    className="absolute bottom-3 right-4 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] shadow"
                  >
                    <ArrowDownToLine className="w-3 h-3" />
                    <span>Jump to Bottom</span>
                  </button>
                )}
              </div>

              {/* Direct Command Input (Managed Process stdin — NOT an OS shell) */}
              <form
                onSubmit={(e) => void handleSubmitCommand(e)}
                className="space-y-2 pt-2 border-t border-[#262B31]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#E6E8EB] font-medium">
                    PaperMC Server Command{' '}
                    <span className="text-[#707984] font-normal">
                      (managed stdin pipe — not an OS terminal)
                    </span>
                  </span>
                  <span className="text-[#707984]">
                    Server commands can change gameplay, worlds, and operator
                    permissions. Max {MAX_CONSOLE_COMMAND_LEN} bytes.
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={commandDraft}
                    onChange={(e) => {
                      setCommandDraft(e.target.value);
                      if (commandError) setCommandError(null);
                    }}
                    disabled={!canSubmitCommand}
                    placeholder={
                      canSubmitCommand
                        ? 'Enter Minecraft command (e.g. list, save-all)...'
                        : commandDisabledReason ?? 'Command input unavailable'
                    }
                    aria-label="Minecraft server command input"
                    className="flex-1 px-3 py-1.5 rounded-[3px] bg-[#121518] border border-[#30363D] font-mono-tabular text-[12px] text-[#E6E8EB] placeholder:text-[#707984] disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!canSubmitCommand || commandDraft.trim().length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#3FB950] hover:bg-[#49c95b] text-[#101214] border border-[#3FB950] disabled:opacity-40 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{commandSubmitting ? 'Sending...' : 'Send Command'}</span>
                  </button>
                </div>

                {commandDisabledReason && !commandError && (
                  <p className="text-[11px] text-[#707984]">
                    {commandDisabledReason}
                  </p>
                )}

                {commandError && (
                  <p role="alert" className="text-[11px] text-[#F85149]">
                    {commandError}
                  </p>
                )}

                {lastCommandResult && !commandError && (
                  <p role="status" className="text-[11px] text-[#3FB950]">
                    Accepted by server stdin (Run #{lastCommandResult.runId},{' '}
                    {lastCommandResult.bytesWritten} bytes):{' '}
                    <span className="font-mono-tabular">
                      {lastCommandResult.command}
                    </span>
                    . Any server response will appear in console output above.
                  </p>
                )}
              </form>
            </section>
          ) : (
            /* Historical Log File Viewer (Read-Only, Strictly Separated from Live Console) */
            <section
              aria-label="Historical log file viewer"
              className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-3.5 space-y-3"
            >
              <div className="rounded-[3px] border border-[#30363D] bg-[#121518] px-3 py-2 text-[11px] text-[#9AA3AD]">
                <span className="font-semibold text-[#E6E8EB]">
                  Historical Log Files (Read-Only):
                </span>{' '}
                Separate from the live console buffer. Files are read in bounded{' '}
                {formatByteSize(MAX_LOG_READ_BYTES)} windows and are never
                modified, rotated, compressed, or deleted by SHADOW MC HOST.
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                  <label htmlFor="historical-log-select" className="sr-only">
                    Select log file
                  </label>
                  <select
                    id="historical-log-select"
                    value={selectedLogFile}
                    onChange={(e) => {
                      const name = e.target.value;
                      setSelectedLogFile(name);
                      setLogSearchQuery('');
                      const found = matchingLogFilesReport?.files.find(
                        (f) => f.fileName === name,
                      );
                      if (
                        found &&
                        found.readable &&
                        mode === 'tauri-desktop'
                      ) {
                        onReadLogFile(
                          selectedInstance.instanceId,
                          found.fileName,
                          null,
                        );
                      }
                    }}
                    disabled={
                      mode !== 'tauri-desktop' ||
                      !matchingLogFilesReport ||
                      matchingLogFilesReport.files.length === 0
                    }
                    className="min-w-[220px] px-2.5 py-1.5 rounded-[3px] bg-[#121518] border border-[#30363D] text-[12px] text-[#E6E8EB] disabled:opacity-50"
                  >
                    <option value="">
                      {mode === 'browser-preview'
                        ? 'Unavailable in Browser Preview'
                        : matchingLogFilesReport?.files.length
                          ? 'Choose a log file...'
                          : 'No log files found'}
                    </option>
                    {(matchingLogFilesReport?.files ?? []).map((file) => (
                      <option key={file.fileName} value={file.fileName}>
                        {file.fileName} ({formatByteSize(file.sizeBytes)}
                        {file.compressed ? ' · compressed' : ''})
                      </option>
                    ))}
                  </select>

                  <div className="relative flex-1 min-w-[180px] max-w-xs">
                    <Search className="w-3.5 h-3.5 text-[#707984] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={logSearchQuery}
                      onChange={(e) => setLogSearchQuery(e.target.value)}
                      placeholder="Filter loaded window..."
                      aria-label="Filter loaded historical log window"
                      className="w-full pl-8 pr-7 py-1.5 rounded-[3px] bg-[#121518] border border-[#30363D] text-[12px] text-[#E6E8EB] placeholder:text-[#707984]"
                    />
                    {logSearchQuery.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setLogSearchQuery('')}
                        aria-label="Clear log search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#707984] hover:text-[#E6E8EB]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleLoadOlderLog}
                    disabled={
                      mode !== 'tauri-desktop' ||
                      logContentState.loading ||
                      !(matchingLogContent?.hasOlder ?? false)
                    }
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3 h-3" />
                    <span>Older</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadNewerLog}
                    disabled={
                      mode !== 'tauri-desktop' ||
                      logContentState.loading ||
                      !(matchingLogContent?.hasNewer ?? false)
                    }
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40"
                  >
                    <span>Newer</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        selectedLogEntry &&
                        selectedLogEntry.readable &&
                        mode === 'tauri-desktop'
                      ) {
                        onReadLogFile(
                          selectedInstance.instanceId,
                          selectedLogEntry.fileName,
                          null,
                        );
                      } else if (mode === 'tauri-desktop') {
                        onRefreshLogFiles(selectedInstance.instanceId);
                      }
                    }}
                    disabled={
                      mode !== 'tauri-desktop' ||
                      logFilesState.loading ||
                      logContentState.loading
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${
                        logFilesState.loading || logContentState.loading
                          ? 'animate-spin'
                          : ''
                      }`}
                    />
                    <span>Load Latest Tail</span>
                  </button>
                </div>
              </div>

              {logFilesState.error && (
                <div
                  role="alert"
                  className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3 py-2 text-[11px] text-[#F85149]"
                >
                  Could not list instance log files: {logFilesState.error.message}
                  . No files were modified.
                </div>
              )}

              {logContentState.error && (
                <div
                  role="alert"
                  className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3 py-2 text-[11px] text-[#F85149]"
                >
                  Could not read log file: {logContentState.error.message}. No
                  files were modified.
                </div>
              )}

              {matchingLogContent && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9AA3AD] font-mono-tabular">
                  <span>
                    {matchingLogContent.fileName} ·{' '}
                    {formatByteSize(matchingLogContent.startByteOffset)}–
                    {formatByteSize(matchingLogContent.endByteOffset)} of{' '}
                    {formatByteSize(matchingLogContent.fileSizeBytes)} (
                    {matchingLogContent.readMode === 'tail'
                      ? 'latest tail window'
                      : 'paginated window'}
                    )
                  </span>
                  <span>
                    {logSearchQuery.trim().length > 0
                      ? `${filteredLogLines.matchCount} / ${filteredLogLines.totalCount} lines in window`
                      : `${filteredLogLines.totalCount} lines loaded`}
                  </span>
                </div>
              )}

              {matchingLogContent?.truncatedFile && (
                <p className="text-[11px] text-[#D29922]">
                  File exceeds the {formatByteSize(MAX_LOG_READ_BYTES)} read
                  limit per page. Use Older / Newer to step through the file
                  without loading the entire log into memory.
                </p>
              )}

              {matchingLogContent?.partialLineAtEnd && (
                <p className="text-[11px] text-[#9AA3AD]">
                  Note: The final line has no trailing newline yet (PaperMC may
                  still be writing to this log file).
                </p>
              )}

              <div
                aria-label="Historical log file content"
                data-testid="historical-log-viewer"
                className="h-[380px] overflow-y-auto rounded-[3px] border border-[#262B31] bg-[#0C0E10] p-3 font-mono-tabular text-[11px] leading-relaxed space-y-0.5"
              >
                {mode === 'browser-preview' ? (
                  <p className="text-[#707984]">
                    Historical PaperMC log files inside the instance{' '}
                    <span className="font-mono-tabular">logs/</span> directory
                    are only accessible inside the Windows Tauri desktop app.
                  </p>
                ) : logFilesState.loading || logContentState.loading ? (
                  <p className="text-[#707984]">Reading log data...</p>
                ) : matchingLogFilesReport &&
                  !matchingLogFilesReport.logsDirExists ? (
                  <p className="text-[#707984]">
                    No <span className="font-mono-tabular">logs/</span>{' '}
                    directory exists yet for this server instance. PaperMC
                    creates it the first time the server starts.
                  </p>
                ) : matchingLogFilesReport &&
                  matchingLogFilesReport.files.length === 0 ? (
                  <p className="text-[#707984]">
                    The instance <span className="font-mono-tabular">logs/</span>{' '}
                    directory exists, but contains no readable{' '}
                    <span className="font-mono-tabular">.log</span> or{' '}
                    <span className="font-mono-tabular">.log.gz</span> files
                    yet.
                  </p>
                ) : selectedLogEntry?.compressed ? (
                  <p className="text-[#D29922]">
                    {selectedLogEntry.fileName} is a compressed{' '}
                    <span className="font-mono-tabular">.log.gz</span> archive.
                    Extract it externally to view its full text. SHADOW MC HOST
                    does not modify or decompress archived log files.
                  </p>
                ) : matchingLogContent &&
                  matchingLogContent.lines.length === 0 ? (
                  <p className="text-[#707984]">
                    {matchingLogContent.fileName} is empty (0 lines).
                  </p>
                ) : filteredLogLines.matches.length === 0 ? (
                  <p className="text-[#707984]">
                    No lines in the currently loaded window matched your filter.
                  </p>
                ) : (
                  filteredLogLines.matches.map((entry) => (
                    <div
                      key={entry.index}
                      className="text-[#E6E8EB] whitespace-pre-wrap break-words"
                    >
                      <AnsiText text={entry.line} />
                    </div>
                  ))
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
