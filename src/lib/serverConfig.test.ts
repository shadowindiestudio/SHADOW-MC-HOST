import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BEGINNER_SETTING_DEFINITIONS,
  buildPropertyMapFromSnapshot,
  computePropertyDiff,
  formatBackupSize,
  isValidBackupId,
  validateConfigBackupEntry,
  validatePropertyDraft,
  validatePropertyKey,
  validateRestoreServerPropertiesResult,
  validateSaveServerPropertiesResult,
  validateServerPropertiesSnapshot,
} from './serverConfig';

test('validatePropertyKey and validatePropertyDraft enforce safe ranges, enums, booleans, and reject injection', () => {
  assert.equal(validatePropertyKey('server-port'), null);
  assert.equal(validatePropertyKey('rcon.port'), null);
  assert.equal(validatePropertyKey('custom_plugin_flag-1'), null);
  assert.ok(validatePropertyKey(''));
  assert.ok(validatePropertyKey('bad key'));
  assert.ok(validatePropertyKey('bad=key'));
  assert.ok(validatePropertyKey(' leadingspace'));

  assert.equal(validatePropertyDraft('server-port', '25565'), null);
  assert.ok(validatePropertyDraft('server-port', '0'));
  assert.ok(validatePropertyDraft('server-port', '70000'));
  assert.ok(validatePropertyDraft('server-port', 'abc'));

  assert.equal(validatePropertyDraft('max-players', '20'), null);
  assert.ok(validatePropertyDraft('max-players', '0'));
  assert.ok(validatePropertyDraft('max-players', '1001'));

  assert.equal(validatePropertyDraft('difficulty', 'normal'), null);
  assert.ok(validatePropertyDraft('difficulty', 'nightmare'));

  assert.equal(validatePropertyDraft('gamemode', 'survival'), null);
  assert.ok(validatePropertyDraft('gamemode', 'godmode'));

  assert.equal(validatePropertyDraft('online-mode', 'true'), null);
  assert.equal(validatePropertyDraft('online-mode', 'false'), null);
  assert.ok(validatePropertyDraft('online-mode', 'yes'));

  assert.equal(validatePropertyDraft('view-distance', '10'), null);
  assert.ok(validatePropertyDraft('view-distance', '1'));
  assert.ok(validatePropertyDraft('view-distance', '33'));

  assert.equal(validatePropertyDraft('level-name', 'world'), null);
  assert.ok(validatePropertyDraft('level-name', '../escape'));
  assert.ok(validatePropertyDraft('level-name', 'CON'));
  assert.ok(validatePropertyDraft('level-name', 'world.'));

  assert.equal(validatePropertyDraft('server-ip', ''), null);
  assert.equal(validatePropertyDraft('server-ip', '127.0.0.1'), null);
  assert.ok(validatePropertyDraft('server-ip', '999.1.1.1'));
  assert.ok(validatePropertyDraft('server-ip', '01.2.3.4'));

  // Line injection & control char prevention
  assert.ok(validatePropertyDraft('motd', 'Hello\nonline-mode=false'));
  assert.ok(validatePropertyDraft('motd', 'Hello\r\nfoo=bar'));
  assert.ok(validatePropertyDraft('motd', 'Hello\u0000world'));
  assert.ok(validatePropertyDraft('motd', 'x'.repeat(121)));

  // Beginner definitions all declare requiresRestart: true
  assert.ok(BEGINNER_SETTING_DEFINITIONS.length >= 15);
  assert.ok(BEGINNER_SETTING_DEFINITIONS.every((d) => d.requiresRestart === true));
});

test('computePropertyDiff tracks modified and newly added properties cleanly', () => {
  const baseline = {
    motd: 'Hello',
    'max-players': '20',
    'custom.plugin.keep': 'enabled',
  };
  const draft = {
    motd: 'Updated MOTD',
    'max-players': '20',
    'custom.plugin.keep': 'enabled',
    'view-distance': '12',
  };
  const diffs = computePropertyDiff(baseline, draft);
  assert.deepEqual(
    diffs.map((d) => ({ key: d.key, before: d.before, after: d.after, isNew: d.isNew })),
    [
      { key: 'motd', before: 'Hello', after: 'Updated MOTD', isNew: false },
      { key: 'view-distance', before: null, after: '12', isNew: true },
    ],
  );
});

test('isValidBackupId and payload validators accept valid snapshots and reject malformed or traversal inputs', () => {
  const validBackupId = 'server.properties.backup.1700000000000_1234_0001.properties';
  assert.equal(isValidBackupId(validBackupId), true);
  assert.equal(isValidBackupId('../server.properties'), false);
  assert.equal(isValidBackupId('server.properties.backup.bad/name.properties'), false);
  assert.equal(isValidBackupId('random.properties'), false);

  assert.equal(formatBackupSize(512), '512 B');
  assert.equal(formatBackupSize(2048), '2.0 KB');

  const backupEntry = {
    backupId: validBackupId,
    createdAtEpochMs: 1700000000000,
    sizeBytes: 245,
  };
  assert.deepEqual(validateConfigBackupEntry(backupEntry), backupEntry);
  assert.equal(validateConfigBackupEntry({ ...backupEntry, backupId: '../bad' }), null);

  const snapshot = {
    instanceId: 'inst_abc123',
    instanceName: 'Survival Server',
    status: 'present',
    serverRunning: true,
    restartRequiredNotice: 'Restart needed.',
    properties: [
      { key: 'motd', value: 'Hello', lineNumber: 1, known: true, duplicateCount: 1 },
      { key: 'custom.flag', value: 'true', lineNumber: 2, known: false, duplicateCount: 1 },
    ],
    duplicateKeys: [],
    malformedLines: [],
    rawLineCount: 2,
    fileSizeBytes: 38,
    fileSha256: 'a'.repeat(64),
    lastModifiedEpochMs: 1700000000000,
    backups: [backupEntry],
    loadedAtEpochMs: 1700000001000,
  };
  const parsedSnap = validateServerPropertiesSnapshot(snapshot);
  assert.ok(parsedSnap);
  assert.deepEqual(buildPropertyMapFromSnapshot(parsedSnap), {
    motd: 'Hello',
    'custom.flag': 'true',
  });
  assert.equal(validateServerPropertiesSnapshot({ ...snapshot, status: 'bogus' }), null);

  assert.ok(
    validateSaveServerPropertiesResult({
      snapshot,
      backupCreated: backupEntry,
      changedKeys: ['motd'],
      restartRequired: true,
      summary: 'Saved 1 change.',
    }),
  );
  assert.equal(
    validateSaveServerPropertiesResult({
      snapshot,
      backupCreated: { ...backupEntry, backupId: '../escape' },
      changedKeys: ['motd'],
      restartRequired: true,
      summary: 'Bad backup',
    }),
    null,
  );

  assert.ok(
    validateRestoreServerPropertiesResult({
      snapshot,
      preRestoreBackup: backupEntry,
      restoredBackupId: validBackupId,
      restartRequired: true,
      summary: 'Restored backup.',
    }),
  );
  assert.equal(
    validateRestoreServerPropertiesResult({
      snapshot,
      preRestoreBackup: null,
      restoredBackupId: '../evil',
      restartRequired: false,
      summary: 'Nope',
    }),
    null,
  );
});

test('Stage 08.2 regressions: last-write-wins duplicates, strict IPv6, UTF-8 level-name limit, and SHA-256 hex check', () => {
  // Duplicate keys follow Java Properties.load() last-write-wins semantics (S08-004)
  const dupSnap = validateServerPropertiesSnapshot({
    instanceId: 'inst_dup',
    instanceName: 'Dup Test',
    status: 'present',
    serverRunning: false,
    restartRequiredNotice: 'Stopped.',
    properties: [
      { key: 'motd', value: 'First Value', lineNumber: 1, known: true, duplicateCount: 2 },
      { key: 'motd', value: 'Second Value', lineNumber: 2, known: true, duplicateCount: 2 },
    ],
    duplicateKeys: ['motd'],
    malformedLines: [],
    rawLineCount: 2,
    fileSizeBytes: 40,
    fileSha256: 'd'.repeat(64),
    lastModifiedEpochMs: 1700000000000,
    backups: [],
    loadedAtEpochMs: 1700000001000,
  });
  assert.ok(dupSnap);
  assert.equal(buildPropertyMapFromSnapshot(dupSnap).motd, 'Second Value');

  // Strict IPv6 validation rejects malformed sequences (S08-008)
  assert.equal(validatePropertyDraft('server-ip', '::1'), null);
  assert.equal(validatePropertyDraft('server-ip', '::'), null);
  assert.equal(validatePropertyDraft('server-ip', '2001:db8::1'), null);
  assert.equal(validatePropertyDraft('server-ip', '2001:0db8:0000:0000:0000:0000:0000:0001'), null);
  assert.ok(validatePropertyDraft('server-ip', ':::'));
  assert.ok(validatePropertyDraft('server-ip', '1::2::3'));
  assert.ok(validatePropertyDraft('server-ip', '12345::1'));
  assert.ok(validatePropertyDraft('server-ip', ':1:2:3'));
  assert.ok(validatePropertyDraft('server-ip', '1:2:3:4:5:6:7:8:9'));

  // level-name enforces 64 UTF-8 bytes matching Rust (S08-008)
  assert.equal(validatePropertyDraft('level-name', 'a'.repeat(64)), null);
  assert.ok(validatePropertyDraft('level-name', 'é'.repeat(33))); // 33 chars, 66 UTF-8 bytes

  // fileSha256 must be 64-char hex when present (S08-008)
  assert.equal(
    validateServerPropertiesSnapshot({
      instanceId: 'inst_bad_hash',
      instanceName: 'Bad Hash',
      status: 'present',
      serverRunning: false,
      restartRequiredNotice: 'Stopped.',
      properties: [],
      duplicateKeys: [],
      malformedLines: [],
      rawLineCount: 0,
      fileSizeBytes: 0,
      fileSha256: 'not-a-valid-sha256',
      lastModifiedEpochMs: 1700000000000,
      backups: [],
      loadedAtEpochMs: 1700000001000,
    }),
    null,
  );
});
