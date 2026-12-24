export type ServerPropertiesStatus = 'present' | 'missing' | 'malformed';

export interface PropertyEntry {
  key: string;
  value: string;
  lineNumber: number;
  known: boolean;
  duplicateCount: number;
}

export interface ConfigIssue {
  lineNumber: number | null;
  key: string | null;
  message: string;
}

export interface ConfigBackupEntry {
  backupId: string;
  createdAtEpochMs: number;
  sizeBytes: number;
}

export interface ServerPropertiesSnapshot {
  instanceId: string;
  instanceName: string;
  status: ServerPropertiesStatus;
  serverRunning: boolean;
  restartRequiredNotice: string;
  properties: PropertyEntry[];
  duplicateKeys: string[];
  malformedLines: ConfigIssue[];
  rawLineCount: number;
  fileSizeBytes: number | null;
  fileSha256: string | null;
  lastModifiedEpochMs: number | null;
  backups: ConfigBackupEntry[];
  loadedAtEpochMs: number;
}

export interface PropertyUpdateItem {
  key: string;
  value: string;
}

export interface SaveServerPropertiesResult {
  snapshot: ServerPropertiesSnapshot;
  backupCreated: ConfigBackupEntry | null;
  changedKeys: string[];
  restartRequired: boolean;
  summary: string;
}

export interface RestoreServerPropertiesResult {
  snapshot: ServerPropertiesSnapshot;
  preRestoreBackup: ConfigBackupEntry | null;
  restoredBackupId: string;
  restartRequired: boolean;
  summary: string;
}

export type SettingCategory = 'identity' | 'players' | 'gameplay' | 'local_network';
export type SettingInputType = 'text' | 'number' | 'select' | 'boolean';

export interface SettingOption {
  value: string;
  label: string;
}

export interface BeginnerSettingDefinition {
  key: string;
  label: string;
  description: string;
  category: SettingCategory;
  inputType: SettingInputType;
  defaultValue: string;
  requiresRestart: true;
  options?: SettingOption[];
  min?: number;
  max?: number;
  maxLength?: number;
  warningNote?: string;
}

export interface PropertyDiffEntry {
  key: string;
  label: string;
  before: string | null;
  after: string;
  isNew: boolean;
}

export const BACKUP_FILE_PREFIX = 'server.properties.backup.';
export const BACKUP_FILE_SUFFIX = '.properties';
export const MAX_PROPERTY_KEY_LEN = 128;
export const MAX_PROPERTY_VALUE_LEN = 512;

const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

export const BEGINNER_SETTING_DEFINITIONS: readonly BeginnerSettingDefinition[] = [
  {
    key: 'motd',
    label: 'Server message (MOTD)',
    description: 'Short description shown under your server name in the Minecraft server list.',
    category: 'identity',
    inputType: 'text',
    defaultValue: 'SHADOW MC HOST Local Server',
    requiresRestart: true,
    maxLength: 120,
  },
  {
    key: 'gamemode',
    label: 'Default game mode',
    description: 'Starting game mode assigned to players joining for the first time.',
    category: 'identity',
    inputType: 'select',
    defaultValue: 'survival',
    requiresRestart: true,
    options: [
      { value: 'survival', label: 'Survival' },
      { value: 'creative', label: 'Creative' },
      { value: 'adventure', label: 'Adventure' },
      { value: 'spectator', label: 'Spectator' },
    ],
  },
  {
    key: 'difficulty',
    label: 'Difficulty',
    description: 'Controls hostile mob spawning, hunger, and damage across your world.',
    category: 'identity',
    inputType: 'select',
    defaultValue: 'normal',
    requiresRestart: true,
    options: [
      { value: 'peaceful', label: 'Peaceful' },
      { value: 'easy', label: 'Easy' },
      { value: 'normal', label: 'Normal' },
      { value: 'hard', label: 'Hard' },
    ],
  },
  {
    key: 'level-name',
    label: 'World folder name',
    description: 'Name of the folder where world data is stored. Changing this creates or loads a different world.',
    category: 'identity',
    inputType: 'text',
    defaultValue: 'world',
    requiresRestart: true,
    maxLength: 64,
    warningNote: 'Changing this does not delete your previous world, but players will enter a separate world folder on restart.',
  },
  {
    key: 'level-seed',
    label: 'World seed',
    description: 'Optional seed used only when generating a brand-new world.',
    category: 'identity',
    inputType: 'text',
    defaultValue: '',
    requiresRestart: true,
    maxLength: 128,
  },
  {
    key: 'max-players',
    label: 'Max players',
    description: 'Maximum number of players allowed online at the same time (1–1000).',
    category: 'players',
    inputType: 'number',
    defaultValue: '20',
    requiresRestart: true,
    min: 1,
    max: 1000,
  },
  {
    key: 'pvp',
    label: 'Player vs Player (PvP)',
    description: 'Allow players to damage each other in combat.',
    category: 'players',
    inputType: 'boolean',
    defaultValue: 'true',
    requiresRestart: true,
  },
  {
    key: 'online-mode',
    label: 'Online authentication',
    description: 'Verifies player accounts with Mojang/Microsoft. Keep enabled for security.',
    category: 'players',
    inputType: 'boolean',
    defaultValue: 'true',
    requiresRestart: true,
    warningNote: 'Disabling online mode removes account verification and allows anyone to join under any username.',
  },
  {
    key: 'white-list',
    label: 'Whitelist',
    description: 'Restrict server entry to players explicitly added to the whitelist.',
    category: 'players',
    inputType: 'boolean',
    defaultValue: 'false',
    requiresRestart: true,
  },
  {
    key: 'allow-flight',
    label: 'Allow flight',
    description: 'Prevent automatic kicks for players floating or using flight-related features.',
    category: 'players',
    inputType: 'boolean',
    defaultValue: 'false',
    requiresRestart: true,
  },
  {
    key: 'spawn-protection',
    label: 'Spawn protection radius',
    description: 'Block radius around spawn protected from non-operator edits (0 disables it).',
    category: 'players',
    inputType: 'number',
    defaultValue: '16',
    requiresRestart: true,
    min: 0,
    max: 256,
  },
  {
    key: 'view-distance',
    label: 'View distance (chunks)',
    description: 'How far players can see around them. Higher values use more RAM and CPU (2–32).',
    category: 'gameplay',
    inputType: 'number',
    defaultValue: '10',
    requiresRestart: true,
    min: 2,
    max: 32,
  },
  {
    key: 'simulation-distance',
    label: 'Simulation distance (chunks)',
    description: 'Radius where mobs, crops, and redstone stay active around players (2–32).',
    category: 'gameplay',
    inputType: 'number',
    defaultValue: '10',
    requiresRestart: true,
    min: 2,
    max: 32,
  },
  {
    key: 'spawn-monsters',
    label: 'Spawn monsters',
    description: 'Allow hostile mobs such as zombies, skeletons, and creepers to spawn.',
    category: 'gameplay',
    inputType: 'boolean',
    defaultValue: 'true',
    requiresRestart: true,
  },
  {
    key: 'spawn-animals',
    label: 'Spawn animals',
    description: 'Allow passive mobs such as cows, sheep, and pigs to spawn.',
    category: 'gameplay',
    inputType: 'boolean',
    defaultValue: 'true',
    requiresRestart: true,
  },
  {
    key: 'spawn-npcs',
    label: 'Spawn villagers',
    description: 'Allow villagers to spawn inside villages.',
    category: 'gameplay',
    inputType: 'boolean',
    defaultValue: 'true',
    requiresRestart: true,
  },
  {
    key: 'hardcore',
    label: 'Hardcore mode',
    description: 'Forces Hard difficulty and switches players to Spectator after dying.',
    category: 'gameplay',
    inputType: 'boolean',
    defaultValue: 'false',
    requiresRestart: true,
  },
  {
    key: 'server-port',
    label: 'Local server port',
    description: 'Local TCP port PaperMC listens on (default 25565). Does not configure router forwarding or public access.',
    category: 'local_network',
    inputType: 'number',
    defaultValue: '25565',
    requiresRestart: true,
    min: 1,
    max: 65535,
  },
];

const BOOLEAN_KEYS = new Set([
  'pvp',
  'online-mode',
  'white-list',
  'enforce-whitelist',
  'allow-flight',
  'spawn-monsters',
  'spawn-animals',
  'spawn-npcs',
  'hardcore',
  'force-gamemode',
  'generate-structures',
  'allow-nether',
  'enable-status',
  'enable-command-block',
  'enable-rcon',
  'enable-query',
  'sync-chunk-writes',
  'hide-online-players',
  'enforce-secure-profile',
]);

const INT_RANGES: Record<string, [number, number]> = {
  'max-players': [1, 1000],
  'server-port': [1, 65535],
  'rcon.port': [1, 65535],
  'query.port': [1, 65535],
  'view-distance': [2, 32],
  'simulation-distance': [2, 32],
  'spawn-protection': [0, 256],
  'max-world-size': [1, 29999984],
  'player-idle-timeout': [0, 10080],
  'pause-when-empty-seconds': [-1, 86400],
  'network-compression-threshold': [-1, 65536],
  'entity-broadcast-range-percentage': [10, 1000],
};

const ENUM_VALUES: Record<string, readonly string[]> = {
  gamemode: ['survival', 'creative', 'adventure', 'spectator'],
  difficulty: ['peaceful', 'easy', 'normal', 'hard'],
};

const BEGINNER_DEF_BY_KEY = new Map<string, BeginnerSettingDefinition>(
  BEGINNER_SETTING_DEFINITIONS.map((def) => [def.key, def]),
);

export function getSettingDefinition(key: string): BeginnerSettingDefinition | undefined {
  return BEGINNER_DEF_BY_KEY.get(key);
}

export function getSettingLabel(key: string): string {
  return BEGINNER_DEF_BY_KEY.get(key)?.label ?? key;
}

export function isValidBackupId(raw: string): boolean {
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > 96 ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    !trimmed.startsWith(BACKUP_FILE_PREFIX) ||
    !trimmed.endsWith(BACKUP_FILE_SUFFIX)
  ) {
    return false;
  }
  return /^[A-Za-z0-9._-]+$/.test(trimmed);
}

export function validatePropertyKey(rawKey: string): string | null {
  if (!rawKey) {
    return 'Property key cannot be empty.';
  }
  if (rawKey.length > MAX_PROPERTY_KEY_LEN) {
    return `Property key exceeds maximum length of ${MAX_PROPERTY_KEY_LEN} characters.`;
  }
  if (rawKey !== rawKey.trim()) {
    return 'Property key cannot have leading or trailing spaces.';
  }
  if (!/^[A-Za-z0-9._-]+$/.test(rawKey)) {
    return "Use only letters, digits, '.', '_', or '-' in property keys.";
  }
  return null;
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isValidIpv6Address(raw: string): boolean {
  if (raw.length === 0 || raw.length > 45 || !raw.includes(':')) {
    return false;
  }
  if (!/^[0-9a-fA-F:]+$/.test(raw)) {
    return false;
  }
  if (raw.includes(':::')) {
    return false;
  }
  const doubleColonParts = raw.split('::');
  if (doubleColonParts.length > 2) {
    return false;
  }
  const parseGroups = (segment: string): string[] | null => {
    if (segment.length === 0) {
      return [];
    }
    const parts = segment.split(':');
    for (const part of parts) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(part)) {
        return null;
      }
    }
    return parts;
  };
  if (doubleColonParts.length === 2) {
    const left = parseGroups(doubleColonParts[0]);
    const right = parseGroups(doubleColonParts[1]);
    if (!left || !right) {
      return false;
    }
    return left.length + right.length < 8;
  }
  const groups = parseGroups(raw);
  return groups !== null && groups.length === 8;
}

function isValidIpAddress(raw: string): boolean {
  if (raw.length === 0) {
    return true;
  }
  const ipv4Parts = raw.split('.');
  if (ipv4Parts.length === 4) {
    return ipv4Parts.every((part) => {
      if (!/^\d{1,3}$/.test(part)) {
        return false;
      }
      if (part.length > 1 && part.startsWith('0')) {
        return false;
      }
      const n = Number(part);
      return n >= 0 && n <= 255;
    });
  }
  return isValidIpv6Address(raw);
}

export function validatePropertyDraft(key: string, value: string): string | null {
  const keyErr = validatePropertyKey(key);
  if (keyErr) {
    return keyErr;
  }
  if (new TextEncoder().encode(value).length > MAX_PROPERTY_VALUE_LEN) {
    return `Value for '${key}' exceeds maximum length of ${MAX_PROPERTY_VALUE_LEN} bytes.`;
  }
  if (hasControlCharacters(value)) {
    return `Value for '${key}' cannot contain line breaks or control characters.`;
  }

  if (key === 'motd' && [...value].length > 120) {
    return 'Server message (MOTD) must be 120 characters or fewer.';
  }

  if (key in ENUM_VALUES) {
    const allowed = ENUM_VALUES[key];
    if (!allowed.includes(value)) {
      return `'${key}' must be one of: ${allowed.join(', ')}.`;
    }
  }

  if (BOOLEAN_KEYS.has(key)) {
    if (value !== 'true' && value !== 'false') {
      return `'${key}' must be true or false.`;
    }
  }

  if (key in INT_RANGES) {
    const [min, max] = INT_RANGES[key];
    if (!/^-?\d+$/.test(value)) {
      return `'${key}' must be a whole number between ${min} and ${max}.`;
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
      return `'${key}' must be between ${min} and ${max}.`;
    }
  }

  if (key === 'level-name') {
    const byteLen = new TextEncoder().encode(value).length;
    if (byteLen === 0 || byteLen > 64) {
      return 'World folder name must be between 1 and 64 UTF-8 bytes.';
    }
    if (value.includes('/') || value.includes('\\') || value.includes('..')) {
      return "World folder name cannot contain path separators or '..'.";
    }
    if (value.startsWith(' ') || value.endsWith(' ') || value.endsWith('.')) {
      return 'World folder name cannot start/end with spaces or end with a period.';
    }
    if (/[<>:"|?*]/.test(value)) {
      return 'World folder name contains characters not allowed on Windows.';
    }
    const stem = value.split('.')[0].toUpperCase();
    if (WINDOWS_RESERVED_NAMES.has(stem)) {
      return `'${value}' is a reserved Windows folder name.`;
    }
  }

  if (key === 'level-type') {
    if (value.length === 0 || value.length > 128 || !/^[A-Za-z0-9:._-]+$/.test(value)) {
      return "Use letters, digits, ':', '.', '_', or '-' for level-type.";
    }
  }

  if (key === 'level-seed' && [...value].length > 128) {
    return 'World seed must be 128 characters or fewer.';
  }

  if (key === 'server-ip' && !isValidIpAddress(value)) {
    return 'Enter a valid IPv4/IPv6 address or leave blank.';
  }

  return null;
}

export function buildPropertyMapFromSnapshot(
  snapshot: ServerPropertiesSnapshot,
): Record<string, string> {
  const map: Record<string, string> = {};
  // Java java.util.Properties.load() uses last-write-wins for duplicate keys.
  for (const entry of snapshot.properties) {
    map[entry.key] = entry.value;
  }
  return map;
}

export function computePropertyDiff(
  baseline: Record<string, string>,
  draft: Record<string, string>,
): PropertyDiffEntry[] {
  const keys = Array.from(new Set([...Object.keys(draft)])).sort();
  const diffs: PropertyDiffEntry[] = [];
  for (const key of keys) {
    const existed = Object.prototype.hasOwnProperty.call(baseline, key);
    const before = existed ? baseline[key] : null;
    const after = draft[key];
    if (!existed || before !== after) {
      diffs.push({
        key,
        label: getSettingLabel(key),
        before,
        after,
        isNew: !existed,
      });
    }
  }
  return diffs;
}

export function formatBackupSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function formatBackupTimestamp(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) {
    return 'Unknown time';
  }
  return new Date(epochMs).toLocaleString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateConfigBackupEntry(raw: unknown): ConfigBackupEntry | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.backupId !== 'string' ||
    !isValidBackupId(raw.backupId) ||
    typeof raw.createdAtEpochMs !== 'number' ||
    !Number.isFinite(raw.createdAtEpochMs) ||
    typeof raw.sizeBytes !== 'number' ||
    !Number.isFinite(raw.sizeBytes) ||
    raw.sizeBytes < 0
  ) {
    return null;
  }
  return {
    backupId: raw.backupId,
    createdAtEpochMs: raw.createdAtEpochMs,
    sizeBytes: raw.sizeBytes,
  };
}

function validatePropertyEntry(raw: unknown): PropertyEntry | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.key !== 'string' ||
    typeof raw.value !== 'string' ||
    typeof raw.lineNumber !== 'number' ||
    !Number.isInteger(raw.lineNumber) ||
    raw.lineNumber < 1 ||
    typeof raw.known !== 'boolean' ||
    typeof raw.duplicateCount !== 'number' ||
    !Number.isInteger(raw.duplicateCount) ||
    raw.duplicateCount < 1
  ) {
    return null;
  }
  return {
    key: raw.key,
    value: raw.value,
    lineNumber: raw.lineNumber,
    known: raw.known,
    duplicateCount: raw.duplicateCount,
  };
}

function validateConfigIssue(raw: unknown): ConfigIssue | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    (raw.lineNumber !== null &&
      (typeof raw.lineNumber !== 'number' || !Number.isInteger(raw.lineNumber))) ||
    (raw.key !== null && typeof raw.key !== 'string') ||
    typeof raw.message !== 'string'
  ) {
    return null;
  }
  return {
    lineNumber: raw.lineNumber as number | null,
    key: raw.key as string | null,
    message: raw.message,
  };
}

export function validateServerPropertiesSnapshot(
  raw: unknown,
): ServerPropertiesSnapshot | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.instanceId !== 'string' ||
    typeof raw.instanceName !== 'string' ||
    (raw.status !== 'present' && raw.status !== 'missing' && raw.status !== 'malformed') ||
    typeof raw.serverRunning !== 'boolean' ||
    typeof raw.restartRequiredNotice !== 'string' ||
    !Array.isArray(raw.properties) ||
    !Array.isArray(raw.duplicateKeys) ||
    !raw.duplicateKeys.every((k) => typeof k === 'string') ||
    !Array.isArray(raw.malformedLines) ||
    typeof raw.rawLineCount !== 'number' ||
    !Number.isInteger(raw.rawLineCount) ||
    raw.rawLineCount < 0 ||
    (raw.fileSizeBytes !== null &&
      (typeof raw.fileSizeBytes !== 'number' || !Number.isFinite(raw.fileSizeBytes))) ||
    (raw.fileSha256 !== null &&
      (typeof raw.fileSha256 !== 'string' || !/^[0-9a-fA-F]{64}$/.test(raw.fileSha256))) ||
    (raw.lastModifiedEpochMs !== null &&
      (typeof raw.lastModifiedEpochMs !== 'number' ||
        !Number.isFinite(raw.lastModifiedEpochMs))) ||
    !Array.isArray(raw.backups) ||
    typeof raw.loadedAtEpochMs !== 'number' ||
    !Number.isFinite(raw.loadedAtEpochMs)
  ) {
    return null;
  }

  const properties: PropertyEntry[] = [];
  for (const item of raw.properties) {
    const validated = validatePropertyEntry(item);
    if (!validated) {
      return null;
    }
    properties.push(validated);
  }

  const malformedLines: ConfigIssue[] = [];
  for (const item of raw.malformedLines) {
    const validated = validateConfigIssue(item);
    if (!validated) {
      return null;
    }
    malformedLines.push(validated);
  }

  const backups: ConfigBackupEntry[] = [];
  for (const item of raw.backups) {
    const validated = validateConfigBackupEntry(item);
    if (!validated) {
      return null;
    }
    backups.push(validated);
  }

  return {
    instanceId: raw.instanceId,
    instanceName: raw.instanceName,
    status: raw.status,
    serverRunning: raw.serverRunning,
    restartRequiredNotice: raw.restartRequiredNotice,
    properties,
    duplicateKeys: [...raw.duplicateKeys],
    malformedLines,
    rawLineCount: raw.rawLineCount,
    fileSizeBytes: raw.fileSizeBytes as number | null,
    fileSha256: raw.fileSha256 as string | null,
    lastModifiedEpochMs: raw.lastModifiedEpochMs as number | null,
    backups,
    loadedAtEpochMs: raw.loadedAtEpochMs,
  };
}

export function validateSaveServerPropertiesResult(
  raw: unknown,
): SaveServerPropertiesResult | null {
  if (!isRecord(raw)) {
    return null;
  }
  const snapshot = validateServerPropertiesSnapshot(raw.snapshot);
  if (!snapshot) {
    return null;
  }
  let backupCreated: ConfigBackupEntry | null = null;
  if (raw.backupCreated !== null && raw.backupCreated !== undefined) {
    backupCreated = validateConfigBackupEntry(raw.backupCreated);
    if (!backupCreated) {
      return null;
    }
  }
  if (
    !Array.isArray(raw.changedKeys) ||
    !raw.changedKeys.every((k) => typeof k === 'string') ||
    typeof raw.restartRequired !== 'boolean' ||
    typeof raw.summary !== 'string'
  ) {
    return null;
  }
  return {
    snapshot,
    backupCreated,
    changedKeys: [...raw.changedKeys],
    restartRequired: raw.restartRequired,
    summary: raw.summary,
  };
}

export function validateRestoreServerPropertiesResult(
  raw: unknown,
): RestoreServerPropertiesResult | null {
  if (!isRecord(raw)) {
    return null;
  }
  const snapshot = validateServerPropertiesSnapshot(raw.snapshot);
  if (!snapshot) {
    return null;
  }
  let preRestoreBackup: ConfigBackupEntry | null = null;
  if (raw.preRestoreBackup !== null && raw.preRestoreBackup !== undefined) {
    preRestoreBackup = validateConfigBackupEntry(raw.preRestoreBackup);
    if (!preRestoreBackup) {
      return null;
    }
  }
  if (
    typeof raw.restoredBackupId !== 'string' ||
    !isValidBackupId(raw.restoredBackupId) ||
    typeof raw.restartRequired !== 'boolean' ||
    typeof raw.summary !== 'string'
  ) {
    return null;
  }
  return {
    snapshot,
    preRestoreBackup,
    restoredBackupId: raw.restoredBackupId,
    restartRequired: raw.restartRequired,
    summary: raw.summary,
  };
}
