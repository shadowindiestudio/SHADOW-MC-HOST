export type PaperSupportStatus = 'supported' | 'unsupported' | 'unknown';

export type PaperBuildChannel =
  | 'alpha'
  | 'beta'
  | 'stable'
  | 'recommended'
  | 'unknown';

export interface PaperVersionGroup {
  group: string;
  versions: string[];
}

export interface PaperVersionsCatalog {
  projectId: string;
  projectName: string;
  fetchedAtEpochMs: number;
  fromCache: boolean;
  latestVersion: string | null;
  groups: PaperVersionGroup[];
  versions: string[];
}

export interface PaperBuildSummary {
  id: number;
  time: string;
  channel: PaperBuildChannel;
  channelRaw: string;
  fileName: string | null;
  fileSizeBytes: number | null;
  sha256: string | null;
  downloadUrl?: string | null;
  commitCount: number;
  latestCommitSummary: string | null;
}

export interface PaperVersionBuildsReport {
  versionId: string;
  supportStatus: PaperSupportStatus;
  supportStatusRaw: string | null;
  supportEnd: string | null;
  minimumJavaVersion: number | null;
  recommendedFlagsCount: number;
  fetchedAtEpochMs: number;
  fromCache: boolean;
  latestStableBuildId: number | null;
  latestBuildId: number | null;
  builds: PaperBuildSummary[];
}

export type CompatibilityAssessmentStatus =
  | 'compatible'
  | 'incompatible'
  | 'unknown'
  | 'executable_invalid';

export type CompatibilityConfidence = 'confirmed' | 'incompatible' | 'unknown';

export type JavaExecutableValidity = 'detected_valid' | 'unverified' | 'invalid';

export type OverallJavaCompatibility =
  | 'not_scanned'
  | 'ready'
  | 'needs_verification'
  | 'action_required';

export interface JavaVersionCompatibilityAssessment {
  installationId: string;
  executablePath: string;
  majorVersion: number | null;
  rawVersion: string | null;
  vendor: string | null;
  executableValidity: JavaExecutableValidity;
  minimumRequirementMet: boolean | null;
  matchesRecommended: boolean;
  compatibilityConfidence: CompatibilityConfidence;
  status: CompatibilityAssessmentStatus;
  summaryLabel: string;
  explanation: string;
}

export interface PaperJavaCompatibilityReport {
  versionId: string;
  minimumJavaVersion: number | null;
  documentedRecommendedJava: number | null;
  documentedRangeLabel: string | null;
  requirementSourceNote: string;
  overallStatus: OverallJavaCompatibility;
  recommendedInstallationId: string | null;
  compatibleCount: number;
  incompatibleCount: number;
  unknownCount: number;
  invalidExecutableCount: number;
  assessments: JavaVersionCompatibilityAssessment[];
}

const SUPPORT_STATUSES: readonly PaperSupportStatus[] = [
  'supported',
  'unsupported',
  'unknown',
];

const BUILD_CHANNELS: readonly PaperBuildChannel[] = [
  'alpha',
  'beta',
  'stable',
  'recommended',
  'unknown',
];

const COMPATIBILITY_STATUSES: readonly CompatibilityAssessmentStatus[] = [
  'compatible',
  'incompatible',
  'unknown',
  'executable_invalid',
];

const COMPATIBILITY_CONFIDENCES: readonly CompatibilityConfidence[] = [
  'confirmed',
  'incompatible',
  'unknown',
];

const EXECUTABLE_VALIDITIES: readonly JavaExecutableValidity[] = [
  'detected_valid',
  'unverified',
  'invalid',
];

const OVERALL_STATUSES: readonly OverallJavaCompatibility[] = [
  'not_scanned',
  'ready',
  'needs_verification',
  'action_required',
];

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isOptionalString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isPositiveIntOrNull(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === 'number' && Number.isInteger(value) && value >= 1)
  );
}

export function validatePaperVersionsCatalog(
  raw: unknown,
): PaperVersionsCatalog | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }

  const obj = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(obj.projectId) ||
    !isNonEmptyString(obj.projectName) ||
    typeof obj.fetchedAtEpochMs !== 'number' ||
    !Number.isFinite(obj.fetchedAtEpochMs) ||
    obj.fetchedAtEpochMs < 0 ||
    typeof obj.fromCache !== 'boolean' ||
    !isOptionalString(obj.latestVersion) ||
    !Array.isArray(obj.groups) ||
    !isStringArray(obj.versions)
  ) {
    return null;
  }

  const groups: PaperVersionGroup[] = [];
  for (const item of obj.groups) {
    if (typeof item !== 'object' || item === null) {
      return null;
    }
    const g = item as Record<string, unknown>;
    if (!isNonEmptyString(g.group) || !isStringArray(g.versions)) {
      return null;
    }
    groups.push({ group: g.group, versions: g.versions });
  }

  return {
    projectId: obj.projectId,
    projectName: obj.projectName,
    fetchedAtEpochMs: obj.fetchedAtEpochMs,
    fromCache: obj.fromCache,
    latestVersion: obj.latestVersion,
    groups,
    versions: obj.versions,
  };
}

export function validatePaperBuildSummary(
  raw: unknown,
): PaperBuildSummary | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }

  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== 'number' ||
    !Number.isInteger(obj.id) ||
    obj.id < 1 ||
    !isNonEmptyString(obj.time) ||
    !BUILD_CHANNELS.includes(obj.channel as PaperBuildChannel) ||
    !isNonEmptyString(obj.channelRaw) ||
    !isOptionalString(obj.fileName) ||
    (obj.fileSizeBytes !== null &&
      (typeof obj.fileSizeBytes !== 'number' ||
        !Number.isFinite(obj.fileSizeBytes) ||
        obj.fileSizeBytes < 0)) ||
    !isOptionalString(obj.sha256) ||
    (obj.downloadUrl !== undefined && !isOptionalString(obj.downloadUrl)) ||
    !isNonNegativeInt(obj.commitCount) ||
    !isOptionalString(obj.latestCommitSummary)
  ) {
    return null;
  }

  return {
    id: obj.id,
    time: obj.time,
    channel: obj.channel as PaperBuildChannel,
    channelRaw: obj.channelRaw,
    fileName: obj.fileName,
    fileSizeBytes: obj.fileSizeBytes,
    sha256: obj.sha256,
    downloadUrl: obj.downloadUrl ?? null,
    commitCount: obj.commitCount,
    latestCommitSummary: obj.latestCommitSummary,
  };
}

export function validatePaperVersionBuildsReport(
  raw: unknown,
): PaperVersionBuildsReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }

  const obj = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(obj.versionId) ||
    !SUPPORT_STATUSES.includes(obj.supportStatus as PaperSupportStatus) ||
    !isOptionalString(obj.supportStatusRaw) ||
    !isOptionalString(obj.supportEnd) ||
    !isPositiveIntOrNull(obj.minimumJavaVersion) ||
    !isNonNegativeInt(obj.recommendedFlagsCount) ||
    typeof obj.fetchedAtEpochMs !== 'number' ||
    !Number.isFinite(obj.fetchedAtEpochMs) ||
    obj.fetchedAtEpochMs < 0 ||
    typeof obj.fromCache !== 'boolean' ||
    !isPositiveIntOrNull(obj.latestStableBuildId) ||
    !isPositiveIntOrNull(obj.latestBuildId) ||
    !Array.isArray(obj.builds)
  ) {
    return null;
  }

  const builds: PaperBuildSummary[] = [];
  for (const item of obj.builds) {
    const validated = validatePaperBuildSummary(item);
    if (!validated) {
      return null;
    }
    builds.push(validated);
  }

  return {
    versionId: obj.versionId,
    supportStatus: obj.supportStatus as PaperSupportStatus,
    supportStatusRaw: obj.supportStatusRaw,
    supportEnd: obj.supportEnd,
    minimumJavaVersion: obj.minimumJavaVersion,
    recommendedFlagsCount: obj.recommendedFlagsCount,
    fetchedAtEpochMs: obj.fetchedAtEpochMs,
    fromCache: obj.fromCache,
    latestStableBuildId: obj.latestStableBuildId,
    latestBuildId: obj.latestBuildId,
    builds,
  };
}

export function validatePaperCompatibilityReport(
  raw: unknown,
): PaperJavaCompatibilityReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }

  const obj = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(obj.versionId) ||
    !isPositiveIntOrNull(obj.minimumJavaVersion) ||
    !isPositiveIntOrNull(obj.documentedRecommendedJava) ||
    !isOptionalString(obj.documentedRangeLabel) ||
    !isNonEmptyString(obj.requirementSourceNote) ||
    !OVERALL_STATUSES.includes(obj.overallStatus as OverallJavaCompatibility) ||
    !isOptionalString(obj.recommendedInstallationId) ||
    !isNonNegativeInt(obj.compatibleCount) ||
    !isNonNegativeInt(obj.incompatibleCount) ||
    !isNonNegativeInt(obj.unknownCount) ||
    !isNonNegativeInt(obj.invalidExecutableCount) ||
    !Array.isArray(obj.assessments)
  ) {
    return null;
  }

  const assessments: JavaVersionCompatibilityAssessment[] = [];
  for (const item of obj.assessments) {
    if (typeof item !== 'object' || item === null) {
      return null;
    }
    const a = item as Record<string, unknown>;
    if (
      !isNonEmptyString(a.installationId) ||
      !isNonEmptyString(a.executablePath) ||
      !isPositiveIntOrNull(a.majorVersion) ||
      !isOptionalString(a.rawVersion) ||
      !isOptionalString(a.vendor) ||
      !EXECUTABLE_VALIDITIES.includes(
        a.executableValidity as JavaExecutableValidity,
      ) ||
      (a.minimumRequirementMet !== null &&
        typeof a.minimumRequirementMet !== 'boolean') ||
      typeof a.matchesRecommended !== 'boolean' ||
      !COMPATIBILITY_CONFIDENCES.includes(
        a.compatibilityConfidence as CompatibilityConfidence,
      ) ||
      !COMPATIBILITY_STATUSES.includes(
        a.status as CompatibilityAssessmentStatus,
      ) ||
      !isNonEmptyString(a.summaryLabel) ||
      !isNonEmptyString(a.explanation)
    ) {
      return null;
    }
    assessments.push({
      installationId: a.installationId,
      executablePath: a.executablePath,
      majorVersion: a.majorVersion,
      rawVersion: a.rawVersion,
      vendor: a.vendor,
      executableValidity: a.executableValidity as JavaExecutableValidity,
      minimumRequirementMet: a.minimumRequirementMet,
      matchesRecommended: a.matchesRecommended,
      compatibilityConfidence:
        a.compatibilityConfidence as CompatibilityConfidence,
      status: a.status as CompatibilityAssessmentStatus,
      summaryLabel: a.summaryLabel,
      explanation: a.explanation,
    });
  }

  return {
    versionId: obj.versionId,
    minimumJavaVersion: obj.minimumJavaVersion,
    documentedRecommendedJava: obj.documentedRecommendedJava,
    documentedRangeLabel: obj.documentedRangeLabel,
    requirementSourceNote: obj.requirementSourceNote,
    overallStatus: obj.overallStatus as OverallJavaCompatibility,
    recommendedInstallationId: obj.recommendedInstallationId,
    compatibleCount: obj.compatibleCount,
    incompatibleCount: obj.incompatibleCount,
    unknownCount: obj.unknownCount,
    invalidExecutableCount: obj.invalidExecutableCount,
    assessments,
  };
}

export function isPrereleaseVersion(version: string): boolean {
  const lower = version.toLowerCase();
  return (
    lower.includes('-rc') ||
    lower.includes('-pre') ||
    lower.includes('-snapshot') ||
    lower.includes('-alpha') ||
    lower.includes('-beta')
  );
}

export function filterPaperVersions(
  versions: readonly string[],
  query: string,
  includePrereleases: boolean,
): string[] {
  const normalized = query.trim().toLowerCase();
  return versions.filter((version) => {
    if (!includePrereleases && isPrereleaseVersion(version)) {
      return false;
    }
    if (normalized.length > 0 && !version.toLowerCase().includes(normalized)) {
      return false;
    }
    return true;
  });
}

export function formatSupportStatusLabel(status: PaperSupportStatus): string {
  switch (status) {
    case 'supported':
      return 'Supported by PaperMC';
    case 'unsupported':
      return 'End of Life / Unsupported';
    case 'unknown':
      return 'Support Status Unknown';
  }
}

export function formatBuildChannelLabel(channel: PaperBuildChannel): string {
  switch (channel) {
    case 'recommended':
      return 'Recommended';
    case 'stable':
      return 'Stable';
    case 'beta':
      return 'Beta';
    case 'alpha':
      return 'Alpha';
    case 'unknown':
      return 'Unclassified';
  }
}

export function formatFileSizeMb(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) {
    return 'Size unavailable';
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function formatBuildTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) {
    return iso;
  }
  return new Date(parsed).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatOverallCompatibilityLabel(
  status: OverallJavaCompatibility,
): string {
  switch (status) {
    case 'ready':
      return 'Compatible Java Detected';
    case 'needs_verification':
      return 'Compatibility Needs Verification';
    case 'action_required':
      return 'Incompatible Java Runtimes';
    case 'not_scanned':
      return 'Java Not Yet Scanned';
  }
}

export function formatExecutableValidityLabel(
  validity: JavaExecutableValidity,
): string {
  switch (validity) {
    case 'detected_valid':
      return 'Valid Executable';
    case 'unverified':
      return 'Unverified Version';
    case 'invalid':
      return 'Invalid Executable';
  }
}

export function formatCompatibilityConfidenceLabel(
  confidence: CompatibilityConfidence,
): string {
  switch (confidence) {
    case 'confirmed':
      return 'Confirmed';
    case 'incompatible':
      return 'Incompatible';
    case 'unknown':
      return 'Unknown';
  }
}
