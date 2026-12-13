import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  JavaInstallation,
  JavaScanReport,
  validateJavaScanReport,
} from './javaRuntime';
import {
  PaperJavaCompatibilityReport,
  PaperVersionBuildsReport,
  PaperVersionsCatalog,
  validatePaperCompatibilityReport,
  validatePaperVersionBuildsReport,
  validatePaperVersionsCatalog,
} from './papermc';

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

export interface PaperCatalogState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  hasFetched: boolean;
  catalog: PaperVersionsCatalog | null;
  error: CommandError | null;
  checkedAt: string | null;
}

export interface PaperVersionDetailsState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  requestedVersion: string | null;
  report: PaperVersionBuildsReport | null;
  error: CommandError | null;
  checkedAt: string | null;
}

export interface PaperCompatibilityState {
  mode: 'tauri-desktop' | 'browser-preview';
  loading: boolean;
  report: PaperJavaCompatibilityReport | null;
  error: CommandError | null;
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
  invokeCmd: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
}

const DEFAULT_ADAPTER: TauriBridgeAdapter = {
  isTauri: isTauriRuntime,
  invokeCmd: (cmd: string, args?: Record<string, unknown>) =>
    invoke<unknown>(cmd, args),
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
          message:
            'Desktop backend returned an unexpected foundation info payload.',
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
          message:
            'Desktop backend returned an unexpected Java scan report payload.',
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

export async function fetchPaperVersions(
  forceRefresh = false,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PaperCatalogState> {
  const checkedAt = formatCheckTimestamp();

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      hasFetched: false,
      catalog: null,
      error: null,
      checkedAt,
    };
  }

  try {
    const raw = await adapter.invokeCmd('get_papermc_versions', {
      forceRefresh,
    });
    const catalog = validatePaperVersionsCatalog(raw);
    if (!catalog) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        hasFetched: true,
        catalog: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected PaperMC versions payload.',
        },
        checkedAt,
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      hasFetched: true,
      catalog,
      error: null,
      checkedAt,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      hasFetched: true,
      catalog: null,
      error: parseTauriCommandError(err),
      checkedAt,
    };
  }
}

export async function fetchPaperVersionDetails(
  version: string,
  forceRefresh = false,
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PaperVersionDetailsState> {
  const checkedAt = formatCheckTimestamp();

  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      requestedVersion: version,
      report: null,
      error: null,
      checkedAt,
    };
  }

  try {
    const raw = await adapter.invokeCmd('get_papermc_version_details', {
      version,
      forceRefresh,
    });
    const report = validatePaperVersionBuildsReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        requestedVersion: version,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected PaperMC build details payload.',
        },
        checkedAt,
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      requestedVersion: version,
      report,
      error: null,
      checkedAt,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      requestedVersion: version,
      report: null,
      error: parseTauriCommandError(err),
      checkedAt,
    };
  }
}

export async function assessPaperJavaCompatibility(
  version: string,
  minimumJavaVersion: number | null,
  installations: readonly JavaInstallation[],
  adapter: TauriBridgeAdapter = DEFAULT_ADAPTER,
): Promise<PaperCompatibilityState> {
  if (!adapter.isTauri()) {
    return {
      mode: 'browser-preview',
      loading: false,
      report: null,
      error: null,
    };
  }

  try {
    const candidates = installations.map((item) => ({
      id: item.id,
      executablePath: item.executablePath,
      validationStatus: item.validationStatus,
      rawVersion: item.rawVersion,
      majorVersion: item.majorVersion,
      vendor: item.vendor,
    }));

    const raw = await adapter.invokeCmd('assess_papermc_java_compatibility', {
      version,
      minimumJavaVersion,
      installations: candidates,
    });
    const report = validatePaperCompatibilityReport(raw);
    if (!report) {
      return {
        mode: 'tauri-desktop',
        loading: false,
        report: null,
        error: {
          code: 'INVALID_PAYLOAD',
          message:
            'Desktop backend returned an unexpected Java compatibility payload.',
        },
      };
    }
    return {
      mode: 'tauri-desktop',
      loading: false,
      report,
      error: null,
    };
  } catch (err) {
    return {
      mode: 'tauri-desktop',
      loading: false,
      report: null,
      error: parseTauriCommandError(err),
    };
  }
}
