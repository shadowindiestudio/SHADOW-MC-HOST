import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SettingsView } from './SettingsView';
import { getSectionById } from '../lib/navigation';
import { APP_SETTINGS_SCHEMA_VERSION } from '../lib/appSettings';
import { LocalProfile } from '../lib/profile';
import { AppSettingsState } from '../lib/tauriBridge';

const SAMPLE_PROFILE: LocalProfile = {
  schemaVersion: 1,
  profileId: 'prof-01',
  displayName: 'AlexHost',
  avatarId: 'shield',
  preferredLanguage: 'en',
  preferences: {
    showPrereleasePapermc: false,
    compactWorkspaceDensity: true,
  },
  createdAtEpochMs: 1735000000000,
  updatedAtEpochMs: 1735000000000,
};

function render(settingsState: AppSettingsState, localProfile: LocalProfile | null = null): string {
  return renderToStaticMarkup(
    React.createElement(SettingsView, {
      section: getSectionById('settings'),
      settingsState,
      localProfile,
      onRefresh: () => {},
      onSave: async () => {},
      onReset: async () => {},
      onOpenProfileEditor: () => {},
    }),
  );
}

test('SettingsView shows honest Browser Preview notice with no fake persistence', () => {
  const html = render({
    mode: 'browser-preview',
    loading: false,
    saving: false,
    resetting: false,
    snapshot: null,
    error: null,
  });
  assert.match(html, /Application Settings/i);
  assert.match(html, /Browser Preview Mode/i);
  assert.match(html, /no fake persistence/i);
  assert.match(html, /English \(only language supported in V1\)/i);
  assert.doesNotMatch(html, /Enable Windows toast notifications/i);
  assert.doesNotMatch(html, /Enable automatic updates/i);
});

test('SettingsView renders loaded desktop settings and reuses Local Profile editor link', () => {
  const html = render(
    {
      mode: 'tauri-desktop',
      loading: false,
      saving: false,
      resetting: false,
      snapshot: {
        status: 'loaded',
        schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
        storageReady: true,
        settings: {
          schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
          defaultWorkspaceMode: 'simple',
          defaultLaunchSection: 'dashboard',
          defaultMemoryMinMb: 2048,
          defaultMemoryMaxMb: 4096,
          showDiagnosticsByDefault: false,
          updatedAtEpochMs: 1735000100000,
        },
        storagePaths: {
          appDataDirectory: 'C:\\AppData',
          settingsFilePath: 'C:\\AppData\\settings\\app-settings.json',
          profileDirectory: 'C:\\AppData\\profile',
          instancesDirectory: 'C:\\AppData\\instances',
          modulesDirectory: 'C:\\AppData\\modules',
        },
        corruptionError: null,
      },
      error: null,
    },
    SAMPLE_PROFILE,
  );
  assert.match(html, /AlexHost/);
  assert.match(html, /Edit Local Profile/);
  assert.match(html, /compact density: On/i);
  assert.match(html, /Default Minimum Memory for New Instances/i);
  assert.match(html, /Default Maximum Memory for New Instances/i);
  assert.match(html, /value="2048"/);
  assert.match(html, /value="4096"/);
});

test('SettingsView preserves corrupted settings and offers confirmed backup & reset recovery', () => {
  const html = render({
    mode: 'tauri-desktop',
    loading: false,
    saving: false,
    resetting: false,
    snapshot: {
      status: 'corrupted',
      schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
      storageReady: true,
      settings: {
        schemaVersion: APP_SETTINGS_SCHEMA_VERSION,
        defaultWorkspaceMode: 'simple',
        defaultLaunchSection: 'dashboard',
        defaultMemoryMinMb: 1024,
        defaultMemoryMaxMb: 2048,
        showDiagnosticsByDefault: false,
        updatedAtEpochMs: 0,
      },
      storagePaths: {
        appDataDirectory: 'C:\\AppData',
        settingsFilePath: 'C:\\AppData\\settings\\app-settings.json',
        profileDirectory: 'C:\\AppData\\profile',
        instancesDirectory: 'C:\\AppData\\instances',
        modulesDirectory: 'C:\\AppData\\modules',
      },
      corruptionError: 'Existing settings file had invalid JSON.',
    },
    error: null,
  });
  assert.match(html, /Existing Settings File Preserved/i);
  assert.match(html, /Existing settings file had invalid JSON\./);
  assert.match(html, /Back Up &amp; Reset to Defaults/);
});
