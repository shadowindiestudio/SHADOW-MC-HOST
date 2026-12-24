import {
  MAX_MEMORY_MB,
  MIN_MEMORY_MB,
  ServerInstanceRecord,
  ServerInstancesListReport,
  validateMemoryAllocation,
  validateServerInstanceRecord,
  validateServerInstancesListReport,
} from './instances';

export type StartupPreset = 'conservative' | 'balanced' | 'custom';

export const STARTUP_PRESETS: readonly StartupPreset[] = [
  'conservative',
  'balanced',
  'custom',
];

export const MAX_JVM_ARGS_COUNT = 24;
export const MAX_JVM_ARG_LEN = 128;
export const MAX_JVM_ARGS_TOTAL_LEN = 1536;

export const BALANCED_PRESET_FLAGS: readonly string[] = [
  '-XX:+UseG1GC',
  '-XX:+ParallelRefProcEnabled',
  '-XX:MaxGCPauseMillis=200',
  '-XX:+DisableExplicitGC',
];

export interface StartupPresetDescriptor {
  id: StartupPreset;
  label: string;
  description: string;
  flags: string[];
  compatibilityNote: string;
}

export const DEFAULT_PRESET_DESCRIPTORS: readonly StartupPresetDescriptor[] = [
  {
    id: 'conservative',
    label: 'Conservative (Default)',
    description:
      'No extra JVM flags beyond your minimum and maximum memory limits. Simplest and safest baseline for modest hardware.',
    flags: [],
    compatibilityNote:
      'Compatible with all supported PaperMC Java versions (Java 17, 21, and 25).',
  },
  {
    id: 'balanced',
    label: 'Balanced (Standard G1GC)',
    description:
      'Enables standard G1 garbage collection, parallel reference processing, a 200ms pause target, and disables explicit System.gc() stalls.',
    flags: [...BALANCED_PRESET_FLAGS],
    compatibilityNote:
      'Uses standard non-experimental HotSpot flags supported across Java 17, 21, and 25. Results vary by world size and CPU.',
  },
  {
    id: 'custom',
    label: 'Advanced / Custom',
    description:
      'Supply your own validated JVM startup flags. Unsafe agent, classpath, arg-file, and duplicate memory flags are rejected automatically.',
    flags: [],
    compatibilityNote:
      'Only enter flags you understand. All flags are passed directly to Java without a shell.',
  },
];

export interface HostMemoryInfo {
  totalMb: number;
  availableMb: number | null;
  source: string;
}

export interface InstanceStartupConfigSnapshot {
  instanceId: string;
  instanceName: string;
  memoryMinMb: number;
  memoryMaxMb: number;
  startupPreset: StartupPreset;
  jvmArgs: string[];
  effectiveJvmArgs: string[];
  effectiveLaunchArgs: string[];
  selectedJavaId: string | null;
  selectedJavaPath: string | null;
  selectedJavaMajor: number | null;
  serverJarName: string | null;
  serverRunning: boolean;
  hostMemory: HostMemoryInfo | null;
  presets: StartupPresetDescriptor[];
  updatedAtEpochMs: number;
}

export interface SaveInstanceStartupConfigPayload {
  instanceId: string;
  memoryMinMb: number;
  memoryMaxMb: number;
  startupPreset: StartupPreset;
  jvmArgs: string[];
  expectedUpdatedAtEpochMs: number;
  userConfirmed: boolean;
}

export interface SaveInstanceStartupConfigResult {
  snapshot: InstanceStartupConfigSnapshot;
  instance: ServerInstanceRecord;
  report: ServerInstancesListReport;
  restartRequired: boolean;
  summary: string;
}

const DISALLOWED_XX_PREFIXES: readonly string[] = [
  'onoutofmemoryerror',
  'onerror',
  'errorfile',
  'heapdumppath',
  'replaydatafile',
  'compilecommandfile',
  'flightrecorderoptions',
  'startflightrecording',
  'archiveclassesatexit',
  'sharedarchivefile',
  'flags',
  'vmoptionsfile',
  'traceclassloading',
  'sharedclasslistfile',
  'extraclasslistfile',
  'dumpclasslist',
  'dumploadedclasslist',
  'jvmti',
  'unlockdiagnosticvmoptions',
  'unlockexperimentalvmoptions',
  'abort',
];

const SAFE_D_PROPERTY_KEYS = new Set([
  'file.encoding',
  'java.awt.headless',
  'terminal.jline',
  'terminal.ansi',
  'paper.ignorejavaversion',
  'paper.playerconnection.keepalive',
  'paper.explicit-flush',
  'paper.maxconcurrentlogins',
  'paper.disable-watchdog',
]);

const GC_SELECTOR_FLAGS = new Set([
  'useg1gc',
  'usezgc',
  'useparallelgc',
  'useparalleloldgc',
  'useserialgc',
  'useshenandoahgc',
  'useepsilongc',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isStartupPreset(value: unknown): value is StartupPreset {
  return value === 'conservative' || value === 'balanced' || value === 'custom';
}

export function parseJvmArgsText(rawText: string): string[] {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return [];
  }
  return trimmed
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

function isValidMemSizeToken(token: string): boolean {
  if (token.length < 2) {
    return false;
  }
  const digits = token.slice(0, -1);
  const unit = token.slice(-1);
  return (
    /^[kKmMgG]$/.test(unit) &&
    /^[1-9]\d*$/.test(digits)
  );
}

export function validateSingleJvmArg(raw: string): string | null {
  const arg = raw.trim();
  if (arg.length === 0) {
    return 'Empty JVM argument entries are not allowed.';
  }
  if (arg.length > MAX_JVM_ARG_LEN) {
    return `JVM argument '${arg}' exceeds the ${MAX_JVM_ARG_LEN}-character safety limit.`;
  }
  if (/[\u0000-\u001f\u007f\s]/.test(arg)) {
    return `JVM argument '${arg}' cannot contain whitespace or control characters.`;
  }
  if (arg.startsWith('@')) {
    return "Argument-file references starting with '@' are not allowed.";
  }
  if (!arg.startsWith('-')) {
    return `JVM argument '${arg}' must start with '-' (bare positional arguments and JAR names are not allowed).`;
  }
  if (!/^[A-Za-z0-9\-+_.:=,]+$/.test(arg)) {
    return `JVM argument '${arg}' contains disallowed characters. Only letters, digits, and - + _ . : = , are permitted.`;
  }

  const lower = arg.toLowerCase();
  if (
    lower.startsWith('-javaagent') ||
    lower.startsWith('-agentpath') ||
    lower.startsWith('-agentlib') ||
    lower.startsWith('-xdebug') ||
    lower.startsWith('-xrunjdwp')
  ) {
    return `JVM argument '${arg}' is rejected because Java/native agents and debug attach flags are not permitted.`;
  }
  if (
    lower === '-cp' ||
    lower.startsWith('-cp:') ||
    lower === '-classpath' ||
    lower.startsWith('-classpath=') ||
    lower === '--class-path' ||
    lower.startsWith('--class-path=') ||
    lower.startsWith('-xbootclasspath') ||
    lower === '-jar' ||
    lower === '--jar' ||
    lower.startsWith('-jar=') ||
    lower === '-p' ||
    lower === '--module-path' ||
    lower.startsWith('--module-path=') ||
    lower.startsWith('--patch-module') ||
    lower.startsWith('--upgrade-module-path') ||
    lower.startsWith('--limit-modules') ||
    lower.startsWith('--add-modules') ||
    lower.startsWith('--add-opens') ||
    lower.startsWith('--add-exports') ||
    lower.startsWith('--add-reads')
  ) {
    return `JVM argument '${arg}' is rejected because classpath, module, bootstrap, and JAR overrides are managed by SHADOW MC HOST.`;
  }
  if (lower.startsWith('-xms') || lower.startsWith('-xmx')) {
    return `Do not place '${arg}' in Additional JVM Arguments. Use the Minimum and Maximum Memory controls instead.`;
  }
  if (
    lower.startsWith('-xlog') ||
    lower.startsWith('-xshare') ||
    lower.startsWith('-verbose')
  ) {
    return `JVM argument '${arg}' is rejected because external log/archive output overrides are not permitted.`;
  }

  if (arg === '-server' || arg === '-Xnoclassgc') {
    return null;
  }
  if (arg.startsWith('-Xss') || arg.startsWith('-Xmn')) {
    const size = arg.slice(4);
    if (isValidMemSizeToken(size)) {
      return null;
    }
    return `JVM argument '${arg}' must specify a positive whole number with K, M, or G unit (for example -Xss1M).`;
  }
  if (arg.startsWith('-XX:')) {
    const body = arg.slice(4);
    if (body.startsWith('+') || body.startsWith('-')) {
      const flagName = body.slice(1);
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(flagName)) {
        return `JVM flag '${arg}' has an invalid -XX boolean flag name.`;
      }
      const lowerFlag = flagName.toLowerCase();
      if (DISALLOWED_XX_PREFIXES.some((p) => lowerFlag.startsWith(p))) {
        return `JVM flag '${arg}' is not permitted because it overrides diagnostics, experimental VM options, or external commands/files.`;
      }
      return null;
    }
    const eqIdx = body.indexOf('=');
    if (eqIdx > 0) {
      const key = body.slice(0, eqIdx);
      const val = body.slice(eqIdx + 1);
      if (
        !/^[A-Za-z][A-Za-z0-9_]*$/.test(key) ||
        val.length === 0 ||
        !/^[A-Za-z0-9._+\-,]+$/.test(val)
      ) {
        return `JVM flag '${arg}' has an invalid -XX key=value format.`;
      }
      const lowerKey = key.toLowerCase();
      if (DISALLOWED_XX_PREFIXES.some((p) => lowerKey.startsWith(p))) {
        return `JVM flag '${arg}' is not permitted because it overrides diagnostics, experimental VM options, or external commands/files.`;
      }
      return null;
    }
    return `JVM flag '${arg}' must use -XX:+Flag, -XX:-Flag, or -XX:Key=Value syntax.`;
  }
  if (arg.startsWith('-D')) {
    const prop = arg.slice(2);
    const eqIdx = prop.indexOf('=');
    if (eqIdx <= 0) {
      return `System property '${arg}' must use -Dkey=value syntax.`;
    }
    const key = prop.slice(0, eqIdx);
    const val = prop.slice(eqIdx + 1);
    if (!SAFE_D_PROPERTY_KEYS.has(key.toLowerCase())) {
      return `System property '-D${key}' is not on the approved safe PaperMC property allowlist.`;
    }
    if (val.length === 0 || !/^[A-Za-z0-9\-_.]+$/.test(val)) {
      return `System property '${arg}' contains an unsupported value.`;
    }
    return null;
  }

  return `JVM argument '${arg}' is not in the supported safe flag families (-XX:, -Xss, -Xmn, -server, -Xnoclassgc, or approved -D properties).`;
}

export interface JvmArgsValidationResult {
  valid: boolean;
  args: string[];
  error: string | null;
}

export function validateJvmArgsList(rawArgs: readonly string[]): JvmArgsValidationResult {
  if (rawArgs.length > MAX_JVM_ARGS_COUNT) {
    return {
      valid: false,
      args: [],
      error: `Too many JVM arguments (maximum ${MAX_JVM_ARGS_COUNT}).`,
    };
  }
  const validated: string[] = [];
  const seenLower = new Set<string>();
  let selectedGc: { name: string; arg: string } | null = null;
  let totalLen = 0;

  for (const raw of rawArgs) {
    const err = validateSingleJvmArg(raw);
    if (err) {
      return { valid: false, args: [], error: err };
    }
    const arg = raw.trim();
    totalLen += arg.length;
    if (totalLen > MAX_JVM_ARGS_TOTAL_LEN) {
      return {
        valid: false,
        args: [],
        error: `Combined JVM arguments exceed the ${MAX_JVM_ARGS_TOTAL_LEN}-character limit.`,
      };
    }
    const lower = arg.toLowerCase();
    if (seenLower.has(lower)) {
      return {
        valid: false,
        args: [],
        error: `Duplicate JVM argument '${arg}' is not allowed.`,
      };
    }
    seenLower.add(lower);
    if (arg.startsWith('-XX:+')) {
      const flagLower = arg.slice(5).toLowerCase();
      if (GC_SELECTOR_FLAGS.has(flagLower)) {
        if (selectedGc && selectedGc.name !== flagLower) {
          return {
            valid: false,
            args: [],
            error: `Conflicting garbage collector flags: '${selectedGc.arg}' and '${arg}' cannot be enabled together.`,
          };
        }
        selectedGc = { name: flagLower, arg };
      }
    }
    validated.push(arg);
  }

  return { valid: true, args: validated, error: null };
}

export function validateStartupConfigDraft(
  memoryMinMb: number,
  memoryMaxMb: number,
  preset: StartupPreset,
  rawArgs: readonly string[],
): string | null {
  const mem = validateMemoryAllocation(memoryMinMb, memoryMaxMb);
  if (!mem.valid) {
    return mem.error ?? `Memory allocation must be between ${MIN_MEMORY_MB} and ${MAX_MEMORY_MB} MiB.`;
  }
  if (!isStartupPreset(preset)) {
    return 'Select a valid startup preset.';
  }
  const argCheck = validateJvmArgsList(rawArgs);
  if (!argCheck.valid) {
    return argCheck.error;
  }
  if (preset !== 'custom' && argCheck.args.length > 0) {
    return 'Custom JVM arguments can only be saved when the preset is set to Advanced / Custom.';
  }
  return null;
}

export function getEffectiveJvmFlags(
  preset: StartupPreset,
  customArgs: readonly string[],
): string[] {
  if (preset === 'balanced') {
    return [...BALANCED_PRESET_FLAGS];
  }
  if (preset === 'custom') {
    return [...customArgs];
  }
  return [];
}

export function buildEffectiveLaunchArgs(
  memoryMinMb: number,
  memoryMaxMb: number,
  preset: StartupPreset,
  customArgs: readonly string[],
  jarName: string,
): string[] {
  return [
    `-Xms${memoryMinMb}M`,
    `-Xmx${memoryMaxMb}M`,
    ...getEffectiveJvmFlags(preset, customArgs),
    '-jar',
    jarName,
    'nogui',
  ];
}

export function assessHostMemoryWarning(
  memoryMaxMb: number,
  hostMemory: HostMemoryInfo | null,
): string | null {
  if (!hostMemory || hostMemory.totalMb <= 0) {
    return null;
  }
  if (hostMemory.availableMb !== null && memoryMaxMb > hostMemory.availableMb) {
    return `Maximum memory (${formatMiBAsGiB(memoryMaxMb)}) exceeds currently available system RAM (${formatMiBAsGiB(hostMemory.availableMb)}). Leave headroom for Windows and other apps.`;
  }
  const recommendedMax = Math.floor(hostMemory.totalMb * 0.75);
  if (memoryMaxMb > recommendedMax) {
    return `Maximum memory (${formatMiBAsGiB(memoryMaxMb)}) is over 75% of detected system RAM (${formatMiBAsGiB(hostMemory.totalMb)}). Windows needs free memory to stay responsive.`;
  }
  return null;
}

export function formatMiBAsGiB(mb: number): string {
  const gib = mb / 1024;
  if (Number.isInteger(gib)) {
    return `${gib} GiB`;
  }
  return `${gib.toFixed(1)} GiB`;
}

function validateHostMemoryInfo(raw: unknown): HostMemoryInfo | null {
  if (raw === null) {
    return null;
  }
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.totalMb !== 'number' ||
    !Number.isInteger(raw.totalMb) ||
    raw.totalMb <= 0 ||
    (raw.availableMb !== null &&
      (typeof raw.availableMb !== 'number' ||
        !Number.isInteger(raw.availableMb) ||
        raw.availableMb < 0)) ||
    typeof raw.source !== 'string'
  ) {
    return null;
  }
  return {
    totalMb: raw.totalMb,
    availableMb: raw.availableMb,
    source: raw.source,
  };
}

function validatePresetDescriptor(raw: unknown): StartupPresetDescriptor | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    !isStartupPreset(raw.id) ||
    typeof raw.label !== 'string' ||
    typeof raw.description !== 'string' ||
    !Array.isArray(raw.flags) ||
    !raw.flags.every((f) => typeof f === 'string') ||
    typeof raw.compatibilityNote !== 'string'
  ) {
    return null;
  }
  return {
    id: raw.id,
    label: raw.label,
    description: raw.description,
    flags: [...raw.flags],
    compatibilityNote: raw.compatibilityNote,
  };
}

export function validateInstanceStartupConfigSnapshot(
  raw: unknown,
): InstanceStartupConfigSnapshot | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.instanceId !== 'string' ||
    typeof raw.instanceName !== 'string' ||
    typeof raw.memoryMinMb !== 'number' ||
    typeof raw.memoryMaxMb !== 'number' ||
    !isStartupPreset(raw.startupPreset) ||
    !Array.isArray(raw.jvmArgs) ||
    !raw.jvmArgs.every((a) => typeof a === 'string') ||
    !Array.isArray(raw.effectiveJvmArgs) ||
    !raw.effectiveJvmArgs.every((a) => typeof a === 'string') ||
    !Array.isArray(raw.effectiveLaunchArgs) ||
    !raw.effectiveLaunchArgs.every((a) => typeof a === 'string') ||
    (raw.selectedJavaId !== null && typeof raw.selectedJavaId !== 'string') ||
    (raw.selectedJavaPath !== null && typeof raw.selectedJavaPath !== 'string') ||
    (raw.selectedJavaMajor !== null &&
      (typeof raw.selectedJavaMajor !== 'number' ||
        !Number.isInteger(raw.selectedJavaMajor))) ||
    (raw.serverJarName !== null && typeof raw.serverJarName !== 'string') ||
    typeof raw.serverRunning !== 'boolean' ||
    !Array.isArray(raw.presets) ||
    typeof raw.updatedAtEpochMs !== 'number' ||
    !Number.isInteger(raw.updatedAtEpochMs) ||
    raw.updatedAtEpochMs < 0
  ) {
    return null;
  }

  const hostMemory = raw.hostMemory === null ? null : validateHostMemoryInfo(raw.hostMemory);
  if (raw.hostMemory !== null && !hostMemory) {
    return null;
  }

  const presets: StartupPresetDescriptor[] = [];
  for (const item of raw.presets) {
    const validated = validatePresetDescriptor(item);
    if (!validated) {
      return null;
    }
    presets.push(validated);
  }

  if (
    validateStartupConfigDraft(
      raw.memoryMinMb,
      raw.memoryMaxMb,
      raw.startupPreset,
      raw.jvmArgs,
    ) !== null
  ) {
    return null;
  }

  return {
    instanceId: raw.instanceId,
    instanceName: raw.instanceName,
    memoryMinMb: raw.memoryMinMb,
    memoryMaxMb: raw.memoryMaxMb,
    startupPreset: raw.startupPreset,
    jvmArgs: [...raw.jvmArgs],
    effectiveJvmArgs: [...raw.effectiveJvmArgs],
    effectiveLaunchArgs: [...raw.effectiveLaunchArgs],
    selectedJavaId: raw.selectedJavaId,
    selectedJavaPath: raw.selectedJavaPath,
    selectedJavaMajor: raw.selectedJavaMajor,
    serverJarName: raw.serverJarName,
    serverRunning: raw.serverRunning,
    hostMemory,
    presets,
    updatedAtEpochMs: raw.updatedAtEpochMs,
  };
}

export function validateSaveInstanceStartupConfigResult(
  raw: unknown,
): SaveInstanceStartupConfigResult | null {
  if (!isRecord(raw)) {
    return null;
  }
  const snapshot = validateInstanceStartupConfigSnapshot(raw.snapshot);
  const instance = validateServerInstanceRecord(raw.instance);
  const report = validateServerInstancesListReport(raw.report);
  if (
    !snapshot ||
    !instance ||
    !report ||
    typeof raw.restartRequired !== 'boolean' ||
    typeof raw.summary !== 'string'
  ) {
    return null;
  }
  return {
    snapshot,
    instance,
    report,
    restartRequired: raw.restartRequired,
    summary: raw.summary,
  };
}
