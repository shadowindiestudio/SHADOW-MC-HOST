import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ServerConsoleView } from './ServerConsoleView';
import { getSectionById } from '../lib/navigation';
import { ServerInstanceRecord } from '../lib/instances';
import {
  InstanceConsoleState,
  InstanceLifecycleStateBundle,
  InstanceLogContentState,
  InstanceLogFilesState,
  ServerInstancesState,
} from '../lib/tauriBridge';

const SAMPLE_INSTANCE: ServerInstanceRecord = {
  schemaVersion: 1,
  instanceId: 'inst_195a_011_0001',
  name: 'Survival Realm',
  minecraftVersion: '1.21.11',
  serverSoftware: 'papermc',
  paperBuildId: 133,
  selectedJavaId: 'jdk-21',
  selectedJavaPath: 'C:\\Java\\jdk-21\\bin\\java.exe',
  selectedJavaMajor: 21,
  memoryMinMb: 1024,
  memoryMaxMb: 2048,
  startupPreset: 'balanced',
  jvmArgs: [],
  instanceDirectory: 'C:\\AppData\\instances\\inst_195a_011_0001',
  serverDirectory: 'C:\\AppData\\instances\\inst_195a_011_0001\\server',
  logsDirectory: 'C:\\AppData\\instances\\inst_195a_011_0001\\logs',
  backupsDirectory: 'C:\\AppData\\instances\\inst_195a_011_0001\\backups',
  createdAtEpochMs: 1000,
  updatedAtEpochMs: 1000,
  lifecycleState: 'running',
};

const EMPTY_LOG_FILES: InstanceLogFilesState = {
  mode: 'tauri-desktop',
  loading: false,
  report: null,
  error: null,
};

const EMPTY_LOG_CONTENT: InstanceLogContentState = {
  mode: 'tauri-desktop',
  loading: false,
  report: null,
  error: null,
};

const NOOP = () => {};

test('ServerConsoleView renders honest Browser Preview empty state without fake output', () => {
  const section = getSectionById('console');
  const instancesState: ServerInstancesState = {
    mode: 'browser-preview',
    loading: false,
    mutating: false,
    report: {
      instancesRoot: 'Browser Preview Session',
      instances: [SAMPLE_INSTANCE],
      corruptedEntries: [],
    },
    error: null,
  };
  const lifecycleState: InstanceLifecycleStateBundle = {
    mode: 'browser-preview',
    loading: false,
    mutating: false,
    snapshot: null,
    error: null,
  };
  const consoleState: InstanceConsoleState = {
    mode: 'browser-preview',
    loading: false,
    report: null,
    error: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(ServerConsoleView, {
      section,
      instancesState,
      selectedInstanceId: SAMPLE_INSTANCE.instanceId,
      lifecycleState,
      consoleState,
      logFilesState: { ...EMPTY_LOG_FILES, mode: 'browser-preview' },
      logContentState: { ...EMPTY_LOG_CONTENT, mode: 'browser-preview' },
      onSelectInstance: NOOP,
      onStartServer: async () => {},
      onStopServer: async () => {},
      onForceStopServer: async () => {},
      onRefreshConsole: NOOP,
      onSendCommand: async () => ({
        mode: 'browser-preview' as const,
        result: null,
        error: null,
      }),
      onRefreshLogFiles: NOOP,
      onReadLogFile: NOOP,
      onOpenInstances: NOOP,
    }),
  );

  assert.match(html, /Browser Preview Mode/);
  assert.match(html, /No console output is simulated/);
  assert.match(html, /managed stdin pipe — not an OS terminal/);
  assert.match(html, /Pause Display/);
  assert.match(html, /Clear View/);
});

test('ServerConsoleView renders ANSI colors safely, escapes HTML tags, and shows truncation notice', () => {
  const section = getSectionById('console');
  const instancesState: ServerInstancesState = {
    mode: 'tauri-desktop',
    loading: false,
    mutating: false,
    report: {
      instancesRoot: 'C:\\AppData\\instances',
      instances: [SAMPLE_INSTANCE],
      corruptedEntries: [],
    },
    error: null,
  };
  const lifecycleState: InstanceLifecycleStateBundle = {
    mode: 'tauri-desktop',
    loading: false,
    mutating: false,
    snapshot: null,
    error: null,
  };
  const consoleState: InstanceConsoleState = {
    mode: 'tauri-desktop',
    loading: false,
    error: null,
    report: {
      instanceId: SAMPLE_INSTANCE.instanceId,
      lifecycleState: 'running',
      processRunning: true,
      processPid: 4321,
      stopTimedOut: false,
      readinessState: 'ready',
      readinessTimedOut: false,
      unexpectedExit: false,
      lastExitCode: null,
      lastError: null,
      runId: 7,
      latestSeq: 1012,
      oldestSeq: 13,
      truncatedCount: 12,
      bufferCapacity: 1000,
      isIncremental: false,
      gapDetected: false,
      stdinAvailable: true,
      hasInMemoryBuffer: true,
      lines: [
        {
          seq: 1010,
          timestampEpochMs: new Date(2026, 11, 27, 12, 0, 1).getTime(),
          stream: 'system',
          line: 'Launched PaperMC process.',
        },
        {
          seq: 1011,
          timestampEpochMs: new Date(2026, 11, 27, 12, 0, 2).getTime(),
          stream: 'stdout',
          line: '\x1b[32mDone (4.1s)!\x1b[0m <script>alert(1)</script>',
        },
        {
          seq: 1012,
          timestampEpochMs: new Date(2026, 11, 27, 12, 0, 3).getTime(),
          stream: 'stderr',
          line: 'WARN: Sample warning line',
        },
      ],
    },
  };

  const html = renderToStaticMarkup(
    React.createElement(ServerConsoleView, {
      section,
      instancesState,
      selectedInstanceId: SAMPLE_INSTANCE.instanceId,
      lifecycleState,
      consoleState,
      logFilesState: EMPTY_LOG_FILES,
      logContentState: EMPTY_LOG_CONTENT,
      onSelectInstance: NOOP,
      onStartServer: async () => {},
      onStopServer: async () => {},
      onForceStopServer: async () => {},
      onRefreshConsole: NOOP,
      onSendCommand: async () => ({
        mode: 'tauri-desktop' as const,
        result: null,
        error: null,
      }),
      onRefreshLogFiles: NOOP,
      onReadLogFile: NOOP,
      onOpenInstances: NOOP,
    }),
  );

  assert.match(html, /Run #7/);
  assert.match(html, /PID 4321/);
  assert.match(html, /\[SYSTEM\]/);
  assert.match(html, /\[STDOUT\]/);
  assert.match(html, /\[STDERR\]/);
  assert.match(html, /12:00:02/);
  // ANSI green color applied as inline React span style, never raw escape code.
  assert.match(html, /color:#3FB950/);
  assert.doesNotMatch(html, /\x1b\[32m/);
  // Script tags escaped safely — never injected as executable HTML.
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  // Truncation notice displayed honestly.
  assert.match(html, /12 removed during this run/);
  assert.match(html, /Open Historical Logs/);
});

test('ServerConsoleView clearly labels retained stopped output as non-live and disables command input', () => {
  const section = getSectionById('console');
  const instancesState: ServerInstancesState = {
    mode: 'tauri-desktop',
    loading: false,
    mutating: false,
    report: {
      instancesRoot: 'C:\\AppData\\instances',
      instances: [{ ...SAMPLE_INSTANCE, lifecycleState: 'stopped' }],
      corruptedEntries: [],
    },
    error: null,
  };
  const html = renderToStaticMarkup(
    React.createElement(ServerConsoleView, {
      section,
      instancesState,
      selectedInstanceId: SAMPLE_INSTANCE.instanceId,
      lifecycleState: {
        mode: 'tauri-desktop',
        loading: false,
        mutating: false,
        snapshot: null,
        error: null,
      },
      consoleState: {
        mode: 'tauri-desktop',
        loading: false,
        error: null,
        report: {
          instanceId: SAMPLE_INSTANCE.instanceId,
          lifecycleState: 'stopped',
          processRunning: false,
          processPid: null,
          stopTimedOut: false,
          readinessState: 'not_running',
          readinessTimedOut: false,
          unexpectedExit: false,
          lastExitCode: 0,
          lastError: null,
          runId: 3,
          latestSeq: 1,
          oldestSeq: 1,
          truncatedCount: 0,
          bufferCapacity: 1000,
          isIncremental: false,
          gapDetected: false,
          stdinAvailable: false,
          hasInMemoryBuffer: true,
          lines: [
            {
              seq: 1,
              timestampEpochMs: 1000,
              stream: 'system',
              line: 'Server stopped cleanly.',
            },
          ],
        },
      },
      logFilesState: EMPTY_LOG_FILES,
      logContentState: EMPTY_LOG_CONTENT,
      onSelectInstance: NOOP,
      onStartServer: async () => {},
      onStopServer: async () => {},
      onForceStopServer: async () => {},
      onRefreshConsole: NOOP,
      onSendCommand: async () => ({
        mode: 'tauri-desktop' as const,
        result: null,
        error: null,
      }),
      onRefreshLogFiles: NOOP,
      onReadLogFile: NOOP,
      onOpenInstances: NOOP,
    }),
  );

  assert.match(html, /This output is not live/);
  assert.match(html, /Server is not running\. Start the server before sending console commands\./);
});
