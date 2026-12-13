import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterJavaInstallations,
  formatCompatibilityLabel,
  formatValidationLabel,
  summarizeJavaScan,
  validateJavaInstallation,
  validateJavaScanReport,
} from './javaRuntime';

const SAMPLE_VALID_INSTALL = {
  id: 'c:\\program files\\eclipse adoptium\\jdk-21\\bin\\java.exe',
  executablePath: 'C:\\Program Files\\Eclipse Adoptium\\jdk-21\\bin\\java.exe',
  discoverySources: ['PATH', 'C:\\Program Files\\Eclipse Adoptium'],
  validationStatus: 'detected_valid',
  rawVersion: '21.0.5',
  majorVersion: 21,
  vendor: 'Eclipse Adoptium',
  runtimeName: 'OpenJDK Runtime Environment Temurin-21.0.5+11',
  architecture: '64-bit',
  compatibilityStatus: 'pending_target_version',
  compatibilityNote:
    'Java 21 (version 21.0.5) detected. PaperMC compatibility will be evaluated once a target Minecraft version is selected in a future stage.',
  diagnosticMessage: null,
};

const SAMPLE_INVALID_INSTALL = {
  id: 'c:\\missing\\java.exe',
  executablePath: 'C:\\missing\\java.exe',
  discoverySources: ['JAVA_HOME'],
  validationStatus: 'invalid',
  rawVersion: null,
  majorVersion: null,
  vendor: null,
  runtimeName: null,
  architecture: null,
  compatibilityStatus: 'not_applicable',
  compatibilityNote:
    'This executable could not be validated and cannot be used for PaperMC servers.',
  diagnosticMessage: 'Java executable path does not exist on disk.',
};

test('validateJavaInstallation accepts valid and invalid structures and rejects malformed data', () => {
  assert.ok(validateJavaInstallation(SAMPLE_VALID_INSTALL));
  assert.ok(validateJavaInstallation(SAMPLE_INVALID_INSTALL));
  assert.equal(validateJavaInstallation(null), null);
  assert.equal(
    validateJavaInstallation({
      ...SAMPLE_VALID_INSTALL,
      validationStatus: 'unknown_status',
    }),
    null,
  );
  assert.equal(
    validateJavaInstallation({
      ...SAMPLE_VALID_INSTALL,
      majorVersion: 0,
    }),
    null,
  );
  assert.equal(
    validateJavaInstallation({
      ...SAMPLE_VALID_INSTALL,
      majorVersion: 21.5,
    }),
    null,
  );
});

test('validateJavaScanReport validates full report, paths with spaces, and empty installation arrays', () => {
  const emptyReport = validateJavaScanReport({
    scannedAtEpochMs: 1734000000000,
    hostOs: 'windows',
    checkedLocations: ['System PATH', 'JAVA_HOME (not set)'],
    installations: [],
  });
  assert.ok(emptyReport);
  assert.equal(emptyReport.installations.length, 0);

  const customSpaceInstall = {
    ...SAMPLE_VALID_INSTALL,
    id: 'c:\\custom java dir\\jdk 17\\bin\\java.exe',
    executablePath: 'C:\\Custom Java Dir\\JDK 17\\bin\\java.exe',
    rawVersion: '17.0.12',
    majorVersion: 17,
    vendor: 'Amazon Corretto',
  };

  const populated = validateJavaScanReport({
    scannedAtEpochMs: 1734000000000,
    hostOs: 'windows',
    checkedLocations: ['System PATH', 'C:\\Custom Java Dir'],
    installations: [SAMPLE_VALID_INSTALL, customSpaceInstall, SAMPLE_INVALID_INSTALL],
  });
  assert.ok(populated);
  assert.equal(populated.installations.length, 3);
  assert.equal(
    populated.installations[1].executablePath,
    'C:\\Custom Java Dir\\JDK 17\\bin\\java.exe',
  );

  assert.equal(
    validateJavaScanReport({
      scannedAtEpochMs: -1,
      hostOs: 'windows',
      checkedLocations: [],
      installations: [],
    }),
    null,
  );
});

test('summarizeJavaScan and filterJavaInstallations compute accurate counts and subsets', () => {
  const report = validateJavaScanReport({
    scannedAtEpochMs: 1734000000000,
    hostOs: 'windows',
    checkedLocations: ['System PATH'],
    installations: [
      SAMPLE_VALID_INSTALL,
      {
        ...SAMPLE_INVALID_INSTALL,
        id: 'unverified-1',
        validationStatus: 'unverified',
        diagnosticMessage: 'Version format unrecognized.',
      },
      SAMPLE_INVALID_INSTALL,
    ],
  });

  const summary = summarizeJavaScan(report);
  assert.deepEqual(summary, {
    total: 3,
    verified: 1,
    unverified: 1,
    invalid: 1,
  });

  assert.equal(
    filterJavaInstallations(report!.installations, 'verified').length,
    1,
  );
  assert.equal(
    filterJavaInstallations(report!.installations, 'attention').length,
    2,
  );
  assert.equal(filterJavaInstallations(report!.installations, 'all').length, 3);
  assert.deepEqual(summarizeJavaScan(null), {
    total: 0,
    verified: 0,
    unverified: 0,
    invalid: 0,
  });
});

test('status formatters return clear plain-English labels', () => {
  assert.equal(formatValidationLabel('detected_valid'), 'Version Verified');
  assert.equal(formatValidationLabel('unverified'), 'Unverified Version');
  assert.equal(formatValidationLabel('invalid'), 'Invalid / Inaccessible');
  assert.equal(
    formatCompatibilityLabel('pending_target_version'),
    'Awaiting PaperMC Target',
  );
  assert.equal(formatCompatibilityLabel('not_applicable'), 'Cannot Evaluate');
});
