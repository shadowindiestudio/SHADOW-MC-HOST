import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StartupSettingsSection } from './StartupSettingsSection';
import {
  BALANCED_PRESET_FLAGS,
  DEFAULT_PRESET_DESCRIPTORS,
  InstanceStartupConfigSnapshot,
} from '../lib/startupConfig';

const SAMPLE_SNAPSHOT: InstanceStartupConfigSnapshot = {
  instanceId: 'inst_startup_ui',
  instanceName: 'Survival Hub',
  memoryMinMb: 2048,
  memoryMaxMb: 6144,
  startupPreset: 'balanced',
  jvmArgs: [],
  effectiveJvmArgs: [...BALANCED_PRESET_FLAGS],
  effectiveLaunchArgs: [
    '-Xms2048M',
    '-Xmx6144M',
    ...BALANCED_PRESET_FLAGS,
    '-jar',
    'paper-1.21.4-120.jar',
    'nogui',
  ],
  selectedJavaId: 'java_21',
  selectedJavaPath: 'C:\\Program Files\\Eclipse Adoptium\\jdk-21\\bin\\java.exe',
  selectedJavaMajor: 21,
  serverJarName: 'paper-1.21.4-120.jar',
  serverRunning: false,
  hostMemory: {
    totalMb: 16384,
    availableMb: 10240,
    source: 'Windows GlobalMemoryStatusEx',
  },
  presets: DEFAULT_PRESET_DESCRIPTORS.map((p) => ({ ...p, flags: [...p.flags] })),
  updatedAtEpochMs: 1734000000000,
};

test('StartupSettingsSection stays honest in browser preview', () => {
  const html = renderToStaticMarkup(
    React.createElement(StartupSettingsSection, {
      mode: 'browser-preview',
      instanceId: 'inst_startup_ui',
      instanceName: 'Survival Hub',
      serverRunning: false,
      startupState: { mode: 'browser-preview', loading: false, snapshot: null, error: null },
      onReloadStartupConfig: () => {},
      onSaveStartupConfig: async () => {},
    }),
  );

  assert.match(html, /Startup &amp; Memory Settings Require Desktop Runtime/);
  assert.match(html, /never modifies instance files or simulates native memory detection/);
  assert.doesNotMatch(html, />Save Startup Settings</);
});

test('StartupSettingsSection renders assigned Java, host RAM, transparent presets, and launch preview', () => {
  const html = renderToStaticMarkup(
    React.createElement(StartupSettingsSection, {
      mode: 'tauri-desktop',
      instanceId: 'inst_startup_ui',
      instanceName: 'Survival Hub',
      serverRunning: false,
      startupState: {
        mode: 'tauri-desktop',
        loading: false,
        snapshot: SAMPLE_SNAPSHOT,
        error: null,
      },
      onReloadStartupConfig: () => {},
      onSaveStartupConfig: async () => {},
    }),
  );

  assert.match(html, /Assigned Java Runtime/);
  assert.match(html, /Java 21/);
  assert.match(html, /System RAM: 16 GiB/);
  assert.match(html, /Currently free: 10 GiB/);
  assert.match(html, /Conservative \(Default\)/);
  assert.match(html, /Balanced \(Standard G1GC\)/);
  assert.match(html, /Advanced \/ Custom/);
  assert.match(html, /Effective Startup Arguments \(Next Launch\)/);
  assert.match(html, /paper-1\.21\.4-120\.jar/);
  assert.match(html, /-XX:\+UseG1GC/);
});
