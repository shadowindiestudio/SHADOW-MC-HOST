import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterPaperVersions,
  formatBuildChannelLabel,
  formatFileSizeMb,
  formatOverallCompatibilityLabel,
  formatSupportStatusLabel,
  validatePaperCompatibilityReport,
  validatePaperVersionBuildsReport,
  validatePaperVersionsCatalog,
} from './papermc';

test('validatePaperVersionsCatalog accepts valid and empty catalogs and rejects malformed payloads', () => {
  const valid = validatePaperVersionsCatalog({
    projectId: 'paper',
    projectName: 'Paper',
    fetchedAtEpochMs: 1734000000000,
    fromCache: false,
    latestVersion: '26.3',
    groups: [{ group: '26.3', versions: ['26.3', '26.3-rc-3'] }],
    versions: ['26.3', '26.3-rc-3'],
  });
  assert.ok(valid);
  assert.equal(valid.latestVersion, '26.3');

  const empty = validatePaperVersionsCatalog({
    projectId: 'paper',
    projectName: 'Paper',
    fetchedAtEpochMs: 1734000000000,
    fromCache: false,
    latestVersion: null,
    groups: [],
    versions: [],
  });
  assert.ok(empty);
  assert.equal(empty.versions.length, 0);

  assert.equal(validatePaperVersionsCatalog(null), null);
  assert.equal(
    validatePaperVersionsCatalog({
      projectId: '',
      projectName: 'Paper',
      fetchedAtEpochMs: 10,
      fromCache: false,
      latestVersion: null,
      groups: [],
      versions: [],
    }),
    null,
  );
});

test('validatePaperVersionBuildsReport validates builds and rejects invalid build IDs or statuses', () => {
  const valid = validatePaperVersionBuildsReport({
    versionId: '1.21.11',
    supportStatus: 'unsupported',
    supportStatusRaw: 'UNSUPPORTED',
    supportEnd: '2026-06-15',
    minimumJavaVersion: 21,
    recommendedFlagsCount: 18,
    fetchedAtEpochMs: 1734000000000,
    fromCache: true,
    latestStableBuildId: 133,
    latestBuildId: 133,
    builds: [
      {
        id: 133,
        time: '2026-06-02T12:00:00Z',
        channel: 'stable',
        channelRaw: 'STABLE',
        fileName: 'paper-1.21.11-133.jar',
        fileSizeBytes: 52000000,
        sha256: 'abc123',
        downloadUrl: 'https://fill-data.papermc.io/v1/objects/abc123/paper-1.21.11-133.jar',
        commitCount: 2,
        latestCommitSummary: 'Fix chunk loading bug',
      },
    ],
  });
  assert.ok(valid);
  assert.equal(valid.builds.length, 1);
  assert.match(valid.builds[0].downloadUrl ?? '', /^https:\/\/fill-data\.papermc\.io\//);

  assert.equal(
    validatePaperVersionBuildsReport({
      versionId: '1.21.11',
      supportStatus: 'bogus',
      supportStatusRaw: null,
      supportEnd: null,
      minimumJavaVersion: 21,
      recommendedFlagsCount: 0,
      fetchedAtEpochMs: 10,
      fromCache: false,
      latestStableBuildId: null,
      latestBuildId: null,
      builds: [],
    }),
    null,
  );

  assert.equal(
    validatePaperVersionBuildsReport({
      versionId: '1.21.11',
      supportStatus: 'supported',
      supportStatusRaw: 'SUPPORTED',
      supportEnd: null,
      minimumJavaVersion: 21,
      recommendedFlagsCount: 0,
      fetchedAtEpochMs: 10,
      fromCache: false,
      latestStableBuildId: 0,
      latestBuildId: 0,
      builds: [],
    }),
    null,
  );
});

test('validatePaperCompatibilityReport validates compatibility results and rejects unknown enums', () => {
  const valid = validatePaperCompatibilityReport({
    versionId: '1.21.11',
    minimumJavaVersion: 21,
    documentedRecommendedJava: 21,
    documentedRangeLabel: 'PaperMC 1.20–1.21 (Documented: Java 21)',
    requirementSourceNote: 'PaperMC API reports minimum Java 21.',
    overallStatus: 'ready',
    recommendedInstallationId: 'j21',
    compatibleCount: 1,
    incompatibleCount: 1,
    unknownCount: 0,
    invalidExecutableCount: 0,
    assessments: [
      {
        installationId: 'j21',
        executablePath: 'C:\\Program Files\\Eclipse Adoptium\\jdk-21\\bin\\java.exe',
        majorVersion: 21,
        rawVersion: '21.0.5',
        vendor: 'Eclipse Adoptium',
        executableValidity: 'detected_valid',
        minimumRequirementMet: true,
        matchesRecommended: true,
        compatibilityConfidence: 'confirmed',
        status: 'compatible',
        summaryLabel: 'Compatible (Recommended)',
        explanation: 'Java 21 matches PaperMC recommendation.',
      },
    ],
  });
  assert.ok(valid);
  assert.equal(valid.assessments[0].matchesRecommended, true);
  assert.equal(valid.assessments[0].executableValidity, 'detected_valid');
  assert.equal(valid.assessments[0].minimumRequirementMet, true);
  assert.equal(valid.assessments[0].compatibilityConfidence, 'confirmed');

  assert.equal(
    validatePaperCompatibilityReport({
      versionId: '1.21.11',
      minimumJavaVersion: 21,
      documentedRecommendedJava: 21,
      documentedRangeLabel: null,
      requirementSourceNote: 'note',
      overallStatus: 'invented_status',
      recommendedInstallationId: null,
      compatibleCount: 0,
      incompatibleCount: 0,
      unknownCount: 0,
      invalidExecutableCount: 0,
      assessments: [],
    }),
    null,
  );

  assert.equal(
    validatePaperCompatibilityReport({
      versionId: '1.21.11',
      minimumJavaVersion: 21,
      documentedRecommendedJava: 21,
      documentedRangeLabel: null,
      requirementSourceNote: 'note',
      overallStatus: 'ready',
      recommendedInstallationId: null,
      compatibleCount: 1,
      incompatibleCount: 0,
      unknownCount: 0,
      invalidExecutableCount: 0,
      assessments: [
        {
          installationId: 'j21',
          executablePath: 'C:\\Java\\java.exe',
          majorVersion: 21,
          rawVersion: '21.0.5',
          vendor: null,
          executableValidity: 'bogus_validity',
          minimumRequirementMet: true,
          matchesRecommended: true,
          compatibilityConfidence: 'confirmed',
          status: 'compatible',
          summaryLabel: 'Compatible',
          explanation: 'Test',
        },
      ],
    }),
    null,
  );
});

test('filterPaperVersions and formatters behave consistently', () => {
  const versions = ['26.4', '26.4-rc-1', '26.3', '1.21.11', '1.21.11-pre5', '1.20.4'];
  assert.deepEqual(filterPaperVersions(versions, '', false), [
    '26.4',
    '26.3',
    '1.21.11',
    '1.20.4',
  ]);
  assert.deepEqual(filterPaperVersions(versions, '26.4', true), [
    '26.4',
    '26.4-rc-1',
  ]);
  assert.equal(formatSupportStatusLabel('supported'), 'Supported by PaperMC');
  assert.equal(formatBuildChannelLabel('stable'), 'Stable');
  assert.equal(formatFileSizeMb(52428800), '50.0 MB');
  assert.equal(formatFileSizeMb(null), 'Size unavailable');
  assert.equal(
    formatOverallCompatibilityLabel('action_required'),
    'Incompatible Java Runtimes',
  );
});
