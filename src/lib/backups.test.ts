import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKUP_MANIFEST_SCHEMA_VERSION,
  BACKUP_PREFS_SCHEMA_VERSION,
  RESTORE_TX_SCHEMA_VERSION,
  formatBackupBytes,
  formatBackupKindLabel,
  formatEpochTimestamp,
  formatScheduleFrequencyLabel,
  formatVerificationStatusLabel,
  isValidBackupId,
  isValidRelativeBackupPathClient,
  validateBackupDetails,
  validateBackupOverviewSnapshot,
  validateBackupPreferences,
  validateBackupPreferencesInput,
  validateCreateBackupResult,
  validateDeleteBackupResult,
  validateRecoveryStatusReport,
  validateRestoreBackupResult,
  validateScheduledBackupOutcome,
} from './backups';
import {
  TauriBridgeAdapter,
  createInstanceBackup,
  deleteInstanceBackup,
  fetchBackupDetails,
  fetchBackupOverview,
  fetchBackupRecoveryStatus,
  restoreInstanceBackup,
  runScheduledBackup,
  updateBackupPreferences,
  verifyInstanceBackup,
} from './tauriBridge';

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

function makePreferences(instanceId = 'inst_bk_001') {
  return {
    schemaVersion: BACKUP_PREFS_SCHEMA_VERSION,
    instanceId,
    retentionKeepCount: 5,
    pruneUnverifiedBackups: false,
    scheduleEnabled: false,
    scheduleFrequency: 'daily' as const,
    schedulePreferredHour: 3,
    schedulePreferredMinute: 0,
    lastAttemptedEpochMs: null,
    lastSuccessfulEpochMs: null,
    nextScheduledEpochMs: null,
    lastFailureReason: null,
  };
}

function makeSummary(instanceId = 'inst_bk_001', backupId = 'bkp_20261227_001') {
  return {
    backupId,
    instanceId,
    instanceName: 'Survival World',
    label: 'Pre-update snapshot',
    backupType: 'manual' as const,
    consistencyMode: 'stopped_server_snapshot' as const,
    createdAtEpochMs: 1700000000000,
    completionStatus: 'completed' as const,
    verificationStatus: 'verified' as const,
    lastVerifiedEpochMs: 1700000005000,
    totalFileCount: 12,
    totalSizeBytes: 204800,
    storagePath: 'C:\\AppData\\instances\\inst_bk_001\\backups\\full-backups\\bkp_20261227_001',
    statusMessage: 'All files match SHA-256 manifest.',
  };
}

function makeRecovery(instanceId = 'inst_bk_001') {
  return {
    instanceId,
    hasActiveTransaction: false,
    needsManualRecovery: false,
    activeTransaction: null,
    recoveryActionTaken: null,
    remainingRecoveryPaths: [],
    summary: 'No unfinished restore transactions detected.',
  };
}

function makeOverview(instanceId = 'inst_bk_001') {
  return {
    instanceId,
    instanceName: 'Survival World',
    serverRunning: false,
    lifecycleState: 'stopped' as const,
    backupsDirectory: 'C:\\AppData\\instances\\inst_bk_001\\backups',
    backups: [makeSummary(instanceId)],
    incompleteStagingIds: [],
    preferences: makePreferences(instanceId),
    recovery: makeRecovery(instanceId),
    activeOperation: null,
    diskSpaceCheckSupported: false,
    scheduleLimitationNote: 'Schedules run only while SHADOW MC HOST is open.',
    s08005Note: 'S08-005 remains open for legacy config replacement.',
  };
}

function makeVerification(instanceId = 'inst_bk_001', backupId = 'bkp_20261227_001') {
  return {
    backupId,
    instanceId,
    status: 'verified' as const,
    verifiedAtEpochMs: 1700000005000,
    checkedFileCount: 12,
    totalSizeBytes: 204800,
    mismatchedFiles: [],
    missingFiles: [],
    unexpectedFiles: [],
    invalidPaths: [],
    summary: 'All 12 files verified.',
  };
}

function makeTauriAdapter(response: unknown): TauriBridgeAdapter {
  return {
    isTauri: () => true,
    invokeCmd: async () => response,
  };
}

const PREVIEW_ADAPTER: TauriBridgeAdapter = {
  isTauri: () => false,
  invokeCmd: async () => {
    throw new Error('Must not invoke Tauri in browser preview');
  },
};

test('isValidBackupId and isValidRelativeBackupPathClient reject unsafe values', () => {
  assert.equal(isValidBackupId('bkp_20261227_abc123'), true);
  assert.equal(isValidBackupId('bkp_'), false);
  assert.equal(isValidBackupId('other_123'), false);
  assert.equal(isValidBackupId('bkp_../escape'), false);
  assert.equal(isValidBackupId('bkp_' + 'a'.repeat(70)), false);

  assert.equal(isValidRelativeBackupPathClient('world/level.dat'), true);
  assert.equal(isValidRelativeBackupPathClient('../secret.txt'), false);
  assert.equal(isValidRelativeBackupPathClient('/abs/path.txt'), false);
  assert.equal(isValidRelativeBackupPathClient('world\\level.dat'), false);
  assert.equal(isValidRelativeBackupPathClient('C:level.dat'), false);
  assert.equal(isValidRelativeBackupPathClient('world/file:stream'), false);
  assert.equal(isValidRelativeBackupPathClient('world/trailing.'), false);
  assert.equal(isValidRelativeBackupPathClient('world/trailing '), false);
  assert.equal(isValidRelativeBackupPathClient('a/'.repeat(130) + 'x'), false);
  assert.equal(isValidRelativeBackupPathClient('world/bad\0name'), false);
});

test('validateBackupPreferencesInput enforces strict bounds', () => {
  assert.equal(
    validateBackupPreferencesInput({
      retentionKeepCount: 5,
      schedulePreferredHour: 3,
      schedulePreferredMinute: 30,
      scheduleFrequency: 'daily',
    }),
    null,
  );
  assert.notEqual(
    validateBackupPreferencesInput({
      retentionKeepCount: -1,
      schedulePreferredHour: 3,
      schedulePreferredMinute: 0,
      scheduleFrequency: 'daily',
    }),
    null,
  );
  assert.notEqual(
    validateBackupPreferencesInput({
      retentionKeepCount: 101,
      schedulePreferredHour: 3,
      schedulePreferredMinute: 0,
      scheduleFrequency: 'daily',
    }),
    null,
  );
  assert.notEqual(
    validateBackupPreferencesInput({
      retentionKeepCount: 5,
      schedulePreferredHour: 24,
      schedulePreferredMinute: 0,
      scheduleFrequency: 'daily',
    }),
    null,
  );
  assert.notEqual(
    validateBackupPreferencesInput({
      retentionKeepCount: 5,
      schedulePreferredHour: 3,
      schedulePreferredMinute: 60,
      scheduleFrequency: 'daily',
    }),
    null,
  );
  assert.notEqual(
    validateBackupPreferencesInput({
      retentionKeepCount: 5,
      schedulePreferredHour: 3,
      schedulePreferredMinute: 0,
      scheduleFrequency: 'hourly',
    }),
    null,
  );
});

test('validateBackupOverviewSnapshot validates schema and blocks cross-instance payloads', () => {
  const valid = makeOverview('inst_bk_001');
  assert.ok(validateBackupOverviewSnapshot(valid, 'inst_bk_001'));
  assert.equal(validateBackupOverviewSnapshot(valid, 'inst_bk_OTHER'), null);

  const crossBackup = makeOverview('inst_bk_001');
  crossBackup.backups = [makeSummary('inst_bk_OTHER')];
  assert.equal(validateBackupOverviewSnapshot(crossBackup, 'inst_bk_001'), null);

  const badPrefs = makeOverview('inst_bk_001');
  badPrefs.preferences.retentionKeepCount = 500;
  assert.equal(validateBackupOverviewSnapshot(badPrefs, 'inst_bk_001'), null);
});

test('validateBackupDetails rejects invalid SHA-256 digests and mismatched backup IDs', () => {
  const valid = {
    summary: makeSummary('inst_bk_001', 'bkp_20261227_001'),
    manifest: {
      schemaVersion: BACKUP_MANIFEST_SCHEMA_VERSION,
      backupId: 'bkp_20261227_001',
      instanceId: 'inst_bk_001',
      instanceName: 'Survival World',
      label: 'Pre-update snapshot',
      backupType: 'manual' as const,
      consistencyMode: 'stopped_server_snapshot' as const,
      createdAtEpochMs: 1700000000000,
      completionStatus: 'completed' as const,
      totalFileCount: 1,
      totalSizeBytes: 512,
      files: [{ relativePath: 'world/level.dat', sizeBytes: 512, sha256: SHA_A }],
    },
    manifestDigest: SHA_B,
    previewEntries: [{ relativePath: 'world/level.dat', sizeBytes: 512, sha256: SHA_A }],
    previewTruncated: false,
    verification: makeVerification('inst_bk_001', 'bkp_20261227_001'),
  };
  assert.ok(validateBackupDetails(valid, 'inst_bk_001', 'bkp_20261227_001'));
  assert.equal(validateBackupDetails(valid, 'inst_bk_001', 'bkp_20261227_999'), null);
  assert.equal(validateBackupDetails({ ...valid, manifestDigest: 'not-a-hash' }, 'inst_bk_001'), null);
  assert.equal(
    validateBackupDetails(
      { ...valid, previewEntries: [{ relativePath: '../evil', sizeBytes: 1, sha256: SHA_A }] },
      'inst_bk_001',
    ),
    null,
  );
});

test('validatePreferences, validateRecovery, validateCreate/Restore/Delete/Scheduled', () => {
  assert.ok(validateBackupPreferences(makePreferences('inst_bk_001'), 'inst_bk_001'));
  assert.equal(validateBackupPreferences({ ...makePreferences('inst_bk_001'), schemaVersion: 9 }), null);

  const txRecovery = {
    ...makeRecovery('inst_bk_001'),
    hasActiveTransaction: true,
    activeTransaction: {
      schemaVersion: RESTORE_TX_SCHEMA_VERSION,
      txId: 'tx_1',
      instanceId: 'inst_bk_001',
      backupId: 'bkp_20261227_001',
      phase: 'staging' as const,
      startedAtEpochMs: 1700000000000,
      updatedAtEpochMs: 1700000001000,
      stagingDir: 'staging',
      preservedOriginalDir: null,
      failedCommitDir: null,
      lastError: null,
    },
  };
  assert.ok(validateRecoveryStatusReport(txRecovery, 'inst_bk_001'));
  assert.equal(validateRecoveryStatusReport(txRecovery, 'inst_bk_OTHER'), null);

  assert.ok(
    validateCreateBackupResult(
      {
        backup: makeSummary(),
        verification: makeVerification(),
        stoppedServerForBackup: false,
        restartedServerAfterBackup: false,
        restartError: null,
        retention: { deletedBackupIds: [], skippedProtectedCount: 0, errors: [] },
      },
      'inst_bk_001',
    ),
  );

  assert.ok(
    validateRestoreBackupResult(
      {
        txId: 'tx_1',
        instanceId: 'inst_bk_001',
        backupId: 'bkp_20261227_001',
        phase: 'completed',
        restoredFileCount: 12,
        restoredSizeBytes: 204800,
        verified: true,
        rolledBack: false,
        remainingRecoveryPaths: [],
        summary: 'Restore completed.',
      },
      'inst_bk_001',
      'bkp_20261227_001',
    ),
  );

  assert.ok(
    validateDeleteBackupResult(
      {
        deletedBackupId: 'bkp_20261227_001',
        instanceId: 'inst_bk_001',
        summary: 'Deleted.',
      },
      'inst_bk_001',
      'bkp_20261227_001',
    ),
  );

  assert.ok(
    validateScheduledBackupOutcome(
      {
        executed: false,
        skipped: true,
        skipOrFailureReason: 'Server is running.',
        backup: null,
        preferences: makePreferences('inst_bk_001'),
      },
      'inst_bk_001',
    ),
  );
});

test('formatters produce clear user-facing labels', () => {
  assert.equal(formatVerificationStatusLabel('verified'), 'Verified');
  assert.equal(formatVerificationStatusLabel('verification_failed'), 'Verification failed');
  assert.equal(formatVerificationStatusLabel('unknown'), 'Not yet verified');
  assert.equal(formatBackupKindLabel('manual'), 'Manual');
  assert.equal(formatBackupKindLabel('pre_restore'), 'Pre-Restore');
  assert.equal(formatScheduleFrequencyLabel('every6_hours'), 'Every 6 hours');
  assert.equal(formatBackupBytes(0), '0 B');
  assert.equal(formatBackupBytes(2048), '2.0 KB');
  assert.equal(formatEpochTimestamp(null), 'Never');
});

test('bridge functions stay honest in browser preview and enforce userConfirmed guards', async () => {
  const overview = await fetchBackupOverview('inst_bk_001', PREVIEW_ADAPTER);
  assert.equal(overview.mode, 'browser-preview');
  assert.equal(overview.snapshot, null);
  assert.equal(overview.error, null);

  const created = await createInstanceBackup(
    {
      instanceId: 'inst_bk_001',
      label: 'Test',
      stopRunningServerConfirmed: false,
      restartAfterBackup: false,
    },
    PREVIEW_ADAPTER,
  );
  assert.equal(created.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const details = await fetchBackupDetails('inst_bk_001', 'bkp_20261227_001', PREVIEW_ADAPTER);
  assert.equal(details.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const verify = await verifyInstanceBackup('inst_bk_001', 'bkp_20261227_001', PREVIEW_ADAPTER);
  assert.equal(verify.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const delUnconfirmed = await deleteInstanceBackup(
    { instanceId: 'inst_bk_001', backupId: 'bkp_20261227_001', userConfirmed: false },
    makeTauriAdapter({}),
  );
  assert.equal(delUnconfirmed.error?.code, 'INVALID_INPUT');

  const restoreUnconfirmed = await restoreInstanceBackup(
    { instanceId: 'inst_bk_001', backupId: 'bkp_20261227_001', userConfirmed: false },
    makeTauriAdapter({}),
  );
  assert.equal(restoreUnconfirmed.error?.code, 'INVALID_INPUT');

  const restoreBadDigest = await restoreInstanceBackup(
    {
      instanceId: 'inst_bk_001',
      backupId: 'bkp_20261227_001',
      userConfirmed: true,
      expectedManifestDigest: 'short',
    },
    makeTauriAdapter({}),
  );
  assert.equal(restoreBadDigest.error?.code, 'INVALID_INPUT');

  const badPrefs = await updateBackupPreferences(
    {
      instanceId: 'inst_bk_001',
      retentionKeepCount: 999,
      pruneUnverifiedBackups: false,
      scheduleEnabled: false,
      scheduleFrequency: 'daily',
      schedulePreferredHour: 3,
      schedulePreferredMinute: 0,
    },
    makeTauriAdapter({}),
  );
  assert.equal(badPrefs.error?.code, 'INVALID_INPUT');

  const sched = await runScheduledBackup('inst_bk_001', PREVIEW_ADAPTER);
  assert.equal(sched.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const rec = await fetchBackupRecoveryStatus('inst_bk_001', PREVIEW_ADAPTER);
  assert.equal(rec.error?.code, 'DESKTOP_RUNTIME_REQUIRED');
});

test('bridge functions reject cross-instance backend payloads', async () => {
  const mismatchedOverview = await fetchBackupOverview(
    'inst_bk_001',
    makeTauriAdapter(makeOverview('inst_bk_WRONG')),
  );
  assert.equal(mismatchedOverview.snapshot, null);
  assert.equal(mismatchedOverview.error?.code, 'INVALID_PAYLOAD');
});

test('S141-009: createInstanceBackup enforces 64-char label limit matching Rust', async () => {
  let invoked = false;
  const spyAdapter: TauriBridgeAdapter = {
    isTauri: () => true,
    invokeCmd: async () => {
      invoked = true;
      return {};
    },
  };

  const tooLong = await createInstanceBackup(
    {
      instanceId: 'inst_bk_001',
      label: 'a'.repeat(65),
      stopRunningServerConfirmed: false,
      restartAfterBackup: false,
    },
    spyAdapter,
  );
  assert.equal(tooLong.result, null);
  assert.equal(tooLong.error?.code, 'INVALID_INPUT');
  assert.match(tooLong.error?.message ?? '', /64 characters/);
  assert.equal(invoked, false);

  const exact64 = await createInstanceBackup(
    {
      instanceId: 'inst_bk_001',
      label: 'a'.repeat(64),
      stopRunningServerConfirmed: false,
      restartAfterBackup: false,
    },
    spyAdapter,
  );
  assert.equal(invoked, true);
  // Spy returned {}, so payload validation rejects it rather than INVALID_INPUT on label length.
  assert.equal(exact64.error?.code, 'INVALID_PAYLOAD');
});

test('s16 backup validators redact secrets and control chars in embedded failure payloads', () => {
  const dirtyPrefs = {
    ...makePreferences('inst_bk_001'),
    lastFailureReason: 'Failed\u202E with rcon.password=secretPass123',
  };
  const prefs = validateBackupPreferences(dirtyPrefs, 'inst_bk_001');
  assert.ok(prefs);
  assert.doesNotMatch(prefs.lastFailureReason ?? '', /secretPass123/);
  assert.doesNotMatch(prefs.lastFailureReason ?? '', /\u202E/);
  assert.match(prefs.lastFailureReason ?? '', /\[REDACTED\]/);

  const created = validateCreateBackupResult(
    {
      backup: makeSummary('inst_bk_001', 'bkp_20261227_001'),
      verification: makeVerification('inst_bk_001', 'bkp_20261227_001'),
      stoppedServerForBackup: true,
      restartedServerAfterBackup: false,
      restartError: 'Launch failed: api_key=MYAPIKEY999',
      retention: {
        deletedBackupIds: [],
        skippedProtectedCount: 0,
        errors: ['Could not prune with Bearer jwt.abc.xyz'],
      },
    },
    'inst_bk_001',
  );
  assert.ok(created);
  assert.doesNotMatch(created.restartError ?? '', /MYAPIKEY999/);
  assert.match(created.restartError ?? '', /\[REDACTED\]/);
  assert.doesNotMatch(created.retention.errors[0] ?? '', /jwt\.abc\.xyz/);
  assert.match(created.retention.errors[0] ?? '', /\[REDACTED\]/);

  const restored = validateRestoreBackupResult(
    {
      txId: 'tx_1',
      instanceId: 'inst_bk_001',
      backupId: 'bkp_20261227_001',
      phase: 'rolled_back',
      restoredFileCount: 0,
      restoredSizeBytes: 0,
      verified: false,
      rolledBack: true,
      remainingRecoveryPaths: [],
      summary: 'Rollback ok after access_token="top secret token"',
    },
    'inst_bk_001',
    'bkp_20261227_001',
  );
  assert.ok(restored);
  assert.doesNotMatch(restored.summary, /top secret token/);
  assert.match(restored.summary, /\[REDACTED\]/);

  const scheduled = validateScheduledBackupOutcome(
    {
      executed: false,
      skipped: true,
      skipOrFailureReason: 'Skipped: password=hiddenValue',
      backup: null,
      preferences: dirtyPrefs,
    },
    'inst_bk_001',
  );
  assert.ok(scheduled);
  assert.doesNotMatch(scheduled.skipOrFailureReason ?? '', /hiddenValue/);
  assert.doesNotMatch(scheduled.preferences.lastFailureReason ?? '', /secretPass123/);
});
