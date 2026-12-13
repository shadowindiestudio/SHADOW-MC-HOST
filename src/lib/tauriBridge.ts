import { invoke, isTauri } from '@tauri-apps/api/core';
import { JavaScanReport, validateJavaScanReport } from './javaRuntime';

export interface AppFoundationInfo {
  appName: string;
  appVersion: string;
  runtimeFramework: string;
  targetServerSoftware: string;
  hostOs: string;
  hostArch: string;
}

export interface CommandError {
  code: string;
  message: string;
}

export interface RuntimeBridgeState {
  mode: 'tauri-desktop' | 'browser-preview';
  connected: boolean;
  loading: boolean;
  info: AppFoundationInfo | null;
  error: CommandError | null;
  checkedAt: string | null;
}

export interface JavaScanState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  hasScanned: boolean;
  report: JavaScanReport | null;
  error: CommandError | null;
  checkedAt: string | null;
}

export function parseTauriCommandError(err: unknown): CommandError {
  if (typeof err === 'object' && err !== null) {
    const record = err as Record<string, unknown>;
    if (typeof record.code === 'string' && typeof record.message === 'string') {
      return { code: record.code, message: record.message };
    }
    if (typeof record.message === 'string') {
      return { code: 'COMMAND_ERROR', message: record.message };
    }
  }
  if (typeof err === 'string' && err.trim().length > 0) {
    return { code: 'COMMAND_ERROR', message: err };
  }
  return {
    code: 'UNKNOWN_ERROR',
    message: 'An unexpected error occurred while contacting the desktop backend.',
  };
}

export function validateFoundationInfo(raw: unknown): AppFoundationInfo | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const keys: Array<keyof AppFoundationInfo> = [
    'appName',
    'appVersion',
    'runtimeFramework',
    'targetServerSoftware',
    'hostOs',
    'hostArch',
  ];
  for (const key of keys) {
    if (typeof obj[key] !== 'string' || obj[key].trim().length === 0) {
      return null;
    }
  }
  return {
    appName: obj.appName as string,
    appVersion: obj.appVersion as string,
    runtimeFramework: obj.runtimeFramework as string,
    targetServerSoftware: obj.targetServerSoftware as string,
    hostOs: obj.hostOs as string,
    hostArch: obj.hostArch as string,
  };
}

export function isTauriRuntime(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}

export interface TauriBridgeAdapter {
  isTauri: () => boolean;
  invokeCmd: (cmd: string) => Promise<unknown>;
}

const DEFAULT_ADAPTER: TauriBridgeAdapter = {
  isTauri: isTauriRuntime,
  invokeCmd: (cmd: string) => invoke<unknown>(cmd),
};

function formatCheckTimestamp(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export async function fetchRuntimeBridgeState(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<RuntimeBridgeState> {
  const checkedAt = formatCheckTimestamp();

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      connected: false,
      loading: false,
      info: null,
      error: null,
      checkedAt,
    };
  }

  try {
    const raw = await adapter.invokeCmd('get_app_foundation_info');
    const info = validateFoundationInfo(raw);
    if (!info) {
      return {
        mode: 'tauri-desktop',
        connected: false,
        loading: false,
        info: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an unexpected foundation info payload.',
        },
        checkedAt,
      };
    }
    return {
      mode: 'tauri-desktop',
      connected: true,
      loading: false,
      info,
      error: null,
      checkedAt,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      connected: false,
      loading: false,
      info: null,
      error: parseTauriCommandError(err),
      checkedAt,
    };
  }
}

export async function scanJavaInstallations(
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<JavaScanState> {
  const checkedAt = formatCheckTimestamp();

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      hasScanned: false,
      report: null,
      error: null,
      checkedAt,
    };
  }

  try {
    const raw = await adapter.invokeCmd('scan_java_installations');
    const report = validateJavaScanReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        hasScanned: true,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message: 'Desktop backend returned an unexpected Java scan report payload.',
        },
        checkedAt,
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      hasScanned: true,
      report,
      error: null,
      checkedAt,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      hasScanned: true,
      report: null,
      error: parseTauriCommandError(err),
      checkedAt,
    };
  }
}
