import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InstancesView } from './InstancesView';
import { InstanceWizardModal } from './InstanceWizardModal';
import { getSectionById } from '../lib/navigation';
import { MINECRAFT_EULA_URL } from '../lib/instances';
import type {
  InstanceConsoleState,
  InstanceLifecycleStateBundle,
  JavaScanState,
  PaperCatalogState,
  PaperCompatibilityState,
  PaperVersionDetailsState,
  ServerInstancesState,
} from '../lib/tauriBridge';

const EMPTY_CATALOG: PaperCatalogState = {
  mode: 'tauri-desktop',
  loading: false,
  hasFetched: false,
  catalog: null,
  error: null,
  checkedAt: null,
};

const EMPTY_DETAILS: PaperVersionDetailsState = {
  mode: 'tauri-desktop',
  loading: false,
  requestedVersion: null,
  report: null,
  error: null,
  checkedAt: null,
};

const EMPTY_COMPAT: PaperCompatibilityState = {
  mode: 'tauri-desktop',
  loading: false,
  report: null,
  error: null,
};

const EMPTY_JAVA: JavaScanState = {
  mode: 'tauri-desktop',
  loading: false,
  hasScanned: false,
  report: null,
  error: null,
  checkedAt: null,
};

test('InstancesView renders empty state, corrupted metadata warning, and Stage 07 lifecycle workspace safely', () => {
  const section = getSectionById('instances');
  const emptyState: ServerInstancesState = {
    mode: 'browser-preview',
    loading: false,
    mutating: false,
    report: {
      instancesRoot: 'Browser Preview Session',
      instances: [],
      corruptedEntries: [
        {
          folderName: 'inst_broken_01',
          instanceDirectory: 'C:\\AppData\\instances\\inst_broken_01',
          error: 'Corrupted instance.json',
          recoverableRollback: true,
        },
      ],
    },
    error: null,
  };

  const emptyHtml = renderToStaticMarkup(
    React.createElement(InstancesView, {
      section,
      instancesState: emptyState,
      paperCatalogState: EMPTY_CATALOG,
      paperDetailsState: EMPTY_DETAILS,
      paperCompatibilityState: EMPTY_COMPAT,
      javaScanState: EMPTY_JAVA,
      selectedPaperVersion: '1.21.11',
      defaultIncludePrereleases: false,
      onRefreshInstances: () => {},
      onCreateInstance: async () => true,
      onUpdateInstance: async () => true,
      onDeleteInstance: async () => true,
      onOpenInstanceFolder: async () => {},
      onRecoverInstanceMetadata: async () => true,
      folderOpenMessage: null,
      onClearFolderMessage: () => {},
      onFetchPaperVersions: () => {},
      onSelectPaperVersion: () => {},
      onScanJava: () => {},
      onOpenJavaInstaller: () => {},
      onSelectSection: () => {},
    }),
  );

  assert.match(emptyHtml, /Browser Preview Mode/);
  assert.match(emptyHtml, /Damaged Instance Metadata Preserved \(1\)/);
  assert.match(emptyHtml, /Recover from Rollback/);
  assert.match(emptyHtml, /No PaperMC server instances created yet/);
  assert.match(emptyHtml, /Create First Server Instance/);

  const populatedState: ServerInstancesState = {
    mode: 'tauri-desktop',
    loading: false,
    mutating: false,
    report: {
      instancesRoot: 'C:\\AppData\\instances',
      instances: [
        {
          schemaVersion: 1,
          instanceId: 'inst_195a_001_0001',
          name: 'Survival Realm',
          minecraftVersion: '1.21.11',
          serverSoftware: 'papermc',
          paperBuildId: 102,
          selectedJavaId: 'java-21',
          selectedJavaPath: 'C:\\Java\\21\\bin\\java.exe',
          selectedJavaMajor: 21,
          memoryMinMb: 1024,
          memoryMaxMb: 2048,
          lifecycleState: 'instance_created',
          instanceDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001',
          serverDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\server',
          logsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\logs',
          backupsDirectory: 'C:\\AppData\\instances\\inst_195a_001_0001\\backups',
          createdAtEpochMs: 1734000000000,
          updatedAtEpochMs: 1734000000000,
        },
      ],
      corruptedEntries: [],
    },
    error: null,
  };

  const unreadyHtml = renderToStaticMarkup(
    React.createElement(InstancesView, {
      section,
      instancesState: populatedState,
      paperCatalogState: EMPTY_CATALOG,
      paperDetailsState: EMPTY_DETAILS,
      paperCompatibilityState: EMPTY_COMPAT,
      javaScanState: EMPTY_JAVA,
      selectedPaperVersion: '1.21.11',
      defaultIncludePrereleases: false,
      onRefreshInstances: () => {},
      onCreateInstance: async () => true,
      onUpdateInstance: async () => true,
      onDeleteInstance: async () => true,
      onOpenInstanceFolder: async () => {},
      folderOpenMessage: null,
      onClearFolderMessage: () => {},
      onFetchPaperVersions: () => {},
      onSelectPaperVersion: () => {},
      onScanJava: () => {},
      onOpenJavaInstaller: () => {},
      onSelectSection: () => {},
    }),
  );

  assert.match(unreadyHtml, /Survival Realm/);
  assert.match(unreadyHtml, /PaperMC 1\.21\.11 \(Build #102\)/);
  assert.match(unreadyHtml, /1024–2048 MiB \(1\.0–2\.0 GiB\)/);
  assert.match(unreadyHtml, /Instance Created/);
  assert.match(unreadyHtml, /1\. PaperMC Server Software/);
  assert.match(unreadyHtml, /3\. Minecraft EULA/);
  assert.match(unreadyHtml, /https:\/\/aka\.ms\/MinecraftEULA/);
  // EULA checkbox must be unchecked by default and Start Server must remain disabled until ready
  assert.doesNotMatch(
    unreadyHtml,
    /<input[^>]*checked[^>]*>\s*<span>I have read and agree to the Minecraft EULA/,
  );
  assert.match(
    unreadyHtml,
    /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*?<span>Start Server<\/span>/,
  );

  // Ready-to-start desktop state enables Start Server
  const readyLifecycle: InstanceLifecycleStateBundle = {
    mode: 'tauri-desktop',
    loading: false,
    mutating: false,
    snapshot: {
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
        summary: 'Java 21 verified and compatible.',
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
    },
    error: null,
  };

  const readyHtml = renderToStaticMarkup(
    React.createElement(InstancesView, {
      section,
      instancesState: {
        ...populatedState,
        report: {
          ...populatedState.report!,
          instances: [
            {
              ...populatedState.report!.instances[0],
              lifecycleState: 'ready_to_start',
            },
          ],
        },
      },
      paperCatalogState: EMPTY_CATALOG,
      paperDetailsState: EMPTY_DETAILS,
      paperCompatibilityState: EMPTY_COMPAT,
      javaScanState: EMPTY_JAVA,
      selectedPaperVersion: '1.21.11',
      defaultIncludePrereleases: false,
      lifecycleState: readyLifecycle,
      onRefreshInstances: () => {},
      onCreateInstance: async () => true,
      onUpdateInstance: async () => true,
      onDeleteInstance: async () => true,
      onOpenInstanceFolder: async () => {},
      folderOpenMessage: null,
      onClearFolderMessage: () => {},
      onFetchPaperVersions: () => {},
      onSelectPaperVersion: () => {},
      onScanJava: () => {},
      onOpenJavaInstaller: () => {},
      onSelectSection: () => {},
    }),
  );

  assert.match(readyHtml, /SHA-256 verified JAR on disk/);
  assert.match(readyHtml, /eula\.txt Accepted/);
  assert.match(readyHtml, /Java 21 Verified/);
  assert.doesNotMatch(
    readyHtml,
    /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*?<span>Start Server<\/span>/,
  );

  // Structural-only JAR verification must NOT display the SHA-256 verified badge
  const structuralOnlyHtml = renderToStaticMarkup(
    React.createElement(InstancesView, {
      section,
      instancesState: populatedState,
      paperCatalogState: EMPTY_CATALOG,
      paperDetailsState: EMPTY_DETAILS,
      paperCompatibilityState: EMPTY_COMPAT,
      javaScanState: EMPTY_JAVA,
      selectedPaperVersion: '1.21.11',
      defaultIncludePrereleases: false,
      lifecycleState: {
        ...readyLifecycle,
        snapshot: {
          ...readyLifecycle.snapshot!,
          installedJarSha256: null,
          jarVerificationNote:
            'JAR archive structure verified (PaperMC API did not provide a SHA-256 checksum for this build)',
        },
      },
      onRefreshInstances: () => {},
      onCreateInstance: async () => true,
      onUpdateInstance: async () => true,
      onDeleteInstance: async () => true,
      onOpenInstanceFolder: async () => {},
      folderOpenMessage: null,
      onClearFolderMessage: () => {},
      onFetchPaperVersions: () => {},
      onSelectPaperVersion: () => {},
      onScanJava: () => {},
      onOpenJavaInstaller: () => {},
      onSelectSection: () => {},
    }),
  );
  assert.match(
    structuralOnlyHtml,
    /Structure verified only \(no PaperMC SHA-256\)/,
  );
  assert.doesNotMatch(structuralOnlyHtml, /SHA-256 verified JAR on disk/);

  // Stopping + timed-out state shows Force Stop warning, console lines, and disables Edit/Delete
  const stoppingLifecycle: InstanceLifecycleStateBundle = {
    mode: 'tauri-desktop',
    loading: false,
    mutating: false,
    snapshot: {
      ...readyLifecycle.snapshot!,
      lifecycleState: 'stopping',
      processRunning: true,
      processPid: 9124,
      stopTimedOut: true,
      canDownload: false,
      canStart: false,
      canStop: false,
      canForceStop: true,
    },
    error: null,
  };
  const stoppingConsole: InstanceConsoleState = {
    mode: 'tauri-desktop',
    loading: false,
    report: {
      instanceId: 'inst_195a_001_0001',
      lifecycleState: 'stopping',
      processRunning: true,
      processPid: 9124,
      stopTimedOut: true,
      lastExitCode: null,
      lastError: null,
      lines: [
        {
          seq: 1,
          timestampEpochMs: 1734000001000,
          stream: 'stdout',
          line: 'Stopping server cleanly...',
        },
        {
          seq: 2,
          timestampEpochMs: 1734000002000,
          stream: 'stderr',
          line: 'Chunk save delayed',
        },
      ],
    },
    error: null,
  };

  const stoppingHtml = renderToStaticMarkup(
    React.createElement(InstancesView, {
      section,
      instancesState: {
        ...populatedState,
        report: {
          ...populatedState.report!,
          instances: [
            {
              ...populatedState.report!.instances[0],
              lifecycleState: 'stopping',
            },
          ],
        },
      },
      paperCatalogState: EMPTY_CATALOG,
      paperDetailsState: EMPTY_DETAILS,
      paperCompatibilityState: EMPTY_COMPAT,
      javaScanState: EMPTY_JAVA,
      selectedPaperVersion: '1.21.11',
      defaultIncludePrereleases: false,
      lifecycleState: stoppingLifecycle,
      consoleState: stoppingConsole,
      onRefreshInstances: () => {},
      onCreateInstance: async () => true,
      onUpdateInstance: async () => true,
      onDeleteInstance: async () => true,
      onOpenInstanceFolder: async () => {},
      folderOpenMessage: null,
      onClearFolderMessage: () => {},
      onFetchPaperVersions: () => {},
      onSelectPaperVersion: () => {},
      onScanJava: () => {},
      onOpenJavaInstaller: () => {},
      onSelectSection: () => {},
    }),
  );

  assert.match(stoppingHtml, /PID 9124/);
  assert.match(stoppingHtml, /Graceful stop timed out/);
  assert.match(stoppingHtml, /Confirm Force Stop/);
  assert.match(stoppingHtml, /Stopping server cleanly\.\.\./);
  assert.match(stoppingHtml, /Chunk save delayed/);
  assert.match(
    stoppingHtml,
    /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*?<span>Edit Settings<\/span>/,
  );
  assert.match(
    stoppingHtml,
    /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*?<span>Delete<\/span>/,
  );
});

test('InstanceWizardModal renders beginner-friendly step indicator and first step', () => {
  const html = renderToStaticMarkup(
    React.createElement(InstanceWizardModal, {
      mode: 'tauri-desktop',
      instancesRoot: 'C:\\AppData\\instances',
      existingInstances: [],
      paperCatalogState: EMPTY_CATALOG,
      paperDetailsState: EMPTY_DETAILS,
      paperCompatibilityState: EMPTY_COMPAT,
      javaScanState: EMPTY_JAVA,
      selectedPaperVersion: '1.21.11',
      defaultIncludePrereleases: false,
      saving: false,
      submitError: null,
      onFetchPaperVersions: () => {},
      onSelectPaperVersion: () => {},
      onScanJava: () => {},
      onOpenJavaInstaller: () => {},
      onCreateInstance: async () => true,
      onClose: () => {},
    }),
  );

  assert.match(html, /New PaperMC Server Instance Wizard/);
  assert.match(html, /Name Your Server Instance/);
  assert.match(html, /1\. Name/);
  assert.match(html, /5\. Review/);
});
