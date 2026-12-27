import {
  ConsoleLogLine,
  ConsoleOutputReport,
  ConsoleStreamKind,
  isValidInstanceId,
} from './instances';
import { stripAnsiForSearch } from './ansi';

export const MAX_CONSOLE_COMMAND_LEN = 512;
export const MAX_CLIENT_CONSOLE_LINES = 1000;
export const MAX_LOG_READ_BYTES = 128 * 1024;

export type ConsoleStreamFilter = 'all' | ConsoleStreamKind;
export type LogReadMode = 'tail' | 'window';

export interface SendServerCommandResult {
  instanceId: string;
  runId: number;
  command: string;
  acceptedAtEpochMs: number;
  bytesWritten: number;
}

export interface InstanceLogFileEntry {
  fileName: string;
  sizeBytes: number;
  modifiedAtEpochMs: number;
  compressed: boolean;
  readable: boolean;
  note: string | null;
}

export interface InstanceLogFilesReport {
  instanceId: string;
  logsDirExists: boolean;
  truncatedList: boolean;
  files: InstanceLogFileEntry[];
}

export interface InstanceLogContentReport {
  instanceId: string;
  fileName: string;
  fileSizeBytes: number;
  modifiedAtEpochMs: number;
  startByteOffset: number;
  endByteOffset: number;
  hasOlder: boolean;
  hasNewer: boolean;
  truncatedFile: boolean;
  compressed: boolean;
  partialLineAtEnd: boolean;
  readMode: LogReadMode;
  lines: string[];
}

function isNonNegativeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

function isPositiveInt(value: unknown): value is number {
  return isNonNegativeInt(value) && value >= 1;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isOptionalNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

export function utf8ByteLength(input: string): number {
  return new TextEncoder().encode(input).length;
}

export function validateConsoleCommandClient(
  raw: string,
): { valid: true; command: string } | { valid: false; error: string } {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Command must be plain text.' };
  }
  if (raw.includes('\0')) {
    return { valid: false, error: 'Command cannot contain NUL characters.' };
  }
  if (raw.includes('\n') || raw.includes('\r')) {
    return {
      valid: false,
      error: 'Command must be a single line without embedded newlines.',
    };
  }
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return {
        valid: false,
        error: 'Command cannot contain control characters.',
      };
    }
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      valid: false,
      error: 'Enter a Minecraft server command before submitting.',
    };
  }
  if (utf8ByteLength(trimmed) > MAX_CONSOLE_COMMAND_LEN) {
    return {
      valid: false,
      error: `Command exceeds the maximum allowed length of ${MAX_CONSOLE_COMMAND_LEN} bytes.`,
    };
  }
  return { valid: true, command: trimmed };
}

const WINDOWS_RESERVED_DEVICE_STEMS = new Set([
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

export function validateLogFileNameClient(raw: string): boolean {
  if (raw.length === 0 || raw.length > 128) {
    return false;
  }
  if (raw !== raw.trim()) {
    return false;
  }
  if (raw === '.' || raw === '..') {
    return false;
  }
  if (/[\\/:]/.test(raw)) {
    return false;
  }
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (
      code < 0x20 ||
      code === 0x7f ||
      (code >= 0x80 && code <= 0x9f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return false;
    }
  }
  let stem: string;
  if (raw.endsWith('.log.gz')) {
    stem = raw.slice(0, -'.log.gz'.length);
  } else if (raw.endsWith('.log')) {
    stem = raw.slice(0, -'.log'.length);
  } else {
    return false;
  }
  if (stem.length === 0 || stem.endsWith('.') || stem.endsWith(' ')) {
    return false;
  }
  const baseStem = stem.split('.')[0].toUpperCase();
  return !WINDOWS_RESERVED_DEVICE_STEMS.has(baseStem);
}

export function validateSendServerCommandResult(
  raw: unknown,
): SendServerCommandResult | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isValidInstanceId(obj.instanceId) ||
    !isPositiveInt(obj.runId) ||
    !isNonEmptyString(obj.command) ||
    !isNonNegativeInt(obj.acceptedAtEpochMs) ||
    !isPositiveInt(obj.bytesWritten)
  ) {
    return null;
  }
  return {
    instanceId: obj.instanceId.trim(),
    runId: obj.runId,
    command: obj.command,
    acceptedAtEpochMs: obj.acceptedAtEpochMs,
    bytesWritten: obj.bytesWritten,
  };
}

export function validateInstanceLogFilesReport(
  raw: unknown,
): InstanceLogFilesReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isValidInstanceId(obj.instanceId) ||
    typeof obj.logsDirExists !== 'boolean' ||
    typeof obj.truncatedList !== 'boolean' ||
    !Array.isArray(obj.files)
  ) {
    return null;
  }
  const files: InstanceLogFileEntry[] = [];
  for (const item of obj.files) {
    if (typeof item !== 'object' || item === null) {
      return null;
    }
    const f = item as Record<string, unknown>;
    if (
      typeof f.fileName !== 'string' ||
      !validateLogFileNameClient(f.fileName) ||
      !isNonNegativeInt(f.sizeBytes) ||
      !isNonNegativeInt(f.modifiedAtEpochMs) ||
      typeof f.compressed !== 'boolean' ||
      typeof f.readable !== 'boolean' ||
      !isOptionalNullableString(f.note)
    ) {
      return null;
    }
    files.push({
      fileName: f.fileName,
      sizeBytes: f.sizeBytes,
      modifiedAtEpochMs: f.modifiedAtEpochMs,
      compressed: f.compressed,
      readable: f.readable,
      note: f.note,
    });
  }
  return {
    instanceId: obj.instanceId.trim(),
    logsDirExists: obj.logsDirExists,
    truncatedList: obj.truncatedList,
    files,
  };
}

export function validateInstanceLogContentReport(
  raw: unknown,
): InstanceLogContentReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isValidInstanceId(obj.instanceId) ||
    typeof obj.fileName !== 'string' ||
    !validateLogFileNameClient(obj.fileName) ||
    !isNonNegativeInt(obj.fileSizeBytes) ||
    !isNonNegativeInt(obj.modifiedAtEpochMs) ||
    !isNonNegativeInt(obj.startByteOffset) ||
    !isNonNegativeInt(obj.endByteOffset) ||
    typeof obj.hasOlder !== 'boolean' ||
    typeof obj.hasNewer !== 'boolean' ||
    typeof obj.truncatedFile !== 'boolean' ||
    typeof obj.compressed !== 'boolean' ||
    typeof obj.partialLineAtEnd !== 'boolean' ||
    (obj.readMode !== 'tail' && obj.readMode !== 'window') ||
    !Array.isArray(obj.lines) ||
    !obj.lines.every((line) => typeof line === 'string')
  ) {
    return null;
  }
  return {
    instanceId: obj.instanceId.trim(),
    fileName: obj.fileName,
    fileSizeBytes: obj.fileSizeBytes,
    modifiedAtEpochMs: obj.modifiedAtEpochMs,
    startByteOffset: obj.startByteOffset,
    endByteOffset: obj.endByteOffset,
    hasOlder: obj.hasOlder,
    hasNewer: obj.hasNewer,
    truncatedFile: obj.truncatedFile,
    compressed: obj.compressed,
    partialLineAtEnd: obj.partialLineAtEnd,
    readMode: obj.readMode,
    lines: obj.lines,
  };
}

export interface FilteredConsoleLines {
  matches: ConsoleLogLine[];
  matchCount: number;
  totalCount: number;
}

export function filterConsoleLines(
  lines: readonly ConsoleLogLine[],
  query: string,
  streamFilter: ConsoleStreamFilter = 'all',
): FilteredConsoleLines {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0 && streamFilter === 'all') {
    const copy = lines.slice();
    return {
      matches: copy,
      matchCount: copy.length,
      totalCount: lines.length,
    };
  }
  const matches: ConsoleLogLine[] = [];
  for (const entry of lines) {
    if (streamFilter !== 'all' && entry.stream !== streamFilter) {
      continue;
    }
    if (needle.length === 0) {
      matches.push(entry);
      continue;
    }
    const searchable = stripAnsiForSearch(entry.line).toLowerCase();
    if (searchable.includes(needle)) {
      matches.push(entry);
    }
  }
  return {
    matches,
    matchCount: matches.length,
    totalCount: lines.length,
  };
}

export function filterPlainLogLines(
  lines: readonly string[],
  query: string,
): { matches: Array<{ index: number; line: string }>; matchCount: number; totalCount: number } {
  const needle = query.trim().toLowerCase();
  const matches: Array<{ index: number; line: string }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (needle.length === 0 || stripAnsiForSearch(line).toLowerCase().includes(needle)) {
      matches.push({ index: i, line });
    }
  }
  return { matches, matchCount: matches.length, totalCount: lines.length };
}

/**
 * Merges an incremental or full ConsoleOutputReport into the previous report for the same
 * instance and runId while preserving chronological order, bounding memory, and preventing
 * cross-instance or cross-run mixing.
 */
export function mergeIncrementalConsoleReport(
  prev: ConsoleOutputReport | null,
  incoming: ConsoleOutputReport,
): ConsoleOutputReport {
  const capacity = Math.min(
    Math.max(incoming.bufferCapacity ?? MAX_CLIENT_CONSOLE_LINES, 1),
    MAX_CLIENT_CONSOLE_LINES,
  );

  const canMergeIncrementally =
    prev !== null &&
    incoming.isIncremental === true &&
    !incoming.gapDetected &&
    prev.instanceId === incoming.instanceId &&
    prev.runId !== undefined &&
    prev.runId !== null &&
    incoming.runId !== undefined &&
    incoming.runId !== null &&
    prev.runId === incoming.runId;

  if (!canMergeIncrementally) {
    const seen = new Set<number>();
    const deduped: ConsoleLogLine[] = [];
    for (const line of incoming.lines) {
      if (!seen.has(line.seq)) {
        seen.add(line.seq);
        deduped.push(line);
      }
    }
    deduped.sort((a, b) => a.seq - b.seq);
    const dropCount = Math.max(0, deduped.length - capacity);
    const trimmed = dropCount > 0 ? deduped.slice(dropCount) : deduped;
    return {
      ...incoming,
      lines: trimmed,
      bufferCapacity: capacity,
      oldestSeq: trimmed.length > 0 ? trimmed[0].seq : incoming.oldestSeq ?? null,
      latestSeq:
        trimmed.length > 0
          ? Math.max(incoming.latestSeq ?? 0, trimmed[trimmed.length - 1].seq)
          : incoming.latestSeq ?? 0,
      truncatedCount: (incoming.truncatedCount ?? 0) + dropCount,
    };
  }

  const seenSeq = new Set(prev.lines.map((l) => l.seq));
  const combined = prev.lines.slice();
  for (const line of incoming.lines) {
    if (!seenSeq.has(line.seq)) {
      combined.push(line);
      seenSeq.add(line.seq);
    }
  }
  combined.sort((a, b) => a.seq - b.seq);
  const trimmed =
    combined.length > capacity
      ? combined.slice(combined.length - capacity)
      : combined;

  return {
    ...incoming,
    lines: trimmed,
    bufferCapacity: capacity,
    oldestSeq: trimmed.length > 0 ? trimmed[0].seq : incoming.oldestSeq ?? null,
    latestSeq:
      incoming.latestSeq ??
      (trimmed.length > 0 ? trimmed[trimmed.length - 1].seq : prev.latestSeq ?? 0),
    truncatedCount: Math.max(
      prev.truncatedCount ?? 0,
      incoming.truncatedCount ?? 0,
    ),
  };
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
