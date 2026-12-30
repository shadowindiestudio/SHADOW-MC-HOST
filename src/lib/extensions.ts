import { sanitizeDiagnosticText } from './errors';

export const MODULE_MANIFEST_SCHEMA_VERSION = 1;
export const MAX_MODULE_MANIFEST_BYTES = 16 * 1024;

export type ExtensionModuleType = 'tool' | 'integration' | 'theme' | 'utility';

export type ExtensionDiscoveryStatus =
  | 'valid'
  | 'invalid'
  | 'unsupported_schema'
  | 'duplicate_id'
  | 'unsafe_path';

export interface ExtensionManifest {
  schemaVersion: number;
  id: string;
  name: string;
  version: string;
  type: ExtensionModuleType;
  enabled: boolean;
  description: string;
}

export interface DiscoveredExtension {
  directoryName: string;
  status: ExtensionDiscoveryStatus;
  manifest: ExtensionManifest | null;
  executable: boolean;
  message: string;
}

export interface ExtensionDiscoveryReport {
  canonicalDirectory: string;
  directoryExists: boolean;
  executionSupported: boolean;
  truncated: boolean;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  extensions: DiscoveredExtension[];
  lifecycleHooks: string[];
  note: string;
}

const VALID_MODULE_TYPES = new Set<string>(['tool', 'integration', 'theme', 'utility']);
const VALID_STATUSES = new Set<string>([
  'valid',
  'invalid',
  'unsupported_schema',
  'duplicate_id',
  'unsafe_path',
]);

export function isValidModuleId(raw: string): boolean {
  if (raw.trim() !== raw) return false;
  return /^[a-z0-9][a-z0-9_-]{2,47}$/.test(raw);
}

const UNSAFE_CONTROL_OR_BIDI_RE =
  /[\u0000-\u001F\u007F-\u009F\u2028-\u202E\u2066-\u2069]/;

function containsUnsafeControlOrBidi(raw: string): boolean {
  return UNSAFE_CONTROL_OR_BIDI_RE.test(raw);
}

function codePointCount(raw: string): number {
  return [...raw].length;
}

/**
 * Validates a strict numeric MAJOR.MINOR.PATCH string (1–8 digits per segment,
 * no leading zeros except `0`, and no prerelease/build tags in V1).
 */
export function isValidModuleVersion(raw: string): boolean {
  if (raw.trim() !== raw || raw.length === 0 || raw.length > 32) return false;
  return /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(raw);
}

export function formatExtensionStatusLabel(status: ExtensionDiscoveryStatus): string {
  switch (status) {
    case 'valid':
      return 'Valid (Inert)';
    case 'invalid':
      return 'Invalid Manifest';
    case 'unsupported_schema':
      return 'Unsupported Schema';
    case 'duplicate_id':
      return 'Duplicate ID';
    case 'unsafe_path':
      return 'Rejected Path';
  }
}

export function validateExtensionManifest(raw: unknown): ExtensionManifest | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const allowedKeys = new Set([
    'schemaVersion',
    'id',
    'name',
    'version',
    'type',
    'enabled',
    'description',
  ]);
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.has(key)) return null;
  }
  if (obj.schemaVersion !== MODULE_MANIFEST_SCHEMA_VERSION) return null;
  if (typeof obj.id !== 'string' || !isValidModuleId(obj.id)) return null;
  if (typeof obj.version !== 'string' || !isValidModuleVersion(obj.version)) return null;
  if (typeof obj.type !== 'string' || !VALID_MODULE_TYPES.has(obj.type)) return null;
  if (typeof obj.enabled !== 'boolean') return null;
  if (
    typeof obj.name !== 'string' ||
    obj.name.trim().length === 0 ||
    codePointCount(obj.name) > 64 ||
    containsUnsafeControlOrBidi(obj.name)
  ) {
    return null;
  }
  if (
    typeof obj.description !== 'string' ||
    obj.description.trim().length === 0 ||
    codePointCount(obj.description) > 280 ||
    containsUnsafeControlOrBidi(obj.description)
  ) {
    return null;
  }
  return {
    schemaVersion: obj.schemaVersion,
    id: obj.id,
    name: obj.name,
    version: obj.version,
    type: obj.type as ExtensionModuleType,
    enabled: obj.enabled,
    description: obj.description,
  };
}

export function validateExtensionDiscoveryReport(
  raw: unknown,
): ExtensionDiscoveryReport | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.canonicalDirectory !== 'string') return null;
  if (typeof obj.directoryExists !== 'boolean') return null;
  // V1 invariant: executionSupported must strictly be boolean false.
  if (obj.executionSupported !== false) return null;
  if (typeof obj.truncated !== 'boolean') return null;
  if (
    typeof obj.validCount !== 'number' ||
    typeof obj.invalidCount !== 'number' ||
    typeof obj.duplicateCount !== 'number'
  ) {
    return null;
  }
  if (!Array.isArray(obj.extensions) || !Array.isArray(obj.lifecycleHooks)) {
    return null;
  }
  if (typeof obj.note !== 'string') return null;

  const extensions: DiscoveredExtension[] = [];
  for (const item of obj.extensions) {
    if (typeof item !== 'object' || item === null) return null;
    const e = item as Record<string, unknown>;
    if (typeof e.directoryName !== 'string') return null;
    if (typeof e.status !== 'string' || !VALID_STATUSES.has(e.status)) return null;
    // V1 invariant: executable must strictly be boolean false.
    if (e.executable !== false) return null;
    if (typeof e.message !== 'string') return null;
    let manifest: ExtensionManifest | null = null;
    if (e.manifest !== null && e.manifest !== undefined) {
      manifest = validateExtensionManifest(e.manifest);
      if (!manifest) return null;
    }
    extensions.push({
      directoryName: e.directoryName,
      status: e.status as ExtensionDiscoveryStatus,
      manifest,
      executable: false,
      message: sanitizeDiagnosticText(e.message),
    });
  }

  const lifecycleHooks = obj.lifecycleHooks.filter(
    (h): h is string => typeof h === 'string',
  );

  return {
    canonicalDirectory: obj.canonicalDirectory,
    directoryExists: obj.directoryExists,
    executionSupported: false,
    truncated: obj.truncated,
    validCount: obj.validCount,
    invalidCount: obj.invalidCount,
    duplicateCount: obj.duplicateCount,
    extensions,
    lifecycleHooks,
    note: obj.note,
  };
}
