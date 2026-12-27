import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CONSOLE_COMMAND_LEN,
  filterConsoleLines,
  filterPlainLogLines,
  mergeIncrementalConsoleReport,
  validateConsoleCommandClient,
  validateLogFileNameClient,
} from './console';
import { ConsoleOutputReport } from './instances';
import {
  fetchInstanceConsoleOutput,
  fetchInstanceLogFiles,
  readInstanceLogFile,
  sendServerConsoleCommand,
} from './tauriBridge';

const INST_A = 'inst_195a_011_0001';
const INST_B = 'inst_195a_011_0002';

function makeReport(overrides: Partial<ConsoleOutputReport> = {}): ConsoleOutputReport {
  return {
    instanceId: INST_A,
    lifecycleState: 'running',
    processRunning: true,
    processPid: 1234,
    stopTimedOut: false,
    readinessState: 'ready',
    readinessTimedOut: false,
    unexpectedExit: false,
    lastExitCode: null,
    lastError: null,
    runId: 10,
    latestSeq: 2,
    oldestSeq: 1,
    truncatedCount: 0,
    bufferCapacity: 1000,
    isIncremental: false,
    gapDetected: false,
    stdinAvailable: true,
    hasInMemoryBuffer: true,
    lines: [
      { seq: 1, timestampEpochMs: 1000, stream: 'system', line: 'Starting PaperMC' },
      { seq: 2, timestampEpochMs: 2000, stream: 'stdout', line: '\x1b[32mDone (3.2s)!\x1b[0m' },
    ],
    ...overrides,
  };
}

test('validateConsoleCommandClient enforces single-line, control-free, bounded commands', () => {
  assert.deepEqual(validateConsoleCommandClient('  list  '), {
    valid: true,
    command: 'list',
  });
  assert.equal(validateConsoleCommandClient('').valid, false);
  assert.equal(validateConsoleCommandClient('   ').valid, false);
  assert.equal(validateConsoleCommandClient('say hi\nstop').valid, false);
  assert.equal(validateConsoleCommandClient('say hi\rstop').valid, false);
  assert.equal(validateConsoleCommandClient('say\0hi').valid, false);
  assert.equal(validateConsoleCommandClient('say\x07hi').valid, false);
  assert.equal(
    validateConsoleCommandClient('a'.repeat(MAX_CONSOLE_COMMAND_LEN + 1)).valid,
    false,
  );
  // Multi-byte UTF-8 exceeding byte cap rejected even when char count < 512.
  assert.equal(validateConsoleCommandClient('é'.repeat(260)).valid, false);
});

test('filterConsoleLines and filterPlainLogLines search case-insensitively across ANSI sequences', () => {
  const report = makeReport({
    lines: [
      { seq: 1, timestampEpochMs: 1000, stream: 'system', line: 'Launched server' },
      { seq: 2, timestampEpochMs: 2000, stream: 'stdout', line: '\x1b[32mDone\x1b[0m (2.1s)!' },
      { seq: 3, timestampEpochMs: 3000, stream: 'stderr', line: 'WARN: Memory pressure' },
    ],
  });

  const matchAnsi = filterConsoleLines(report.lines, 'done', 'all');
  assert.equal(matchAnsi.matchCount, 1);
  assert.equal(matchAnsi.totalCount, 3);
  assert.equal(matchAnsi.matches[0].seq, 2);

  const stderrOnly = filterConsoleLines(report.lines, '', 'stderr');
  assert.equal(stderrOnly.matchCount, 1);
  assert.equal(stderrOnly.matches[0].seq, 3);

  const noMatch = filterConsoleLines(report.lines, 'nonexistent_token', 'all');
  assert.equal(noMatch.matchCount, 0);
  // Underlying buffer preserved.
  assert.equal(report.lines.length, 3);

  const plainFilter = filterPlainLogLines(['\x1b[31mError\x1b[0m here', 'Normal line'], 'error');
  assert.equal(plainFilter.matchCount, 1);
  assert.equal(plainFilter.matches[0].index, 0);
});

test('mergeIncrementalConsoleReport handles deltas, dedupe, gaps, run changes, and instance isolation', () => {
  const initial = makeReport();
  const delta = makeReport({
    isIncremental: true,
    latestSeq: 4,
    lines: [
      { seq: 2, timestampEpochMs: 2000, stream: 'stdout', line: '\x1b[32mDone (3.2s)!\x1b[0m' },
      { seq: 3, timestampEpochMs: 3000, stream: 'stdout', line: 'Player joined' },
      { seq: 4, timestampEpochMs: 4000, stream: 'stderr', line: 'Minor warning' },
    ],
  });
  const merged = mergeIncrementalConsoleReport(initial, delta);
  assert.deepEqual(
    merged.lines.map((l) => l.seq),
    [1, 2, 3, 4],
  );

  // Gap forces replacement with surviving buffer from incoming report.
  const gap = makeReport({
    isIncremental: false,
    gapDetected: true,
    truncatedCount: 15,
    oldestSeq: 16,
    latestSeq: 17,
    lines: [
      { seq: 16, timestampEpochMs: 16000, stream: 'stdout', line: 'Surviving 16' },
      { seq: 17, timestampEpochMs: 17000, stream: 'stdout', line: 'Surviving 17' },
    ],
  });
  const afterGap = mergeIncrementalConsoleReport(merged, gap);
  assert.deepEqual(
    afterGap.lines.map((l) => l.seq),
    [16, 17],
  );
  assert.equal(afterGap.truncatedCount, 15);

  // Run change never mixes lines from old run.
  const newRun = makeReport({
    runId: 11,
    isIncremental: true,
    gapDetected: false,
    latestSeq: 1,
    lines: [{ seq: 1, timestampEpochMs: 50000, stream: 'system', line: 'New run start' }],
  });
  const afterRunSwitch = mergeIncrementalConsoleReport(afterGap, newRun);
  assert.deepEqual(
    afterRunSwitch.lines.map((l) => l.line),
    ['New run start'],
  );

  // Switching instance never mixes output.
  const otherInstance = makeReport({
    instanceId: INST_B,
    isIncremental: true,
    lines: [{ seq: 1, timestampEpochMs: 60000, stream: 'stdout', line: 'Instance B line' }],
  });
  const switched = mergeIncrementalConsoleReport(afterRunSwitch, otherInstance);
  assert.equal(switched.instanceId, INST_B);
  assert.deepEqual(
    switched.lines.map((l) => l.line),
    ['Instance B line'],
  );
});

test('validateLogFileNameClient rejects path traversal and unsupported extensions', () => {
  assert.equal(validateLogFileNameClient('latest.log'), true);
  assert.equal(validateLogFileNameClient('2026-12-27-1.log.gz'), true);
  assert.equal(validateLogFileNameClient('../server.properties'), false);
  assert.equal(validateLogFileNameClient('sub/latest.log'), false);
  assert.equal(validateLogFileNameClient('sub\\latest.log'), false);
  assert.equal(validateLogFileNameClient('notes.txt'), false);
  assert.equal(validateLogFileNameClient('C:latest.log'), false);
});

test('Stage 11 IPC helpers stay honest in preview and pass cursor/command/log payloads in Tauri', async () => {
  const previewAdapter = { isTauri: () => false, invokeCmd: async () => { throw new Error('must not call'); } };
  const previewCmd = await sendServerConsoleCommand(INST_A, 'list', 10, previewAdapter);
  assert.equal(previewCmd.mode, 'browser-preview');
  assert.equal(previewCmd.result, null);
  assert.equal(previewCmd.error?.code, 'UNAVAILABLE');

  const previewLogs = await fetchInstanceLogFiles(INST_A, previewAdapter);
  assert.equal(previewLogs.report?.logsDirExists, false);
  assert.deepEqual(previewLogs.report?.files, []);

  const previewRead = await readInstanceLogFile(
    { instanceId: INST_A, fileName: 'latest.log' },
    previewAdapter,
  );
  assert.equal(previewRead.error?.code, 'UNAVAILABLE');

  const calls: Array<{ cmd: string; args: unknown }> = [];
  const tauriAdapter = {
    isTauri: () => true,
    invokeCmd: async (cmd: string, args?: unknown) => {
      calls.push({ cmd, args });
      if (cmd === 'get_instance_console_output') {
        return makeReport({ isIncremental: true, lines: [] });
      }
      if (cmd === 'send_server_command') {
        return {
          instanceId: INST_A,
          runId: 10,
          command: 'list',
          acceptedAtEpochMs: 12345,
          bytesWritten: 5,
        };
      }
      if (cmd === 'list_instance_log_files') {
        return {
          instanceId: INST_A,
          logsDirExists: true,
          truncatedList: false,
          files: [
            {
              fileName: 'latest.log',
              sizeBytes: 256,
              modifiedAtEpochMs: 1000,
              compressed: false,
              readable: true,
              note: null,
            },
          ],
        };
      }
      if (cmd === 'read_instance_log_file') {
        return {
          instanceId: INST_A,
          fileName: 'latest.log',
          fileSizeBytes: 256,
          modifiedAtEpochMs: 1000,
          startByteOffset: 0,
          endByteOffset: 256,
          hasOlder: false,
          hasNewer: false,
          truncatedFile: false,
          compressed: false,
          partialLineAtEnd: false,
          readMode: 'tail',
          lines: ['[12:00:00 INFO]: Hello'],
        };
      }
      throw new Error(`Unexpected command ${cmd}`);
    },
  };

  const conRes = await fetchInstanceConsoleOutput(INST_A, tauriAdapter, {
    sinceSeq: 2,
    runId: 10,
  });
  assert.equal(conRes.error, null);
  assert.equal(conRes.report?.isIncremental, true);
  assert.deepEqual(calls[0], {
    cmd: 'get_instance_console_output',
    args: { input: { instanceId: INST_A, sinceSeq: 2, runId: 10 } },
  });

  const cmdRes = await sendServerConsoleCommand(INST_A, 'list', 10, tauriAdapter);
  assert.equal(cmdRes.error, null);
  assert.equal(cmdRes.result?.bytesWritten, 5);

  const listRes = await fetchInstanceLogFiles(INST_A, tauriAdapter);
  assert.equal(listRes.report?.files.length, 1);

  const readRes = await readInstanceLogFile(
    { instanceId: INST_A, fileName: 'latest.log', offsetBytes: 0, maxLines: 50 },
    tauriAdapter,
  );
  assert.equal(readRes.report?.lines[0], '[12:00:00 INFO]: Hello');
});

test('Stage 11.1: validates log filenames strictly and dedupes/updates metadata on non-incremental merge', () => {
  assert.equal(validateLogFileNameClient(' latest.log '), false);
  assert.equal(validateLogFileNameClient('CON.log'), false);
  assert.equal(validateLogFileNameClient('aux.log.gz'), false);
  assert.equal(validateLogFileNameClient('COM1.log'), false);
  assert.equal(validateLogFileNameClient('LPT9.extra.log'), false);
  assert.equal(validateLogFileNameClient('bad..log'), false);
  assert.equal(validateLogFileNameClient('bad .log'), false);
  assert.equal(validateLogFileNameClient('bad\u202e.log'), false);
  assert.equal(validateLogFileNameClient('bad\u009b.log'), false);
  assert.equal(validateLogFileNameClient('console.log'), true);

  // Non-incremental merge deduplicates duplicate seq values, trims to capacity, and recomputes bounds.
  const lines = [
    { seq: 5, timestampEpochMs: 5, stream: 'stdout' as const, line: 'L5' },
    { seq: 2, timestampEpochMs: 2, stream: 'stdout' as const, line: 'L2' },
    { seq: 2, timestampEpochMs: 2, stream: 'stdout' as const, line: 'L2-dup' },
    { seq: 3, timestampEpochMs: 3, stream: 'stdout' as const, line: 'L3' },
    { seq: 4, timestampEpochMs: 4, stream: 'stdout' as const, line: 'L4' },
  ];
  const incoming = makeReport({
    isIncremental: false,
    bufferCapacity: 3,
    oldestSeq: 1,
    latestSeq: 5,
    truncatedCount: 1,
    lines,
  });
  const merged = mergeIncrementalConsoleReport(null, incoming);
  assert.deepEqual(
    merged.lines.map((l) => l.seq),
    [3, 4, 5],
  );
  assert.equal(merged.oldestSeq, 3);
  assert.equal(merged.latestSeq, 5);
  assert.equal(merged.truncatedCount, 2);
});

