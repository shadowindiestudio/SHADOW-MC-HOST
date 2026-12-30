import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BackupsView } from './BackupsView';
import { getSectionById } from '../lib/navigation';
import { ServerInstanceRecord } from '../lib/instances';
import {
  BACKUP_PREFS_SCHEMA_VERSION,
  BackupOverviewSnapshot,
} from '../lib/backups';
import {
  BackupOverviewState,
  ServerInstancesState,
} from '../lib/tauriBridge';

const SAMPLE_INSTANCE: ServerInstanceRecord = {
  schemaVersion: 1,
  instanceId: 'inst_bk_001',
  name: 'Survival Realm',
  minecraftVersion: '1.21.11',
  serverSoftware: 'papermc',
  paperBuildId: 133,
  selectedJavaId: 'jdk-21',
  selectedJavaPath: 'C:\\Java\\jdk-21\\bin\\java.exe',
  selectedJavaMajor: 21,
  memoryMinMb: 1024,
  memoryMaxMb: 2048,
  instanceDirectory: 'C:\\AppData\\instances\\inst_bk_001',
  serverDirectory: 'C:\\AppData\\instances\\inst_bk_001\\server',
  logsDirectory: 'C:\\AppData\\instances\\inst_bk_001\\logs',
  backupsDirectory: 'C:\\AppData\\instances\\inst_bk_001\\backups',
  createdAtEpochMs: 1000,
  updatedAtEpochMs: 1000,
  lifecycleState: 'stopped',
};

const NOOP = () => {};
const NOOP_ASYNC = async () => ({
  mode: 'browser-preview' as const,
  result: null,
  details: null,
  preferences: null,
  outcome: null,
  error: null,
});

function makeSnapshot(instanceId = 'inst_bk_001'): BackupOverviewSnapshot {
  return {
    instanceId,
    instanceName: 'Survival Realm',
    serverRunning: false,
    lifecycleState: 'stopped',
    backupsDirectory: 'C:\\AppData\\instances\\inst_bk_001\\backups',
    backups: [
      {
        backupId: 'bkp_verified_001',
        instanceId,
        instanceName: 'Survival Realm',
        label: 'Nightly Verified',
        backupType: 'manual',
        consistencyMode: 'stopped_server_snapshot',
        createdAtEpochMs: 1700000000000,
        completionStatus: 'completed',
        verificationStatus: 'verified',
        lastVerifiedEpochMs: 1700000005000,
        totalFileCount: 24,
        totalSizeBytes: 512000,
        storagePath: 'C:\\bk\\bkp_verified_001',
        statusMessage: 'All files match SHA-256 manifest.',
      },
      {
        backupId: 'bkp_failed_002',
        instanceId,
        instanceName: 'Survival Realm',
        label: 'Damaged Copy',
        backupType: 'manual',
        consistencyMode: 'stopped_server_snapshot',
        createdAtEpochMs: 1700000100000,
        completionStatus: 'completed',
        verificationStatus: 'verification_failed',
        lastVerifiedEpochMs: 1700000105000,
        totalFileCount: 24,
        totalSizeBytes: 512000,
        storagePath: 'C:\\bk\\bkp_failed_002',
        statusMessage: 'world/level.dat hash mismatch.',
      },
    ],
    incompleteStagingIds: [],
    preferences: {
      schemaVersion: BACKUP_PREFS_SCHEMA_VERSION,
      instanceId,
      retentionKeepCount: 5,
      pruneUnverifiedBackups: false,
      scheduleEnabled: false,
      scheduleFrequency: 'daily',
      schedulePreferredHour: 3,
      schedulePreferredMinute: 0,
      lastAttemptedEpochMs: null,
      lastSuccessfulEpochMs: null,
      nextScheduledEpochMs: null,
      lastFailureReason: null,
    },
    recovery: {
      instanceId,
      hasActiveTransaction: false,
      needsManualRecovery: false,
      activeTransaction: null,
      recoveryActionTaken: null,
      remainingRecoveryPaths: [],
      summary: 'No unfinished restore transactions detected.',
    },
    activeOperation: null,
    diskSpaceCheckSupported: false,
    scheduleLimitationNote: 'Schedules run only while SHADOW MC HOST is open.',
    s08005Note: 'S08-005 remains open.',
  };
}

function renderView(
  instancesState: ServerInstancesState,
  backupsState: BackupOverviewState,
  selectedInstanceId: string | null = 'inst_bk_001',
): string {
  return renderToStaticMarkup(
    React.createElement(BackupsView, {
      section: getSectionById('backups'),
      instancesState,
      selectedInstanceId,
      backupsState,
      actionBusy: false,
      onSelectInstance: NOOP,
      onRefreshOverview: NOOP,
      onCreateBackup: NOOP_ASYNC,
      onInspectBackup: NOOP_ASYNC,
      onVerifyBackup: NOOP_ASYNC,
      onDeleteBackup: NOOP_ASYNC,
      onUpdatePreferences: NOOP_ASYNC,
      onRunScheduledNow: NOOP_ASYNC,
      onRestoreBackup: NOOP_ASYNC,
      onOpenInstances: NOOP,
    }),
  );
}

test('BackupsView renders honest browser preview state with no simulated backups', () => {
  const html = renderView(
    { mode: 'browser-preview', loading: false, mutating: false, report: null, error: null },
    { mode: 'browser-preview', loading: false, snapshot: null, error: null },
    null,
  );
  assert.match(html, /Browser Preview Mode/i);
  assert.match(html, /No simulated backups are shown here/i);
  assert.match(html, /No Server Instances Yet/i);
  assert.doesNotMatch(html, /bkp_verified_001/);
});

test('BackupsView renders verified and failed backup states and disables restore on failed backup', () => {
  const html = renderView(
    {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      report: { instancesRoot: 'C:\\AppData', instances: [SAMPLE_INSTANCE], corruptedEntries: [] },
      error: null,
    },
    {
      mode: 'tauri-desktop',
      loading: false,
      snapshot: makeSnapshot('inst_bk_001'),
      error: null,
    },
  );
  assert.match(html, /Nightly Verified/);
  assert.match(html, /Damaged Copy/);
  assert.match(html, /Verification failed/);
  assert.match(html, /world\/level\.dat hash mismatch/);
  assert.match(html, /Only verified backups can be restored/);
});

test('BackupsView refuses to show cross-instance snapshot and suppresses stale snapshot on error', () => {
  const instancesState: ServerInstancesState = {
    mode: 'tauri-desktop',
    loading: false,
    mutating: false,
    report: { instancesRoot: 'C:\\AppData', instances: [SAMPLE_INSTANCE], corruptedEntries: [] },
    error: null,
  };

  const crossHtml = renderView(instancesState, {
    mode: 'tauri-desktop',
    loading: false,
    snapshot: makeSnapshot('inst_OTHER_999'),
    error: null,
  });
  assert.doesNotMatch(crossHtml, /Nightly Verified/);

  const errorHtml = renderView(instancesState, {
    mode: 'tauri-desktop',
    loading: false,
    snapshot: makeSnapshot('inst_bk_001'),
    error: { code: 'IO_ERROR', message: 'Disk read denied.' },
  });
  assert.match(errorHtml, /role="alert"/);
  assert.match(errorHtml, /Disk read denied\./);
  assert.doesNotMatch(errorHtml, /Nightly Verified/);
});

test('BackupsView displays manual recovery alert banner when recovery is needed', () => {
  const snap = makeSnapshot('inst_bk_001');
  snap.recovery = {
    instanceId: 'inst_bk_001',
    hasActiveTransaction: true,
    needsManualRecovery: true,
    activeTransaction: null,
    recoveryActionTaken: null,
    remainingRecoveryPaths: ['C:\\bk\\preserved-server'],
    summary: 'Previous restore stopped before commit finished.',
  };

  const html = renderView(
    {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      report: { instancesRoot: 'C:\\AppData', instances: [SAMPLE_INSTANCE], corruptedEntries: [] },
      error: null,
    },
    { mode: 'tauri-desktop', loading: false, snapshot: snap, error: null },
  );
  assert.match(html, /Manual Recovery Required/);
  assert.match(html, /Previous restore stopped before commit finished\./);
  assert.match(html, /preserved-server/);
});

test('BackupsView disables restore when server is running and disables Create Backup while activeOperation is set', () => {
  const instancesState: ServerInstancesState = {
    mode: 'tauri-desktop',
    loading: false,
    mutating: false,
    report: { instancesRoot: 'C:\\AppData', instances: [SAMPLE_INSTANCE], corruptedEntries: [] },
    error: null,
  };

  const runningSnap = makeSnapshot('inst_bk_001');
  runningSnap.serverRunning = true;
  const runningHtml = renderView(instancesState, {
    mode: 'tauri-desktop',
    loading: false,
    snapshot: runningSnap,
    error: null,
  });
  assert.match(runningHtml, /Server Running/);
  assert.match(runningHtml, /Stop the server before restoring a backup/);

  const busySnap = makeSnapshot('inst_bk_001');
  busySnap.activeOperation = 'creating';
  const busyHtml = renderView(instancesState, {
    mode: 'tauri-desktop',
    loading: false,
    snapshot: busySnap,
    error: null,
  });
  assert.match(busyHtml, /Backup operation in progress \(creating\)/);
  assert.match(busyHtml, /<button[^>]*disabled=""[^>]*>.*Create Backup<\/span><\/button>/);
});

