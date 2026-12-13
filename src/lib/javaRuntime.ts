export type JavaValidationStatus = 'detected_valid' | 'unverified' | 'invalid';

export type PaperCompatibilityStatus =
  | 'pending_target_version'
  | 'not_applicable';

export interface JavaInstallation {
  id: string;
  executablePath: string;
  discoverySources: string[];
  validationStatus: JavaValidationStatus;
  rawVersion: string | null;
  majorVersion: number | null;
  vendor: string | null;
  runtimeName: string | null;
  architecture: string | null;
  compatibilityStatus: PaperCompatibilityStatus;
  compatibilityNote: string;
  diagnosticMessage: string | null;
}

export interface JavaScanReport {
  scannedAtEpochMs: number;
  hostOs: string;
  checkedLocations: string[];
  installations: JavaInstallation[];
}

export type JavaFilterOption = 'all' | 'verified' | 'attention';

export interface JavaScanSummary {
  total: number;
  verified: number;
  unverified: number;
  invalid: number;
}

const VALIDATION_STATUSES: readonly JavaValidationStatus[] = [
  'detected_valid',
  'unverified',
  'invalid',
];

const COMPATIBILITY_STATUSES: readonly PaperCompatibilityStatus[] = [
  'pending_target_version',
  'not_applicable',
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

export function validateJavaInstallation(raw: unknown): JavaInstallation | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }

  const obj = raw as Record<string, unknown>;

  if (
    !isNonEmptyString(obj.id) ||
    !isNonEmptyString(obj.executablePath) ||
    !isStringArray(obj.discoverySources) ||
    !VALIDATION_STATUSES.includes(obj.validationStatus as JavaValidationStatus) ||
    !isOptionalString(obj.rawVersion) ||
    (obj.majorVersion !== null &&
      (typeof obj.majorVersion !== 'number' ||
        !Number.isInteger(obj.majorVersion) ||
        obj.majorVersion < 1)) ||
    !isOptionalString(obj.vendor) ||
    !isOptionalString(obj.runtimeName) ||
    !isOptionalString(obj.architecture) ||
    !COMPATIBILITY_STATUSES.includes(
      obj.compatibilityStatus as PaperCompatibilityStatus,
    ) ||
    !isNonEmptyString(obj.compatibilityNote) ||
    !isOptionalString(obj.diagnosticMessage)
  ) {
    return null;
  }

  return {
    id: obj.id,
    executablePath: obj.executablePath,
    discoverySources: obj.discoverySources,
    validationStatus: obj.validationStatus as JavaValidationStatus,
    rawVersion: obj.rawVersion,
    majorVersion: obj.majorVersion,
    vendor: obj.vendor,
    runtimeName: obj.runtimeName,
    architecture: obj.architecture,
    compatibilityStatus: obj.compatibilityStatus as PaperCompatibilityStatus,
    compatibilityNote: obj.compatibilityNote,
    diagnosticMessage: obj.diagnosticMessage,
  };
}

export function validateJavaScanReport(raw: unknown): JavaScanReport | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }

  const obj = raw as Record<string, unknown>;

  if (
    typeof obj.scannedAtEpochMs !== 'number' ||
    !Number.isFinite(obj.scannedAtEpochMs) ||
    obj.scannedAtEpochMs < 0 ||
    !isNonEmptyString(obj.hostOs) ||
    !isStringArray(obj.checkedLocations) ||
    !Array.isArray(obj.installations)
  ) {
    return null;
  }

  const installations: JavaInstallation[] = [];
  for (const item of obj.installations) {
    const validated = validateJavaInstallation(item);
    if (!validated) {
      return null;
    }
    installations.push(validated);
  }

  return {
    scannedAtEpochMs: obj.scannedAtEpochMs,
    hostOs: obj.hostOs,
    checkedLocations: obj.checkedLocations,
    installations,
  };
}

export function summarizeJavaScan(report: JavaScanReport | null): JavaScanSummary {
  if (!report) {
    return { total: 0, verified: 0, unverified: 0, invalid: 0 };
  }

  let verified = 0;
  let unverified = 0;
  let invalid = 0;

  for (const item of report.installations) {
    if (item.validationStatus === 'detected_valid') {
      verified += 1;
    } else if (item.validationStatus === 'unverified') {
      unverified += 1;
    } else {
      invalid += 1;
    }
  }

  return {
    total: report.installations.length,
    verified,
    unverified,
    invalid,
  };
}

export function filterJavaInstallations(
  installations: readonly JavaInstallation[],
  filter: JavaFilterOption,
): JavaInstallation[] {
  if (filter === 'verified') {
    return installations.filter(
      (item) => item.validationStatus === 'detected_valid',
    );
  }
  if (filter === 'attention') {
    return installations.filter(
      (item) => item.validationStatus !== 'detected_valid',
    );
  }
  return [...installations];
}

export function formatValidationLabel(status: JavaValidationStatus): string {
  switch (status) {
    case 'detected_valid':
      return 'Version Verified';
    case 'unverified':
      return 'Unverified Version';
    case 'invalid':
      return 'Invalid / Inaccessible';
  }
}

export function formatCompatibilityLabel(
  status: PaperCompatibilityStatus,
): string {
  switch (status) {
    case 'pending_target_version':
      return 'Awaiting PaperMC Target';
    case 'not_applicable':
      return 'Cannot Evaluate';
  }
}
