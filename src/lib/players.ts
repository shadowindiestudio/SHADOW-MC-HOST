import { InstanceLifecycleState, isValidInstanceId } from './instances';
import { utf8ByteLength } from './console';

export const MAX_PLAYER_REASON_BYTES = 200;
export const MISSING_FILE_SENTINEL = 'missing';

export type OnlineQueryStatus =
  | 'server_not_running'
  | 'no_players_online'
  | 'refreshed'
  | 'stale'
  | 'unavailable'
  | 'timeout';

export type PermissionFileStatus =
  | 'missing'
  | 'valid'
  | 'malformed'
  | 'access_denied'
  | 'too_large';

export type PlayerActionOutcome =
  | 'confirmed'
  | 'rejected'
  | 'unknown_timeout'
  | 'submitted'
  | 'applied_offline';

export type WhitelistActionKind = 'add' | 'remove';
export type OperatorActionKind = 'grant' | 'revoke';
export type BanActionKind = 'ban' | 'unban';

export interface OnlinePlayerEntry {
  name: string;
  uuid: string | null;
  isOp: boolean;
  isWhitelisted: boolean;
  isBanned: boolean;
  lastObservedEvent: string | null;
  lastObservedTime: string | null;
}

export interface OnlinePlayersState {
  status: OnlineQueryStatus;
  onlineCount: number | null;
  maxPlayers: number | null;
  players: OnlinePlayerEntry[];
  checkedAtEpochMs: number;
  message: string;
  rawEvidenceLine: string | null;
}

export interface WhitelistPlayerEntry {
  name: string;
  uuid: string | null;
  isOnline: boolean | null;
  isOp: boolean;
  isBanned: boolean;
}

export interface OperatorPlayerEntry {
  name: string;
  uuid: string | null;
  level: number | null;
  bypassesPlayerLimit: boolean | null;
  isOnline: boolean | null;
  isWhitelisted: boolean;
  isBanned: boolean;
}

export interface BannedPlayerEntry {
  name: string;
  uuid: string | null;
  created: string | null;
  source: string | null;
  expires: string | null;
  reason: string | null;
  isOnline: boolean | null;
  isWhitelisted: boolean;
  isOp: boolean;
}

export interface PlayerHistoryEntry {
  name: string;
  uuid: string | null;
  lastEvent: string;
  lastEventTime: string | null;
  sourceNote: string;
  isOp: boolean;
  isWhitelisted: boolean;
  isBanned: boolean;
}

export interface PermissionFileState<T> {
  fileName: string;
  status: PermissionFileStatus;
  sha256: string | null;
  entryCount: number | null;
  errorMessage: string | null;
  entries: T[];
}

export interface PlayerAdminSnapshot {
  instanceId: string;
  lifecycleState: InstanceLifecycleState;
  processRunning: boolean;
  runId: number | null;
  stdinAvailable: boolean;
  serverDirExists: boolean;
  offlineEditingSupported: boolean;
  offlineEditingNote: string;
  online: OnlinePlayersState;
  whitelist: PermissionFileState<WhitelistPlayerEntry>;
  operators: PermissionFileState<OperatorPlayerEntry>;
  bans: PermissionFileState<BannedPlayerEntry>;
  history: PlayerHistoryEntry[];
  historyAvailable: boolean;
  historyNote: string;
  knownUuidCount: number;
  fetchedAtEpochMs: number;
}

export interface PlayerActionResult {
  instanceId: string;
  runId: number | null;
  action: string;
  targetName: string;
  targetUuid: string | null;
  outcome: PlayerActionOutcome;
  message: string;
  backupPath: string | null;
  evidenceLine: string | null;
  executedVia: string;
  snapshot: PlayerAdminSnapshot;
}

function isUnsafeControlOrBidi(codePoint: number): boolean {
  return (
    codePoint < 0x20 ||
    codePoint === 0x7f ||
    (codePoint >= 0x80 && codePoint <= 0x9f) ||
    codePoint === 0x00a7 || // Minecraft legacy formatting prefix (§)
    (codePoint >= 0x200b && codePoint <= 0x200f) || // Zero-width / directional marks
    codePoint === 0x2028 || // Unicode line separator
    codePoint === 0x2029 || // Unicode paragraph separator
    (codePoint >= 0x202a && codePoint <= 0x202e) || // Bidi embedding / override
    codePoint === 0x2060 || // Word joiner
    (codePoint >= 0x2066 && codePoint <= 0x2069) || // Bidi isolates
    codePoint === 0xfeff // BOM / zero-width no-break space
  );
}

export function validatePlayerNameClient(
  raw: string,
): { valid: true; name: string } | { valid: false; error: string } {
  if (typeof raw !== 'string' || raw.length === 0) {
    return {
      valid: false,
      error: 'Enter a Minecraft player username before continuing.',
    };
  }
  if (raw !== raw.trim()) {
    return {
      valid: false,
      error: 'Player username cannot contain leading or trailing whitespace.',
    };
  }
  for (let i = 0; i < raw.length; i += 1) {
    const cp = raw.codePointAt(i) ?? raw.charCodeAt(i);
    if (isUnsafeControlOrBidi(cp)) {
      return {
        valid: false,
        error: 'Player username cannot contain control characters or newlines.',
      };
    }
    if (cp > 0xffff) i += 1;
  }
  if (raw.length < 3 || raw.length > 16) {
    return {
      valid: false,
      error: 'Minecraft Java usernames must be between 3 and 16 characters long.',
    };
  }
  if (!/^[A-Za-z0-9_]+$/.test(raw)) {
    return {
      valid: false,
      error:
        'Minecraft Java usernames may only contain letters (A-Z, a-z), numbers (0-9), and underscores (_).',
    };
  }
  return { valid: true, name: raw };
}

export function validatePlayerUuidClient(
  raw: string,
): { valid: true; uuid: string } | { valid: false; error: string } {
  if (typeof raw !== 'string' || raw.length === 0) {
    return { valid: false, error: 'Player UUID cannot be empty.' };
  }
  if (raw !== raw.trim()) {
    return {
      valid: false,
      error: 'Player UUID cannot contain leading or trailing whitespace.',
    };
  }
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(raw)) {
    return {
      valid: false,
      error:
        'Player UUID must use the standard format xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.',
    };
  }
  return { valid: true, uuid: raw.toLowerCase() };
}

export function validatePlayerReasonClient(
  raw: string,
): { valid: true; reason: string | null } | { valid: false; error: string } {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Reason must be plain text.' };
  }
  if (raw.includes('\0') || raw.includes('\n') || raw.includes('\r')) {
    return {
      valid: false,
      error: 'Reason must be a single line without newlines or NUL characters.',
    };
  }
  for (let i = 0; i < raw.length; i += 1) {
    const cp = raw.codePointAt(i) ?? raw.charCodeAt(i);
    if (isUnsafeControlOrBidi(cp)) {
      return {
        valid: false,
        error: 'Reason cannot contain control or directional override characters.',
      };
    }
    if (cp > 0xffff) i += 1;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { valid: true, reason: null };
  }
  if (utf8ByteLength(trimmed) > MAX_PLAYER_REASON_BYTES) {
    return {
      valid: false,
      error: `Reason cannot exceed ${MAX_PLAYER_REASON_BYTES} bytes.`,
    };
  }
  return { valid: true, reason: trimmed };
}

const VALID_LIFECYCLE_STATES = new Set<InstanceLifecycleState>([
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
]);

const VALID_EXECUTED_VIA = new Set<string>(['live_console', 'offline_json']);

const VALID_ONLINE_STATUSES = new Set<OnlineQueryStatus>([
  'server_not_running',
  'no_players_online',
  'refreshed',
  'stale',
  'unavailable',
  'timeout',
]);

const VALID_FILE_STATUSES = new Set<PermissionFileStatus>([
  'missing',
  'valid',
  'malformed',
  'access_denied',
  'too_large',
]);

const VALID_OUTCOMES = new Set<PlayerActionOutcome>([
  'confirmed',
  'rejected',
  'unknown_timeout',
  'submitted',
  'applied_offline',
]);

function isNullableString(v: unknown): v is string | null {
  return v === null || typeof v === 'string';
}

function isNullableBoolean(v: unknown): v is boolean | null {
  return v === null || typeof v === 'boolean';
}

function isNullableNonNegInt(v: unknown): v is number | null {
  return (
    v === null ||
    (typeof v === 'number' && Number.isInteger(v) && v >= 0)
  );
}

function validateFileState<T>(
  raw: unknown,
  itemCheck: (item: unknown) => T | null,
): PermissionFileState<T> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.fileName !== 'string' ||
    typeof o.status !== 'string' ||
    !VALID_FILE_STATUSES.has(o.status as PermissionFileStatus) ||
    !isNullableString(o.sha256) ||
    !isNullableNonNegInt(o.entryCount) ||
    !isNullableString(o.errorMessage) ||
    !Array.isArray(o.entries)
  ) {
    return null;
  }
  const entries: T[] = [];
  for (const item of o.entries) {
    const parsed = itemCheck(item);
    if (!parsed) return null;
    entries.push(parsed);
  }
  return {
    fileName: o.fileName,
    status: o.status as PermissionFileStatus,
    sha256: o.sha256,
    entryCount: o.entryCount,
    errorMessage: o.errorMessage,
    entries,
  };
}

export function validatePlayerAdminSnapshot(
  raw: unknown,
): PlayerAdminSnapshot | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (
    !isValidInstanceId(o.instanceId) ||
    typeof o.lifecycleState !== 'string' ||
    !VALID_LIFECYCLE_STATES.has(o.lifecycleState as InstanceLifecycleState) ||
    typeof o.processRunning !== 'boolean' ||
    !isNullableNonNegInt(o.runId) ||
    typeof o.stdinAvailable !== 'boolean' ||
    typeof o.serverDirExists !== 'boolean' ||
    typeof o.offlineEditingSupported !== 'boolean' ||
    typeof o.offlineEditingNote !== 'string' ||
    typeof o.historyAvailable !== 'boolean' ||
    typeof o.historyNote !== 'string' ||
    typeof o.knownUuidCount !== 'number' ||
    !Number.isInteger(o.knownUuidCount) ||
    o.knownUuidCount < 0 ||
    typeof o.fetchedAtEpochMs !== 'number' ||
    !Number.isFinite(o.fetchedAtEpochMs) ||
    typeof o.online !== 'object' ||
    o.online === null ||
    !Array.isArray(o.history)
  ) {
    return null;
  }

  const on = o.online as Record<string, unknown>;
  if (
    typeof on.status !== 'string' ||
    !VALID_ONLINE_STATUSES.has(on.status as OnlineQueryStatus) ||
    !isNullableNonNegInt(on.onlineCount) ||
    !isNullableNonNegInt(on.maxPlayers) ||
    !Array.isArray(on.players) ||
    typeof on.checkedAtEpochMs !== 'number' ||
    !Number.isFinite(on.checkedAtEpochMs) ||
    typeof on.message !== 'string' ||
    !isNullableString(on.rawEvidenceLine)
  ) {
    return null;
  }

  const onlinePlayers: OnlinePlayerEntry[] = [];
  for (const p of on.players) {
    if (typeof p !== 'object' || p === null) return null;
    const pr = p as Record<string, unknown>;
    if (
      typeof pr.name !== 'string' ||
      !isNullableString(pr.uuid) ||
      typeof pr.isOp !== 'boolean' ||
      typeof pr.isWhitelisted !== 'boolean' ||
      typeof pr.isBanned !== 'boolean' ||
      !isNullableString(pr.lastObservedEvent) ||
      !isNullableString(pr.lastObservedTime)
    ) {
      return null;
    }
    onlinePlayers.push({
      name: pr.name,
      uuid: pr.uuid,
      isOp: pr.isOp,
      isWhitelisted: pr.isWhitelisted,
      isBanned: pr.isBanned,
      lastObservedEvent: pr.lastObservedEvent,
      lastObservedTime: pr.lastObservedTime,
    });
  }

  const whitelist = validateFileState<WhitelistPlayerEntry>(o.whitelist, (item) => {
    if (typeof item !== 'object' || item === null) return null;
    const r = item as Record<string, unknown>;
    if (
      typeof r.name !== 'string' ||
      !isNullableString(r.uuid) ||
      !isNullableBoolean(r.isOnline) ||
      typeof r.isOp !== 'boolean' ||
      typeof r.isBanned !== 'boolean'
    ) {
      return null;
    }
    return {
      name: r.name,
      uuid: r.uuid,
      isOnline: r.isOnline,
      isOp: r.isOp,
      isBanned: r.isBanned,
    };
  });
  if (!whitelist) return null;

  const operators = validateFileState<OperatorPlayerEntry>(o.operators, (item) => {
    if (typeof item !== 'object' || item === null) return null;
    const r = item as Record<string, unknown>;
    if (
      typeof r.name !== 'string' ||
      !isNullableString(r.uuid) ||
      !isNullableNonNegInt(r.level) ||
      !isNullableBoolean(r.bypassesPlayerLimit) ||
      !isNullableBoolean(r.isOnline) ||
      typeof r.isWhitelisted !== 'boolean' ||
      typeof r.isBanned !== 'boolean'
    ) {
      return null;
    }
    return {
      name: r.name,
      uuid: r.uuid,
      level: r.level,
      bypassesPlayerLimit: r.bypassesPlayerLimit,
      isOnline: r.isOnline,
      isWhitelisted: r.isWhitelisted,
      isBanned: r.isBanned,
    };
  });
  if (!operators) return null;

  const bans = validateFileState<BannedPlayerEntry>(o.bans, (item) => {
    if (typeof item !== 'object' || item === null) return null;
    const r = item as Record<string, unknown>;
    if (
      typeof r.name !== 'string' ||
      !isNullableString(r.uuid) ||
      !isNullableString(r.created) ||
      !isNullableString(r.source) ||
      !isNullableString(r.expires) ||
      !isNullableString(r.reason) ||
      !isNullableBoolean(r.isOnline) ||
      typeof r.isWhitelisted !== 'boolean' ||
      typeof r.isOp !== 'boolean'
    ) {
      return null;
    }
    return {
      name: r.name,
      uuid: r.uuid,
      created: r.created,
      source: r.source,
      expires: r.expires,
      reason: r.reason,
      isOnline: r.isOnline,
      isWhitelisted: r.isWhitelisted,
      isOp: r.isOp,
    };
  });
  if (!bans) return null;

  const history: PlayerHistoryEntry[] = [];
  for (const item of o.history) {
    if (typeof item !== 'object' || item === null) return null;
    const r = item as Record<string, unknown>;
    if (
      typeof r.name !== 'string' ||
      !isNullableString(r.uuid) ||
      typeof r.lastEvent !== 'string' ||
      !isNullableString(r.lastEventTime) ||
      typeof r.sourceNote !== 'string' ||
      typeof r.isOp !== 'boolean' ||
      typeof r.isWhitelisted !== 'boolean' ||
      typeof r.isBanned !== 'boolean'
    ) {
      return null;
    }
    history.push({
      name: r.name,
      uuid: r.uuid,
      lastEvent: r.lastEvent,
      lastEventTime: r.lastEventTime,
      sourceNote: r.sourceNote,
      isOp: r.isOp,
      isWhitelisted: r.isWhitelisted,
      isBanned: r.isBanned,
    });
  }

  return {
    instanceId: o.instanceId.trim(),
    lifecycleState: o.lifecycleState as InstanceLifecycleState,
    processRunning: o.processRunning,
    runId: o.runId,
    stdinAvailable: o.stdinAvailable,
    serverDirExists: o.serverDirExists,
    offlineEditingSupported: o.offlineEditingSupported,
    offlineEditingNote: o.offlineEditingNote,
    online: {
      status: on.status as OnlineQueryStatus,
      onlineCount: on.onlineCount,
      maxPlayers: on.maxPlayers,
      players: onlinePlayers,
      checkedAtEpochMs: on.checkedAtEpochMs,
      message: on.message,
      rawEvidenceLine: on.rawEvidenceLine,
    },
    whitelist,
    operators,
    bans,
    history,
    historyAvailable: o.historyAvailable,
    historyNote: o.historyNote,
    knownUuidCount: o.knownUuidCount,
    fetchedAtEpochMs: o.fetchedAtEpochMs,
  };
}

export function validatePlayerActionResult(
  raw: unknown,
): PlayerActionResult | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (
    !isValidInstanceId(o.instanceId) ||
    !isNullableNonNegInt(o.runId) ||
    typeof o.action !== 'string' ||
    o.action.trim().length === 0 ||
    typeof o.targetName !== 'string' ||
    !isNullableString(o.targetUuid) ||
    typeof o.outcome !== 'string' ||
    !VALID_OUTCOMES.has(o.outcome as PlayerActionOutcome) ||
    typeof o.message !== 'string' ||
    !isNullableString(o.backupPath) ||
    !isNullableString(o.evidenceLine) ||
    typeof o.executedVia !== 'string' ||
    !VALID_EXECUTED_VIA.has(o.executedVia)
  ) {
    return null;
  }
  const snapshot = validatePlayerAdminSnapshot(o.snapshot);
  if (!snapshot) return null;
  if (snapshot.instanceId !== o.instanceId.trim()) return null;
  return {
    instanceId: o.instanceId.trim(),
    runId: o.runId,
    action: o.action,
    targetName: o.targetName,
    targetUuid: o.targetUuid,
    outcome: o.outcome as PlayerActionOutcome,
    message: o.message,
    backupPath: o.backupPath,
    evidenceLine: o.evidenceLine,
    executedVia: o.executedVia,
    snapshot,
  };
}

export function formatOnlineQueryStatusLabel(status: OnlineQueryStatus): string {
  switch (status) {
    case 'server_not_running':
      return 'Server offline';
    case 'no_players_online':
      return '0 online';
    case 'refreshed':
      return 'Live refreshed';
    case 'stale':
      return 'Last observed (stale)';
    case 'timeout':
      return 'Query timed out';
    case 'unavailable':
      return 'Unavailable';
  }
}

export function formatActionOutcomeLabel(outcome: PlayerActionOutcome): string {
  switch (outcome) {
    case 'confirmed':
      return 'Confirmed by PaperMC';
    case 'rejected':
      return 'Rejected by PaperMC';
    case 'unknown_timeout':
      return 'Outcome unknown (timed out)';
    case 'submitted':
      return 'Submitted to console';
    case 'applied_offline':
      return 'Saved offline (backup verified)';
  }
}

export function filterPlayersBySearch<T extends { name: string; uuid?: string | null }>(
  items: readonly T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return items.slice();
  return items.filter(
    (item) =>
      item.name.toLowerCase().includes(needle) ||
      (item.uuid ? item.uuid.toLowerCase().includes(needle) : false),
  );
}
