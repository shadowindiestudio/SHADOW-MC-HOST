import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ServerConfigurationView } from './ServerConfigurationView';
import { getSectionById } from '../lib/navigation';
import { ServerInstanceRecord } from '../lib/instances';
import { ServerInstancesState } from '../lib/tauriBridge';

const SAMPLE_INSTANCE: ServerInstanceRecord = {
  schemaVersion: 1,
  instanceId: 'inst-alpha',
  name: 'Alpha Survival',
  minecraftVersion: '1.21.4',
  serverSoftware: 'papermc',
  paperBuildId: 120,
  selectedJavaId: 'java-21',
  selectedJavaPath: 'C:\\Java21\\bin\\java.exe',
  selectedJavaMajor: 21,
  memoryMinMb: 2048,
  memoryMaxMb: 4096,
  lifecycleState: 'running',
  instanceDirectory: 'C:\\AppData\\instances\\inst-alpha',
  serverDirectory: 'C:\\AppData\\instances\\inst-alpha\\server',
  logsDirectory: 'C:\\AppData\\instances\\inst-alpha\\logs',
  backupsDirectory: 'C:\\AppData\\instances\\inst-alpha\\backups',
  createdAtEpochMs: 1735000000000,
  updatedAtEpochMs: 1735000000000,
};

function render(
  instancesState: ServerInstancesState,
  selectedInstanceId: string | null,
): string {
  return renderToStaticMarkup(
    React.createElement(ServerConfigurationView, {
      section: getSectionById('configuration'),
      instancesState,
      selectedInstanceId,
      configState: {
        mode: instancesState.mode,
        loading: false,
        snapshot: null,
        error: null,
      },
      startupConfigState: {
        mode: instancesState.mode,
        loading: false,
        snapshot: null,
        error: null,
      },
      onSelectInstance: () => {},
      onReloadConfig: () => {},
      onSaveConfig: async () => {},
      onRestoreConfigBackup: async () => {},
      onReloadStartupConfig: () => {},
      onSaveStartupConfig: async () => {},
      onOpenInstances: () => {},
    }),
  );
}

test('ServerConfigurationView renders honest empty state when no instance exists', () => {
  const html = render(
    {
      mode: 'browser-preview',
      loading: false,
      mutating: false,
      report: null,
      error: null,
    },
    null,
  );
  assert.match(html, /Server Configuration/i);
  assert.match(html, /Browser Preview Mode/i);
  assert.match(html, /No server instance selected/i);
  assert.match(html, /Go to Server Instances/);
});

test('ServerConfigurationView reuses ServerConfigPanel for selected running instance with restart warning', () => {
  const html = render(
    {
      mode: 'tauri-desktop',
      loading: false,
      mutating: false,
      report: {
        instancesRoot: 'C:\\AppData\\instances',
        instances: [SAMPLE_INSTANCE],
        corruptedEntries: [],
      },
      error: null,
    },
    'inst-alpha',
  );
  assert.match(html, /Alpha Survival/);
  assert.match(html, /PaperMC 1\.21\.4/);
  assert.match(html, /This server is currently active/i);
  assert.match(html, /Restart required:/i);
  assert.match(html, /Stopped only: backup restore/i);
  // Confirms reused ServerConfigPanel tabs render directly.
  assert.match(html, /Beginner Settings/i);
  assert.match(html, /Advanced/i);
  assert.match(html, /Startup/i);
});
