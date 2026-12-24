import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptInstanceEula,
  assessPaperJavaCompatibility,
  cancelManagedJavaInstall,
  cancelPaperMcDownload,
  checkPaperMcNetworkAvailability,
  completeOnboardingProfile,
  createServerInstance,
  deleteServerInstance,
  evaluatePrerequisites,
  fetchInstanceConsoleOutput,
  fetchInstanceLifecycleStatus,
  fetchJavaInstallOptions,
  fetchJavaInstallProgress,
  fetchPaperMcDownloadProgress,
  fetchPaperVersionDetails,
  fetchPaperVersions,
  fetchRuntimeBridgeState,
  fetchSystemReadinessSnapshot,
  forceStopServerInstance,
  initializeServerInstance,
  isTauriRuntime,
  listServerConfigBackups,
  listServerInstances,
  loadOnboardingProfileState,
  loadServerPropertiesConfig,
  openInstanceFolder,
  parseTauriCommandError,
  resetCorruptedProfile,
  resetJavaInstallState,
  resetPreviewInstancesSession,
  restoreServerPropertiesBackup,
  saveOnboardingDraft,
  saveServerPropertiesConfig,
  scanJavaInstallations,
  startManagedJavaInstall,
  startPaperMcServerDownload,
  startServerInstance,
  stopServerInstance,
  updateLocalProfile,
  updateServerInstance,
  validateFoundationInfo,
} from './tauriBridge';
import { MINECRAFT_EULA_URL } from './instances';
import { PROFILE_SCHEMA_VERSION, createDefaultPreferences } from './profile';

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

test('loadOnboardingProfileState handles Tauri first_launch, corrupted, and malformed payloads', async () => {
  const firstLaunch = await loadOnboardingProfileState({
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'load_onboarding_profile_state');
      return {
        status: 'first_launch',
        schemaVersion: PROFILE_SCHEMA_VERSION,
        storageReady: true,
        storageDirectory: 'C:\\AppData\\profile',
        profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
        profile: null,
        onboardingDraft: null,
        corruptionError: null,
      };
    },
  });
  assert.equal(firstLaunch.startup?.status, 'first_launch');
  assert.equal(firstLaunch.error, null);

  const corrupted = await loadOnboardingProfileState({
    isTauri: () => true,
    invokeCmd: async () => ({
      status: 'corrupted',
      schemaVersion: PROFILE_SCHEMA_VERSION,
      storageReady: true,
      storageDirectory: 'C:\\AppData\\profile',
      profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
      profile: null,
      onboardingDraft: null,
      corruptionError: 'Malformed JSON',
    }),
  });
  assert.equal(corrupted.startup?.status, 'corrupted');
  assert.equal(corrupted.startup?.corruptionError, 'Malformed JSON');

  const malformed = await loadOnboardingProfileState({
    isTauri: () => true,
    invokeCmd: async () => ({ status: 'returning_user', profile: null }),
  });
  assert.equal(malformed.error?.code, 'INVALID_PAYLOAD');
  assert.equal(malformed.startup, null);
});

test('completeOnboardingProfile rejects invalid whitespace display name without calling IPC', async () => {
  let invoked = false;
  const result = await completeOnboardingProfile(
    {
      displayName: '    ',
      avatarId: 'cube',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
    },
    {
      isTauri: () => true,
      invokeCmd: async () => {
        invoked = true;
        return null;
      },
    },
  );
  assert.equal(invoked, false);
  assert.equal(result.error?.code, 'INVALID_INPUT');
});

test('saveOnboardingDraft, completeOnboardingProfile, updateLocalProfile, and resetCorruptedProfile invoke expected Tauri commands', async () => {
  const draftState = await saveOnboardingDraft(
    {
      currentStep: 'readiness',
      profileId: null,
      displayName: 'HostOne',
      avatarId: 'terminal',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      javaCheckedDuringOnboarding: false,
    },
    {
      isTauri: () => true,
      invokeCmd: async (cmd) => {
        assert.equal(cmd, 'save_onboarding_draft');
        return {
          status: 'interrupted_onboarding',
          schemaVersion: PROFILE_SCHEMA_VERSION,
          storageReady: true,
          storageDirectory: 'C:\\AppData\\profile',
          profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
          profile: null,
          onboardingDraft: {
            schemaVersion: PROFILE_SCHEMA_VERSION,
            currentStep: 'readiness',
            profileId: 'prof_1',
            displayName: 'HostOne',
            avatarId: 'terminal',
            preferredLanguage: 'en',
            preferences: createDefaultPreferences(),
            javaCheckedDuringOnboarding: false,
            updatedAtEpochMs: 1000,
          },
          corruptionError: null,
        };
      },
    },
  );
  assert.equal(draftState.startup?.status, 'interrupted_onboarding');

  const completed = await completeOnboardingProfile(
    {
      profileId: 'prof_1',
      displayName: '  HostOne  ',
      avatarId: 'shield',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
    },
    {
      isTauri: () => true,
      invokeCmd: async (cmd, args) => {
        assert.equal(cmd, 'complete_onboarding_profile');
        const input = args?.input as Record<string, unknown>;
        assert.equal(input.displayName, 'HostOne');
        return {
          status: 'returning_user',
          schemaVersion: PROFILE_SCHEMA_VERSION,
          storageReady: true,
          storageDirectory: 'C:\\AppData\\profile',
          profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
          profile: {
            schemaVersion: PROFILE_SCHEMA_VERSION,
            profileId: 'prof_1',
            displayName: 'HostOne',
            avatarId: 'shield',
            preferredLanguage: 'en',
            preferences: createDefaultPreferences(),
            createdAtEpochMs: 1000,
            updatedAtEpochMs: 2000,
          },
          onboardingDraft: null,
          corruptionError: null,
        };
      },
    },
  );
  assert.equal(completed.startup?.status, 'returning_user');
  assert.equal(completed.startup?.profile?.displayName, 'HostOne');

  const updated = await updateLocalProfile(
    {
      displayName: 'UpdatedHost',
      avatarId: 'compass',
      preferredLanguage: 'en',
      preferences: {
        showPrereleasePapermc: true,
        compactWorkspaceDensity: true,
      },
    },
    {
      isTauri: () => true,
      invokeCmd: async (cmd) => {
        assert.equal(cmd, 'update_local_profile');
        return {
          status: 'returning_user',
          schemaVersion: PROFILE_SCHEMA_VERSION,
          storageReady: true,
          storageDirectory: 'C:\\AppData\\profile',
          profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
          profile: {
            schemaVersion: PROFILE_SCHEMA_VERSION,
            profileId: 'prof_1',
            displayName: 'UpdatedHost',
            avatarId: 'compass',
            preferredLanguage: 'en',
            preferences: {
              showPrereleasePapermc: true,
              compactWorkspaceDensity: true,
            },
            createdAtEpochMs: 1000,
            updatedAtEpochMs: 3000,
          },
          onboardingDraft: null,
          corruptionError: null,
        };
      },
    },
  );
  assert.equal(updated.startup?.profile?.displayName, 'UpdatedHost');

  const reset = await resetCorruptedProfile({
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'reset_corrupted_profile');
      return {
        status: 'first_launch',
        schemaVersion: PROFILE_SCHEMA_VERSION,
        storageReady: true,
        storageDirectory: 'C:\\AppData\\profile',
        profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
        profile: null,
        onboardingDraft: null,
        corruptionError: null,
      };
    },
  });
  assert.equal(reset.startup?.status, 'first_launch');
});

test('fetchSystemReadinessSnapshot and checkPaperMcNetworkAvailability validate Tauri payloads and browser preview', async () => {
  const previewSnapshot = await fetchSystemReadinessSnapshot();
  assert.equal(previewSnapshot.mode, 'browser-preview');
  assert.equal(previewSnapshot.snapshot, null);

  const tauriSnapshot = await fetchSystemReadinessSnapshot({
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'get_system_readiness_snapshot');
      return {
        checkedAtEpochMs: 1734000000000,
        hostOs: 'windows',
        hostArch: 'x86_64',
        appVersion: '0.1.0',
        targetServerSoftware: 'PaperMC',
        storageStatus: 'ready',
        storageDirectory: 'C:\\AppData\\profile',
        storageMessage: 'Writable',
        webview2Status: 'ready',
        webview2Message: 'WebView2 active',
      };
    },
  });
  assert.equal(tauriSnapshot.snapshot?.storageStatus, 'ready');

  const networkPreview = await checkPaperMcNetworkAvailability();
  assert.equal(networkPreview.mode, 'browser-preview');
  assert.equal(networkPreview.hasChecked, false);

  const networkOk = await checkPaperMcNetworkAvailability({
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'check_papermc_network_availability');
      return {
        checkedAtEpochMs: 1734000000000,
        status: 'ready',
        endpoint: 'https://fill.papermc.io/v3/projects/paper',
        message: 'PaperMC API reachable',
      };
    },
  });
  assert.equal(networkOk.hasChecked, true);
  assert.equal(networkOk.report?.status, 'ready');
});

test('saveOnboardingDraft rejects control characters, >32 chars, invalid profileId, and blank readiness displayName before IPC', async () => {
  let invoked = false;
  const spyAdapter = {
    isTauri: () => true,
    invokeCmd: async () => {
      invoked = true;
      return null;
    },
  };

  const controlCharResult = await saveOnboardingDraft(
    {
      currentStep: 'profile',
      profileId: null,
      displayName: 'Bad\u0007Name',
      avatarId: 'cube',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      javaCheckedDuringOnboarding: false,
    },
    spyAdapter,
  );
  assert.equal(invoked, false);
  assert.equal(controlCharResult.error?.code, 'INVALID_INPUT');

  const tooLongResult = await saveOnboardingDraft(
    {
      currentStep: 'profile',
      profileId: null,
      displayName: 'X'.repeat(33),
      avatarId: 'cube',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      javaCheckedDuringOnboarding: false,
    },
    spyAdapter,
  );
  assert.equal(invoked, false);
  assert.equal(tooLongResult.error?.code, 'INVALID_INPUT');

  const blankReadinessResult = await saveOnboardingDraft(
    {
      currentStep: 'readiness',
      profileId: null,
      displayName: '   ',
      avatarId: 'cube',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      javaCheckedDuringOnboarding: false,
    },
    spyAdapter,
  );
  assert.equal(invoked, false);
  assert.equal(blankReadinessResult.error?.code, 'INVALID_INPUT');

  const badIdResult = await saveOnboardingDraft(
    {
      currentStep: 'profile',
      profileId: '../escape',
      displayName: 'ValidName',
      avatarId: 'cube',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      javaCheckedDuringOnboarding: false,
    },
    spyAdapter,
  );
  assert.equal(invoked, false);
  assert.equal(badIdResult.error?.code, 'INVALID_INPUT');
});

test('browser preview session mode stays isolated from disk storage and rejects invalid profileId', async () => {
  const loaded = await loadOnboardingProfileState();
  assert.equal(loaded.mode, 'browser-preview');
  assert.equal(loaded.startup?.storageReady, false);
  assert.match(loaded.startup?.profileFilePath ?? '', /Session only/);

  const savedDraft = await saveOnboardingDraft({
    currentStep: 'readiness',
    profileId: null,
    displayName: '  PreviewHost  ',
    avatarId: 'shield',
    preferredLanguage: 'en',
    preferences: createDefaultPreferences(),
    javaCheckedDuringOnboarding: true,
  });
  assert.equal(savedDraft.mode, 'browser-preview');
  assert.equal(savedDraft.startup?.status, 'interrupted_onboarding');
  assert.equal(savedDraft.startup?.storageReady, false);
  assert.equal(savedDraft.startup?.onboardingDraft?.displayName, 'PreviewHost');

  const invalidIdPreview = await completeOnboardingProfile({
    profileId: 'bad/id',
    displayName: 'PreviewHost',
    avatarId: 'shield',
    preferredLanguage: 'en',
    preferences: createDefaultPreferences(),
  });
  assert.equal(invalidIdPreview.error?.code, 'INVALID_INPUT');
});

test('fetchSystemReadinessSnapshot rejects malformed or unknown webview2Status values', async () => {
  const malformed = await fetchSystemReadinessSnapshot({
    isTauri: () => true,
    invokeCmd: async () => ({
      checkedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      hostArch: 'x86_64',
      appVersion: '0.1.0',
      targetServerSoftware: 'PaperMC',
      storageStatus: 'ready',
      storageDirectory: 'C:\\AppData\\profile',
      storageMessage: 'Writable',
      webview2Status: 'bogus_status',
      webview2Message: 'Unknown',
    }),
  });
  assert.equal(malformed.snapshot, null);
  assert.equal(malformed.error?.code, 'INVALID_PAYLOAD');
});

test('startManagedJavaInstall blocks unconfirmed install before calling IPC', async () => {
  let invoked = false;
  const blocked = await startManagedJavaInstall('plan_1', false, {
    isTauri: () => true,
    invokeCmd: async () => {
      invoked = true;
      return null;
    },
  });
  assert.equal(invoked, false);
  assert.equal(blocked.error?.code, 'INVALID_INPUT');
  assert.equal(blocked.job, null);

  const previewBlocked = await startManagedJavaInstall('plan_1', true);
  assert.equal(previewBlocked.mode, 'browser-preview');
  assert.equal(previewBlocked.error?.code, 'DESKTOP_RUNTIME_REQUIRED');
});

test('fetchJavaInstallOptions validates target versions, browser-preview honesty, and untrusted payloads', async () => {
  const unsupported = await fetchJavaInstallOptions(99, {
    isTauri: () => true,
    invokeCmd: async () => null,
  });
  assert.equal(unsupported.error?.code, 'INVALID_INPUT');

  const preview = await fetchJavaInstallOptions(21);
  assert.equal(preview.mode, 'browser-preview');
  assert.equal(preview.report?.guidedSupported, false);
  assert.equal(preview.report?.plan, null);

  const tampered = await fetchJavaInstallOptions(21, {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'get_java_install_options');
      return {
        checkedAtEpochMs: 1734000000000,
        hostOs: 'windows',
        hostArch: 'x86_64',
        targetMajorVersion: 21,
        guidedSupported: true,
        plan: {
          planId: 'plan_bad',
          majorVersion: 21,
          releaseName: 'jdk-21',
          semver: '21.0.5',
          publisher: 'Unknown',
          imageType: 'JRE',
          architecture: 'x64',
          officialSourceName: 'Adoptium',
          apiEndpoint: 'https://api.adoptium.net/v3/assets/latest/21/hotspot',
          downloadUrl: 'https://evil.example.org/java.zip',
          packageFileName: 'java.zip',
          downloadSizeBytes: 1000,
          sha256: 'a'.repeat(64),
          destinationDirectory: 'C:\\AppData\\runtimes\\java\\temurin-21',
          installScope: 'application_managed',
          requiresAdmin: false,
          existingInstallPreserved: true,
          changesSummary: ['Downloads zip'],
          manualFallbackUrl: 'https://adoptium.net/',
        },
        unavailableReason: null,
        manualInstructionsUrl: 'https://adoptium.net/',
      };
    },
  });
  assert.equal(tampered.error?.code, 'INVALID_PAYLOAD');
  assert.equal(tampered.report, null);
});

test('evaluatePrerequisites, progress polling, cancellation, and reset communicate cleanly over Tauri IPC', async () => {
  const prereq = await evaluatePrerequisites(
    {
      selectedPaperVersion: '1.21.11',
      minimumJavaVersion: 21,
      javaScanRun: true,
      installations: [],
      networkChecked: false,
      networkReachable: null,
    },
    {
      isTauri: () => true,
      invokeCmd: async (cmd) => {
        assert.equal(cmd, 'evaluate_prerequisites');
        return {
          checkedAtEpochMs: 1734000000000,
          hostOs: 'windows',
          hostArch: 'x86_64',
          selectedPaperVersion: '1.21.11',
          recommendedJavaMajor: 21,
          guidedJavaInstallSupported: true,
          items: [
            {
              id: 'java_runtime',
              componentName: 'Java Runtime',
              detectedVersion: null,
              requiredVersion: 'Java 21',
              status: 'installation_available',
              guidanceAvailable: true,
              requiresUserConsent: true,
              explanation: 'No verified Java runtime detected.',
              technicalDetail: null,
              officialSourceUrl: 'https://adoptium.net/',
              officialSourceLabel: 'Eclipse Adoptium',
            },
          ],
        };
      },
    },
  );
  assert.equal(prereq.report?.items[0].status, 'installation_available');

  const progress = await fetchJavaInstallProgress('op_1', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'get_java_install_progress');
      return {
        operationId: 'op_1',
        planId: 'plan_1',
        majorVersion: 21,
        phase: 'downloading',
        bytesDownloaded: 5_000_000,
        totalBytes: 40_000_000,
        message: 'Downloading...',
        destinationDirectory: 'C:\\AppData\\runtimes\\java\\temurin-21',
        verifiedInstallation: null,
        updatedScanReport: null,
        errorDetail: null,
        updatedAtEpochMs: 1734000001000,
      };
    },
  });
  assert.equal(progress.job?.phase, 'downloading');

  const cancelled = await cancelManagedJavaInstall('op_1', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'cancel_managed_java_install');
      return {
        operationId: 'op_1',
        planId: 'plan_1',
        majorVersion: 21,
        phase: 'cancelled',
        bytesDownloaded: 5_000_000,
        totalBytes: 40_000_000,
        message: 'Cancelled by user.',
        destinationDirectory: 'C:\\AppData\\runtimes\\java\\temurin-21',
        verifiedInstallation: null,
        updatedScanReport: null,
        errorDetail: null,
        updatedAtEpochMs: 1734000002000,
      };
    },
  });
  assert.equal(cancelled.job?.phase, 'cancelled');

  const resetErr = await resetJavaInstallState({
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'reset_java_install_state');
      return null;
    },
  });
  assert.equal(resetErr, null);
});

test('server instance bridge validates inputs before IPC and communicates cleanly with Tauri commands', async () => {
  let invoked = false;
  const badCreate = await createServerInstance(
    {
      name: ' ',
      minecraftVersion: '1.21.11',
      serverSoftware: 'papermc',
      paperBuildId: null,
      selectedJavaId: null,
      selectedJavaPath: null,
      selectedJavaMajor: null,
      memoryMinMb: 1024,
      memoryMaxMb: 2048,
    },
    {
      isTauri: () => true,
      invokeCmd: async () => {
        invoked = true;
        return null;
      },
    },
  );
  assert.equal(invoked, false);
  assert.equal(badCreate.ok, false);
  assert.equal(badCreate.error?.code, 'INVALID_INPUT');

  const unconfirmedDel = await deleteServerInstance(
    {
      instanceId: 'inst_1234',
      confirmDelete: false,
      confirmName: 'Survival',
    },
    {
      isTauri: () => true,
      invokeCmd: async () => {
        invoked = true;
        return null;
      },
    },
  );
  assert.equal(invoked, false);
  assert.equal(unconfirmedDel.ok, false);

  const sampleRecord = {
    schemaVersion: 1,
    instanceId: 'inst_195a_001_0001',
    name: 'Survival Realm',
    minecraftVersion: '1.21.11',
    serverSoftware: 'papermc',
    paperBuildId: 102,
    selectedJavaId: 'java-21',
    selectedJavaPath: 'C:\\Java\\21\\bin\\java.exe',
    selectedJavaMajor: 21,
    memoryMinMb: 1024,
    memoryMaxMb: 2048,
    lifecycleState: 'instance_created',
    instanceDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001',
    serverDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\server',
    logsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\logs',
    backupsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\backups',
    createdAtEpochMs: 1734000000000,
    updatedAtEpochMs: 1734000000000,
  };

  const listed = await listServerInstances({
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'list_server_instances');
      return {
        instancesRoot: 'C:\\AppData\\instances',
        instances: [sampleRecord],
        corruptedEntries: [],
      };
    },
  });
  assert.equal(listed.report?.instances.length, 1);

  const updated = await updateServerInstance(
    {
      instanceId: 'inst_195a_001_0001',
      name: 'Survival SMP',
      minecraftVersion: '1.21.11',
      paperBuildId: 105,
      selectedJavaId: 'java-21',
      selectedJavaPath: 'C:\\Java\\21\\bin\\java.exe',
      selectedJavaMajor: 21,
      memoryMinMb: 2048,
      memoryMaxMb: 4096,
    },
    {
      isTauri: () => true,
      invokeCmd: async (cmd) => {
        assert.equal(cmd, 'update_server_instance');
        return {
          instance: { ...sampleRecord, name: 'Survival SMP', memoryMaxMb: 4096 },
          report: {
            instancesRoot: 'C:\\AppData\\instances',
            instances: [{ ...sampleRecord, name: 'Survival SMP', memoryMaxMb: 4096 }],
            corruptedEntries: [],
          },
        };
      },
    },
  );
  assert.equal(updated.ok, true);
  assert.equal(updated.result?.instance.name, 'Survival SMP');

  const opened = await openInstanceFolder('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'open_instance_folder');
      return 'C:\\AppData\\instances\\inst_195a_001_0001';
    },
  });
  assert.equal(opened.ok, true);
});

test('browser preview instance session works without pretending Windows disk folders exist', async () => {
  resetPreviewInstancesSession();
  const created = await createServerInstance({
    name: 'Preview SMP',
    minecraftVersion: '1.21.11',
    serverSoftware: 'papermc',
    paperBuildId: null,
    selectedJavaId: null,
    selectedJavaPath: null,
    selectedJavaMajor: null,
    memoryMinMb: 1024,
    memoryMaxMb: 2048,
  });
  assert.equal(created.ok, true);
  assert.match(created.result?.instance.instanceDirectory ?? '', /Preview Session/);

  const openRes = await openInstanceFolder(
    created.result?.instance.instanceId ?? 'inst_1',
  );
  assert.equal(openRes.ok, false);
  assert.equal(openRes.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const del = await deleteServerInstance({
    instanceId: created.result?.instance.instanceId ?? '',
    confirmDelete: true,
    confirmName: 'Preview SMP',
  });
  assert.equal(del.ok, true);
  assert.equal(del.result?.report.instances.length, 0);
});

test('Stage 06.2 A2/B6/B7: cancelManagedJavaInstall keeps cancelling true while active, preview IDs never collide, and recoverInstanceMetadata calls IPC', async () => {
  // A2: cancelling remains true while backend still reports an active phase
  const activeCancel = await cancelManagedJavaInstall('op_active', {
    isTauri: () => true,
    invokeCmd: async () => ({
      operationId: 'op_active',
      planId: 'plan_1',
      majorVersion: 21,
      phase: 'verifying_runtime',
      bytesDownloaded: 40_000_000,
      totalBytes: 40_000_000,
      message: 'Cancelling...',
      destinationDirectory: 'C:\\AppData\\runtimes\\java\\temurin-21',
      verifiedInstallation: null,
      updatedScanReport: null,
      errorDetail: null,
      updatedAtEpochMs: 1734000002000,
    }),
  });
  assert.equal(activeCancel.cancelling, true);
  assert.equal(activeCancel.job?.phase, 'verifying_runtime');

  // B7: rapid consecutive preview creations produce unique IDs
  resetPreviewInstancesSession();
  const realDateNow = Date.now;
  Date.now = () => 1734000009999;
  try {
    const one = await createServerInstance({
      name: 'First Rapid SMP',
      minecraftVersion: '1.21.11',
      serverSoftware: 'papermc',
      paperBuildId: null,
      selectedJavaId: null,
      selectedJavaPath: null,
      selectedJavaMajor: null,
      memoryMinMb: 1024,
      memoryMaxMb: 2048,
    });
    const two = await createServerInstance({
      name: 'Second Rapid SMP',
      minecraftVersion: '1.21.11',
      serverSoftware: 'papermc',
      paperBuildId: null,
      selectedJavaId: null,
      selectedJavaPath: null,
      selectedJavaMajor: null,
      memoryMinMb: 1024,
      memoryMaxMb: 2048,
    });
    assert.equal(one.ok, true);
    assert.equal(two.ok, true);
    assert.notEqual(
      one.result?.instance.instanceId,
      two.result?.instance.instanceId,
    );
  } finally {
    Date.now = realDateNow;
    resetPreviewInstancesSession();
  }

  // B6: recoverInstanceMetadata in browser preview vs Tauri
  const { recoverInstanceMetadata } = await import('./tauriBridge');
  const previewRec = await recoverInstanceMetadata('inst_195a_001_0001');
  assert.equal(previewRec.ok, false);
  assert.equal(previewRec.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const tauriRec = await recoverInstanceMetadata('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'recover_instance_metadata');
      const rec = {
        schemaVersion: 1,
        instanceId: 'inst_195a_001_0001',
        name: 'Recovered Realm',
        minecraftVersion: '1.21.11',
        serverSoftware: 'papermc',
        paperBuildId: null,
        selectedJavaId: null,
        selectedJavaPath: null,
        selectedJavaMajor: null,
        memoryMinMb: 1024,
        memoryMaxMb: 2048,
        lifecycleState: 'instance_created',
        instanceDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001',
        serverDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\server',
        logsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\logs',
        backupsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\backups',
        createdAtEpochMs: 1734000000000,
        updatedAtEpochMs: 1734000000000,
      };
      return {
        instance: rec,
        report: {
          instancesRoot: 'C:\\AppData\\instances',
          instances: [rec],
          corruptedEntries: [],
        },
      };
    },
  });
  assert.equal(tauriRec.ok, true);
  assert.equal(tauriRec.result?.instance.name, 'Recovered Realm');
});

test('Stage 07: lifecycle bridge guards EULA and Force Stop consent, stays honest in preview, and validates Tauri IPC', async () => {
  // Browser preview honesty: canStart is false and real operations return DESKTOP_RUNTIME_REQUIRED
  const previewLife = await fetchInstanceLifecycleStatus('inst_195a_001_0001');
  assert.equal(previewLife.mode, 'browser-preview');
  assert.equal(previewLife.snapshot?.canStart, false);
  assert.equal(previewLife.snapshot?.canDownload, false);
  assert.equal(previewLife.snapshot?.canAcceptEula, false);

  const previewStart = await startServerInstance('inst_195a_001_0001');
  assert.equal(previewStart.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const previewDl = await startPaperMcServerDownload({
    instanceId: 'inst_195a_001_0001',
    buildId: 102,
    confirmReplaceExistingJar: false,
  });
  assert.equal(previewDl.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  // Unaccepted EULA and unconfirmed Force Stop must fail before IPC
  let ipcCalled = false;
  const spy = {
    isTauri: () => true,
    invokeCmd: async () => {
      ipcCalled = true;
      return null;
    },
  };

  const blockedEula = await acceptInstanceEula('inst_195a_001_0001', false, spy);
  assert.equal(ipcCalled, false);
  assert.equal(blockedEula.error?.code, 'INVALID_INPUT');

  const blockedForce = await forceStopServerInstance('inst_195a_001_0001', false, spy);
  assert.equal(ipcCalled, false);
  assert.equal(blockedForce.error?.code, 'INVALID_INPUT');

  // PaperMC download + progress + cancel IPC
  const dlStarted = await startPaperMcServerDownload(
    {
      instanceId: 'inst_195a_001_0001',
      buildId: 102,
      confirmReplaceExistingJar: true,
    },
    {
      isTauri: () => true,
      invokeCmd: async (cmd, args) => {
        assert.equal(cmd, 'start_papermc_server_download');
        const input = args?.input as Record<string, unknown>;
        assert.equal(input.confirmReplaceExistingJar, true);
        return {
          operationId: 'dl_102',
          instanceId: 'inst_195a_001_0001',
          minecraftVersion: '1.21.11',
          buildId: 102,
          fileName: 'paper-1.21.11-102.jar',
          phase: 'downloading',
          bytesDownloaded: 1024,
          totalBytes: 52000000,
          message: 'Downloading paper-1.21.11-102.jar...',
          verificationSummary: null,
          errorDetail: null,
          updatedAtEpochMs: 1734000000000,
        };
      },
    },
  );
  assert.equal(dlStarted.progress?.phase, 'downloading');
  assert.equal(dlStarted.error, null);

  const dlProgress = await fetchPaperMcDownloadProgress('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'get_papermc_download_progress');
      return {
        operationId: 'dl_102',
        instanceId: 'inst_195a_001_0001',
        minecraftVersion: '1.21.11',
        buildId: 102,
        fileName: 'paper-1.21.11-102.jar',
        phase: 'completed',
        bytesDownloaded: 52000000,
        totalBytes: 52000000,
        message: 'Verified PaperMC server JAR.',
        verificationSummary: 'SHA-256 verified.',
        errorDetail: null,
        updatedAtEpochMs: 1734000005000,
      };
    },
  });
  assert.equal(dlProgress.progress?.phase, 'completed');

  const dlCancelled = await cancelPaperMcDownload('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'cancel_papermc_download');
      return {
        operationId: 'dl_102',
        instanceId: 'inst_195a_001_0001',
        minecraftVersion: '1.21.11',
        buildId: 102,
        fileName: 'paper-1.21.11-102.jar',
        phase: 'verifying',
        bytesDownloaded: 52000000,
        totalBytes: 52000000,
        message: 'Cancelling...',
        verificationSummary: null,
        errorDetail: null,
        updatedAtEpochMs: 1734000006000,
      };
    },
  });
  assert.equal(dlCancelled.cancelling, true);

  // Lifecycle mutations over Tauri IPC
  const sampleSnapshot = (
    lifecycleState: string,
    overrides: Record<string, unknown> = {},
  ) => ({
    instanceId: 'inst_195a_001_0001',
    lifecycleState,
    installedJarName: 'paper-1.21.11-102.jar',
    installedPaperVersion: '1.21.11',
    installedPaperBuildId: 102,
    installedJarSha256: 'a'.repeat(64),
    installedJarVerified: true,
    jarVerificationNote: 'SHA-256 verified.',
    eulaStatus: 'accepted',
    eulaUrl: MINECRAFT_EULA_URL,
    eulaAcceptedAtEpochMs: 1734000000000,
    serverInitialized: true,
    serverPropertiesExists: true,
    javaPreflight: {
      valid: true,
      compatible: true,
      requiredMinimumJava: 21,
      documentedRecommendedJava: 21,
      selectedJavaMajor: 21,
      selectedJavaPath: 'C:\\Java\\21\\bin\\java.exe',
      detectedActualMajor: 21,
      summary: 'Java 21 verified.',
      guidance: null,
    },
    processRunning: false,
    processPid: null,
    stopTimedOut: false,
    canDownload: true,
    canAcceptEula: false,
    canInitialize: false,
    canStart: true,
    canStop: false,
    canForceStop: false,
    lastExitCode: null,
    lastError: null,
    blockingReason: null,
    ...overrides,
  });

  const eulaOk = await acceptInstanceEula('inst_195a_001_0001', true, {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'accept_instance_eula');
      return sampleSnapshot('eula_accepted', { canInitialize: true, canStart: false });
    },
  });
  assert.equal(eulaOk.snapshot?.lifecycleState, 'eula_accepted');

  const initOk = await initializeServerInstance('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'initialize_server_instance');
      return sampleSnapshot('ready_to_start');
    },
  });
  assert.equal(initOk.snapshot?.canStart, true);

  const started = await startServerInstance('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'start_server_instance');
      return sampleSnapshot('starting', {
        processRunning: true,
        processPid: 8812,
        canStart: false,
        canStop: true,
        canForceStop: true,
        canDownload: false,
      });
    },
  });
  assert.equal(started.snapshot?.processPid, 8812);

  const stopped = await stopServerInstance('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'stop_server_instance');
      return sampleSnapshot('stopping', {
        processRunning: true,
        processPid: 8812,
        stopTimedOut: true,
        canStart: false,
        canStop: false,
        canForceStop: true,
      });
    },
  });
  assert.equal(stopped.snapshot?.stopTimedOut, true);

  const forced = await forceStopServerInstance('inst_195a_001_0001', true, {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'force_stop_server_instance');
      return sampleSnapshot('stopped', { lastExitCode: 1 });
    },
  });
  assert.equal(forced.snapshot?.lifecycleState, 'stopped');

  const consoleOut = await fetchInstanceConsoleOutput('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'get_instance_console_output');
      return {
        instanceId: 'inst_195a_001_0001',
        lifecycleState: 'stopped',
        processRunning: false,
        processPid: null,
        stopTimedOut: false,
        lastExitCode: 0,
        lastError: null,
        lines: [
          {
            seq: 1,
            timestampEpochMs: 1734000001000,
            stream: 'system',
            line: 'Process exited cleanly (exit code 0).',
          },
        ],
      };
    },
  });
  assert.equal(consoleOut.report?.lines.length, 1);
  assert.equal(consoleOut.error, null);
});

test('Stage 08: server.properties bridge guards consent/validation, stays honest in preview, and validates IPC payloads', async () => {
  const backupId = 'server.properties.backup.1734000000000_1234_0001.properties';
  const backup = { backupId, createdAtEpochMs: 1734000000000, sizeBytes: 120 };
  const sampleConfigSnap = {
    instanceId: 'inst_195a_001_0001',
    instanceName: 'Survival World',
    status: 'present',
    serverRunning: true,
    restartRequiredNotice: 'Restart required.',
    properties: [
      { key: 'motd', value: 'Hello', lineNumber: 1, known: true, duplicateCount: 1 },
      { key: 'server-port', value: '25565', lineNumber: 2, known: true, duplicateCount: 1 },
    ],
    duplicateKeys: [],
    malformedLines: [],
    rawLineCount: 2,
    fileSizeBytes: 34,
    fileSha256: 'c'.repeat(64),
    lastModifiedEpochMs: 1734000000000,
    backups: [backup],
    loadedAtEpochMs: 1734000001000,
  };

  // Honest browser preview
  const previewLoad = await loadServerPropertiesConfig('inst_195a_001_0001', {
    isTauri: () => false,
    invokeCmd: async () => {
      throw new Error('Should not invoke IPC in preview');
    },
  });
  assert.equal(previewLoad.mode, 'browser-preview');
  assert.equal(previewLoad.snapshot, null);

  const previewSave = await saveServerPropertiesConfig(
    {
      instanceId: 'inst_195a_001_0001',
      updates: [{ key: 'motd', value: 'Updated' }],
      expectedFileSha256: null,
      userConfirmed: true,
    },
    {
      isTauri: () => false,
      invokeCmd: async () => {
        throw new Error('Should not invoke IPC in preview');
      },
    },
  );
  assert.equal(previewSave.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  // Guards unconfirmed save, invalid update, and invalid backupId before IPC
  const unconfirmedSave = await saveServerPropertiesConfig(
    {
      instanceId: 'inst_195a_001_0001',
      updates: [{ key: 'motd', value: 'Updated' }],
      expectedFileSha256: sampleConfigSnap.fileSha256,
      userConfirmed: false,
    },
    { isTauri: () => true, invokeCmd: async () => ({}) },
  );
  assert.equal(unconfirmedSave.error?.code, 'INVALID_INPUT');

  const injectionSave = await saveServerPropertiesConfig(
    {
      instanceId: 'inst_195a_001_0001',
      updates: [{ key: 'motd', value: 'Bad\nonline-mode=false' }],
      expectedFileSha256: sampleConfigSnap.fileSha256,
      userConfirmed: true,
    },
    { isTauri: () => true, invokeCmd: async () => ({}) },
  );
  assert.equal(injectionSave.error?.code, 'INVALID_INPUT');

  const traversalRestore = await restoreServerPropertiesBackup(
    {
      instanceId: 'inst_195a_001_0001',
      backupId: '../server.properties',
      userConfirmed: true,
    },
    { isTauri: () => true, invokeCmd: async () => ({}) },
  );
  assert.equal(traversalRestore.error?.code, 'INVALID_INPUT');

  // Valid desktop IPC round trips
  const loaded = await loadServerPropertiesConfig('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd, args) => {
      assert.equal(cmd, 'load_server_properties');
      assert.deepEqual(args, { input: { instanceId: 'inst_195a_001_0001' } });
      return sampleConfigSnap;
    },
  });
  assert.equal(loaded.snapshot?.status, 'present');
  assert.equal(loaded.snapshot?.serverRunning, true);

  const saved = await saveServerPropertiesConfig(
    {
      instanceId: 'inst_195a_001_0001',
      updates: [{ key: 'motd', value: 'Updated MOTD' }],
      expectedFileSha256: sampleConfigSnap.fileSha256,
      userConfirmed: true,
    },
    {
      isTauri: () => true,
      invokeCmd: async (cmd) => {
        assert.equal(cmd, 'save_server_properties');
        return {
          snapshot: sampleConfigSnap,
          backupCreated: backup,
          changedKeys: ['motd'],
          restartRequired: true,
          summary: 'Saved 1 change(s).',
        };
      },
    },
  );
  assert.equal(saved.result?.backupCreated?.backupId, backupId);
  assert.equal(saved.result?.restartRequired, true);

  const backups = await listServerConfigBackups('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'list_server_config_backups');
      return [backup];
    },
  });
  assert.equal(backups.backups.length, 1);

  const badHashRestore = await restoreServerPropertiesBackup(
    {
      instanceId: 'inst_195a_001_0001',
      backupId,
      expectedFileSha256: 'short-invalid-hash',
      userConfirmed: true,
    },
    { isTauri: () => true, invokeCmd: async () => ({}) },
  );
  assert.equal(badHashRestore.error?.code, 'INVALID_INPUT');

  const restored = await restoreServerPropertiesBackup(
    {
      instanceId: 'inst_195a_001_0001',
      backupId,
      expectedFileSha256: sampleConfigSnap.fileSha256,
      userConfirmed: true,
    },
    {
      isTauri: () => true,
      invokeCmd: async (cmd, args) => {
        assert.equal(cmd, 'restore_server_properties_backup');
        assert.deepEqual(args, {
          input: {
            instanceId: 'inst_195a_001_0001',
            backupId,
            expectedFileSha256: sampleConfigSnap.fileSha256,
            userConfirmed: true,
          },
        });
        return {
          snapshot: sampleConfigSnap,
          preRestoreBackup: backup,
          restoredBackupId: backupId,
          restartRequired: true,
          summary: 'Restored backup.',
        };
      },
    },
  );
  assert.equal(restored.result?.restoredBackupId, backupId);
});

test('Stage 09 startup config IPC helpers validate inputs, stay honest in preview, and round-trip cleanly', async () => {
  const {
    getInstanceStartupConfig,
    saveInstanceStartupConfig,
  } = await import('./tauriBridge');
  const {
    BALANCED_PRESET_FLAGS,
    DEFAULT_PRESET_DESCRIPTORS,
  } = await import('./startupConfig');

  const previewLoad = await getInstanceStartupConfig('inst_195a_001_0001');
  assert.equal(previewLoad.mode, 'browser-preview');
  assert.equal(previewLoad.snapshot, null);
  assert.equal(previewLoad.error, null);

  const previewSave = await saveInstanceStartupConfig({
    instanceId: 'inst_195a_001_0001',
    memoryMinMb: 1024,
    memoryMaxMb: 2048,
    startupPreset: 'balanced',
    jvmArgs: [],
    expectedUpdatedAtEpochMs: 1734000000000,
    userConfirmed: true,
  });
  assert.equal(previewSave.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const unconfirmed = await saveInstanceStartupConfig(
    {
      instanceId: 'inst_195a_001_0001',
      memoryMinMb: 1024,
      memoryMaxMb: 2048,
      startupPreset: 'balanced',
      jvmArgs: [],
      expectedUpdatedAtEpochMs: 1734000000000,
      userConfirmed: false,
    },
    { isTauri: () => true, invokeCmd: async () => ({}) },
  );
  assert.equal(unconfirmed.error?.code, 'INVALID_INPUT');

  const badArgs = await saveInstanceStartupConfig(
    {
      instanceId: 'inst_195a_001_0001',
      memoryMinMb: 1024,
      memoryMaxMb: 2048,
      startupPreset: 'custom',
      jvmArgs: ['-javaagent:evil.jar'],
      expectedUpdatedAtEpochMs: 1734000000000,
      userConfirmed: true,
    },
    { isTauri: () => true, invokeCmd: async () => ({}) },
  );
  assert.equal(badArgs.error?.code, 'INVALID_INPUT');

  const badTs = await saveInstanceStartupConfig(
    {
      instanceId: 'inst_195a_001_0001',
      memoryMinMb: 1024,
      memoryMaxMb: 2048,
      startupPreset: 'conservative',
      jvmArgs: [],
      expectedUpdatedAtEpochMs: -5,
      userConfirmed: true,
    },
    { isTauri: () => true, invokeCmd: async () => ({}) },
  );
  assert.equal(badTs.error?.code, 'INVALID_INPUT');

  const sampleRecord = {
    schemaVersion: 1,
    instanceId: 'inst_195a_001_0001',
    name: 'Startup Realm',
    minecraftVersion: '1.21.4',
    serverSoftware: 'papermc',
    paperBuildId: 120,
    selectedJavaId: null,
    selectedJavaPath: null,
    selectedJavaMajor: null,
    memoryMinMb: 2048,
    memoryMaxMb: 4096,
    startupPreset: 'balanced',
    jvmArgs: [],
    lifecycleState: 'ready_to_start',
    instanceDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001',
    serverDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\server',
    logsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\logs',
    backupsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\backups',
    createdAtEpochMs: 1734000000000,
    updatedAtEpochMs: 1734000005000,
  };
  const sampleSnapshot = {
    instanceId: sampleRecord.instanceId,
    instanceName: sampleRecord.name,
    memoryMinMb: 2048,
    memoryMaxMb: 4096,
    startupPreset: 'balanced',
    jvmArgs: [],
    effectiveJvmArgs: [...BALANCED_PRESET_FLAGS],
    effectiveLaunchArgs: ['-Xms2048M', '-Xmx4096M', ...BALANCED_PRESET_FLAGS, '-jar', 'paper.jar', 'nogui'],
    selectedJavaId: null,
    selectedJavaPath: null,
    selectedJavaMajor: null,
    serverJarName: 'paper.jar',
    serverRunning: true,
    hostMemory: { totalMb: 16384, availableMb: 10240, source: 'Windows GlobalMemoryStatusEx' },
    presets: DEFAULT_PRESET_DESCRIPTORS.map((p) => ({ ...p, flags: [...p.flags] })),
    updatedAtEpochMs: 1734000005000,
  };

  const loaded = await getInstanceStartupConfig('inst_195a_001_0001', {
    isTauri: () => true,
    invokeCmd: async (cmd, args) => {
      assert.equal(cmd, 'get_instance_startup_config');
      assert.deepEqual(args, { input: { instanceId: 'inst_195a_001_0001' } });
      return sampleSnapshot;
    },
  });
  assert.equal(loaded.snapshot?.startupPreset, 'balanced');

  const saved = await saveInstanceStartupConfig(
    {
      instanceId: 'inst_195a_001_0001',
      memoryMinMb: 2048,
      memoryMaxMb: 4096,
      startupPreset: 'balanced',
      jvmArgs: [],
      expectedUpdatedAtEpochMs: 1734000000000,
      userConfirmed: true,
    },
    {
      isTauri: () => true,
      invokeCmd: async (cmd, args) => {
        assert.equal(cmd, 'save_instance_startup_config');
        assert.deepEqual(args, {
          input: {
            instanceId: 'inst_195a_001_0001',
            memoryMinMb: 2048,
            memoryMaxMb: 4096,
            startupPreset: 'balanced',
            jvmArgs: [],
            expectedUpdatedAtEpochMs: 1734000000000,
            userConfirmed: true,
          },
        });
        return {
          snapshot: sampleSnapshot,
          instance: sampleRecord,
          report: {
            instancesRoot: 'C:\\AppData\\instances',
            instances: [sampleRecord],
            corruptedEntries: [],
          },
          restartRequired: true,
          summary: 'Startup settings saved. Restart the running server for changes to take effect.',
        };
      },
    },
  );
  assert.equal(saved.result?.restartRequired, true);
  assert.equal(saved.result?.instance.memoryMaxMb, 4096);
});


