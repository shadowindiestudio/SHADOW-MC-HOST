import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JavaInstallModal } from './JavaInstallModal';
import { ReadinessPanel } from './ReadinessPanel';
import { OFFICIAL_WEBVIEW2_URL } from '../lib/prerequisites';
import type {
  JavaInstallJobState,
  JavaInstallOptionsState,
  JavaScanState,
  NetworkAvailabilityState,
  PaperCompatibilityState,
  PrerequisitesState,
  RuntimeBridgeState,
  SystemReadinessState,
} from '../lib/tauriBridge';

const EMPTY_OPTIONS: JavaInstallOptionsState = {
  mode: 'tauri-desktop',
  loading: false,
  requestedMajor: null,
  report: null,
  error: null,
};

const IDLE_JOB: JavaInstallJobState = {
  mode: 'tauri-desktop',
  starting: false,
  cancelling: false,
  job: null,
  error: null,
};

test('JavaInstallModal renders transparent consent review screen in Tauri desktop mode', () => {
  const optionsWithPlan: JavaInstallOptionsState = {
    mode: 'tauri-desktop',
    loading: false,
    requestedMajor: 21,
    report: {
      checkedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      hostArch: 'x86_64',
      targetMajorVersion: 21,
      guidedSupported: true,
      plan: {
        planId: 'plan_123',
        majorVersion: 21,
        releaseName: 'jdk-21.0.5+11',
        semver: '21.0.5+11',
        publisher: 'Eclipse Adoptium (Temurin)',
        imageType: 'JRE',
        architecture: 'x64',
        officialSourceName: 'Eclipse Adoptium API v3',
        apiEndpoint:
          'https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse',
        downloadUrl:
          'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.5%2B11/OpenJDK21U-jre_x64_windows_hotspot_21.0.5_11.zip',
        packageFileName: 'OpenJDK21U-jre_x64_windows_hotspot_21.0.5_11.zip',
        downloadSizeBytes: 41_943_040,
        sha256: 'b'.repeat(64),
        destinationDirectory:
          'C:\\Users\\Owner\\AppData\\Roaming\\SHADOW MC HOST\\runtimes\\java\\temurin-21-jre-x64',
        installScope: 'application_managed',
        requiresAdmin: false,
        existingInstallPreserved: true,
        changesSummary: [
          'Downloads Eclipse Adoptium Temurin Java 21 JRE (.zip) over HTTPS.',
          'Does NOT modify Windows system PATH or JAVA_HOME.',
        ],
        manualFallbackUrl:
          'https://adoptium.net/temurin/releases/?os=windows&arch=x64',
      },
      unavailableReason: null,
      manualInstructionsUrl:
        'https://adoptium.net/temurin/releases/?os=windows&arch=x64',
    },
    error: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(JavaInstallModal, {
      mode: 'tauri-desktop',
      selectedPaperVersion: '1.21.11',
      recommendedJavaMajor: 21,
      optionsState: optionsWithPlan,
      jobState: IDLE_JOB,
      onFetchOptions: () => {},
      onStartInstall: () => {},
      onCancelInstall: () => {},
      onResetInstall: () => {},
      onClose: () => {},
    }),
  );

  assert.match(html, /Review &amp; Approve Installation Plan/);
  assert.match(html, /OpenJDK21U-jre_x64_windows_hotspot_21\.0\.5_11\.zip/);
  assert.match(html, /40\.0 MiB/);
  assert.match(html, new RegExp('b'.repeat(64)));
  assert.match(html, /Not required \(user AppData scope\)/);
  assert.match(html, /Does NOT modify Windows system PATH or JAVA_HOME/);
  assert.match(html, /Install Java 21/);

  const mismatchedHtml = renderToStaticMarkup(
    React.createElement(JavaInstallModal, {
      mode: 'tauri-desktop',
      selectedPaperVersion: '1.19.4',
      recommendedJavaMajor: 17,
      optionsState: optionsWithPlan,
      jobState: IDLE_JOB,
      onFetchOptions: () => {},
      onStartInstall: () => {},
      onCancelInstall: () => {},
      onResetInstall: () => {},
      onClose: () => {},
    }),
  );
  assert.doesNotMatch(mismatchedHtml, /Install Java 21/);
  assert.match(
    mismatchedHtml,
    /Selected Java 17\. Click .*Check Official Release/,
  );
});

test('JavaInstallModal renders active progress, verified completion, cancelled, and failed states honestly', () => {
  const downloadingHtml = renderToStaticMarkup(
    React.createElement(JavaInstallModal, {
      mode: 'tauri-desktop',
      selectedPaperVersion: '1.21.11',
      recommendedJavaMajor: 21,
      optionsState: EMPTY_OPTIONS,
      jobState: {
        mode: 'tauri-desktop',
        starting: false,
        cancelling: false,
        job: {
          operationId: 'op_1',
          planId: 'plan_1',
          majorVersion: 21,
          phase: 'downloading',
          bytesDownloaded: 20_971_520,
          totalBytes: 41_943_040,
          message: 'Downloading Eclipse Adoptium Temurin Java 21 JRE...',
          destinationDirectory: 'C:\\AppData\\runtimes\\java\\temurin-21',
          verifiedInstallation: null,
          updatedScanReport: null,
          errorDetail: null,
          updatedAtEpochMs: 1734000001000,
        },
        error: null,
      },
      onFetchOptions: () => {},
      onStartInstall: () => {},
      onCancelInstall: () => {},
      onResetInstall: () => {},
      onClose: () => {},
    }),
  );
  assert.match(downloadingHtml, /20\.0 MiB \/ 40\.0 MiB/);
  assert.match(downloadingHtml, /50%/);
  assert.match(downloadingHtml, /Cancel Installation/);

  const verifiedHtml = renderToStaticMarkup(
    React.createElement(JavaInstallModal, {
      mode: 'tauri-desktop',
      selectedPaperVersion: '1.21.11',
      recommendedJavaMajor: 21,
      optionsState: EMPTY_OPTIONS,
      jobState: {
        mode: 'tauri-desktop',
        starting: false,
        cancelling: false,
        job: {
          operationId: 'op_1',
          planId: 'plan_1',
          majorVersion: 21,
          phase: 'completed_verified',
          bytesDownloaded: 41_943_040,
          totalBytes: 41_943_040,
          message: 'Java 21 (21.0.5) installed and verified successfully.',
          destinationDirectory: 'C:\\AppData\\runtimes\\java\\temurin-21',
          verifiedInstallation: {
            id: 'managed-21',
            executablePath:
              'C:\\AppData\\runtimes\\java\\temurin-21\\bin\\java.exe',
            discoverySources: ['App-Managed Java Runtime'],
            validationStatus: 'detected_valid',
            rawVersion: '21.0.5',
            majorVersion: 21,
            vendor: 'Eclipse Adoptium',
            runtimeName: 'OpenJDK Runtime Environment Temurin-21.0.5+11',
            architecture: '64-bit',
            compatibilityStatus: 'pending_target_version',
            compatibilityNote: 'Verified',
            diagnosticMessage: null,
          },
          updatedScanReport: null,
          errorDetail: null,
          updatedAtEpochMs: 1734000005000,
        },
        error: null,
      },
      onFetchOptions: () => {},
      onStartInstall: () => {},
      onCancelInstall: () => {},
      onResetInstall: () => {},
      onClose: () => {},
    }),
  );
  assert.match(verifiedHtml, /Verified &amp; Ready/);
  assert.match(verifiedHtml, /Verified executable: Java 21 \(21\.0\.5\)/);

  const failedHtml = renderToStaticMarkup(
    React.createElement(JavaInstallModal, {
      mode: 'tauri-desktop',
      selectedPaperVersion: '1.21.11',
      recommendedJavaMajor: 21,
      optionsState: EMPTY_OPTIONS,
      jobState: {
        mode: 'tauri-desktop',
        starting: false,
        cancelling: false,
        job: {
          operationId: 'op_2',
          planId: 'plan_1',
          majorVersion: 21,
          phase: 'failed',
          bytesDownloaded: 41_943_040,
          totalBytes: 41_943_040,
          message: 'Java verification or extraction failed.',
          destinationDirectory: 'C:\\AppData\\runtimes\\java\\temurin-21',
          verifiedInstallation: null,
          updatedScanReport: null,
          errorDetail: 'SHA-256 checksum mismatch blocked extraction.',
          updatedAtEpochMs: 1734000006000,
        },
        error: null,
      },
      onFetchOptions: () => {},
      onStartInstall: () => {},
      onCancelInstall: () => {},
      onResetInstall: () => {},
      onClose: () => {},
    }),
  );
  assert.match(failedHtml, /Installation did not complete/);
  assert.match(failedHtml, /SHA-256 checksum mismatch blocked extraction/);
  assert.match(failedHtml, /Existing Java installations on your system were preserved/);
});

test('JavaInstallModal in browser preview stays honest and never pretends to install Java', () => {
  const html = renderToStaticMarkup(
    React.createElement(JavaInstallModal, {
      mode: 'browser-preview',
      selectedPaperVersion: null,
      recommendedJavaMajor: null,
      optionsState: { ...EMPTY_OPTIONS, mode: 'browser-preview' },
      jobState: { ...IDLE_JOB, mode: 'browser-preview' },
      onFetchOptions: () => {},
      onStartInstall: () => {},
      onCancelInstall: () => {},
      onResetInstall: () => {},
      onClose: () => {},
    }),
  );

  assert.match(html, /Desktop Runtime Required for Real Download/);
  assert.match(html, /Preview mode never marks Java as installed or ready/);
  assert.match(html, /Preview Consent UI \(Simulated Only\)/);
  assert.match(html, /Open Official Adoptium Downloads/);

  const cancellingHtml = renderToStaticMarkup(
    React.createElement(JavaInstallModal, {
      mode: 'tauri-desktop',
      selectedPaperVersion: '1.21.11',
      recommendedJavaMajor: 21,
      optionsState: EMPTY_OPTIONS,
      jobState: {
        mode: 'tauri-desktop',
        starting: false,
        cancelling: true,
        job: {
          operationId: 'op_cancel',
          planId: 'plan_1',
          majorVersion: 21,
          phase: 'verifying_runtime',
          bytesDownloaded: 41_943_040,
          totalBytes: 41_943_040,
          message: 'Validating extracted runtime...',
          destinationDirectory: 'C:\\AppData\\runtimes\\java\\temurin-21',
          verifiedInstallation: null,
          updatedScanReport: null,
          errorDetail: null,
          updatedAtEpochMs: 1734000005000,
        },
        error: null,
      },
      onFetchOptions: () => {},
      onStartInstall: () => {},
      onCancelInstall: () => {},
      onResetInstall: () => {},
      onClose: () => {},
    }),
  );
  assert.match(cancellingHtml, /Cancelling\.\.\./);
  assert.match(cancellingHtml, /<button[^>]*disabled=""[^>]*>Cancelling\.\.\.<\/button>/);
});

test('ReadinessPanel renders Stage 05 prerequisite statuses, Review Java Installation action, and official WebView2 guidance', () => {
  const bridge: RuntimeBridgeState = {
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

  const readiness: SystemReadinessState = {
    mode: 'tauri-desktop',
    loading: false,
    snapshot: {
      checkedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      hostArch: 'x86_64',
      appVersion: '0.1.0',
      targetServerSoftware: 'PaperMC',
      storageStatus: 'ready',
      storageDirectory: 'C:\\AppData\\profile',
      storageMessage: 'Writable',
      webview2Status: 'ready',
      webview2Message: 'Detected Microsoft Edge WebView2 Runtime 131.0.2903.112.',
      webview2Version: '131.0.2903.112',
      webview2DetectionState: 'detected',
    },
    error: null,
  };

  const javaScan: JavaScanState = {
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

  const network: NetworkAvailabilityState = {
    mode: 'tauri-desktop',
    loading: false,
    hasChecked: false,
    report: null,
    error: null,
  };

  const compat: PaperCompatibilityState = {
    mode: 'tauri-desktop',
    loading: false,
    report: null,
    error: null,
  };

  const prereq: PrerequisitesState = {
    mode: 'tauri-desktop',
    loading: false,
    report: {
      checkedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      hostArch: 'x86_64',
      selectedPaperVersion: '1.21.11',
      recommendedJavaMajor: 21,
      guidedJavaInstallSupported: true,
      items: [
        {
          id: 'desktop_runtime',
          componentName: 'Microsoft Edge WebView2 Runtime',
          detectedVersion: '131.0.2903.112',
          requiredVersion: 'Windows Evergreen Runtime',
          status: 'ready',
          guidanceAvailable: true,
          requiresUserConsent: false,
          explanation: 'Detected',
          technicalDetail: null,
          officialSourceUrl: OFFICIAL_WEBVIEW2_URL,
          officialSourceLabel: 'Microsoft WebView2 Runtime Guidance',
        },
        {
          id: 'java_runtime',
          componentName: 'Java Runtime (Temurin)',
          detectedVersion: null,
          requiredVersion: 'Java 21',
          status: 'installation_available',
          guidanceAvailable: true,
          requiresUserConsent: true,
          explanation: 'No verified Java detected.',
          technicalDetail: null,
          officialSourceUrl: null,
          officialSourceLabel: null,
        },
      ],
    },
    error: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(ReadinessPanel, {
      bridgeState: bridge,
      readinessState: readiness,
      javaScanState: javaScan,
      networkState: network,
      selectedPaperVersion: '1.21.11',
      compatibilityState: compat,
      prerequisitesState: prereq,
      onScanJava: () => {},
      onCheckNetwork: () => {},
      onRefreshSnapshot: () => {},
      onOpenJavaInstaller: () => {},
    }),
  );

  assert.match(html, /Installation Available/);
  assert.match(html, /Review Java Installation/);
  assert.match(html, /v131\.0\.2903\.112/);
  assert.match(html, /Microsoft WebView2 Official Guidance/);
  assert.match(
    html,
    /Pre-launch WebView2 installation belongs to the packaged Windows installer, not in-app self-repair/,
  );
});
