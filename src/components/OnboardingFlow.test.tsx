import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OnboardingFlow } from './OnboardingFlow';
import { ReadinessPanel } from './ReadinessPanel';
import {
  MISSING_JAVA_FUTURE_GUIDANCE,
  PROFILE_SCHEMA_VERSION,
  StartupProfileState,
  createDefaultPreferences,
} from '../lib/profile';
import type {
  JavaScanState,
  NetworkAvailabilityState,
  PaperCompatibilityState,
  RuntimeBridgeState,
  SystemReadinessState,
} from '../lib/tauriBridge';

const DESKTOP_BRIDGE: RuntimeBridgeState = {
  mode: 'tauri-desktop',
  connected: true,
  loading: false,
  info: {
    appName: 'SHADOW MC HOST',
    appVersion: '0.1.0',
    runtimeFramework: 'Tauri v2',
    targetServerSoftware: 'PaperMC',
    hostOs: 'windows',
    hostArch: 'x86_64',
  },
  error: null,
  checkedAt: '12:00:00 PM',
};

const READY_SNAPSHOT: SystemReadinessState = {
  mode: 'tauri-desktop',
  loading: false,
  snapshot: {
    checkedAtEpochMs: 1734000000000,
    hostOs: 'windows',
    hostArch: 'x86_64',
    appVersion: '0.1.0',
    targetServerSoftware: 'PaperMC',
    storageStatus: 'ready',
    storageDirectory: 'C:\\Users\\Owner\\AppData\\Roaming\\SHADOW MC HOST\\profile',
    storageMessage: 'Local profile storage directory is writable.',
    webview2Status: 'ready',
    webview2Message: 'Running inside Windows WebView2.',
  },
  error: null,
};

const UNCHECKED_NETWORK: NetworkAvailabilityState = {
  mode: 'tauri-desktop',
  loading: false,
  hasChecked: false,
  report: null,
  error: null,
};

const UNSCANNED_JAVA: JavaScanState = {
  mode: 'tauri-desktop',
  loading: false,
  hasScanned: false,
  report: null,
  error: null,
  checkedAt: null,
};

const EMPTY_COMPAT: PaperCompatibilityState = {
  mode: 'tauri-desktop',
  loading: false,
  report: null,
  error: null,
};

test('OnboardingFlow renders clean Welcome screen on first launch', () => {
  const startup: StartupProfileState = {
    status: 'first_launch',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    storageReady: true,
    storageDirectory: 'C:\\AppData\\profile',
    profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
    profile: null,
    onboardingDraft: null,
    corruptionError: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(OnboardingFlow, {
      mode: 'tauri-desktop',
      startupState: startup,
      saving: false,
      persistenceError: null,
      bridgeState: DESKTOP_BRIDGE,
      readinessState: READY_SNAPSHOT,
      javaScanState: UNSCANNED_JAVA,
      networkState: UNCHECKED_NETWORK,
      selectedPaperVersion: null,
      compatibilityState: EMPTY_COMPAT,
      onSaveDraft: async () => true,
      onCompleteOnboarding: async () => true,
      onResetCorruptedProfile: async () => {},
      onScanJava: () => {},
      onCheckNetwork: () => {},
      onRefreshReadiness: () => {},
    }),
  );

  assert.match(html, /Welcome to SHADOW MC HOST/);
  assert.match(html, /Start Setup/);
  assert.doesNotMatch(html, /Continue Existing Setup/);
  assert.doesNotMatch(html, /Install Java/);
});

test('OnboardingFlow offers resume option when interrupted onboarding draft exists', () => {
  const startup: StartupProfileState = {
    status: 'interrupted_onboarding',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    storageReady: true,
    storageDirectory: 'C:\\AppData\\profile',
    profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
    profile: null,
    onboardingDraft: {
      schemaVersion: PROFILE_SCHEMA_VERSION,
      currentStep: 'readiness',
      profileId: 'prof_resume_1',
      displayName: 'HostAdmin',
      avatarId: 'shield',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      javaCheckedDuringOnboarding: false,
      updatedAtEpochMs: 1734000000000,
    },
    corruptionError: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(OnboardingFlow, {
      mode: 'tauri-desktop',
      startupState: startup,
      saving: false,
      persistenceError: null,
      bridgeState: DESKTOP_BRIDGE,
      readinessState: READY_SNAPSHOT,
      javaScanState: UNSCANNED_JAVA,
      networkState: UNCHECKED_NETWORK,
      selectedPaperVersion: null,
      compatibilityState: EMPTY_COMPAT,
      onSaveDraft: async () => true,
      onCompleteOnboarding: async () => true,
      onResetCorruptedProfile: async () => {},
      onScanJava: () => {},
      onCheckNetwork: () => {},
      onRefreshReadiness: () => {},
    }),
  );

  assert.match(html, /Previous setup in progress found/);
  assert.match(html, /HostAdmin/);
  assert.match(html, /Continue Existing Setup/);
  assert.match(html, /Start New Setup/);
});

test('OnboardingFlow renders safe non-destructive recovery screen on corrupted profile file', () => {
  const startup: StartupProfileState = {
    status: 'corrupted',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    storageReady: true,
    storageDirectory: 'C:\\AppData\\profile',
    profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
    profile: null,
    onboardingDraft: null,
    corruptionError: 'Local profile JSON is malformed: EOF while parsing object',
  };

  const html = renderToStaticMarkup(
    React.createElement(OnboardingFlow, {
      mode: 'tauri-desktop',
      startupState: startup,
      saving: false,
      persistenceError: null,
      bridgeState: DESKTOP_BRIDGE,
      readinessState: READY_SNAPSHOT,
      javaScanState: UNSCANNED_JAVA,
      networkState: UNCHECKED_NETWORK,
      selectedPaperVersion: null,
      compatibilityState: EMPTY_COMPAT,
      onSaveDraft: async () => true,
      onCompleteOnboarding: async () => true,
      onResetCorruptedProfile: async () => {},
      onScanJava: () => {},
      onCheckNetwork: () => {},
      onRefreshReadiness: () => {},
    }),
  );

  assert.match(html, /Existing Local Profile Could Not Be Loaded/);
  assert.match(html, /EOF while parsing object/);
  assert.match(html, /Back Up Corrupted File &amp; Start Fresh Setup/);
});

test('OnboardingFlow shows Return to Dashboard escape button only when revisiting setup', () => {
  const startup: StartupProfileState = {
    status: 'returning_user',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    storageReady: true,
    storageDirectory: 'C:\\AppData\\profile',
    profileFilePath: 'C:\\AppData\\profile\\local-profile.json',
    profile: {
      schemaVersion: PROFILE_SCHEMA_VERSION,
      profileId: 'prof_1',
      displayName: 'Owner',
      avatarId: 'cube',
      preferredLanguage: 'en',
      preferences: createDefaultPreferences(),
      createdAtEpochMs: 1000,
      updatedAtEpochMs: 1000,
    },
    onboardingDraft: null,
    corruptionError: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(OnboardingFlow, {
      mode: 'tauri-desktop',
      startupState: startup,
      saving: false,
      persistenceError: null,
      bridgeState: DESKTOP_BRIDGE,
      readinessState: READY_SNAPSHOT,
      javaScanState: UNSCANNED_JAVA,
      networkState: UNCHECKED_NETWORK,
      selectedPaperVersion: null,
      compatibilityState: EMPTY_COMPAT,
      onSaveDraft: async () => true,
      onCompleteOnboarding: async () => true,
      onResetCorruptedProfile: async () => {},
      onScanJava: () => {},
      onCheckNetwork: () => {},
      onRefreshReadiness: () => {},
      canCancelToDashboard: true,
      onCancelToDashboard: () => {},
    }),
  );

  assert.match(html, /Return to Dashboard/);
});

test('ReadinessPanel separates unscanned Java, missing Java future guidance, scan error, and unknown compatibility', () => {
  // 1. Before scanning Java: Not checked, Compatibility Unknown, Network Not checked, no Install button
  const unscannedHtml = renderToStaticMarkup(
    React.createElement(ReadinessPanel, {
      bridgeState: DESKTOP_BRIDGE,
      readinessState: READY_SNAPSHOT,
      javaScanState: UNSCANNED_JAVA,
      networkState: UNCHECKED_NETWORK,
      selectedPaperVersion: null,
      compatibilityState: EMPTY_COMPAT,
      onScanJava: () => {},
      onCheckNetwork: () => {},
      onRefreshSnapshot: () => {},
    }),
  );
  assert.match(unscannedHtml, /Java scan has not been run yet\./);
  assert.match(unscannedHtml, /Not checked/);
  assert.match(
    unscannedHtml,
    /The required Java version depends on the selected PaperMC \/ Minecraft version/,
  );
  assert.doesNotMatch(unscannedHtml, /Install Java/);

  // 2. Scanned with 0 installations: exact missing Java guidance and no Install button
  const missingJavaState: JavaScanState = {
    mode: 'tauri-desktop',
    loading: false,
    hasScanned: true,
    report: {
      scannedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      checkedLocations: ['System PATH'],
      installations: [],
    },
    error: null,
    checkedAt: '12:01:00 PM',
  };
  const missingHtml = renderToStaticMarkup(
    React.createElement(ReadinessPanel, {
      bridgeState: DESKTOP_BRIDGE,
      readinessState: READY_SNAPSHOT,
      javaScanState: missingJavaState,
      networkState: UNCHECKED_NETWORK,
      selectedPaperVersion: null,
      compatibilityState: EMPTY_COMPAT,
      onScanJava: () => {},
      onCheckNetwork: () => {},
      onRefreshSnapshot: () => {},
    }),
  );
  assert.match(
    missingHtml,
    new RegExp(MISSING_JAVA_FUTURE_GUIDANCE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  );
  assert.match(missingHtml, /Missing/);
  assert.doesNotMatch(missingHtml, /Install Java/);

  // 3. Java scan failure state
  const failedJavaState: JavaScanState = {
    mode: 'tauri-desktop',
    loading: false,
    hasScanned: true,
    report: null,
    error: { code: 'INTERNAL_ERROR', message: 'Access denied' },
    checkedAt: '12:02:00 PM',
  };
  const failedHtml = renderToStaticMarkup(
    React.createElement(ReadinessPanel, {
      bridgeState: DESKTOP_BRIDGE,
      readinessState: READY_SNAPSHOT,
      javaScanState: failedJavaState,
      networkState: UNCHECKED_NETWORK,
      selectedPaperVersion: null,
      compatibilityState: EMPTY_COMPAT,
      onScanJava: () => {},
      onCheckNetwork: () => {},
      onRefreshSnapshot: () => {},
    }),
  );
  assert.match(failedHtml, /Java scan failed \(INTERNAL_ERROR\)/);
  assert.match(failedHtml, /Action required/);
});

test('ReadinessPanel displays WebView2 runtime honestly as Unknown when not independently verified', () => {
  const unknownWebviewSnapshot: SystemReadinessState = {
    mode: 'tauri-desktop',
    loading: false,
    snapshot: {
      checkedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      hostArch: 'x86_64',
      appVersion: '0.1.0',
      targetServerSoftware: 'PaperMC',
      storageStatus: 'ready',
      storageDirectory: 'C:\\Users\\Owner\\AppData\\Roaming\\SHADOW MC HOST\\profile',
      storageMessage: 'Local profile storage directory is writable.',
      webview2Status: 'unknown',
      webview2Message:
        'WebView2 runtime version is not independently verified by this Stage 04 check. Guided prerequisite verification and installers will be added in future stages.',
    },
    error: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(ReadinessPanel, {
      bridgeState: DESKTOP_BRIDGE,
      readinessState: unknownWebviewSnapshot,
      javaScanState: UNSCANNED_JAVA,
      networkState: UNCHECKED_NETWORK,
      selectedPaperVersion: null,
      compatibilityState: EMPTY_COMPAT,
      onScanJava: () => {},
      onCheckNetwork: () => {},
      onRefreshSnapshot: () => {},
    }),
  );

  assert.match(html, /WebView2 runtime version is not independently verified by this Stage 04 check/);
  assert.match(html, /Unknown/);
});

