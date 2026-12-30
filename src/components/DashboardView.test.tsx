import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DashboardView } from './DashboardView';
import { getSectionById } from '../lib/navigation';

function renderDashboard(mode: 'browser-preview' | 'tauri-desktop'): string {
  return renderToStaticMarkup(
    React.createElement(DashboardView, {
      section: getSectionById('dashboard'),
      bridgeState: {
        mode,
        connected: mode === 'tauri-desktop',
        loading: false,
        checkedAt: mode === 'tauri-desktop' ? '12:00:00' : null,
        info:
          mode === 'tauri-desktop'
            ? {
                appName: 'SHADOW MC HOST',
                appVersion: '0.1.0',
                runtimeFramework: 'Tauri v2',
                hostOs: 'windows',
                hostArch: 'x86_64',
                targetServerSoftware: 'PaperMC',
              }
            : null,
        error: null,
      },
      javaScanState: {
        mode,
        loading: false,
        hasScanned: false,
        checkedAt: null,
        report: null,
        error: null,
      },
      paperCatalogState: {
        mode,
        loading: false,
        hasFetched: false,
        checkedAt: null,
        catalog: null,
        error: null,
      },
      instancesState: {
        mode,
        loading: false,
        mutating: false,
        report: null,
        error: null,
      },
      selectedPaperVersion: null,
      localProfile: null,
      startupStoragePath: null,
      readinessState: {
        mode,
        loading: false,
        snapshot: null,
        error: null,
      },
      networkState: {
        mode,
        loading: false,
        hasChecked: false,
        report: null,
        error: null,
      },
      onSelectSection: () => {},
      onOpenProfileEditor: () => {},
      onOpenSystemReadiness: () => {},
      onRevisitSetup: () => {},
    }),
  );
}

test('DashboardView hides empty Planned Functional Modules panel when all sections are implemented', () => {
  const html = renderDashboard('browser-preview');
  assert.doesNotMatch(html, /Planned Functional Modules/i);
  assert.doesNotMatch(html, /0 upcoming modules/i);
  assert.match(html, /Open Java Runtime/);
  assert.match(html, /Open PaperMC Versions/);
  assert.match(html, /Open Server Instances/);
});

test('DashboardView replaces stale early-stage labels and accurately reports IPC command count in preview', () => {
  const html = renderDashboard('browser-preview');
  assert.doesNotMatch(html, /Stages 02–07/);
  assert.match(html, /Active Modules/);
  assert.match(html, /63 registered Tauri v2 IPC commands/);
  assert.match(html, /61 called directly by UI, 2 embedded-subset helper endpoints/);
});

test('DashboardView renders connected Tauri desktop runtime info cleanly', () => {
  const html = renderDashboard('tauri-desktop');
  assert.match(html, /Connected/);
  assert.match(html, /Tauri v2/);
  assert.match(html, /windows \(x86_64\)/);
  assert.match(html, /PaperMC/);
});
