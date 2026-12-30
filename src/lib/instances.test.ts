import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MEMORY_MAX_MB,
  DEFAULT_MEMORY_MIN_MB,
  INSTANCE_LIFECYCLE_STATES,
  INSTANCE_SCHEMA_VERSION,
  MINECRAFT_EULA_URL,
  buildProposedInstancePathPreview,
  formatLifecycleStateGuidance,
  formatLifecycleStateLabel,
  formatMemoryAllocation,
  isActivePaperDownloadPhase,
  isActiveServerLifecycleState,
  isValidInstanceId,
  parseAndValidateMemoryDraftStrings,
  resolveWizardJavaSelection,
  validateConsoleOutputReport,
  validateDeleteServerInstanceResult,
  validateInstanceLifecycleSnapshot,
  validateInstanceName,
  validateMemoryAllocation,
  validateMinecraftVersionInput,
  validatePaperDownloadProgress,
  validateServerInstanceMutationResult,
  validateServerInstanceRecord,
  validateServerInstancesListReport,
} from './instances';

function makeValidRecord(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: INSTANCE_SCHEMA_VERSION,
    instanceId: 'inst_195a_001_0001',
    name: 'Survival Realm',
    minecraftVersion: '1.21.11',
    serverSoftware: 'papermc',
    paperBuildId: 102,
    selectedJavaId: 'java-21',
    selectedJavaPath: 'C:\\Program Files\\Java\\jdk-21\\bin\\java.exe',
    selectedJavaMajor: 21,
    memoryMinMb: DEFAULT_MEMORY_MIN_MB,
    memoryMaxMb: DEFAULT_MEMORY_MAX_MB,
    lifecycleState: 'instance_created',
    instanceDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001',
    serverDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\server',
    logsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\logs',
    backupsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\backups',
    createdAtEpochMs: 1734000000000,
    updatedAtEpochMs: 1734000000000,
    ...overrides,
  };
}

test('validateInstanceName enforces length, characters, and case-insensitive uniqueness', () => {
  assert.equal(validateInstanceName('  My SMP  ').valid, true);
  assert.equal(validateInstanceName('  My SMP  ').normalized, 'My SMP');
  assert.equal(validateInstanceName('A').valid, false);
  assert.equal(validateInstanceName('   ').valid, false);
  assert.equal(validateInstanceName('bad/name').valid, false);
  assert.equal(validateInstanceName('bad\\name').valid, false);
  assert.equal(validateInstanceName('bad\nname').valid, false);
  assert.equal(validateInstanceName('x'.repeat(49)).valid, false);

  const existing = [{ instanceId: 'inst_1', name: 'Survival Realm' }];
  assert.equal(validateInstanceName('survival realm', existing).valid, false);
  assert.equal(
    validateInstanceName('survival realm', existing, 'inst_1').valid,
    true,
  );
});

test('validateMinecraftVersionInput and validateMemoryAllocation reject invalid inputs', () => {
  assert.equal(validateMinecraftVersionInput('1.21.11').valid, true);
  assert.equal(validateMinecraftVersionInput('1.21.11-rc1').valid, true);
  assert.equal(validateMinecraftVersionInput('../1.21').valid, false);
  assert.equal(validateMinecraftVersionInput('abc').valid, false);

  assert.equal(validateMemoryAllocation(1024, 2048).valid, true);
  assert.equal(validateMemoryAllocation(256, 2048).valid, false);
  assert.equal(validateMemoryAllocation(4096, 2048).valid, false);
  assert.equal(validateMemoryAllocation(1024, 99999).valid, false);
});

test('validateServerInstanceRecord, list report, mutation, and delete validators enforce schema', () => {
  const valid = validateServerInstanceRecord(makeValidRecord());
  assert.ok(valid);
  assert.equal(valid.lifecycleState, 'instance_created');

  assert.equal(
    validateServerInstanceRecord(makeValidRecord({ schemaVersion: 99 })),
    null,
  );
  assert.equal(
    validateServerInstanceRecord(makeValidRecord({ instanceId: '../escape' })),
    null,
  );
  assert.equal(
    validateServerInstanceRecord(makeValidRecord({ memoryMinMb: 8192, memoryMaxMb: 2048 })),
    null,
  );

  const listReport = validateServerInstancesListReport({
    instancesRoot: 'C:\\AppData\\instances',
    instances: [makeValidRecord()],
    corruptedEntries: [
      {
        folderName: 'inst_broken',
        instanceDirectory: 'C:\\AppData\\instances\\inst_broken',
        error: 'Corrupted JSON',
      },
    ],
  });
  assert.ok(listReport);
  assert.equal(listReport.corruptedEntries.length, 1);

  const mut = validateServerInstanceMutationResult({
    instance: makeValidRecord(),
    report: listReport,
  });
  assert.ok(mut);

  const del = validateDeleteServerInstanceResult({
    deletedInstanceId: 'inst_195a_001_0001',
    deletedName: 'Survival Realm',
    removedDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001',
    report: {
      instancesRoot: 'C:\\AppData\\instances',
      instances: [],
      corruptedEntries: [],
    },
  });
  assert.ok(del);
  assert.equal(isValidInstanceId('inst_195a_001_0001'), true);
  assert.equal(isValidInstanceId('.hidden'), false);
});

test('Stage 07 lifecycle formatting covers all 11 states and readable memory/path helpers', () => {
  assert.equal(INSTANCE_LIFECYCLE_STATES.length, 11);
  assert.equal(formatLifecycleStateLabel('instance_created'), 'Instance Created');
  assert.equal(formatLifecycleStateLabel('papermc_downloaded'), 'PaperMC Downloaded');
  assert.equal(formatLifecycleStateLabel('ready_to_start'), 'Ready to Start');
  assert.equal(formatLifecycleStateLabel('running'), 'Running');
  assert.equal(formatLifecycleStateLabel('failed'), 'Failed');
  for (const state of INSTANCE_LIFECYCLE_STATES) {
    assert.ok(formatLifecycleStateLabel(state).length > 0);
    assert.ok(formatLifecycleStateGuidance(state).length > 10);
  }
  assert.equal(isActiveServerLifecycleState('starting'), true);
  assert.equal(isActiveServerLifecycleState('running'), true);
  assert.equal(isActiveServerLifecycleState('stopping'), true);
  assert.equal(isActiveServerLifecycleState('stopped'), false);
  assert.equal(isActiveServerLifecycleState('ready_to_start'), false);
  assert.equal(MINECRAFT_EULA_URL, 'https://aka.ms/MinecraftEULA');
  assert.equal(formatMemoryAllocation(1024, 2048), '1024–2048 MiB (1.0–2.0 GiB)');
  assert.match(
    buildProposedInstancePathPreview('C:\\AppData\\instances', 'tauri-desktop'),
    /C:\\AppData\\instances\\inst_<generated-id>/,
  );
  assert.match(
    buildProposedInstancePathPreview(null, 'browser-preview'),
    /inside the desktop app/,
  );
});

test('Stage 06.2 B4/B5/B6/B8: partial Java tuple rejection, memory draft string parsing, and manual Java preservation', () => {
  // B4: partial Java tuple and WindowsApps alias rejected
  assert.equal(
    validateServerInstanceRecord(
      makeValidRecord({ selectedJavaPath: null, selectedJavaMajor: 21 }),
    ),
    null,
  );
  assert.equal(
    validateServerInstanceRecord(
      makeValidRecord({
        selectedJavaPath:
          'C:\\Users\\Owner\\AppData\\Local\\Microsoft\\WindowsApps\\java.exe',
      }),
    ),
    null,
  );

  // B8: memory draft strings handle empty and non-integer inputs cleanly
  assert.equal(parseAndValidateMemoryDraftStrings('', '2048').valid, false);
  assert.equal(parseAndValidateMemoryDraftStrings('1024', '').valid, false);
  assert.equal(parseAndValidateMemoryDraftStrings('1024.5', '2048').valid, false);
  assert.equal(parseAndValidateMemoryDraftStrings('4096', '2048').valid, false);
  assert.deepEqual(parseAndValidateMemoryDraftStrings('1024', '2048'), {
    valid: true,
    minMb: 1024,
    maxMb: 2048,
    error: null,
  });

  // B5: delayed compatibility recommendation replaces auto-fallback, never overrides manual selection
  const autoUpgraded = resolveWizardJavaSelection({
    currentSelectedJavaId: 'java-17',
    autoSelectedJavaId: 'java-17',
    javaManuallySelected: false,
    recommendedJavaId: 'java-21',
    firstValidJavaId: 'java-17',
  });
  assert.equal(autoUpgraded.selectedJavaId, 'java-21');

  const manualPreserved = resolveWizardJavaSelection({
    currentSelectedJavaId: null,
    autoSelectedJavaId: null,
    javaManuallySelected: true,
    recommendedJavaId: 'java-21',
    firstValidJavaId: 'java-17',
  });
  assert.equal(manualPreserved.selectedJavaId, null);

  // B6: recoverableRollback flag validated
  const reportWithRollback = validateServerInstancesListReport({
    instancesRoot: 'C:\\AppData\\instances',
    instances: [],
    corruptedEntries: [
      {
        folderName: 'inst_broken_rb',
        instanceDirectory: 'C:\\AppData\\instances\\inst_broken_rb',
        error: 'Missing instance.json',
        recoverableRollback: true,
      },
    ],
  });
  assert.equal(reportWithRollback?.corruptedEntries[0].recoverableRollback, true);
});

test('Stage 07 validators verify download progress, lifecycle snapshot, and console output payloads', () => {
  assert.equal(isActivePaperDownloadPhase('downloading'), true);
  assert.equal(isActivePaperDownloadPhase('verifying'), true);
  assert.equal(isActivePaperDownloadPhase('installing'), true);
  assert.equal(isActivePaperDownloadPhase('completed'), false);
  assert.equal(isActivePaperDownloadPhase('cancelled'), false);

  const dl = validatePaperDownloadProgress({
    operationId: 'dl_1',
    instanceId: 'inst_195a_001_0001',
    minecraftVersion: '1.21.11',
    buildId: 102,
    fileName: 'paper-1.21.11-102.jar',
    phase: 'downloading',
    bytesDownloaded: 1024,
    totalBytes: 50000,
    message: 'Downloading...',
    verificationSummary: null,
    errorDetail: null,
    updatedAtEpochMs: 1734000000000,
  });
  assert.ok(dl);
  assert.equal(dl.phase, 'downloading');
  assert.equal(validatePaperDownloadProgress({ buildId: 0 }), null);

  const snap = validateInstanceLifecycleSnapshot({
    instanceId: 'inst_195a_001_0001',
    lifecycleState: 'ready_to_start',
    installedJarName: 'paper-1.21.11-102.jar',
    installedPaperVersion: '1.21.11',
    installedPaperBuildId: 102,
    installedJarSha256: 'a'.repeat(64),
    installedJarVerified: true,
    jarVerificationNote: 'SHA-256 verified.',
    eulaStatus: 'accepted',
    eulaUrl: MINECRAFT_EULA_URL,
    eulaAcceptedAtEpochMs: 1734000000000,
    serverInitialized: true,
    serverPropertiesExists: true,
    javaPreflight: {
      valid: true,
      compatible: true,
      requiredMinimumJava: 21,
      documentedRecommendedJava: 21,
      selectedJavaMajor: 21,
      selectedJavaPath: 'C:\\Java\\21\\bin\\java.exe',
      detectedActualMajor: 21,
      summary: 'Java 21 verified.',
      guidance: null,
    },
    processRunning: false,
    processPid: null,
    stopTimedOut: false,
    canDownload: true,
    canAcceptEula: false,
    canInitialize: false,
    canStart: true,
    canStop: false,
    canForceStop: false,
    lastExitCode: null,
    lastError: null,
    blockingReason: null,
  });
  assert.ok(snap);
  assert.equal(snap.canStart, true);

  assert.equal(
    validateInstanceLifecycleSnapshot({
      instanceId: '../escape',
      lifecycleState: 'ready_to_start',
    }),
    null,
  );

  const consoleRep = validateConsoleOutputReport({
    instanceId: 'inst_195a_001_0001',
    lifecycleState: 'running',
    processRunning: true,
    processPid: 4321,
    stopTimedOut: false,
    lastExitCode: null,
    lastError: null,
    lines: [
      {
        seq: 1,
        timestampEpochMs: 1734000001000,
        stream: 'stdout',
        line: '[Server thread/INFO]: Done (2.104s)! For help, type "help"',
      },
      {
        seq: 2,
        timestampEpochMs: 1734000002000,
        stream: 'stderr',
        line: 'Warning sample',
      },
    ],
  });
  assert.ok(consoleRep);
  assert.equal(consoleRep.lines.length, 2);
  assert.equal(
    validateConsoleOutputReport({
      instanceId: 'inst_195a_001_0001',
      lifecycleState: 'running',
      processRunning: true,
      processPid: 4321,
      stopTimedOut: false,
      lastExitCode: null,
      lastError: null,
      lines: [{ seq: 1, timestampEpochMs: 10, stream: 'bogus', line: 'x' }],
    }),
    null,
  );
});

test('validateServerInstanceRecord defaults missing startup fields and rejects invalid combinations', () => {
  const legacy = {
    schemaVersion: 1,
    instanceId: 'inst_195a_001_0002',
    name: 'Legacy Realm',
    minecraftVersion: '1.21.4',
    serverSoftware: 'papermc',
    paperBuildId: 120,
    selectedJavaId: null,
    selectedJavaPath: null,
    selectedJavaMajor: null,
    memoryMinMb: 1024,
    memoryMaxMb: 2048,
    lifecycleState: 'instance_created',
    instanceDirectory: 'C:\\AppData\\instances\\inst_195a_001_0002',
    serverDirectory: 'C:\\AppData\\instances\\inst_195a_001_0002\\server',
    logsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0002\\logs',
    backupsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0002\\backups',
    createdAtEpochMs: 1734000000000,
    updatedAtEpochMs: 1734000000000,
  };
  const parsedLegacy = validateServerInstanceRecord(legacy);
  assert.ok(parsedLegacy);
  assert.equal(parsedLegacy.startupPreset, 'conservative');
  assert.deepEqual(parsedLegacy.jvmArgs, []);

  assert.equal(
    validateServerInstanceRecord({ ...legacy, startupPreset: 'bogus' }),
    null,
  );
  assert.equal(
    validateServerInstanceRecord({
      ...legacy,
      startupPreset: 'balanced',
      jvmArgs: ['-XX:+UseZGC'],
    }),
    null,
  );
  assert.ok(
    validateServerInstanceRecord({
      ...legacy,
      startupPreset: 'custom',
      jvmArgs: ['-XX:+UseG1GC'],
    }),
  );
});

test('Stage 10 lifecycle and console validators handle readiness, timeout, unexpected exit, restart required, and reject malformed values', () => {
  const baseSnap = {
    instanceId: 'inst_195a_001_0003',
    lifecycleState: 'starting',
    installedJarName: 'paper-1.21.11-102.jar',
    installedPaperVersion: '1.21.11',
    installedPaperBuildId: 102,
    installedJarSha256: 'b'.repeat(64),
    installedJarVerified: true,
    jarVerificationNote: 'SHA-256 verified.',
    eulaStatus: 'accepted',
    eulaUrl: MINECRAFT_EULA_URL,
    eulaAcceptedAtEpochMs: 1734000000000,
    serverInitialized: true,
    serverPropertiesExists: true,
    javaPreflight: {
      valid: true,
      compatible: true,
      requiredMinimumJava: 21,
      documentedRecommendedJava: 21,
      selectedJavaMajor: 21,
      selectedJavaPath: 'C:\\Java\\21\\bin\\java.exe',
      detectedActualMajor: 21,
      summary: 'Java 21 verified.',
      guidance: null,
    },
    processRunning: true,
    processPid: 8888,
    stopTimedOut: false,
    canDownload: false,
    canAcceptEula: false,
    canInitialize: false,
    canStart: false,
    canStop: true,
    canForceStop: true,
    lastExitCode: null,
    lastError: null,
    blockingReason: null,
  };

  // Legacy snapshot omitting Stage 10 optional fields gets safe defaults
  const legacyParsed = validateInstanceLifecycleSnapshot(baseSnap);
  assert.ok(legacyParsed);
  assert.equal(legacyParsed.readinessState, 'starting');
  assert.equal(legacyParsed.readinessTimedOut, false);
  assert.equal(legacyParsed.readinessTimeoutSecs, 120);
  assert.equal(legacyParsed.unexpectedExit, false);
  assert.equal(legacyParsed.restartRequired, false);
  assert.equal(legacyParsed.restartRequiredReason, null);
  assert.deepEqual(legacyParsed.effectiveLaunchArgs, []);

  // Full Stage 10 snapshot with readiness timeout + restart required + launch args
  const fullParsed = validateInstanceLifecycleSnapshot({
    ...baseSnap,
    readinessState: 'unknown_timed_out',
    readinessTimedOut: true,
    readinessTimeoutSecs: 120,
    startupElapsedMs: 125400,
    unexpectedExit: false,
    restartRequired: true,
    restartRequiredReason:
      'Startup settings changed since launch (minimum RAM (1024 MB -> 1536 MB)). Restart the server to apply them.',
    effectiveLaunchArgs: ['-Xms1024M', '-Xmx2048M', '-jar', 'paper-1.21.11-102.jar', 'nogui'],
  });
  assert.ok(fullParsed);
  assert.equal(fullParsed.readinessState, 'unknown_timed_out');
  assert.equal(fullParsed.readinessTimedOut, true);
  assert.equal(fullParsed.startupElapsedMs, 125400);
  assert.equal(fullParsed.restartRequired, true);
  assert.equal(fullParsed.effectiveLaunchArgs?.length, 5);

  // Reject malformed Stage 10 fields
  assert.equal(
    validateInstanceLifecycleSnapshot({ ...baseSnap, readinessState: 'bogus_state' }),
    null,
  );
  assert.equal(
    validateInstanceLifecycleSnapshot({ ...baseSnap, readinessTimedOut: 'yes' }),
    null,
  );
  assert.equal(
    validateInstanceLifecycleSnapshot({ ...baseSnap, startupElapsedMs: -1 }),
    null,
  );
  assert.equal(
    validateInstanceLifecycleSnapshot({ ...baseSnap, effectiveLaunchArgs: [123] }),
    null,
  );

  // Console report Stage 10 fields + rejection
  const consoleWithUnexpected = validateConsoleOutputReport({
    instanceId: 'inst_195a_001_0003',
    lifecycleState: 'failed',
    processRunning: false,
    processPid: null,
    stopTimedOut: false,
    readinessState: 'failed',
    readinessTimedOut: false,
    unexpectedExit: true,
    lastExitCode: 0,
    lastError: 'Exited with code 0 before confirming readiness.',
    lines: [],
  });
  assert.ok(consoleWithUnexpected);
  assert.equal(consoleWithUnexpected.readinessState, 'failed');
  assert.equal(consoleWithUnexpected.unexpectedExit, true);

  assert.equal(
    validateConsoleOutputReport({
      instanceId: 'inst_195a_001_0003',
      lifecycleState: 'running',
      processRunning: true,
      processPid: 100,
      stopTimedOut: false,
      readinessState: 'invalid',
      lastExitCode: null,
      lastError: null,
      lines: [],
    }),
    null,
  );
});

test('s16 validatePaperDownloadProgress sanitizes errorDetail before returning to UI', () => {
  const progress = validatePaperDownloadProgress({
    operationId: 'paperdl_1',
    instanceId: 'inst_195a_001_0003',
    minecraftVersion: '1.21.4',
    buildId: 120,
    fileName: 'paper-1.21.4-120.jar',
    phase: 'failed',
    bytesDownloaded: 1024,
    totalBytes: 4096,
    message: 'PaperMC download or verification failed.',
    verificationSummary: null,
    errorDetail: 'HTTP 401 with Authorization: Bearer secret.jwt.token',
    updatedAtEpochMs: 1734000000000,
  });
  assert.ok(progress);
  assert.doesNotMatch(progress.errorDetail ?? '', /secret\.jwt\.token/);
  assert.match(progress.errorDetail ?? '', /\[REDACTED\]/);
});
