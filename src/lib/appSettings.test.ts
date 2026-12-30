import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_SETTINGS_SCHEMA_VERSION,
  DEFAULT_MEMORY_MAX_MB,
  DEFAULT_MEMORY_MIN_MB,
  MAX_DEFAULT_MEMORY_MB,
  MIN_DEFAULT_MEMORY_MB,
  areAppSettingsEqual,
  createDefaultAppSettings,
  toWorkspaceSectionId,
  validateAppSettingsMemoryRange,
  validateAppSettingsRecord,
  validateAppSettingsSnapshot,
  validateSaveAppSettingsInput,
} from './appSettings';
import {
  TauriBridgeAdapter,
  fetchAppSettings,
  resetAppSettings,
  saveAppSettings,
} from './tauriBridge';

function makeValidSnapshot(overrides?: Record<string, unknown>) {
  return {
    status: 'loaded',
    schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
    storageReady: true,
    settings: {
      schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
      defaultWorkspaceMode: 'advanced',
      defaultLaunchSection: 'configuration',
      defaultMemoryMinMb: 2048,
      defaultMemoryMaxMb: 4096,
      showDiagnosticsByDefault: true,
      updatedAtEpochMs: 1735000000000,
    },
    storagePaths: {
      appDataDirectory: 'C:\\Users\\Owner\\AppData\\Roaming\\shadow-mc-host',
      settingsFilePath:
        'C:\\Users\\Owner\\AppData\\Roaming\\shadow-mc-host\\settings\\app-settings.json',
      profileDirectory:
        'C:\\Users\\Owner\\AppData\\Roaming\\shadow-mc-host\\profile',
      instancesDirectory:
        'C:\\Users\\Owner\\AppData\\Roaming\\shadow-mc-host\\instances',
      modulesDirectory:
        'C:\\Users\\Owner\\AppData\\Roaming\\shadow-mc-host\\modules',
    },
    corruptionError: null,
    ...overrides,
  };
}

test('default settings use safe beginner defaults', () => {
  const defaults = createDefaultAppSettings();
  assert.equal(defaults.schemaVersion, APP_SETTINGS_SCHEMA_VERSION);
  assert.equal(defaults.defaultWorkspaceMode, 'simple');
  assert.equal(defaults.defaultLaunchSection, 'dashboard');
  assert.equal(defaults.defaultMemoryMinMb, DEFAULT_MEMORY_MIN_MB);
  assert.equal(defaults.defaultMemoryMaxMb, DEFAULT_MEMORY_MAX_MB);
  assert.equal(defaults.showDiagnosticsByDefault, false);
  assert.equal(defaults.updatedAtEpochMs, 0);
  assert.equal(toWorkspaceSectionId('configuration'), 'configuration');
});

test('validateAppSettingsMemoryRange enforces bounds and min <= max', () => {
  assert.equal(validateAppSettingsMemoryRange(512, 512), null);
  assert.equal(validateAppSettingsMemoryRange(1024, 4096), null);
  assert.equal(
    validateAppSettingsMemoryRange(MIN_DEFAULT_MEMORY_MB - 1, 2048) !== null,
    true,
  );
  assert.equal(
    validateAppSettingsMemoryRange(1024, MAX_DEFAULT_MEMORY_MB + 1) !== null,
    true,
  );
  assert.equal(validateAppSettingsMemoryRange(4096, 2048) !== null, true);
  assert.equal(validateAppSettingsMemoryRange(1024.5, 2048) !== null, true);
});

test('validateAppSettingsRecord rejects unknown keys and invalid values', () => {
  const valid = createDefaultAppSettings();
  assert.deepEqual(validateAppSettingsRecord(valid), valid);
  assert.equal(
    validateAppSettingsRecord({ ...valid, unexpectedField: 'boom' }),
    null,
  );
  assert.equal(
    validateAppSettingsRecord({ ...valid, defaultWorkspaceMode: 'expert' }),
    null,
  );
  assert.equal(
    validateAppSettingsRecord({ ...valid, defaultLaunchSection: 'settings' }),
    null,
  );
  assert.equal(
    validateAppSettingsRecord({ ...valid, schemaVersion: 99 }),
    null,
  );
  assert.equal(
    validateAppSettingsRecord({ ...valid, updatedAtEpochMs: -1 }),
    null,
  );
});

test('validateAppSettingsSnapshot sanitizes secrets inside corruptionError', () => {
  const snap = validateAppSettingsSnapshot(
    makeValidSnapshot({
      status: 'corrupted',
      corruptionError:
        'Could not parse file (rcon.password=SuperSecretValue123 Bearer abcdef1234567890)',
    }),
  );
  assert.ok(snap);
  assert.equal(snap.status, 'corrupted');
  assert.equal(snap.corruptionError?.includes('SuperSecretValue123'), false);
  assert.equal(snap.corruptionError?.includes('abcdef1234567890'), false);
});

test('validateSaveAppSettingsInput and areAppSettingsEqual behave strictly', () => {
  const defaults = createDefaultAppSettings();
  assert.equal(
    validateSaveAppSettingsInput({
      defaultWorkspaceMode: 'simple',
      defaultLaunchSection: 'backups',
      defaultMemoryMinMb: 1024,
      defaultMemoryMaxMb: 2048,
      showDiagnosticsByDefault: false,
      expectedUpdatedAtEpochMs: 0,
    }),
    null,
  );
  assert.equal(
    validateSaveAppSettingsInput({
      defaultWorkspaceMode: 'simple',
      defaultLaunchSection: 'backups',
      defaultMemoryMinMb: 4096,
      defaultMemoryMaxMb: 2048,
      showDiagnosticsByDefault: false,
      expectedUpdatedAtEpochMs: 0,
    }) !== null,
    true,
  );
  const updatedDefaults = { ...defaults, updatedAtEpochMs: 999 };
  assert.equal(areAppSettingsEqual(defaults, updatedDefaults), true);
  assert.equal(
    areAppSettingsEqual(defaults, { ...defaults, showDiagnosticsByDefault: true }),
    false,
  );
});

test('tauriBridge app settings calls stay honest in browser preview and never fake persistence', async () => {
  const previewAdapter: TauriBridgeAdapter = {
    isTauri: () => false,
    invokeCmd: async () => {
      throw new Error('should not invoke');
    },
  };

  const loaded = await fetchAppSettings(previewAdapter);
  assert.equal(loaded.mode, 'browser-preview');
  assert.equal(loaded.snapshot, null);
  assert.equal(loaded.error, null);

  const saved = await saveAppSettings(
    {
      defaultWorkspaceMode: 'advanced',
      defaultLaunchSection: 'configuration',
      defaultMemoryMinMb: 2048,
      defaultMemoryMaxMb: 4096,
      showDiagnosticsByDefault: true,
      expectedUpdatedAtEpochMs: 0,
    },
    previewAdapter,
  );
  assert.equal(saved.mode, 'browser-preview');
  assert.equal(saved.snapshot, null);
  assert.equal(saved.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const reset = await resetAppSettings(true, previewAdapter);
  assert.equal(reset.mode, 'browser-preview');
  assert.equal(reset.snapshot, null);
  assert.equal(reset.error?.code, 'DESKTOP_RUNTIME_REQUIRED');
});

test('tauriBridge app settings validates save/reload payloads and reset confirmation', async () => {
  const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
  const desktopAdapter: TauriBridgeAdapter = {
    isTauri: () => true,
    invokeCmd: async (cmd, args) => {
      calls.push({ cmd, args: args ?? {} });
      return makeValidSnapshot();
    },
  };

  const loaded = await fetchAppSettings(desktopAdapter);
  assert.equal(loaded.mode, 'tauri-desktop');
  assert.equal(loaded.snapshot?.settings.defaultLaunchSection, 'configuration');
  assert.equal(calls[0].cmd, 'load_app_settings');

  const rejectedUnconfirmedReset = await resetAppSettings(false, desktopAdapter);
  assert.equal(rejectedUnconfirmedReset.error?.code, 'INVALID_INPUT');
  assert.equal(calls.length, 1);

  const saved = await saveAppSettings(
    {
      defaultWorkspaceMode: 'advanced',
      defaultLaunchSection: 'configuration',
      defaultMemoryMinMb: 2048,
      defaultMemoryMaxMb: 4096,
      showDiagnosticsByDefault: true,
      expectedUpdatedAtEpochMs: 1735000000000,
    },
    desktopAdapter,
  );
  assert.equal(saved.error, null);
  assert.equal(calls[1].cmd, 'save_app_settings');

  const badAdapter: TauriBridgeAdapter = {
    isTauri: () => true,
    invokeCmd: async () => makeValidSnapshot({ settings: { schemaVersion: 1, bad: true } }),
  };
  const badLoaded = await fetchAppSettings(badAdapter);
  assert.equal(badLoaded.snapshot, null);
  assert.equal(badLoaded.error?.code, 'INVALID_PAYLOAD');
});
