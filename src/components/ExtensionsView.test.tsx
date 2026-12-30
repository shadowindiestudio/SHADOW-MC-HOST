import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExtensionsView } from './ExtensionsView';
import { getSectionById } from '../lib/navigation';
import { MODULE_MANIFEST_SCHEMA_VERSION } from '../lib/extensions';
import { ExtensionDiscoveryState } from '../lib/tauriBridge';

function render(state: ExtensionDiscoveryState): string {
  return renderToStaticMarkup(
    React.createElement(ExtensionsView, {
      section: getSectionById('extensions'),
      extensionsState: state,
      onRefresh: () => {},
    }),
  );
}

test('ExtensionsView renders honest browser preview state with no simulated extensions', () => {
  const html = render({
    mode: 'browser-preview',
    loading: false,
    report: null,
    error: null,
  });
  assert.match(html, /Inert Scaffolding Only/i);
  assert.match(html, /No Extension Code Executed/i);
  assert.match(html, /Browser Preview Mode/i);
  assert.match(html, /No simulated extensions are shown here/i);
});

test('ExtensionsView displays valid, duplicate, and rejected manifest statuses cleanly', () => {
  const html = render({
    mode: 'tauri-desktop',
    loading: false,
    report: {
      canonicalDirectory: 'C:\\AppData\\modules',
      directoryExists: true,
      executionSupported: false,
      truncated: false,
      validCount: 1,
      invalidCount: 1,
      duplicateCount: 1,
      extensions: [
        {
          directoryName: 'alpha',
          status: 'valid',
          manifest: {
            schemaVersion: MODULE_MANIFEST_SCHEMA_VERSION,
            id: 'alpha-tool',
            name: 'Alpha Tool',
            version: '0.1.0',
            type: 'tool',
            enabled: false,
            description: 'Metadata-only alpha entry.',
          },
          executable: false,
          message: 'Valid manifest metadata (inactive; no code is executed).',
        },
        {
          directoryName: 'dup',
          status: 'duplicate_id',
          manifest: null,
          executable: false,
          message: 'Duplicate module ID detected.',
        },
        {
          directoryName: 'evil-link',
          status: 'unsafe_path',
          manifest: null,
          executable: false,
          message: 'Skipped symbolic link.',
        },
      ],
      lifecycleHooks: ['before_server_start'],
      note: 'Inert.',
    },
    error: null,
  });
  assert.match(html, /Alpha Tool/);
  assert.match(html, /Valid \(Inert\)/);
  assert.match(html, /Duplicate ID/);
  assert.match(html, /Rejected Path/);
});

test('ExtensionsView renders sanitized structured error banner and suppresses report on error', () => {
  const html = render({
    mode: 'tauri-desktop',
    loading: false,
    report: {
      canonicalDirectory: 'C:\\AppData\\modules',
      directoryExists: true,
      executionSupported: false,
      truncated: false,
      validCount: 1,
      invalidCount: 0,
      duplicateCount: 0,
      extensions: [
        {
          directoryName: 'stale',
          status: 'valid',
          manifest: null,
          executable: false,
          message: 'Stale entry must not render.',
        },
      ],
      lifecycleHooks: [],
      note: '',
    },
    error: {
      code: 'PERMISSION_DENIED',
      message: 'Access denied reading modules.',
    },
  });
  assert.match(html, /role="alert"/);
  assert.match(html, /Permission Denied/);
  assert.doesNotMatch(html, /Stale entry must not render\./);
});
