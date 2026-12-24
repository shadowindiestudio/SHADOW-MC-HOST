import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ServerConfigPanel } from './ServerConfigPanel';
import { ServerPropertiesSnapshot } from '../lib/serverConfig';

const BASE_SNAPSHOT: ServerPropertiesSnapshot = {
  instanceId: 'inst_cfg_test',
  instanceName: 'Survival Hub',
  status: 'present',
  serverRunning: false,
  restartRequiredNotice: 'Server is stopped.',
  properties: [
    { key: 'motd', value: 'My Local Server', lineNumber: 1, known: true, duplicateCount: 1 },
    { key: 'difficulty', value: 'normal', lineNumber: 2, known: true, duplicateCount: 1 },
    { key: 'max-players', value: '20', lineNumber: 3, known: true, duplicateCount: 1 },
    { key: 'online-mode', value: 'true', lineNumber: 4, known: true, duplicateCount: 1 },
    { key: 'server-port', value: '25565', lineNumber: 5, known: true, duplicateCount: 1 },
  ],
  duplicateKeys: [],
  malformedLines: [],
  rawLineCount: 5,
  fileSizeBytes: 120,
  fileSha256: 'b'.repeat(64),
  lastModifiedEpochMs: 1700000000000,
  backups: [
    {
      backupId: 'server.properties.backup.1700000000000_100_0001.properties',
      createdAtEpochMs: 1700000000000,
      sizeBytes: 118,
    },
  ],
  loadedAtEpochMs: 1700000001000,
};

test('ServerConfigPanel stays honest in browser preview without pretending local files can be saved', () => {
  const html = renderToStaticMarkup(
    React.createElement(ServerConfigPanel, {
      mode: 'browser-preview',
      instanceId: 'inst_cfg_test',
      instanceName: 'Survival Hub',
      serverRunning: false,
      configState: { mode: 'browser-preview', loading: false, snapshot: null, error: null },
      onReloadConfig: () => {},
      onSaveConfig: async () => {},
      onRestoreBackup: async () => {},
    }),
  );

  assert.match(html, /Server Configuration Requires Desktop Runtime/);
  assert.match(html, /Browser preview never modifies or simulates server files on disk/);
  assert.match(html, /Startup &amp; Memory/);
  assert.doesNotMatch(html, />Save Changes</);
});

test('ServerConfigPanel displays beginner settings, running restart banner, and backup count in desktop mode', () => {
  const html = renderToStaticMarkup(
    React.createElement(ServerConfigPanel, {
      mode: 'tauri-desktop',
      instanceId: 'inst_cfg_test',
      instanceName: 'Survival Hub',
      serverRunning: true,
      configState: {
        mode: 'tauri-desktop',
        loading: false,
        snapshot: { ...BASE_SNAPSHOT, serverRunning: true },
        error: null,
      },
      onReloadConfig: () => {},
      onSaveConfig: async () => {},
      onRestoreBackup: async () => {},
    }),
  );

  assert.match(html, /server\.properties Configuration/);
  assert.match(html, /This server is currently running/);
  assert.match(html, /next time you restart the server/);
  assert.match(html, /Beginner Settings/);
  assert.match(html, /Advanced Properties/);
  assert.match(html, /Backups \(1\)/);
  assert.match(html, /Startup &amp; Memory/);
  assert.match(html, /Identity &amp; World/);
  assert.match(html, /Local Port/);
  assert.match(html, /Disabling online mode removes account verification/);
});

test('ServerConfigPanel locks editing warning when file is malformed and surfaces duplicate keys', () => {
  const html = renderToStaticMarkup(
    React.createElement(ServerConfigPanel, {
      mode: 'tauri-desktop',
      instanceId: 'inst_cfg_test',
      instanceName: 'Survival Hub',
      serverRunning: false,
      configState: {
        mode: 'tauri-desktop',
        loading: false,
        snapshot: {
          ...BASE_SNAPSHOT,
          status: 'malformed',
          duplicateKeys: ['motd'],
          malformedLines: [
            { lineNumber: 7, key: null, message: 'Line 7 could not be parsed as a valid key=value property.' },
          ],
        },
        error: null,
      },
      onReloadConfig: () => {},
      onSaveConfig: async () => {},
      onRestoreBackup: async () => {},
    }),
  );

  assert.match(html, /Malformed server\.properties detected/);
  assert.match(html, /Line 7 could not be parsed/);
  assert.match(html, /Duplicate property key\(s\) detected: motd/);
  // Verify beginner input is disabled when malformed
  assert.match(html, /<input[^>]*id="cfg-beginner-motd"[^>]*disabled=""/);
});
