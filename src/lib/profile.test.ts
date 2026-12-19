import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MISSING_JAVA_FUTURE_GUIDANCE,
  PROFILE_SCHEMA_VERSION,
  createDefaultPreferences,
  formatAvatarLabel,
  formatLanguageLabel,
  formatReadinessStatusLabel,
  isValidProfileId,
  shouldShowOnboardingOnStartup,
  validateDisplayName,
  validateDraftDisplayName,
  validateLocalProfile,
  validateNetworkAvailabilityReport,
  validateOnboardingDraft,
  validateStartupProfileState,
  validateSystemReadinessSnapshot,
} from './profile';

test('validateDisplayName rejects empty, whitespace-only, too short, too long, and control chars', () => {
  assert.equal(validateDisplayName('').valid, false);
  assert.equal(validateDisplayName('   \t\n ').valid, false);
  assert.equal(validateDisplayName('A').valid, false);
  assert.equal(validateDisplayName('A'.repeat(33)).valid, false);
  assert.equal(validateDisplayName('Admin\u0007User').valid, false);

  const trimmed = validateDisplayName('  ShadowAdmin  ');
  assert.equal(trimmed.valid, true);
  assert.equal(trimmed.normalized, 'ShadowAdmin');
  assert.equal(trimmed.error, null);

  const exactMax = validateDisplayName('A'.repeat(32));
  assert.equal(exactMax.valid, true);
});

test('validateLocalProfile validates valid profile and rejects malformed fields', () => {
  const valid = validateLocalProfile({
    schemaVersion: PROFILE_SCHEMA_VERSION,
    profileId: 'prof_1234',
    displayName: '  HostOwner  ',
    avatarId: 'shield',
    preferredLanguage: 'en',
    preferences: createDefaultPreferences(),
    createdAtEpochMs: 1734000000000,
    updatedAtEpochMs: 1734000001000,
  });
  assert.ok(valid);
  assert.equal(valid.displayName, 'HostOwner');
  assert.equal(valid.avatarId, 'shield');

  assert.equal(
    validateLocalProfile({
      schemaVersion: 99,
      profileId: 'prof_1234',
      displayName: 'HostOwner',
      avatarId: 'shield',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      createdAtEpochMs: 1,
      updatedAtEpochMs: 1,
    }),
    null,
  );

  assert.equal(
    validateLocalProfile({
      schemaVersion: PROFILE_SCHEMA_VERSION,
      profileId: 'prof_1234',
      displayName: '   ',
      avatarId: 'shield',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      createdAtEpochMs: 1,
      updatedAtEpochMs: 1,
    }),
    null,
  );
});

test('validateOnboardingDraft validates draft steps and rejects invalid avatars or steps', () => {
  const valid = validateOnboardingDraft({
    schemaVersion: PROFILE_SCHEMA_VERSION,
    currentStep: 'readiness',
    profileId: 'prof_draft_1',
    displayName: 'DraftHost',
    avatarId: 'terminal',
    preferredLanguage: 'en',
    preferences: {
      showPrereleasePapermc: true,
      compactWorkspaceDensity: true,
    },
    javaCheckedDuringOnboarding: true,
    updatedAtEpochMs: 1734000000000,
  });
  assert.ok(valid);
  assert.equal(valid.currentStep, 'readiness');
  assert.equal(valid.javaCheckedDuringOnboarding, true);

  assert.equal(
    validateOnboardingDraft({
      schemaVersion: PROFILE_SCHEMA_VERSION,
      currentStep: 'unknown_step',
      profileId: 'prof_draft_1',
      displayName: 'DraftHost',
      avatarId: 'terminal',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      javaCheckedDuringOnboarding: false,
      updatedAtEpochMs: 1,
    }),
    null,
  );
});

test('validateStartupProfileState handles first_launch, interrupted_onboarding, returning_user, and corrupted', () => {
  const firstLaunch = validateStartupProfileState({
    status: 'first_launch',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    storageReady: true,
    storageDirectory: 'C:\\Users\\Owner\\AppData\\Roaming\\SHADOW MC HOST\\profile',
    profileFilePath: 'C:\\Users\\Owner\\AppData\\Roaming\\SHADOW MC HOST\\profile\\local-profile.json',
    profile: null,
    onboardingDraft: null,
    corruptionError: null,
  });
  assert.ok(firstLaunch);
  assert.equal(shouldShowOnboardingOnStartup(firstLaunch), true);

  const interrupted = validateStartupProfileState({
    status: 'interrupted_onboarding',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    storageReady: true,
    storageDirectory: 'C:\\AppData\\profile',
    profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
    profile: null,
    onboardingDraft: {
      schemaVersion: PROFILE_SCHEMA_VERSION,
      currentStep: 'profile',
      profileId: 'prof_abc',
      displayName: 'Partial',
      avatarId: 'cube',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      javaCheckedDuringOnboarding: false,
      updatedAtEpochMs: 1000,
    },
    corruptionError: null,
  });
  assert.ok(interrupted);
  assert.equal(shouldShowOnboardingOnStartup(interrupted), true);

  const corrupted = validateStartupProfileState({
    status: 'corrupted',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    storageReady: true,
    storageDirectory: 'C:\\AppData\\profile',
    profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
    profile: null,
    onboardingDraft: null,
    corruptionError: 'Malformed JSON at line 2',
  });
  assert.ok(corrupted);
  assert.equal(shouldShowOnboardingOnStartup(corrupted), true);

  const returningUser = validateStartupProfileState({
    status: 'returning_user',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    storageReady: true,
    storageDirectory: 'C:\\AppData\\profile',
    profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
    profile: {
      schemaVersion: PROFILE_SCHEMA_VERSION,
      profileId: 'prof_done',
      displayName: 'Operator',
      avatarId: 'server',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      createdAtEpochMs: 1000,
      updatedAtEpochMs: 2000,
    },
    onboardingDraft: null,
    corruptionError: null,
  });
  assert.ok(returningUser);
  assert.equal(shouldShowOnboardingOnStartup(returningUser), false);

  // Returning user missing profile record must be rejected
  assert.equal(
    validateStartupProfileState({
      status: 'returning_user',
      schemaVersion: PROFILE_SCHEMA_VERSION,
      storageReady: true,
      storageDirectory: 'C:\\AppData\\profile',
      profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
      profile: null,
      onboardingDraft: null,
      corruptionError: null,
    }),
    null,
  );
  assert.equal(shouldShowOnboardingOnStartup(null), true);
});

test('readiness snapshot, network report validators, and label formatters behave deterministically', () => {
  const snapshot = validateSystemReadinessSnapshot({
    checkedAtEpochMs: 1734000000000,
    hostOs: 'windows',
    hostArch: 'x86_64',
    appVersion: '0.1.0',
    targetServerSoftware: 'PaperMC',
    storageStatus: 'ready',
    storageDirectory: 'C:\\AppData\\profile',
    storageMessage: 'Local profile directory is writable.',
    webview2Status: 'ready',
    webview2Message: 'Running inside Windows WebView2.',
  });
  assert.ok(snapshot);
  assert.equal(snapshot.storageStatus, 'ready');

  const network = validateNetworkAvailabilityReport({
    checkedAtEpochMs: 1734000000000,
    status: 'ready',
    endpoint: 'https://fill.papermc.io/v3/projects/paper',
    message: 'PaperMC Fill v3 API is reachable.',
  });
  assert.ok(network);
  assert.equal(network.status, 'ready');

  assert.equal(formatLanguageLabel('en'), 'English');
  assert.equal(formatAvatarLabel('compass'), 'Compass');
  assert.equal(formatReadinessStatusLabel('not_checked'), 'Not checked');
  assert.equal(formatReadinessStatusLabel('action_required'), 'Action required');
  assert.match(MISSING_JAVA_FUTURE_GUIDANCE, /future guided setup step/);
});

test('Stage 04.1 hardening rejects invalid profileId, draft control chars, and unknown enums', () => {
  assert.equal(isValidProfileId('prof_valid-12'), true);
  assert.equal(isValidProfileId('abc'), false);
  assert.equal(isValidProfileId('../escape'), false);
  assert.equal(isValidProfileId('a'.repeat(65)), false);

  assert.equal(validateDraftDisplayName('').valid, true);
  assert.equal(validateDraftDisplayName('Admin\u0007User').valid, false);
  assert.equal(validateDraftDisplayName('A'.repeat(33)).valid, false);

  assert.equal(
    validateLocalProfile({
      schemaVersion: PROFILE_SCHEMA_VERSION,
      profileId: '../bad_id',
      displayName: 'HostOwner',
      avatarId: 'shield',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      createdAtEpochMs: 1,
      updatedAtEpochMs: 1,
    }),
    null,
  );

  assert.equal(
    validateOnboardingDraft({
      schemaVersion: PROFILE_SCHEMA_VERSION,
      currentStep: 'profile',
      profileId: 'prof_valid',
      displayName: 'Draft\u0000Host',
      avatarId: 'terminal',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      javaCheckedDuringOnboarding: false,
      updatedAtEpochMs: 1,
    }),
    null,
  );

  assert.equal(
    validateLocalProfile({
      schemaVersion: PROFILE_SCHEMA_VERSION,
      profileId: 'prof_valid',
      displayName: 'HostOwner',
      avatarId: 'invalid_avatar',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      createdAtEpochMs: 1,
      updatedAtEpochMs: 1,
    }),
    null,
  );
});

