import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldOff,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ServerInstanceRecord,
  formatLifecycleStateLabel,
} from '../lib/instances';
import { WorkspaceSection } from '../lib/navigation';
import {
  BanActionKind,
  OperatorActionKind,
  PlayerActionResult,
  WhitelistActionKind,
  filterPlayersBySearch,
  formatActionOutcomeLabel,
  formatOnlineQueryStatusLabel,
  validatePlayerNameClient,
  validatePlayerReasonClient,
  validatePlayerUuidClient,
} from '../lib/players';
import {
  PlayerActionOutcomeBundle,
  PlayerAdminSnapshotState,
  ServerInstancesState,
} from '../lib/tauriBridge';

type PlayerTabId =
  | 'overview'
  | 'online'
  | 'whitelist'
  | 'operators'
  | 'bans'
  | 'history';

type PendingAction =
  | {
      kind: 'whitelist';
      action: WhitelistActionKind;
      playerName: string;
      playerUuid?: string;
    }
  | {
      kind: 'operator';
      action: OperatorActionKind;
      playerName: string;
      playerUuid?: string;
    }
  | {
      kind: 'kick';
      playerName: string;
      reason?: string;
    }
  | {
      kind: 'ban';
      action: BanActionKind;
      playerName: string;
      playerUuid?: string;
      reason?: string;
    };

export interface PlayerAdminViewProps {
  section: WorkspaceSection;
  instancesState: ServerInstancesState;
  selectedInstanceId: string | null;
  playerState: PlayerAdminSnapshotState;
  onSelectInstance: (instanceId: string | null) => void;
  onRefreshSnapshot: (instanceId: string, refreshOnline: boolean) => void;
  onQueryOnline: (instanceId: string, expectedRunId: number | null) => void;
  onManageWhitelist: (payload: {
    instanceId: string;
    action: WhitelistActionKind;
    playerName: string;
    playerUuid?: string | null;
    expectedRunId?: number | null;
    expectedFileSha256?: string | null;
    userConfirmed: boolean;
  }) => Promise<PlayerActionOutcomeBundle>;
  onManageOperator: (payload: {
    instanceId: string;
    action: OperatorActionKind;
    playerName: string;
    playerUuid?: string | null;
    expectedRunId?: number | null;
    expectedFileSha256?: string | null;
    userConfirmed: boolean;
  }) => Promise<PlayerActionOutcomeBundle>;
  onKickPlayer: (payload: {
    instanceId: string;
    playerName: string;
    reason?: string | null;
    expectedRunId?: number | null;
    userConfirmed: boolean;
  }) => Promise<PlayerActionOutcomeBundle>;
  onManageBan: (payload: {
    instanceId: string;
    action: BanActionKind;
    playerName: string;
    playerUuid?: string | null;
    reason?: string | null;
    expectedRunId?: number | null;
    expectedFileSha256?: string | null;
    userConfirmed: boolean;
  }) => Promise<PlayerActionOutcomeBundle>;
  onOpenInstances: () => void;
}

const TABS: ReadonlyArray<{ id: PlayerTabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'online', label: 'Online Players' },
  { id: 'whitelist', label: 'Whitelist' },
  { id: 'operators', label: 'Operators' },
  { id: 'bans', label: 'Bans' },
  { id: 'history', label: 'History' },
];

export const PlayerAdminView: React.FC<PlayerAdminViewProps> = ({
  section,
  instancesState,
  selectedInstanceId,
  playerState,
  onSelectInstance,
  onRefreshSnapshot,
  onQueryOnline,
  onManageWhitelist,
  onManageOperator,
  onKickPlayer,
  onManageBan,
  onOpenInstances,
}) => {
  const instances: ServerInstanceRecord[] =
    instancesState.report?.instances ?? [];
  const selectedInstance =
    instances.find((item) => item.instanceId === selectedInstanceId) ?? null;
  const mode = instancesState.mode;

  const [activeTab, setActiveTab] = useState<PlayerTabId>('overview');
  const [advancedMode, setAdvancedMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Form drafts (preserved on failure)
  const [wlDraftName, setWlDraftName] = useState('');
  const [wlDraftUuid, setWlDraftUuid] = useState('');
  const [opDraftName, setOpDraftName] = useState('');
  const [opDraftUuid, setOpDraftUuid] = useState('');
  const [banDraftName, setBanDraftName] = useState('');
  const [banDraftUuid, setBanDraftUuid] = useState('');
  const [banDraftReason, setBanDraftReason] = useState('');

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [confirmReasonDraft, setConfirmReasonDraft] = useState('');
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<PlayerActionResult | null>(null);

  const mountedRef = useRef(true);
  const actionSeqRef = useRef(0);
  const submittingRef = useRef(false);
  const activeContextRef = useRef<{
    instanceId: string | null;
    runId: number | null;
  }>({ instanceId: null, runId: null });

  const snapshot =
    selectedInstance &&
    playerState.snapshot &&
    playerState.snapshot.instanceId === selectedInstance.instanceId
      ? playerState.snapshot
      : null;

  const currentRunId = snapshot?.runId ?? null;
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

  // Reset transient state cleanly when switching server instances.
  useEffect(() => {
    actionSeqRef.current += 1;
    submittingRef.current = false;
    setSearchQuery('');
    setWlDraftName('');
    setWlDraftUuid('');
    setOpDraftName('');
    setOpDraftUuid('');
    setBanDraftName('');
    setBanDraftUuid('');
    setBanDraftReason('');
    setPendingAction(null);
    setConfirmReasonDraft('');
    setActionSubmitting(false);
    setActionError(null);
    setLastResult(null);
  }, [selectedInstanceId]);

  const filteredOnline = useMemo(
    () => filterPlayersBySearch(snapshot?.online.players ?? [], searchQuery),
    [searchQuery, snapshot?.online.players],
  );
  const filteredWhitelist = useMemo(
    () => filterPlayersBySearch(snapshot?.whitelist.entries ?? [], searchQuery),
    [searchQuery, snapshot?.whitelist.entries],
  );
  const filteredOperators = useMemo(
    () => filterPlayersBySearch(snapshot?.operators.entries ?? [], searchQuery),
    [searchQuery, snapshot?.operators.entries],
  );
  const filteredBans = useMemo(
    () => filterPlayersBySearch(snapshot?.bans.entries ?? [], searchQuery),
    [searchQuery, snapshot?.bans.entries],
  );
  const filteredHistory = useMemo(
    () => filterPlayersBySearch(snapshot?.history ?? [], searchQuery),
    [searchQuery, snapshot?.history],
  );

  const isRunning = snapshot?.lifecycleState === 'running';
  const isActive = snapshot?.processRunning ?? false;
  const offlineEditable = snapshot?.offlineEditingSupported ?? false;
  const canMutate =
    mode === 'tauri-desktop' &&
    Boolean(selectedInstance) &&
    Boolean(snapshot) &&
    !actionSubmitting &&
    (isRunning || (!isActive && offlineEditable));
  const isFileWritable = (status?: string) =>
    status === 'valid' || status === 'missing';
  const canEditWhitelist =
    canMutate && (isRunning || isFileWritable(snapshot?.whitelist.status));
  const canEditOperators =
    canMutate && (isRunning || isFileWritable(snapshot?.operators.status));
  const canEditBans =
    canMutate && (isRunning || isFileWritable(snapshot?.bans.status));

  const openConfirm = (action: PendingAction) => {
    setActionError(null);
    setPendingAction(action);
    if (action.kind === 'kick' || action.kind === 'ban') {
      setConfirmReasonDraft(action.reason ?? '');
    } else {
      setConfirmReasonDraft('');
    }
  };

  const handleConfirmAction = async () => {
    if (
      !selectedInstance ||
      !pendingAction ||
      !snapshot ||
      actionSubmitting ||
      submittingRef.current
    ) {
      return;
    }

    const nameCheck = validatePlayerNameClient(pendingAction.playerName);
    if (!nameCheck.valid) {
      setActionError(nameCheck.error);
      return;
    }

    let validReason: string | null = null;
    if (
      pendingAction.kind === 'kick' ||
      (pendingAction.kind === 'ban' && pendingAction.action === 'ban')
    ) {
      const rCheck = validatePlayerReasonClient(confirmReasonDraft);
      if (!rCheck.valid) {
        setActionError(rCheck.error);
        return;
      }
      validReason = rCheck.reason;
    }

    let validUuid: string | null = null;
    if (
      pendingAction.kind !== 'kick' &&
      pendingAction.playerUuid &&
      pendingAction.playerUuid.trim().length > 0
    ) {
      const uCheck = validatePlayerUuidClient(pendingAction.playerUuid);
      if (!uCheck.valid) {
        setActionError(uCheck.error);
        return;
      }
      validUuid = uCheck.uuid;
    }

    const submittedInstanceId = selectedInstance.instanceId;
    const submittedRunId = snapshot.runId;
    const reqSeq = ++actionSeqRef.current;

    setActionError(null);
    submittingRef.current = true;
    setActionSubmitting(true);

    let outcome: PlayerActionOutcomeBundle;
    try {
      if (pendingAction.kind === 'whitelist') {
        outcome = await onManageWhitelist({
          instanceId: submittedInstanceId,
          action: pendingAction.action,
          playerName: nameCheck.name,
          playerUuid: validUuid,
          expectedRunId: submittedRunId,
          expectedFileSha256: snapshot.whitelist.sha256,
          userConfirmed: true,
        });
      } else if (pendingAction.kind === 'operator') {
        outcome = await onManageOperator({
          instanceId: submittedInstanceId,
          action: pendingAction.action,
          playerName: nameCheck.name,
          playerUuid: validUuid,
          expectedRunId: submittedRunId,
          expectedFileSha256: snapshot.operators.sha256,
          userConfirmed: true,
        });
      } else if (pendingAction.kind === 'kick') {
        outcome = await onKickPlayer({
          instanceId: submittedInstanceId,
          playerName: nameCheck.name,
          reason: validReason,
          expectedRunId: submittedRunId,
          userConfirmed: true,
        });
      } else {
        outcome = await onManageBan({
          instanceId: submittedInstanceId,
          action: pendingAction.action,
          playerName: nameCheck.name,
          playerUuid: validUuid,
          reason: validReason,
          expectedRunId: submittedRunId,
          expectedFileSha256: snapshot.bans.sha256,
          userConfirmed: true,
        });
      }
    } finally {
      if (actionSeqRef.current === reqSeq) {
        submittingRef.current = false;
      }
    }

    if (
      !mountedRef.current ||
      actionSeqRef.current !== reqSeq ||
      activeContextRef.current.instanceId !== submittedInstanceId ||
      activeContextRef.current.runId !== submittedRunId
    ) {
      return;
    }

    setActionSubmitting(false);

    if (outcome.error || !outcome.result) {
      setActionError(
        outcome.error?.message ??
          'The requested player administration action could not be completed. No assumptions were made about server state.',
      );
      return;
    }

    setLastResult(outcome.result);
    setPendingAction(null);
    setConfirmReasonDraft('');

    // Clear the corresponding form draft only on confirmed/applied success.
    if (
      outcome.result.outcome === 'confirmed' ||
      outcome.result.outcome === 'applied_offline'
    ) {
      if (pendingAction.kind === 'whitelist' && pendingAction.action === 'add') {
        setWlDraftName('');
        setWlDraftUuid('');
      } else if (
        pendingAction.kind === 'operator' &&
        pendingAction.action === 'grant'
      ) {
        setOpDraftName('');
        setOpDraftUuid('');
      } else if (pendingAction.kind === 'ban' && pendingAction.action === 'ban') {
        setBanDraftName('');
        setBanDraftUuid('');
        setBanDraftReason('');
      }
    }
  };

  const renderStatusBadges = (props: {
    isOnline?: boolean | null;
    isWhitelisted?: boolean;
    isOp?: boolean;
    isBanned?: boolean;
  }) => (
    <div className="flex flex-wrap items-center gap-1.5">
      {props.isOnline === true && (
        <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#3FB950]/15 text-[#3FB950] border border-[#3FB950]/30">
          Online
        </span>
      )}
      {props.isOnline === false && (
        <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#22272D] text-[#9AA3AD] border border-[#30363D]">
          Offline
        </span>
      )}
      {props.isWhitelisted && (
        <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#58A6FF]/15 text-[#58A6FF] border border-[#58A6FF]/30">
          Whitelisted
        </span>
      )}
      {props.isOp && (
        <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#D29922]/15 text-[#E3B341] border border-[#D29922]/30">
          OP
        </span>
      )}
      {props.isBanned && (
        <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#F85149]/15 text-[#FF7B72] border border-[#F85149]/30">
          Banned
        </span>
      )}
    </div>
  );

  const countDisplay = (val: number | null | undefined) =>
    typeof val === 'number' ? String(val) : '—';

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-[1400px] mx-auto">
      {/* Header & Instance Selector */}
      <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Users className="w-4 h-4 text-[#58A6FF]" />
              <h1 className="text-[16px] font-semibold text-[#E6E8EB]">
                {section.label}
              </h1>
              <span className="text-[11px] font-mono-tabular text-[#707984]">
                {section.stageLabel}
              </span>
            </div>
            <p className="text-[12px] text-[#9AA3AD] max-w-2xl">
              {section.summary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAdvancedMode((v) => !v)}
              aria-pressed={advancedMode}
              className={`px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium border transition-colors ${
                advancedMode
                  ? 'bg-[#58A6FF]/15 text-[#79C0FF] border-[#58A6FF]/40'
                  : 'bg-[#22272D] text-[#9AA3AD] border-[#30363D] hover:text-[#E6E8EB]'
              }`}
            >
              {advancedMode ? 'Advanced Mode' : 'Simple Mode'}
            </button>
            {selectedInstance && mode === 'tauri-desktop' && (
              <button
                type="button"
                disabled={playerState.loading}
                onClick={() =>
                  onRefreshSnapshot(selectedInstance.instanceId, false)
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${playerState.loading ? 'animate-spin' : ''}`}
                />
                Refresh Files
              </button>
            )}
          </div>
        </div>

        {mode !== 'tauri-desktop' && (
          <div className="rounded-[3px] border border-[#D29922]/40 bg-[#D29922]/10 px-3 py-2 text-[12px] text-[#E3B341]">
            Browser Preview Mode: Live PaperMC player queries, kick/ban commands, and verified offline JSON edits only operate inside the native Windows Tauri desktop app. No player data is simulated.
          </div>
        )}

        {instances.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#262B31]">
            <label
              htmlFor="player-admin-instance-select"
              className="text-[11px] font-medium text-[#9AA3AD]"
            >
              Server instance
            </label>
            <select
              id="player-admin-instance-select"
              value={selectedInstance?.instanceId ?? ''}
              onChange={(e) => onSelectInstance(e.target.value || null)}
              className="min-w-[220px] max-w-full rounded-[3px] border border-[#30363D] bg-[#101214] px-2.5 py-1.5 text-[12px] text-[#E6E8EB]"
            >
              <option value="">Select a server instance...</option>
              {instances.map((inst) => (
                <option key={inst.instanceId} value={inst.instanceId}>
                  {inst.name} ({formatLifecycleStateLabel(inst.lifecycleState)})
                </option>
              ))}
            </select>

            {snapshot && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9AA3AD]">
                <span className="px-2 py-0.5 rounded-[2px] border border-[#30363D] bg-[#101214]">
                  {formatLifecycleStateLabel(snapshot.lifecycleState)}
                </span>
                <span className="px-2 py-0.5 rounded-[2px] border border-[#30363D] bg-[#101214]">
                  {formatOnlineQueryStatusLabel(snapshot.online.status)}
                </span>
                {advancedMode && snapshot.runId !== null && (
                  <span className="font-mono-tabular text-[#707984]">
                    run_id={snapshot.runId}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* No instances empty state */}
      {instances.length === 0 && (
        <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-8 text-center space-y-3">
          <Users className="w-8 h-8 text-[#707984] mx-auto" />
          <h2 className="text-[14px] font-semibold text-[#E6E8EB]">
            No server instances available yet
          </h2>
          <p className="text-[12px] text-[#9AA3AD] max-w-md mx-auto">
            Create a PaperMC server instance first so you can inspect online players, manage whitelist access, operators, kicks, and bans.
          </p>
          <button
            type="button"
            onClick={onOpenInstances}
            className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] text-[#101214] hover:bg-white"
          >
            Open Server Instances
          </button>
        </section>
      )}

      {/* No selection prompt */}
      {instances.length > 0 && !selectedInstance && (
        <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-8 text-center space-y-2">
          <Users className="w-7 h-7 text-[#707984] mx-auto" />
          <h2 className="text-[14px] font-semibold text-[#E6E8EB]">
            Select a server instance
          </h2>
          <p className="text-[12px] text-[#9AA3AD]">
            Choose a server above to load player lists and permission files for that exact instance.
          </p>
        </section>
      )}

      {/* Active Instance Panel */}
      {selectedInstance && (
        <>
          {/* Error & Action Outcome Banners */}
          {(playerState.error || actionError) && (
            <div
              role="alert"
              className="rounded-[3px] border border-[#F85149]/40 bg-[#F85149]/10 p-3 flex items-start gap-2.5 text-[12px] text-[#FF7B72]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1 min-w-0">
                <p className="font-medium">
                  {actionError ?? playerState.error?.message}
                </p>
                <p className="text-[11px] text-[#E6E8EB]/80">
                  Existing server and player files were preserved. Refresh player administration and review current state before retrying.
                </p>
              </div>
              <button
                type="button"
                aria-label="Dismiss error"
                onClick={() => setActionError(null)}
                className="text-[#FF7B72]/80 hover:text-[#FF7B72]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {lastResult && (
            <div
              role="status"
              className={`rounded-[3px] border p-3 flex items-start gap-2.5 text-[12px] ${
                lastResult.outcome === 'confirmed' ||
                lastResult.outcome === 'applied_offline'
                  ? 'border-[#3FB950]/40 bg-[#3FB950]/10 text-[#56D364]'
                  : lastResult.outcome === 'rejected'
                    ? 'border-[#F85149]/40 bg-[#F85149]/10 text-[#FF7B72]'
                    : 'border-[#D29922]/40 bg-[#D29922]/10 text-[#E3B341]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">
                    {formatActionOutcomeLabel(lastResult.outcome)}
                  </span>
                  <span className="text-[11px] opacity-80">
                    ({lastResult.targetName})
                  </span>
                </div>
                <p className="text-[#E6E8EB]">{lastResult.message}</p>
                {advancedMode && (lastResult.evidenceLine || lastResult.backupPath) && (
                  <div className="text-[11px] font-mono-tabular text-[#9AA3AD] space-y-0.5 pt-1">
                    {lastResult.evidenceLine && (
                      <div>Evidence: {lastResult.evidenceLine}</div>
                    )}
                    {lastResult.backupPath && (
                      <div>Backup: {lastResult.backupPath}</div>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label="Dismiss status message"
                onClick={() => setLastResult(null)}
                className="opacity-70 hover:opacity-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Mode Note */}
          {snapshot && (
            <div className="rounded-[3px] border border-[#30363D] bg-[#121518] px-3 py-2 text-[11px] text-[#9AA3AD] flex flex-wrap items-center justify-between gap-2">
              <span>{snapshot.offlineEditingNote}</span>
              {advancedMode && (
                <span className="font-mono-tabular text-[#707984]">
                  known UUIDs: {snapshot.knownUuidCount}
                </span>
              )}
            </div>
          )}

          {/* Tabs + Search */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#262B31] pb-2">
            <div
              role="tablist"
              aria-label="Player administration sections"
              className="flex flex-wrap items-center gap-1"
            >
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-[3px] text-[12px] font-medium transition-colors ${
                    activeTab === tab.id
                      ? 'bg-[#22272D] text-[#E6E8EB] border border-[#30363D]'
                      : 'text-[#9AA3AD] hover:text-[#E6E8EB] border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab !== 'overview' && (
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#707984] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search player name or UUID..."
                  aria-label="Search players"
                  className="w-full rounded-[3px] border border-[#30363D] bg-[#101214] pl-8 pr-3 py-1.5 text-[12px] text-[#E6E8EB] placeholder-[#707984]"
                />
              </div>
            )}
          </div>

          {/* Overview Tab */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-1">
                  <div className="text-[11px] text-[#9AA3AD]">Online Players</div>
                  <div className="text-[20px] font-semibold font-mono-tabular text-[#E6E8EB]">
                    {snapshot?.online.onlineCount !== null &&
                    snapshot?.online.onlineCount !== undefined
                      ? snapshot.online.maxPlayers !== null
                        ? `${snapshot.online.onlineCount} / ${snapshot.online.maxPlayers}`
                        : String(snapshot.online.onlineCount)
                      : '—'}
                  </div>
                  <div className="text-[11px] text-[#707984]">
                    {snapshot
                      ? formatOnlineQueryStatusLabel(snapshot.online.status)
                      : mode === 'tauri-desktop'
                        ? 'Not loaded'
                        : 'Desktop app required'}
                  </div>
                </div>

                <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-1">
                  <div className="text-[11px] text-[#9AA3AD]">Whitelist</div>
                  <div className="text-[20px] font-semibold font-mono-tabular text-[#E6E8EB]">
                    {countDisplay(snapshot?.whitelist.entryCount)}
                  </div>
                  <div className="text-[11px] text-[#707984]">
                    {snapshot ? `whitelist.json (${snapshot.whitelist.status})` : '—'}
                  </div>
                </div>

                <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-1">
                  <div className="text-[11px] text-[#9AA3AD]">Operators (OP)</div>
                  <div className="text-[20px] font-semibold font-mono-tabular text-[#E6E8EB]">
                    {countDisplay(snapshot?.operators.entryCount)}
                  </div>
                  <div className="text-[11px] text-[#707984]">
                    {snapshot ? `ops.json (${snapshot.operators.status})` : '—'}
                  </div>
                </div>

                <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-1">
                  <div className="text-[11px] text-[#9AA3AD]">Banned Players</div>
                  <div className="text-[20px] font-semibold font-mono-tabular text-[#E6E8EB]">
                    {countDisplay(snapshot?.bans.entryCount)}
                  </div>
                  <div className="text-[11px] text-[#707984]">
                    {snapshot ? `banned-players.json (${snapshot.bans.status})` : '—'}
                  </div>
                </div>
              </div>

              <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 text-[12px] text-[#9AA3AD] space-y-2">
                <p>
                  <strong className="text-[#E6E8EB]">Separate player states:</strong> Online presence, Whitelist access, Operator (OP) privileges, and Ban status are independent properties. Adding a player to the whitelist does not make them online, and banning an entry does not erase their historical records.
                </p>
                {snapshot && (
                  <p className="text-[11px] text-[#707984]">
                    {snapshot.online.message}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Online Players Tab */}
          {activeTab === 'online' && (
            <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                    Online Players
                  </h2>
                  <p className="text-[11px] text-[#9AA3AD]">
                    {snapshot?.online.message ??
                      'Load the selected instance inside the Windows Tauri app to query live players.'}
                  </p>
                </div>
                {mode === 'tauri-desktop' && (
                  <button
                    type="button"
                    disabled={!isRunning || playerState.loading}
                    onClick={() =>
                      onQueryOnline(selectedInstance.instanceId, currentRunId)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${playerState.loading ? 'animate-spin' : ''}`}
                    />
                    Refresh Online
                  </button>
                )}
              </div>

              {filteredOnline.length === 0 ? (
                <div className="rounded-[3px] border border-dashed border-[#30363D] p-6 text-center text-[12px] text-[#9AA3AD]">
                  {!snapshot
                    ? 'Online player status is unavailable in browser preview.'
                    : snapshot.online.status === 'server_not_running'
                      ? 'Server is not running. Start it to inspect live online players.'
                      : snapshot.online.status === 'no_players_online'
                        ? '0 players are currently online.'
                        : snapshot.online.status === 'timeout' ||
                            snapshot.online.status === 'unavailable'
                          ? snapshot.online.message
                          : 'No players match your current filter.'}
                </div>
              ) : (
                <div className="divide-y divide-[#262B31] border border-[#262B31] rounded-[3px]">
                  {filteredOnline.map((player) => (
                    <div
                      key={player.name}
                      className="p-3 flex flex-wrap items-center justify-between gap-3 bg-[#121518]"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-[#E6E8EB]">
                            {player.name}
                          </span>
                          {renderStatusBadges({
                            isOnline: true,
                            isOp: player.isOp,
                            isWhitelisted: player.isWhitelisted,
                            isBanned: player.isBanned,
                          })}
                        </div>
                        {advancedMode && (
                          <div className="text-[11px] font-mono-tabular text-[#707984]">
                            UUID: {player.uuid ?? 'unknown'}
                          </div>
                        )}
                        {player.lastObservedEvent && (
                          <div className="text-[11px] text-[#9AA3AD]">
                            Historical: {player.lastObservedEvent}
                            {player.lastObservedTime
                              ? ` (${player.lastObservedTime})`
                              : ''}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!canMutate}
                          onClick={() =>
                            openConfirm({
                              kind: 'operator',
                              action: player.isOp ? 'revoke' : 'grant',
                              playerName: player.name,
                              playerUuid: player.uuid ?? undefined,
                            })
                          }
                          className="px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
                        >
                          {player.isOp ? 'De-OP' : 'Make OP'}
                        </button>
                        <button
                          type="button"
                          disabled={!isRunning || !canMutate}
                          onClick={() =>
                            openConfirm({
                              kind: 'kick',
                              playerName: player.name,
                            })
                          }
                          className="px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#D29922]/15 hover:bg-[#D29922]/25 text-[#E3B341] border border-[#D29922]/30 disabled:opacity-50"
                        >
                          Kick
                        </button>
                        <button
                          type="button"
                          disabled={!canMutate}
                          onClick={() =>
                            openConfirm({
                              kind: 'ban',
                              action: 'ban',
                              playerName: player.name,
                              playerUuid: player.uuid ?? undefined,
                            })
                          }
                          className="px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#F85149]/15 hover:bg-[#F85149]/25 text-[#FF7B72] border border-[#F85149]/30 disabled:opacity-50"
                        >
                          Ban
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {advancedMode && snapshot?.online.rawEvidenceLine && (
                <div className="text-[11px] font-mono-tabular text-[#707984] pt-1">
                  Last console evidence: {snapshot.online.rawEvidenceLine}
                </div>
              )}
            </section>
          )}

          {/* Whitelist Tab */}
          {activeTab === 'whitelist' && (
            <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                    Whitelist Management
                  </h2>
                  <p className="text-[11px] text-[#9AA3AD]">
                    Adding a player to the whitelist permits them to join when whitelist mode is enabled; it does not mean they are currently online.
                  </p>
                </div>
                {advancedMode && snapshot?.whitelist.sha256 && (
                  <span className="text-[10px] font-mono-tabular text-[#707984]">
                    sha256: {snapshot.whitelist.sha256.slice(0, 12)}…
                  </span>
                )}
              </div>

              {snapshot?.whitelist.errorMessage && (
                <div className="rounded-[3px] border border-[#F85149]/40 bg-[#F85149]/10 p-3 text-[12px] text-[#FF7B72]">
                  {snapshot.whitelist.errorMessage}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!canEditWhitelist) return;
                  openConfirm({
                    kind: 'whitelist',
                    action: 'add',
                    playerName: wlDraftName,
                    playerUuid: wlDraftUuid || undefined,
                  });
                }}
                className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end"
              >
                <div className="space-y-1">
                  <label
                    htmlFor="wl-player-name"
                    className="text-[11px] text-[#9AA3AD]"
                  >
                    Minecraft Username
                  </label>
                  <input
                    id="wl-player-name"
                    type="text"
                    value={wlDraftName}
                    onChange={(e) => setWlDraftName(e.target.value)}
                    placeholder="e.g. Steve"
                    maxLength={16}
                    className="w-full rounded-[3px] border border-[#30363D] bg-[#101214] px-2.5 py-1.5 text-[12px] text-[#E6E8EB]"
                  />
                </div>
                {!isRunning && (
                  <div className="space-y-1">
                    <label
                      htmlFor="wl-player-uuid"
                      className="text-[11px] text-[#9AA3AD]"
                    >
                      UUID (optional if in usercache)
                    </label>
                    <input
                      id="wl-player-uuid"
                      type="text"
                      value={wlDraftUuid}
                      onChange={(e) => setWlDraftUuid(e.target.value)}
                      placeholder="xxxxxxxx-xxxx-..."
                      className="w-full rounded-[3px] border border-[#30363D] bg-[#101214] px-2.5 py-1.5 text-[12px] text-[#E6E8EB] font-mono-tabular"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={!canEditWhitelist}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] text-[#101214] hover:bg-white disabled:opacity-50"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add to Whitelist
                </button>
              </form>

              {filteredWhitelist.length === 0 ? (
                <div className="rounded-[3px] border border-dashed border-[#30363D] p-5 text-center text-[12px] text-[#9AA3AD]">
                  No whitelist entries to display.
                </div>
              ) : (
                <div className="divide-y divide-[#262B31] border border-[#262B31] rounded-[3px]">
                  {filteredWhitelist.map((entry) => (
                    <div
                      key={`${entry.name}-${entry.uuid ?? ''}`}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 bg-[#121518]"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-[#E6E8EB]">
                            {entry.name}
                          </span>
                          {renderStatusBadges({
                            isOnline: entry.isOnline,
                            isWhitelisted: true,
                            isOp: entry.isOp,
                            isBanned: entry.isBanned,
                          })}
                        </div>
                        {advancedMode && (
                          <div className="text-[11px] font-mono-tabular text-[#707984]">
                            UUID: {entry.uuid ?? 'unknown'}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!canEditWhitelist}
                        onClick={() =>
                          openConfirm({
                            kind: 'whitelist',
                            action: 'remove',
                            playerName: entry.name,
                            playerUuid: entry.uuid ?? undefined,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
                      >
                        <UserMinus className="w-3 h-3" />
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Operators Tab */}
          {activeTab === 'operators' && (
            <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-4">
              <div className="rounded-[3px] border border-[#D29922]/30 bg-[#D29922]/10 p-3 flex items-start gap-2 text-[12px] text-[#E3B341]">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Operators (OPs) have full access to powerful server commands, including changing game rules, stopping the server, and moderating players. Only grant OP to people you fully trust.
                </span>
              </div>

              {snapshot?.operators.errorMessage && (
                <div className="rounded-[3px] border border-[#F85149]/40 bg-[#F85149]/10 p-3 text-[12px] text-[#FF7B72]">
                  {snapshot.operators.errorMessage}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!canEditOperators) return;
                  openConfirm({
                    kind: 'operator',
                    action: 'grant',
                    playerName: opDraftName,
                    playerUuid: opDraftUuid || undefined,
                  });
                }}
                className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end"
              >
                <div className="space-y-1">
                  <label
                    htmlFor="op-player-name"
                    className="text-[11px] text-[#9AA3AD]"
                  >
                    Minecraft Username
                  </label>
                  <input
                    id="op-player-name"
                    type="text"
                    value={opDraftName}
                    onChange={(e) => setOpDraftName(e.target.value)}
                    placeholder="e.g. Alex"
                    maxLength={16}
                    className="w-full rounded-[3px] border border-[#30363D] bg-[#101214] px-2.5 py-1.5 text-[12px] text-[#E6E8EB]"
                  />
                </div>
                {!isRunning && (
                  <div className="space-y-1">
                    <label
                      htmlFor="op-player-uuid"
                      className="text-[11px] text-[#9AA3AD]"
                    >
                      UUID (optional if in usercache)
                    </label>
                    <input
                      id="op-player-uuid"
                      type="text"
                      value={opDraftUuid}
                      onChange={(e) => setOpDraftUuid(e.target.value)}
                      placeholder="xxxxxxxx-xxxx-..."
                      className="w-full rounded-[3px] border border-[#30363D] bg-[#101214] px-2.5 py-1.5 text-[12px] text-[#E6E8EB] font-mono-tabular"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={!canEditOperators}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#D29922] text-[#101214] hover:bg-[#E3B341] disabled:opacity-50"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Grant OP
                </button>
              </form>

              {filteredOperators.length === 0 ? (
                <div className="rounded-[3px] border border-dashed border-[#30363D] p-5 text-center text-[12px] text-[#9AA3AD]">
                  No server operators recorded.
                </div>
              ) : (
                <div className="divide-y divide-[#262B31] border border-[#262B31] rounded-[3px]">
                  {filteredOperators.map((entry) => (
                    <div
                      key={`${entry.name}-${entry.uuid ?? ''}`}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 bg-[#121518]"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-[#E6E8EB]">
                            {entry.name}
                          </span>
                          {renderStatusBadges({
                            isOnline: entry.isOnline,
                            isWhitelisted: entry.isWhitelisted,
                            isOp: true,
                            isBanned: entry.isBanned,
                          })}
                        </div>
                        {advancedMode && (
                          <div className="text-[11px] font-mono-tabular text-[#707984]">
                            UUID: {entry.uuid ?? 'unknown'} · Level:{' '}
                            {entry.level ?? '—'} · Bypass limit:{' '}
                            {entry.bypassesPlayerLimit === null
                              ? '—'
                              : entry.bypassesPlayerLimit
                                ? 'yes'
                                : 'no'}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!canEditOperators}
                        onClick={() =>
                          openConfirm({
                            kind: 'operator',
                            action: 'revoke',
                            playerName: entry.name,
                            playerUuid: entry.uuid ?? undefined,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
                      >
                        <ShieldOff className="w-3 h-3" />
                        Remove OP
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Bans Tab */}
          {activeTab === 'bans' && (
            <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-4">
              <div className="space-y-1">
                <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                  Player Bans &amp; Pardons
                </h2>
                <p className="text-[11px] text-[#9AA3AD]">
                  Player bans block a specific Minecraft player account only (not IP addresses). Banning and online status are tracked separately.
                </p>
              </div>

              {snapshot?.bans.errorMessage && (
                <div className="rounded-[3px] border border-[#F85149]/40 bg-[#F85149]/10 p-3 text-[12px] text-[#FF7B72]">
                  {snapshot.bans.errorMessage}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!canEditBans) return;
                  openConfirm({
                    kind: 'ban',
                    action: 'ban',
                    playerName: banDraftName,
                    playerUuid: banDraftUuid || undefined,
                    reason: banDraftReason || undefined,
                  });
                }}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-end"
              >
                <div className="space-y-1">
                  <label
                    htmlFor="ban-player-name"
                    className="text-[11px] text-[#9AA3AD]"
                  >
                    Minecraft Username
                  </label>
                  <input
                    id="ban-player-name"
                    type="text"
                    value={banDraftName}
                    onChange={(e) => setBanDraftName(e.target.value)}
                    placeholder="e.g. Griefer123"
                    maxLength={16}
                    className="w-full rounded-[3px] border border-[#30363D] bg-[#101214] px-2.5 py-1.5 text-[12px] text-[#E6E8EB]"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="ban-player-reason"
                    className="text-[11px] text-[#9AA3AD]"
                  >
                    Reason (optional)
                  </label>
                  <input
                    id="ban-player-reason"
                    type="text"
                    value={banDraftReason}
                    onChange={(e) => setBanDraftReason(e.target.value)}
                    placeholder="e.g. Griefing spawn area"
                    maxLength={200}
                    className="w-full rounded-[3px] border border-[#30363D] bg-[#101214] px-2.5 py-1.5 text-[12px] text-[#E6E8EB]"
                  />
                </div>
                {!isRunning && (
                  <div className="space-y-1">
                    <label
                      htmlFor="ban-player-uuid"
                      className="text-[11px] text-[#9AA3AD]"
                    >
                      UUID (optional if cached)
                    </label>
                    <input
                      id="ban-player-uuid"
                      type="text"
                      value={banDraftUuid}
                      onChange={(e) => setBanDraftUuid(e.target.value)}
                      placeholder="xxxxxxxx-xxxx-..."
                      className="w-full rounded-[3px] border border-[#30363D] bg-[#101214] px-2.5 py-1.5 text-[12px] text-[#E6E8EB] font-mono-tabular"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={!canEditBans}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#F85149] text-white hover:bg-[#FF7B72] hover:text-[#101214] disabled:opacity-50"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Ban Player
                </button>
              </form>

              {filteredBans.length === 0 ? (
                <div className="rounded-[3px] border border-dashed border-[#30363D] p-5 text-center text-[12px] text-[#9AA3AD]">
                  No banned players recorded.
                </div>
              ) : (
                <div className="divide-y divide-[#262B31] border border-[#262B31] rounded-[3px]">
                  {filteredBans.map((entry) => (
                    <div
                      key={`${entry.name}-${entry.uuid ?? ''}`}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 bg-[#121518]"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-[#E6E8EB]">
                            {entry.name}
                          </span>
                          {renderStatusBadges({
                            isOnline: entry.isOnline,
                            isWhitelisted: entry.isWhitelisted,
                            isOp: entry.isOp,
                            isBanned: true,
                          })}
                        </div>
                        <div className="text-[11px] text-[#9AA3AD]">
                          Reason: {entry.reason ?? 'No reason recorded'}
                        </div>
                        {advancedMode && (
                          <div className="text-[11px] font-mono-tabular text-[#707984]">
                            UUID: {entry.uuid ?? 'unknown'} · Created:{' '}
                            {entry.created ?? '—'} · Expires:{' '}
                            {entry.expires ?? '—'}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!canEditBans}
                        onClick={() =>
                          openConfirm({
                            kind: 'ban',
                            action: 'unban',
                            playerName: entry.name,
                            playerUuid: entry.uuid ?? undefined,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
                      >
                        <UserCheck className="w-3 h-3" />
                        Unban
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Player History Tab */}
          {activeTab === 'history' && (
            <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-3">
              <div className="flex items-start gap-2 text-[12px] text-[#9AA3AD]">
                <Clock className="w-4 h-4 text-[#707984] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                    Player History (Historical — Not Live)
                  </h2>
                  <p className="text-[11px] text-[#9AA3AD]">
                    {snapshot?.historyNote ??
                      'Local history is read from usercache.json and logs/latest.log inside the Windows Tauri desktop app.'}
                  </p>
                </div>
              </div>

              {filteredHistory.length === 0 ? (
                <div className="rounded-[3px] border border-dashed border-[#30363D] p-5 text-center text-[12px] text-[#9AA3AD]">
                  No historical player observations found yet.
                </div>
              ) : (
                <div className="divide-y divide-[#262B31] border border-[#262B31] rounded-[3px]">
                  {filteredHistory.map((item) => (
                    <div
                      key={item.name}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 bg-[#121518]"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-[#E6E8EB]">
                            {item.name}
                          </span>
                          {renderStatusBadges({
                            isWhitelisted: item.isWhitelisted,
                            isOp: item.isOp,
                            isBanned: item.isBanned,
                          })}
                        </div>
                        <div className="text-[11px] text-[#9AA3AD]">
                          {item.lastEvent}
                          {item.lastEventTime ? ` · ${item.lastEventTime}` : ''}
                        </div>
                        {advancedMode && (
                          <div className="text-[11px] font-mono-tabular text-[#707984]">
                            UUID: {item.uuid ?? 'unknown'} · Source: {item.sourceNote}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Confirmation Dialog */}
      {pendingAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="player-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md rounded-[4px] border border-[#30363D] bg-[#171A1E] shadow-2xl overflow-hidden text-[12px]">
            <div className="px-4 py-3 border-b border-[#262B31] bg-[#121518] flex items-center justify-between">
              <h3
                id="player-confirm-title"
                className="text-[13px] font-semibold text-[#E6E8EB]"
              >
                {pendingAction.kind === 'whitelist' &&
                  (pendingAction.action === 'add'
                    ? 'Confirm Whitelist Addition'
                    : 'Confirm Whitelist Removal')}
                {pendingAction.kind === 'operator' &&
                  (pendingAction.action === 'grant'
                    ? 'Confirm Operator (OP) Privileges'
                    : 'Confirm Remove Operator (OP)')}
                {pendingAction.kind === 'kick' && 'Confirm Kick Player'}
                {pendingAction.kind === 'ban' &&
                  (pendingAction.action === 'ban'
                    ? 'Confirm Ban Player'
                    : 'Confirm Unban Player')}
              </h3>
              <button
                type="button"
                aria-label="Cancel action"
                onClick={() => setPendingAction(null)}
                className="text-[#9AA3AD] hover:text-[#E6E8EB]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-[#E6E8EB] leading-relaxed">
                Player:{' '}
                <strong className="font-mono-tabular">
                  {pendingAction.playerName}
                </strong>
              </p>
              <p className="text-[#9AA3AD] leading-relaxed">
                {pendingAction.kind === 'operator' &&
                  pendingAction.action === 'grant' &&
                  'Warning: Granting OP gives this player access to powerful administrative commands that can modify the world, players, or stop the server.'}
                {pendingAction.kind === 'operator' &&
                  pendingAction.action === 'revoke' &&
                  'This player will lose access to operator-only administrative commands.'}
                {pendingAction.kind === 'whitelist' &&
                  pendingAction.action === 'add' &&
                  'This allows the player to connect when whitelist protection is enabled. It does not mean they are currently online.'}
                {pendingAction.kind === 'whitelist' &&
                  pendingAction.action === 'remove' &&
                  'This removes the player from the whitelist. They will not be able to rejoin if whitelist protection is enabled.'}
                {pendingAction.kind === 'kick' &&
                  'This disconnects the player from the running server immediately if they are still online.'}
                {pendingAction.kind === 'ban' &&
                  pendingAction.action === 'ban' &&
                  'This bans the player account from joining this server until pardoned (IP addresses are not banned).'}
                {pendingAction.kind === 'ban' &&
                  pendingAction.action === 'unban' &&
                  'This removes the player account ban so they can connect again (subject to whitelist rules).'}
              </p>

              {(pendingAction.kind === 'kick' ||
                (pendingAction.kind === 'ban' &&
                  pendingAction.action === 'ban')) && (
                <div className="space-y-1">
                  <label
                    htmlFor="confirm-action-reason"
                    className="text-[11px] text-[#9AA3AD]"
                  >
                    Reason (optional, max 200 bytes)
                  </label>
                  <input
                    id="confirm-action-reason"
                    type="text"
                    value={confirmReasonDraft}
                    onChange={(e) => setConfirmReasonDraft(e.target.value)}
                    placeholder="Enter a short plain-text reason..."
                    maxLength={200}
                    className="w-full rounded-[3px] border border-[#30363D] bg-[#101214] px-2.5 py-1.5 text-[12px] text-[#E6E8EB]"
                  />
                </div>
              )}

              {actionError && (
                <div className="rounded-[3px] border border-[#F85149]/40 bg-[#F85149]/10 p-2 text-[11px] text-[#FF7B72]">
                  {actionError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#262B31]">
                <button
                  type="button"
                  disabled={actionSubmitting}
                  onClick={() => setPendingAction(null)}
                  className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={actionSubmitting}
                  onClick={() => void handleConfirmAction()}
                  className={`px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold disabled:opacity-50 ${
                    pendingAction.kind === 'ban' &&
                    pendingAction.action === 'ban'
                      ? 'bg-[#F85149] text-white hover:bg-[#FF7B72]'
                      : 'bg-[#E6E8EB] text-[#101214] hover:bg-white'
                  }`}
                >
                  {actionSubmitting ? 'Working...' : 'Confirm'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
