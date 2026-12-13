import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessPaperJavaCompatibility,
  fetchPaperVersionDetails,
  fetchPaperVersions,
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

test('fetchPaperVersions handles browser-preview, valid catalog, invalid payload, and network error', async () => {
  const preview = await fetchPaperVersions();
  assert.equal(preview.mode, 'browser-preview');
  assert.equal(preview.catalog, null);

  const valid = await fetchPaperVersions(true, {
    isTauri: () => true,
    invokeCmd: async (cmd, args) => {
      assert.equal(cmd, 'get_papermc_versions');
      assert.deepEqual(args, { forceRefresh: true });
      return {
        projectId: 'paper',
        projectName: 'Paper',
        fetchedAtEpochMs: 1734000000000,
        fromCache: false,
        latestVersion: '26.3',
        groups: [{ group: '26.3', versions: ['26.3'] }],
        versions: ['26.3'],
      };
    },
  });
  assert.equal(valid.catalog?.latestVersion, '26.3');
  assert.equal(valid.error, null);

  const malformed = await fetchPaperVersions(false, {
    isTauri: () => true,
    invokeCmd: async () => ({ unexpected: true }),
  });
  assert.equal(malformed.error?.code, 'INVALID_PAYLOAD');
  assert.equal(malformed.catalog, null);

  const networkErr = await fetchPaperVersions(false, {
    isTauri: () => true,
    invokeCmd: async () => {
      throw { code: 'NETWORK_ERROR', message: 'Offline' };
    },
  });
  assert.deepEqual(networkErr.error, {
    code: 'NETWORK_ERROR',
    message: 'Offline',
  });
});

test('fetchPaperVersionDetails handles builds, unknown version error, and malformed payloads', async () => {
  const valid = await fetchPaperVersionDetails('1.21.11', false, {
    isTauri: () => true,
    invokeCmd: async (cmd, args) => {
      assert.equal(cmd, 'get_papermc_version_details');
      assert.deepEqual(args, { version: '1.21.11', forceRefresh: false });
      return {
        versionId: '1.21.11',
        supportStatus: 'unsupported',
        supportStatusRaw: 'UNSUPPORTED',
        supportEnd: '2026-06-15',
        minimumJavaVersion: 21,
        recommendedFlagsCount: 18,
        fetchedAtEpochMs: 1734000000000,
        fromCache: false,
        latestStableBuildId: 133,
        latestBuildId: 133,
        builds: [],
      };
    },
  });
  assert.equal(valid.report?.minimumJavaVersion, 21);

  const notFound = await fetchPaperVersionDetails('1.99.9', false, {
    isTauri: () => true,
    invokeCmd: async () => {
      throw { code: 'VERSION_NOT_FOUND', message: 'Not found' };
    },
  });
  assert.equal(notFound.error?.code, 'VERSION_NOT_FOUND');

  const malformed = await fetchPaperVersionDetails('1.21.11', false, {
    isTauri: () => true,
    invokeCmd: async () => ({ versionId: '' }),
  });
  assert.equal(malformed.error?.code, 'INVALID_PAYLOAD');
});

test('assessPaperJavaCompatibility passes sanitized installation summaries and validates response', async () => {
  const state = await assessPaperJavaCompatibility(
    '26.3',
    25,
    [
      {
        id: 'j25',
        executablePath: 'C:\\Java\\jdk-25\\bin\\java.exe',
        discoverySources: ['PATH'],
        validationStatus: 'detected_valid',
        rawVersion: '25.0.1',
        majorVersion: 25,
        vendor: 'Eclipse Adoptium',
        runtimeName: 'Temurin-25.0.1',
        architecture: '64-bit',
        compatibilityStatus: 'pending_target_version',
        compatibilityNote: 'Pending',
        diagnosticMessage: null,
      },
    ],
    {
      isTauri: () => true,
      invokeCmd: async (cmd, args) => {
        assert.equal(cmd, 'assess_papermc_java_compatibility');
        assert.equal(args?.version, '26.3');
        assert.equal(args?.minimumJavaVersion, 25);
        return {
          versionId: '26.3',
          minimumJavaVersion: 25,
          documentedRecommendedJava: 25,
          documentedRangeLabel: 'PaperMC 26.x',
          requirementSourceNote: 'API minimum Java 25.',
          overallStatus: 'ready',
          recommendedInstallationId: 'j25',
          compatibleCount: 1,
          incompatibleCount: 0,
          unknownCount: 0,
          invalidExecutableCount: 0,
          assessments: [
            {
              installationId: 'j25',
              executablePath: 'C:\\Java\\jdk-25\\bin\\java.exe',
              majorVersion: 25,
              rawVersion: '25.0.1',
              vendor: 'Eclipse Adoptium',
              executableValidity: 'detected_valid',
              minimumRequirementMet: true,
              matchesRecommended: true,
              compatibilityConfidence: 'confirmed',
              status: 'compatible',
              summaryLabel: 'Compatible (Recommended)',
              explanation: 'Matches PaperMC Java 25 requirement.',
            },
          ],
        };
      },
    },
  );
  assert.equal(state.report?.overallStatus, 'ready');
  assert.equal(state.report?.assessments[0].compatibilityConfidence, 'confirmed');
  assert.equal(state.error, null);
});
