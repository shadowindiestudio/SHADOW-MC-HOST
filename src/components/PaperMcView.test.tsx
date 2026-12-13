import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PaperMcView } from './PaperMcView';
import { getSectionById } from '../lib/navigation';
import type {
  JavaScanState,
  PaperCatalogState,
  PaperCompatibilityState,
  PaperVersionDetailsState,
} from '../lib/tauriBridge';

const PAPER_SECTION = getSectionById('papermc');

const EMPTY_JAVA_STATE: JavaScanState = {
  mode: 'tauri-desktop',
  loading: false,
  hasScanned: false,
  report: null,
  error: null,
  checkedAt: null,
};

test('PaperMcView renders honest browser-preview notice without fake versions', () => {
  const html = renderToStaticMarkup(
    React.createElement(PaperMcView, {
      section: PAPER_SECTION,
      catalogState: {
        mode: 'browser-preview',
        loading: false,
        hasFetched: false,
        catalog: null,
        error: null,
        checkedAt: '12:00:00 PM',
      },
      detailsState: {
        mode: 'browser-preview',
        loading: false,
        requestedVersion: null,
        report: null,
        error: null,
        checkedAt: null,
      },
      compatibilityState: {
        mode: 'browser-preview',
        loading: false,
        report: null,
        error: null,
      },
      javaScanState: { ...EMPTY_JAVA_STATE, mode: 'browser-preview' },
      selectedVersion: null,
      onFetchVersions: () => {},
      onSelectVersion: () => {},
      onScanJava: () => {},
      onSelectSection: () => {},
    }),
  );

  assert.match(
    html,
    /PaperMC version discovery requires the native Tauri desktop runtime/,
  );
  assert.match(html, /No fabricated PaperMC versions or builds are shown here/);
});

test('PaperMcView renders loading, error with retry, and empty catalog states', () => {
  const baseDetails: PaperVersionDetailsState = {
    mode: 'tauri-desktop',
    loading: false,
    requestedVersion: null,
    report: null,
    error: null,
    checkedAt: null,
  };
  const baseCompat: PaperCompatibilityState = {
    mode: 'tauri-desktop',
    loading: false,
    report: null,
    error: null,
  };

  const loadingHtml = renderToStaticMarkup(
    React.createElement(PaperMcView, {
      section: PAPER_SECTION,
      catalogState: {
        mode: 'tauri-desktop',
        loading: true,
        hasFetched: false,
        catalog: null,
        error: null,
        checkedAt: null,
      },
      detailsState: baseDetails,
      compatibilityState: baseCompat,
      javaScanState: EMPTY_JAVA_STATE,
      selectedVersion: null,
      onFetchVersions: () => {},
      onSelectVersion: () => {},
      onScanJava: () => {},
      onSelectSection: () => {},
    }),
  );
  assert.match(loadingHtml, /Querying PaperMC version catalog\.\.\./);

  const errorHtml = renderToStaticMarkup(
    React.createElement(PaperMcView, {
      section: PAPER_SECTION,
      catalogState: {
        mode: 'tauri-desktop',
        loading: false,
        hasFetched: true,
        catalog: null,
        error: {
          code: 'NETWORK_ERROR',
          message: 'Could not connect to PaperMC API.',
        },
        checkedAt: '12:01:00 PM',
      },
      detailsState: baseDetails,
      compatibilityState: baseCompat,
      javaScanState: EMPTY_JAVA_STATE,
      selectedVersion: null,
      onFetchVersions: () => {},
      onSelectVersion: () => {},
      onScanJava: () => {},
      onSelectSection: () => {},
    }),
  );
  assert.match(errorHtml, /Failed to load PaperMC versions \(NETWORK_ERROR\)/);
  assert.match(errorHtml, /Retry Version Discovery/);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(PaperMcView, {
      section: PAPER_SECTION,
      catalogState: {
        mode: 'tauri-desktop',
        loading: false,
        hasFetched: true,
        catalog: {
          projectId: 'paper',
          projectName: 'Paper',
          fetchedAtEpochMs: 1734000000000,
          fromCache: false,
          latestVersion: null,
          groups: [],
          versions: [],
        },
        error: null,
        checkedAt: '12:02:00 PM',
      },
      detailsState: baseDetails,
      compatibilityState: baseCompat,
      javaScanState: EMPTY_JAVA_STATE,
      selectedVersion: null,
      onFetchVersions: () => {},
      onSelectVersion: () => {},
      onScanJava: () => {},
      onSelectSection: () => {},
    }),
  );
  assert.match(emptyHtml, /No PaperMC versions available/);
});

test('PaperMcView renders selected version, build list, compatibility matches, and warnings', () => {
  const catalogState: PaperCatalogState = {
    mode: 'tauri-desktop',
    loading: false,
    hasFetched: true,
    catalog: {
      projectId: 'paper',
      projectName: 'Paper',
      fetchedAtEpochMs: 1734000000000,
      fromCache: false,
      latestVersion: '26.3',
      groups: [
        { group: '26.3', versions: ['26.3'] },
        { group: '1.21', versions: ['1.21.11'] },
      ],
      versions: ['26.3', '1.21.11'],
    },
    error: null,
    checkedAt: '12:05:00 PM',
  };

  const detailsState: PaperVersionDetailsState = {
    mode: 'tauri-desktop',
    loading: false,
    requestedVersion: '26.3',
    report: {
      versionId: '26.3',
      supportStatus: 'supported',
      supportStatusRaw: 'SUPPORTED',
      supportEnd: null,
      minimumJavaVersion: 25,
      recommendedFlagsCount: 16,
      fetchedAtEpochMs: 1734000000000,
      fromCache: false,
      latestStableBuildId: 277,
      latestBuildId: 277,
      builds: [
        {
          id: 277,
          time: '2026-12-12T21:58:22Z',
          channel: 'stable',
          channelRaw: 'STABLE',
          fileName: 'paper-26.3-277.jar',
          fileSizeBytes: 55327850,
          sha256: 'deadbeef',
          commitCount: 1,
          latestCommitSummary: 'Fix server tick timing',
        },
      ],
    },
    error: null,
    checkedAt: '12:05:01 PM',
  };

  const incompatibleCompat: PaperCompatibilityState = {
    mode: 'tauri-desktop',
    loading: false,
    report: {
      versionId: '26.3',
      minimumJavaVersion: 25,
      documentedRecommendedJava: 25,
      documentedRangeLabel: 'PaperMC 26.x (Documented: Java 25)',
      requirementSourceNote: 'PaperMC API reports minimum Java 25 for 26.3.',
      overallStatus: 'action_required',
      recommendedInstallationId: null,
      compatibleCount: 0,
      incompatibleCount: 1,
      unknownCount: 0,
      invalidExecutableCount: 0,
      assessments: [
        {
          installationId: 'j21',
          executablePath: 'C:\\Program Files\\Eclipse Adoptium\\jdk-21\\bin\\java.exe',
          majorVersion: 21,
          rawVersion: '21.0.5',
          vendor: 'Eclipse Adoptium',
          executableValidity: 'detected_valid',
          minimumRequirementMet: false,
          matchesRecommended: false,
          compatibilityConfidence: 'incompatible',
          status: 'incompatible',
          summaryLabel: 'Incompatible',
          explanation:
            'PaperMC 26.3 requires at least Java 25, but this runtime is Java 21.',
        },
      ],
    },
    error: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(PaperMcView, {
      section: PAPER_SECTION,
      catalogState,
      detailsState,
      compatibilityState: incompatibleCompat,
      javaScanState: { ...EMPTY_JAVA_STATE, hasScanned: true },
      selectedVersion: '26.3',
      onFetchVersions: () => {},
      onSelectVersion: () => {},
      onScanJava: () => {},
      onSelectSection: () => {},
    }),
  );

  assert.match(html, /PaperMC 26\.3/);
  assert.match(html, /Java 25/);
  assert.match(html, /Build #277/);
  assert.match(html, /paper-26\.3-277\.jar/);
  assert.match(html, /Incompatible Java Runtimes/);
  assert.match(html, /Valid Executable/);
  assert.match(html, /Below minimum/);
  assert.match(html, /Differs/);
  assert.match(html, /Incompatible/);
  assert.match(
    html,
    /None of your detected Java executables satisfy this PaperMC version requirement/,
  );
});
