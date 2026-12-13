import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchRuntimeBridgeState,
  isTauriRuntime,
  parseTauriCommandError,
  scanJavaInstallations,
  validateFoundationInfo,
} from './tauriBridge';

test('parseTauriCommandError normalizes structured, string, and unknown errors', () => {
  assert.deepEqual(
    parseTauriCommandError({ code: 'INTERNAL_ERROR', message: 'Disk full' }),
    { code: 'INTERNAL_ERROR', message: 'Disk full' },
  );
  assert.deepEqual(parseTauriCommandError('Permission denied'), {
    code: 'COMMAND_ERROR',
    message: 'Permission denied',
  });
  assert.deepEqual(parseTauriCommandError(null), {
    code: 'UNKNOWN_ERROR',
    message: 'An unexpected error occurred while contacting the desktop backend.',
  });
});

test('validateFoundationInfo validates complete payload and rejects incomplete objects', () => {
  const valid = validateFoundationInfo({
    appName: 'SHADOW MC HOST',
    appVersion: '0.1.0',
    runtimeFramework: 'Tauri v2',
    targetServerSoftware: 'PaperMC',
    hostOs: 'windows',
    hostArch: 'x86_64',
  });
  assert.equal(valid?.appName, 'SHADOW MC HOST');
  assert.equal(valid?.targetServerSoftware, 'PaperMC');

  assert.equal(validateFoundationInfo({ appName: 'SHADOW MC HOST' }), null);
  assert.equal(
    validateFoundationInfo({
      appName: 'SHADOW MC HOST',
      appVersion: '0.1.0',
      runtimeFramework: 'Tauri v2',
      targetServerSoftware: 'PaperMC',
      hostOs: '   ',
      hostArch: 'x86_64',
    }),
    null,
  );
  assert.equal(
    validateFoundationInfo({
      appName: 'SHADOW MC HOST',
      appVersion: 1,
      runtimeFramework: 'Tauri v2',
      targetServerSoftware: 'PaperMC',
      hostOs: 'windows',
      hostArch: 'x86_64',
    }),
    null,
  );
  assert.equal(validateFoundationInfo(null), null);
});

test('fetchRuntimeBridgeState reports browser-preview honestly outside Tauri', async () => {
  assert.equal(isTauriRuntime(), false);
  const state = await fetchRuntimeBridgeState();
  assert.equal(state.mode, 'browser-preview');
  assert.equal(state.connected, false);
  assert.equal(state.info, null);
  assert.equal(state.error, null);
  assert.ok(state.checkedAt);
});

test('fetchRuntimeBridgeState handles connected Tauri IPC payload', async () => {
  const state = await fetchRuntimeBridgeState({
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'get_app_foundation_info');
      return {
        appName: 'SHADOW MC HOST',
        appVersion: '0.1.0',
        runtimeFramework: 'Tauri v2',
        targetServerSoftware: 'PaperMC',
        hostOs: 'windows',
        hostArch: 'x86_64',
      };
    },
  });
  assert.equal(state.mode, 'tauri-desktop');
  assert.equal(state.connected, true);
  assert.equal(state.error, null);
  assert.equal(state.info?.hostOs, 'windows');
});

test('fetchRuntimeBridgeState rejects malformed Tauri IPC payloads', async () => {
  const state = await fetchRuntimeBridgeState({
    isTauri: () => true,
    invokeCmd: async () => ({ appName: 'SHADOW MC HOST' }),
  });
  assert.equal(state.mode, 'tauri-desktop');
  assert.equal(state.connected, false);
  assert.equal(state.info, null);
  assert.equal(state.error?.code, 'INVALID_PAYLOAD');
});

test('fetchRuntimeBridgeState normalizes Rust AppError rejections', async () => {
  const state = await fetchRuntimeBridgeState({
    isTauri: () => true,
    invokeCmd: async () => {
      throw { code: 'INTERNAL_ERROR', message: 'IPC unavailable' };
    },
  });
  assert.equal(state.mode, 'tauri-desktop');
  assert.equal(state.connected, false);
  assert.equal(state.info, null);
  assert.deepEqual(state.error, {
    code: 'INTERNAL_ERROR',
    message: 'IPC unavailable',
  });
});

test('scanJavaInstallations reports browser-preview honestly outside Tauri', async () => {
  const state = await scanJavaInstallations();
  assert.equal(state.mode, 'browser-preview');
  assert.equal(state.hasScanned, false);
  assert.equal(state.report, null);
  assert.equal(state.error, null);
  assert.ok(state.checkedAt);
});

test('scanJavaInstallations validates and returns Tauri Java scan report', async () => {
  const state = await scanJavaInstallations({
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'scan_java_installations');
      return {
        scannedAtEpochMs: 1734000000000,
        hostOs: 'windows',
        checkedLocations: ['System PATH'],
        installations: [
          {
            id: 'jdk-21',
            executablePath: 'C:\\Program Files\\Eclipse Adoptium\\jdk-21\\bin\\java.exe',
            discoverySources: ['PATH'],
            validationStatus: 'detected_valid',
            rawVersion: '21.0.5',
            majorVersion: 21,
            vendor: 'Eclipse Adoptium',
            runtimeName: 'OpenJDK Runtime Environment',
            architecture: '64-bit',
            compatibilityStatus: 'pending_target_version',
            compatibilityNote: 'Java 21 detected. Compatibility pending PaperMC target.',
            diagnosticMessage: null,
          },
        ],
      };
    },
  });
  assert.equal(state.mode, 'tauri-desktop');
  assert.equal(state.hasScanned, true);
  assert.equal(state.error, null);
  assert.equal(state.report?.installations.length, 1);
  assert.equal(state.report?.installations[0].majorVersion, 21);
});

test('scanJavaInstallations rejects malformed scan payload and normalizes errors', async () => {
  const invalidState = await scanJavaInstallations({
    isTauri: () => true,
    invokeCmd: async () => ({ installations: 'not-an-array' }),
  });
  assert.equal(invalidState.error?.code, 'INVALID_PAYLOAD');
  assert.equal(invalidState.report, null);

  const errState = await scanJavaInstallations({
    isTauri: () => true,
    invokeCmd: async () => {
      throw { code: 'INTERNAL_ERROR', message: 'Scan aborted' };
    },
  });
  assert.deepEqual(errState.error, {
    code: 'INTERNAL_ERROR',
    message: 'Scan aborted',
  });
});

test('repeated scanJavaInstallations calls return independent fresh scan states', async () => {
  let callCount = 0;
  const adapter = {
    isTauri: () => true,
    invokeCmd: async () => {
      callCount += 1;
      if (callCount === 1) {
        return {
          scannedAtEpochMs: 1734000000000,
          hostOs: 'windows',
          checkedLocations: ['JAVA_HOME (C:\\Program Files\\Java\\jdk-21)'],
          installations: [
            {
              id: 'jdk-21',
              executablePath: 'C:\\Program Files\\Java\\jdk-21\\bin\\java.exe',
              discoverySources: ['JAVA_HOME'],
              validationStatus: 'detected_valid',
              rawVersion: '21.0.5',
              majorVersion: 21,
              vendor: 'Oracle',
              runtimeName: 'Java(TM) SE Runtime Environment',
              architecture: '64-bit',
              compatibilityStatus: 'pending_target_version',
              compatibilityNote: 'Java 21 detected. Compatibility pending PaperMC target.',
              diagnosticMessage: null,
            },
          ],
        };
      }
      throw { code: 'INTERNAL_ERROR', message: 'Temporary scan error' };
    },
  };

  const first = await scanJavaInstallations(adapter);
  assert.equal(first.hasScanned, true);
  assert.equal(first.error, null);
  assert.equal(first.report?.installations.length, 1);

  const second = await scanJavaInstallations(adapter);
  assert.equal(second.hasScanned, true);
  assert.equal(second.report, null);
  assert.deepEqual(second.error, {
    code: 'INTERNAL_ERROR',
    message: 'Temporary scan error',
  });
});
