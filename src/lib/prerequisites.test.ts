import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PREREQUISITE_STATUSES,
  buildPreviewPrerequisitesReport,
  formatBytesToMiB,
  formatJavaInstallPhaseLabel,
  formatPrerequisiteStatusLabel,
  getRecommendedJavaOptions,
  isActiveJavaInstallPhase,
  isApprovedDownloadUrl,
  isSafeManagedDestinationPath,
  isValidSha256Hex,
  validateJavaInstallJobStatus,
  validateJavaInstallOptionsReport,
  validateJavaInstallPlan,
  validatePrerequisitesReport,
} from './prerequisites';
import { validateSystemReadinessSnapshot } from './profile';

const VALID_SHA = 'a'.repeat(64);

function makeSamplePlan(overrides: Record<string, unknown> = {}) {
  return {
    planId: 'plan_1734000000_0001',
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
    downloadSizeBytes: 42_500_000,
    sha256: VALID_SHA,
    destinationDirectory:
      'C:\\Users\\Owner\\AppData\\Roaming\\SHADOW MC HOST\\runtimes\\java\\temurin-21-jre-x64',
    installScope: 'application_managed',
    requiresAdmin: false,
    existingInstallPreserved: true,
    changesSummary: [
      'Downloads Eclipse Adoptium Temurin Java 21 JRE (.zip) over HTTPS.',
      'Does NOT modify Windows PATH or JAVA_HOME.',
    ],
    manualFallbackUrl: 'https://adoptium.net/temurin/releases/?os=windows&arch=x64',
    ...overrides,
  };
}

test('PrerequisiteStatus covers all 10 explicit Stage 05 states with distinct labels', () => {
  assert.equal(PREREQUISITE_STATUSES.length, 10);
  const labels = new Set(
    PREREQUISITE_STATUSES.map((status) => formatPrerequisiteStatusLabel(status)),
  );
  assert.equal(labels.size, 10);
});

test('validateJavaInstallPlan accepts verified Adoptium plan and rejects tampered hosts, HTTP, missing checksum, traversal, or admin elevation', () => {
  assert.ok(validateJavaInstallPlan(makeSamplePlan()));

  assert.equal(
    validateJavaInstallPlan(
      makeSamplePlan({
        downloadUrl: 'http://github.com/adoptium/temurin21.zip',
      }),
    ),
    null,
  );
  assert.equal(
    validateJavaInstallPlan(
      makeSamplePlan({
        downloadUrl: 'https://untrusted-mirror.example.com/temurin21.zip',
      }),
    ),
    null,
  );
  assert.equal(
    validateJavaInstallPlan(
      makeSamplePlan({
        sha256: 'short-sha',
      }),
    ),
    null,
  );
  assert.equal(
    validateJavaInstallPlan(
      makeSamplePlan({
        destinationDirectory: 'C:\\Windows\\System32\\..\\runtimes\\java\\temurin-21',
      }),
    ),
    null,
  );
  assert.equal(
    validateJavaInstallPlan(
      makeSamplePlan({
        requiresAdmin: true,
      }),
    ),
    null,
  );
  assert.equal(
    validateJavaInstallPlan(
      makeSamplePlan({
        packageFileName: 'installer.msi',
      }),
    ),
    null,
  );
  assert.equal(
    validateJavaInstallPlan(
      makeSamplePlan({
        majorVersion: 99,
      }),
    ),
    null,
  );
});

test('isApprovedDownloadUrl, isValidSha256Hex, and isSafeManagedDestinationPath enforce security boundaries', () => {
  assert.equal(
    isApprovedDownloadUrl('https://objects.githubusercontent.com/file.zip'),
    true,
  );
  assert.equal(
    isApprovedDownloadUrl('https://user:secret@github.com/file.zip'),
    false,
  );
  assert.equal(
    isApprovedDownloadUrl('https://github.com:8443/file.zip'),
    false,
  );
  assert.equal(isValidSha256Hex(VALID_SHA), true);
  assert.equal(isValidSha256Hex('z'.repeat(64)), false);
  assert.equal(
    isSafeManagedDestinationPath('C:\\AppData\\runtimes\\java\\temurin-21-jre-x64'),
    true,
  );
  assert.equal(isSafeManagedDestinationPath('C:\\Program Files\\Java'), false);
  assert.equal(
    isSafeManagedDestinationPath('C:\\my-runtimes\\something\\java-fake'),
    false,
  );
  assert.equal(
    isSafeManagedDestinationPath('C:\\AppData\\runtimes\\java\\.staging'),
    false,
  );
});

test('validatePrerequisitesReport preserves Unknown vs Ready vs InstallationAvailable distinctions', () => {
  const report = validatePrerequisitesReport({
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
        detectedVersion: null,
        requiredVersion: 'Windows Evergreen Runtime',
        status: 'unknown',
        guidanceAvailable: true,
        requiresUserConsent: false,
        explanation: 'Could not verify WebView2 installation folder.',
        technicalDetail: null,
        officialSourceUrl:
          'https://developer.microsoft.com/en-us/microsoft-edge/webview2/',
        officialSourceLabel: 'Microsoft WebView2 Runtime Guidance',
      },
      {
        id: 'java_runtime',
        componentName: 'Java Runtime',
        detectedVersion: null,
        requiredVersion: 'Java 21',
        status: 'installation_available',
        guidanceAvailable: true,
        requiresUserConsent: true,
        explanation: 'No Java found; user-approved installation is available.',
        technicalDetail: null,
        officialSourceUrl:
          'https://adoptium.net/temurin/releases/?os=windows&arch=x64',
        officialSourceLabel: 'Eclipse Adoptium Official Releases',
      },
    ],
  });

  assert.ok(report);
  assert.equal(report.items[0].status, 'unknown');
  assert.equal(report.items[1].status, 'installation_available');
  assert.equal(report.items[1].requiresUserConsent, true);

  assert.equal(
    validatePrerequisitesReport({
      checkedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      hostArch: 'x86_64',
      selectedPaperVersion: null,
      recommendedJavaMajor: null,
      guidedJavaInstallSupported: true,
      items: [
        {
          id: 'java_runtime',
          componentName: 'Java',
          detectedVersion: null,
          requiredVersion: null,
          status: 'bogus_status',
          guidanceAvailable: false,
          requiresUserConsent: false,
          explanation: 'Bad',
          technicalDetail: null,
          officialSourceUrl: null,
          officialSourceLabel: null,
        },
      ],
    }),
    null,
  );
});

test('validateJavaInstallOptionsReport and validateJavaInstallJobStatus validate backend results', () => {
  const options = validateJavaInstallOptionsReport({
    checkedAtEpochMs: 1734000000000,
    hostOs: 'windows',
    hostArch: 'x86_64',
    targetMajorVersion: 21,
    guidedSupported: true,
    plan: makeSamplePlan(),
    unavailableReason: null,
    manualInstructionsUrl:
      'https://adoptium.net/temurin/releases/?os=windows&arch=x64',
  });
  assert.ok(options?.plan);

  const job = validateJavaInstallJobStatus({
    operationId: 'op_1',
    planId: 'plan_1734000000_0001',
    majorVersion: 21,
    phase: 'verifying_archive',
    bytesDownloaded: 42_500_000,
    totalBytes: 42_500_000,
    message: 'Verifying SHA-256...',
    destinationDirectory: 'C:\\AppData\\runtimes\\java\\temurin-21-jre-x64',
    verifiedInstallation: null,
    updatedScanReport: null,
    errorDetail: null,
    updatedAtEpochMs: 1734000000500,
  });
  assert.ok(job);
  assert.equal(isActiveJavaInstallPhase(job.phase), true);
  assert.equal(isActiveJavaInstallPhase('completed_verified'), false);
  assert.equal(isActiveJavaInstallPhase('cancelled'), false);
  assert.equal(formatBytesToMiB(10485760), '10.0 MiB');
  assert.equal(formatJavaInstallPhaseLabel('verifying_runtime'), 'Validating java.exe -version');
});

test('buildPreviewPrerequisitesReport never reports WebView2 as detected or Java as ready in browser preview', () => {
  const preview = buildPreviewPrerequisitesReport({
    profileStatus: 'first_launch',
    selectedPaperVersion: '1.21.11',
    recommendedJavaMajor: 21,
    snapshot: null,
    hasScannedJava: false,
    networkChecked: false,
    networkReachable: null,
  });

  const webview = preview.items.find((i) => i.id === 'desktop_runtime');
  const java = preview.items.find((i) => i.id === 'java_runtime');
  assert.equal(webview?.status, 'unknown');
  assert.equal(java?.status, 'unknown');
  assert.equal(preview.guidedJavaInstallSupported, false);
});

test('getRecommendedJavaOptions puts recommended major first when known', () => {
  const for25 = getRecommendedJavaOptions(25);
  assert.equal(for25[0].major, 25);

  const for17 = getRecommendedJavaOptions(17);
  assert.equal(for17[0].major, 17);
});

test('validateSystemReadinessSnapshot supports optional webview2Version and webview2DetectionState', () => {
  const snap = validateSystemReadinessSnapshot({
    checkedAtEpochMs: 1734000000000,
    hostOs: 'windows',
    hostArch: 'x86_64',
    appVersion: '0.1.0',
    targetServerSoftware: 'PaperMC',
    storageStatus: 'ready',
    storageDirectory: 'C:\\AppData\\profile',
    storageMessage: 'Writable',
    webview2Status: 'ready',
    webview2Message: 'Detected WebView2 Runtime 131.0.2903.112',
    webview2Version: '131.0.2903.112',
    webview2DetectionState: 'detected',
  });
  assert.equal(snap?.webview2Version, '131.0.2903.112');
  assert.equal(snap?.webview2DetectionState, 'detected');

  const bogus = validateSystemReadinessSnapshot({
    checkedAtEpochMs: 1734000000000,
    hostOs: 'windows',
    hostArch: 'x86_64',
    appVersion: '0.1.0',
    targetServerSoftware: 'PaperMC',
    storageStatus: 'ready',
    storageDirectory: 'C:\\AppData\\profile',
    storageMessage: 'Writable',
    webview2Status: 'ready',
    webview2Message: 'Detected',
    webview2DetectionState: 'fake_state',
  });
  assert.equal(bogus, null);
});

test('s16 validateJavaInstallJobStatus sanitizes errorDetail before returning to UI', () => {
  const job = validateJavaInstallJobStatus({
    operationId: 'op_err',
    planId: 'plan_1734000000_0002',
    majorVersion: 21,
    phase: 'failed',
    bytesDownloaded: 100,
    totalBytes: 200,
    message: 'Download failed.',
    destinationDirectory: 'C:\\AppData\\runtimes\\java\\temurin-21-jre-x64',
    verifiedInstallation: null,
    updatedScanReport: null,
    errorDetail: 'Failed with api-key=JAVASECRET123 and refresh_token=REF999',
    updatedAtEpochMs: 1734000000500,
  });
  assert.ok(job);
  assert.doesNotMatch(job.errorDetail ?? '', /JAVASECRET123/);
  assert.doesNotMatch(job.errorDetail ?? '', /REF999/);
  assert.match(job.errorDetail ?? '', /\[REDACTED\]/);
});

