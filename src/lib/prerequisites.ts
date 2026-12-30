import { sanitizeDiagnosticText } from './errors';
import {
  JavaInstallation,
  JavaScanReport,
  validateJavaInstallation,
  validateJavaScanReport,
} from './javaRuntime';
import {
  StartupProfileStatus,
  SystemReadinessSnapshot,
} from './profile';

export const OFFICIAL_WEBVIEW2_URL =
  'https://developer.microsoft.com/en-us/microsoft-edge/webview2/';
export const OFFICIAL_ADOPTIUM_URL =
  'https://adoptium.net/temurin/releases/?os=windows&arch=x64';

export const APPROVED_JAVA_MAJORS = [8, 11, 17, 21, 25] as const;
export type ApprovedJavaMajor = (typeof APPROVED_JAVA_MAJORS)[number];

export const APPROVED_DOWNLOAD_HOSTS = [
  'api.adoptium.net',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
] as const;

export const MAX_JAVA_DOWNLOAD_BYTES = 350 * 1024 * 1024;

export type PrerequisiteStatus =
  | 'ready'
  | 'missing'
  | 'needs_attention'
  | 'installation_available'
  | 'installing'
  | 'verifying'
  | 'failed'
  | 'cancelled'
  | 'unknown'
  | 'not_applicable';

export type PrerequisiteComponentId =
  | 'local_profile'
  | 'app_storage'
  | 'desktop_runtime'
  | 'java_runtime'
  | 'java_compatibility'
  | 'papermc_network';

export interface PrerequisiteItem {
  id: PrerequisiteComponentId;
  componentName: string;
  detectedVersion: string | null;
  requiredVersion: string | null;
  status: PrerequisiteStatus;
  guidanceAvailable: boolean;
  requiresUserConsent: boolean;
  explanation: string;
  technicalDetail: string | null;
  officialSourceUrl: string | null;
  officialSourceLabel: string | null;
}

export interface PrerequisitesReport {
  checkedAtEpochMs: number;
  hostOs: string;
  hostArch: string;
  selectedPaperVersion: string | null;
  recommendedJavaMajor: number | null;
  guidedJavaInstallSupported: boolean;
  items: PrerequisiteItem[];
}

export type JavaInstallPhase =
  | 'idle'
  | 'downloading'
  | 'verifying_archive'
  | 'installing'
  | 'verifying_runtime'
  | 'completed_verified'
  | 'failed'
  | 'cancelled';

export interface JavaInstallPlan {
  planId: string;
  majorVersion: number;
  releaseName: string;
  semver: string;
  publisher: string;
  imageType: string;
  architecture: string;
  officialSourceName: string;
  apiEndpoint: string;
  downloadUrl: string;
  packageFileName: string;
  downloadSizeBytes: number;
  sha256: string;
  destinationDirectory: string;
  installScope: 'application_managed';
  requiresAdmin: false;
  existingInstallPreserved: boolean;
  changesSummary: string[];
  manualFallbackUrl: string;
}

export interface JavaInstallOptionsReport {
  checkedAtEpochMs: number;
  hostOs: string;
  hostArch: string;
  targetMajorVersion: number;
  guidedSupported: boolean;
  plan: JavaInstallPlan | null;
  unavailableReason: string | null;
  manualInstructionsUrl: string;
}

export interface JavaInstallJobStatus {
  operationId: string;
  planId: string;
  majorVersion: number;
  phase: JavaInstallPhase;
  bytesDownloaded: number;
  totalBytes: number | null;
  message: string;
  destinationDirectory: string;
  verifiedInstallation: JavaInstallation | null;
  updatedScanReport: JavaScanReport | null;
  errorDetail: string | null;
  updatedAtEpochMs: number;
}

export const PREREQUISITE_STATUSES: readonly PrerequisiteStatus[] = [
  'ready',
  'missing',
  'needs_attention',
  'installation_available',
  'installing',
  'verifying',
  'failed',
  'cancelled',
  'unknown',
  'not_applicable',
];

const COMPONENT_IDS: readonly PrerequisiteComponentId[] = [
  'local_profile',
  'app_storage',
  'desktop_runtime',
  'java_runtime',
  'java_compatibility',
  'papermc_network',
];

const INSTALL_PHASES: readonly JavaInstallPhase[] = [
  'idle',
  'downloading',
  'verifying_archive',
  'installing',
  'verifying_runtime',
  'completed_verified',
  'failed',
  'cancelled',
];

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isOptionalNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

export function isApprovedDownloadUrl(rawUrl: unknown): rawUrl is string {
  if (!isNonEmptyString(rawUrl) || rawUrl.length > 1024) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username !== '' || parsed.password !== '') {
      return false;
    }
    if (parsed.port !== '' && parsed.port !== '443') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return (APPROVED_DOWNLOAD_HOSTS as readonly string[]).includes(host);
  } catch {
    return false;
  }
}

export function isValidSha256Hex(value: unknown): value is string {
  return (
    typeof value === 'string' && /^[a-fA-F0-9]{64}$/.test(value.trim())
  );
}

export function isSafeManagedDestinationPath(value: unknown): value is string {
  if (!isNonEmptyString(value)) {
    return false;
  }
  const normalized = value.trim();
  const segments = normalized
    .split(/[/\\]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (segments.some((s) => s === '.' || s === '..')) {
    return false;
  }
  for (let i = 0; i <= segments.length - 3; i += 1) {
    if (
      segments[i].toLowerCase() === 'runtimes' &&
      segments[i + 1].toLowerCase() === 'java' &&
      segments[i + 2].length > 0 &&
      !segments[i + 2].startsWith('.')
    ) {
      return true;
    }
  }
  return false;
}

export function validatePrerequisiteItem(raw: unknown): PrerequisiteItem | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !COMPONENT_IDS.includes(obj.id as PrerequisiteComponentId) ||
    !isNonEmptyString(obj.componentName) ||
    !isOptionalNullableString(obj.detectedVersion) ||
    !isOptionalNullableString(obj.requiredVersion) ||
    !PREREQUISITE_STATUSES.includes(obj.status as PrerequisiteStatus) ||
    typeof obj.guidanceAvailable !== 'boolean' ||
    typeof obj.requiresUserConsent !== 'boolean' ||
    !isNonEmptyString(obj.explanation) ||
    !isOptionalNullableString(obj.technicalDetail) ||
    !isOptionalNullableString(obj.officialSourceUrl) ||
    !isOptionalNullableString(obj.officialSourceLabel)
  ) {
    return null;
  }
  if (obj.officialSourceUrl !== null) {
    try {
      const url = new URL(obj.officialSourceUrl);
      if (url.protocol !== 'https:') {
        return null;
      }
    } catch {
      return null;
    }
  }
  return {
    id: obj.id as PrerequisiteComponentId,
    componentName: obj.componentName,
    detectedVersion: obj.detectedVersion,
    requiredVersion: obj.requiredVersion,
    status: obj.status as PrerequisiteStatus,
    guidanceAvailable: obj.guidanceAvailable,
    requiresUserConsent: obj.requiresUserConsent,
    explanation: obj.explanation,
    technicalDetail: obj.technicalDetail,
    officialSourceUrl: obj.officialSourceUrl,
    officialSourceLabel: obj.officialSourceLabel,
  };
}

export function validatePrerequisitesReport(
  raw: unknown,
): PrerequisitesReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isNonNegativeInt(obj.checkedAtEpochMs) ||
    !isNonEmptyString(obj.hostOs) ||
    !isNonEmptyString(obj.hostArch) ||
    !isOptionalNullableString(obj.selectedPaperVersion) ||
    (obj.recommendedJavaMajor !== null &&
      !isNonNegativeInt(obj.recommendedJavaMajor)) ||
    typeof obj.guidedJavaInstallSupported !== 'boolean' ||
    !Array.isArray(obj.items)
  ) {
    return null;
  }
  const items: PrerequisiteItem[] = [];
  for (const rawItem of obj.items) {
    const validated = validatePrerequisiteItem(rawItem);
    if (!validated) {
      return null;
    }
    items.push(validated);
  }
  return {
    checkedAtEpochMs: obj.checkedAtEpochMs,
    hostOs: obj.hostOs,
    hostArch: obj.hostArch,
    selectedPaperVersion: obj.selectedPaperVersion,
    recommendedJavaMajor: obj.recommendedJavaMajor as number | null,
    guidedJavaInstallSupported: obj.guidedJavaInstallSupported,
    items,
  };
}

export function validateJavaInstallPlan(raw: unknown): JavaInstallPlan | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(obj.planId) ||
    !APPROVED_JAVA_MAJORS.includes(obj.majorVersion as ApprovedJavaMajor) ||
    !isNonEmptyString(obj.releaseName) ||
    !isNonEmptyString(obj.semver) ||
    !isNonEmptyString(obj.publisher) ||
    !isNonEmptyString(obj.imageType) ||
    !isNonEmptyString(obj.architecture) ||
    !isNonEmptyString(obj.officialSourceName) ||
    !isApprovedDownloadUrl(obj.apiEndpoint) ||
    !isApprovedDownloadUrl(obj.downloadUrl) ||
    !isNonEmptyString(obj.packageFileName) ||
    obj.packageFileName.includes('..') ||
    obj.packageFileName.includes('/') ||
    obj.packageFileName.includes('\\') ||
    !obj.packageFileName.toLowerCase().endsWith('.zip') ||
    !isNonNegativeInt(obj.downloadSizeBytes) ||
    obj.downloadSizeBytes <= 0 ||
    obj.downloadSizeBytes > MAX_JAVA_DOWNLOAD_BYTES ||
    !isValidSha256Hex(obj.sha256) ||
    !isSafeManagedDestinationPath(obj.destinationDirectory) ||
    obj.installScope !== 'application_managed' ||
    obj.requiresAdmin !== false ||
    obj.existingInstallPreserved !== true ||
    !Array.isArray(obj.changesSummary) ||
    obj.changesSummary.some((entry) => !isNonEmptyString(entry)) ||
    !isNonEmptyString(obj.manualFallbackUrl)
  ) {
    return null;
  }

  return {
    planId: obj.planId.trim(),
    majorVersion: obj.majorVersion as number,
    releaseName: obj.releaseName,
    semver: obj.semver,
    publisher: obj.publisher,
    imageType: obj.imageType,
    architecture: obj.architecture,
    officialSourceName: obj.officialSourceName,
    apiEndpoint: obj.apiEndpoint,
    downloadUrl: obj.downloadUrl,
    packageFileName: obj.packageFileName.trim(),
    downloadSizeBytes: obj.downloadSizeBytes,
    sha256: obj.sha256.trim().toLowerCase(),
    destinationDirectory: obj.destinationDirectory,
    installScope: 'application_managed',
    requiresAdmin: false,
    existingInstallPreserved: true,
    changesSummary: obj.changesSummary as string[],
    manualFallbackUrl: obj.manualFallbackUrl,
  };
}

export function validateJavaInstallOptionsReport(
  raw: unknown,
): JavaInstallOptionsReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isNonNegativeInt(obj.checkedAtEpochMs) ||
    !isNonEmptyString(obj.hostOs) ||
    !isNonEmptyString(obj.hostArch) ||
    !APPROVED_JAVA_MAJORS.includes(obj.targetMajorVersion as ApprovedJavaMajor) ||
    typeof obj.guidedSupported !== 'boolean' ||
    !isOptionalNullableString(obj.unavailableReason) ||
    !isNonEmptyString(obj.manualInstructionsUrl)
  ) {
    return null;
  }

  let plan: JavaInstallPlan | null = null;
  if (obj.plan !== null) {
    plan = validateJavaInstallPlan(obj.plan);
    if (!plan) {
      return null;
    }
  }

  return {
    checkedAtEpochMs: obj.checkedAtEpochMs,
    hostOs: obj.hostOs,
    hostArch: obj.hostArch,
    targetMajorVersion: obj.targetMajorVersion as number,
    guidedSupported: obj.guidedSupported,
    plan,
    unavailableReason: obj.unavailableReason,
    manualInstructionsUrl: obj.manualInstructionsUrl,
  };
}

export function validateJavaInstallJobStatus(
  raw: unknown,
): JavaInstallJobStatus | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(obj.operationId) ||
    !isNonEmptyString(obj.planId) ||
    !APPROVED_JAVA_MAJORS.includes(obj.majorVersion as ApprovedJavaMajor) ||
    !INSTALL_PHASES.includes(obj.phase as JavaInstallPhase) ||
    !isNonNegativeInt(obj.bytesDownloaded) ||
    (obj.totalBytes !== null && !isNonNegativeInt(obj.totalBytes)) ||
    !isNonEmptyString(obj.message) ||
    !isNonEmptyString(obj.destinationDirectory) ||
    !isOptionalNullableString(obj.errorDetail) ||
    !isNonNegativeInt(obj.updatedAtEpochMs)
  ) {
    return null;
  }

  let verifiedInstallation: JavaInstallation | null = null;
  if (obj.verifiedInstallation !== null) {
    verifiedInstallation = validateJavaInstallation(obj.verifiedInstallation);
    if (!verifiedInstallation) {
      return null;
    }
  }

  let updatedScanReport: JavaScanReport | null = null;
  if (obj.updatedScanReport !== null) {
    updatedScanReport = validateJavaScanReport(obj.updatedScanReport);
    if (!updatedScanReport) {
      return null;
    }
  }

  return {
    operationId: obj.operationId,
    planId: obj.planId,
    majorVersion: obj.majorVersion as number,
    phase: obj.phase as JavaInstallPhase,
    bytesDownloaded: obj.bytesDownloaded,
    totalBytes: obj.totalBytes as number | null,
    message: obj.message,
    destinationDirectory: obj.destinationDirectory,
    verifiedInstallation,
    updatedScanReport,
    errorDetail:
      obj.errorDetail === null
        ? null
        : sanitizeDiagnosticText(obj.errorDetail),
    updatedAtEpochMs: obj.updatedAtEpochMs,
  };
}

export function formatPrerequisiteStatusLabel(
  status: PrerequisiteStatus,
): string {
  switch (status) {
    case 'ready':
      return 'Ready';
    case 'missing':
      return 'Missing';
    case 'needs_attention':
      return 'Needs Attention';
    case 'installation_available':
      return 'Installation Available';
    case 'installing':
      return 'Installing';
    case 'verifying':
      return 'Verifying';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Cancelled';
    case 'unknown':
      return 'Unknown';
    case 'not_applicable':
      return 'Not Applicable';
  }
}

export function formatJavaInstallPhaseLabel(phase: JavaInstallPhase): string {
  switch (phase) {
    case 'idle':
      return 'Idle';
    case 'downloading':
      return 'Downloading';
    case 'verifying_archive':
      return 'Verifying SHA-256 Checksum';
    case 'installing':
      return 'Installing to App-Managed Folder';
    case 'verifying_runtime':
      return 'Validating java.exe -version';
    case 'completed_verified':
      return 'Verified & Ready';
    case 'failed':
      return 'Installation Failed';
    case 'cancelled':
      return 'Cancelled';
  }
}

export function isActiveJavaInstallPhase(phase: JavaInstallPhase): boolean {
  return (
    phase === 'downloading' ||
    phase === 'verifying_archive' ||
    phase === 'installing' ||
    phase === 'verifying_runtime'
  );
}

export function formatBytesToMiB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0.0 MiB';
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export interface JavaInstallTargetChoice {
  major: ApprovedJavaMajor;
  label: string;
  guidance: string;
}

export function getRecommendedJavaOptions(
  recommendedMajor: number | null,
): JavaInstallTargetChoice[] {
  const choices: JavaInstallTargetChoice[] = [
    {
      major: 21,
      label: 'Java 21 LTS (Temurin JRE)',
      guidance: 'Recommended for PaperMC 1.20.5 through 1.21.x',
    },
    {
      major: 25,
      label: 'Java 25 (Temurin JRE)',
      guidance: 'Required for PaperMC 26.x releases',
    },
    {
      major: 17,
      label: 'Java 17 LTS (Temurin JRE)',
      guidance: 'For PaperMC 1.18 through 1.20.4 servers',
    },
    {
      major: 11,
      label: 'Java 11 LTS (Temurin JRE)',
      guidance: 'Legacy PaperMC 1.16.5 support',
    },
    {
      major: 8,
      label: 'Java 8 LTS (Temurin JRE)',
      guidance: 'Legacy PaperMC 1.8.8–1.16.4 support',
    },
  ];

  if (recommendedMajor && APPROVED_JAVA_MAJORS.includes(recommendedMajor as ApprovedJavaMajor)) {
    choices.sort((a, b) =>
      a.major === recommendedMajor ? -1 : b.major === recommendedMajor ? 1 : 0,
    );
  }

  return choices;
}

export function buildPreviewPrerequisitesReport(params: {
  profileStatus: StartupProfileStatus;
  selectedPaperVersion: string | null;
  recommendedJavaMajor: number | null;
  snapshot: SystemReadinessSnapshot | null;
  hasScannedJava: boolean;
  networkChecked: boolean;
  networkReachable: boolean | null;
}): PrerequisitesReport {
  return {
    checkedAtEpochMs: Date.now(),
    hostOs: params.snapshot?.hostOs ?? 'browser-preview',
    hostArch: params.snapshot?.hostArch ?? 'unavailable',
    selectedPaperVersion: params.selectedPaperVersion,
    recommendedJavaMajor: params.recommendedJavaMajor,
    guidedJavaInstallSupported: false,
    items: [
      {
        id: 'local_profile',
        componentName: 'Application Profile',
        detectedVersion:
          params.profileStatus === 'returning_user'
            ? 'Session Preview'
            : params.profileStatus === 'interrupted_onboarding'
              ? 'Session Draft'
              : null,
        requiredVersion: 'Local disk profile (Windows AppData)',
        status:
          params.profileStatus === 'returning_user'
            ? 'ready'
            : params.profileStatus === 'corrupted' ||
                params.profileStatus === 'interrupted_onboarding'
              ? 'needs_attention'
              : 'missing',
        guidanceAvailable: true,
        requiresUserConsent: false,
        explanation:
          'Running in browser preview mode. Real local profile files are stored in Windows AppData inside the Tauri desktop app.',
        technicalDetail: null,
        officialSourceUrl: null,
        officialSourceLabel: null,
      },
      {
        id: 'app_storage',
        componentName: 'Application Storage',
        detectedVersion: null,
        requiredVersion: 'Writable AppData folder',
        status: 'unknown',
        guidanceAvailable: false,
        requiresUserConsent: false,
        explanation:
          'Windows AppData writeability cannot be verified in browser preview mode.',
        technicalDetail: null,
        officialSourceUrl: null,
        officialSourceLabel: null,
      },
      {
        id: 'desktop_runtime',
        componentName: 'Microsoft Edge WebView2 Runtime',
        detectedVersion: null,
        requiredVersion: 'Windows Evergreen Runtime',
        status: 'unknown',
        guidanceAvailable: true,
        requiresUserConsent: false,
        explanation:
          'WebView2 installation is not detected in browser preview mode. Pre-launch WebView2 setup belongs to the packaged Windows installer.',
        technicalDetail: null,
        officialSourceUrl: OFFICIAL_WEBVIEW2_URL,
        officialSourceLabel: 'Microsoft WebView2 Runtime Guidance',
      },
      {
        id: 'java_runtime',
        componentName: 'Java Runtime (Temurin)',
        detectedVersion: null,
        requiredVersion: params.recommendedJavaMajor
          ? `Java ${params.recommendedJavaMajor}`
          : 'Depends on PaperMC version',
        status: 'unknown',
        guidanceAvailable: true,
        requiresUserConsent: true,
        explanation:
          'Java scanning and guided Adoptium installation execute inside the Windows Tauri backend. Preview mode never claims Java is installed.',
        technicalDetail: null,
        officialSourceUrl: OFFICIAL_ADOPTIUM_URL,
        officialSourceLabel: 'Eclipse Adoptium Official Releases',
      },
      {
        id: 'java_compatibility',
        componentName: 'PaperMC Java Compatibility',
        detectedVersion: null,
        requiredVersion: params.recommendedJavaMajor
          ? `Java ${params.recommendedJavaMajor}`
          : 'Depends on PaperMC version',
        status: 'unknown',
        guidanceAvailable: true,
        requiresUserConsent: false,
        explanation:
          'The required Java version depends on the selected PaperMC version (for example, PaperMC 1.21.x uses Java 21; PaperMC 26.x uses Java 25).',
        technicalDetail: null,
        officialSourceUrl: OFFICIAL_ADOPTIUM_URL,
        officialSourceLabel: 'Eclipse Adoptium Temurin',
      },
      {
        id: 'papermc_network',
        componentName: 'Download & API Network Access',
        detectedVersion: null,
        requiredVersion: 'HTTPS access (when downloading)',
        status: params.networkChecked
          ? params.networkReachable
            ? 'ready'
            : 'needs_attention'
          : 'unknown',
        guidanceAvailable: false,
        requiresUserConsent: false,
        explanation:
          'Network probes to PaperMC and Eclipse Adoptium run from the Rust desktop backend when requested.',
        technicalDetail: null,
        officialSourceUrl: null,
        officialSourceLabel: null,
      },
    ],
  };
}
