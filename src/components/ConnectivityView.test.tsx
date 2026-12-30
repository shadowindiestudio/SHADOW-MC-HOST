import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConnectivityView } from './ConnectivityView';
import { getSectionById } from '../lib/navigation';
import { ServerInstanceRecord } from '../lib/instances';
import {
  TAILSCALE_DOCS_URL,
  TAILSCALE_DOWNLOAD_URL,
  ZEROTIER_DOCS_URL,
  ZEROTIER_DOWNLOAD_URL,
} from '../lib/connectivity';
import {
  NetworkConnectivitySnapshotState,
  ServerInstancesState,
} from '../lib/tauriBridge';

const SAMPLE_INSTANCE: ServerInstanceRecord = {
  schemaVersion: 1,
  instanceId: 'inst_conn_001',
  name: 'Friends Realm',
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
  instanceDirectory: 'C:\\AppData\\instances\\inst_conn_001',
  serverDirectory: 'C:\\AppData\\instances\\inst_conn_001\\server',
  logsDirectory: 'C:\\AppData\\instances\\inst_conn_001\\logs',
  backupsDirectory: 'C:\\AppData\\instances\\inst_conn_001\\backups',
  createdAtEpochMs: 1000,
  updatedAtEpochMs: 1000,
  lifecycleState: 'running',
};

const NOOP = () => {};

test('ConnectivityView renders honest browser preview empty state with no simulated IPs', () => {
  const section = getSectionById('connectivity');
  const instancesState: ServerInstancesState = {
    mode: 'browser-preview',
    loading: false,
    mutating: false,
    report: null,
    error: null,
  };
  const connectivityState: NetworkConnectivitySnapshotState = {
    mode: 'browser-preview',
    loading: false,
    snapshot: null,
    error: null,
  };
  const html = renderToStaticMarkup(
    React.createElement(ConnectivityView, {
      section,
      instancesState,
      selectedInstanceId: null,
      connectivityState,
      onSelectInstance: NOOP,
      onRefreshDiagnostics: NOOP,
      onOpenInstances: NOOP,
    }),
  );
  assert.match(html, /Browser Preview Mode/i);
  assert.match(html, /No addresses or network states are simulated/i);
  assert.match(html, /No server instances available yet/i);
  assert.doesNotMatch(html, /192\.168\./);
  assert.doesNotMatch(html, /100\.64\./);
});

test('ConnectivityView renders labeled LAN, Tailscale, ZeroTier, and Unknown direct-connection diagnostics cleanly', () => {
  const section = getSectionById('connectivity');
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
  const connectivityState: NetworkConnectivitySnapshotState = {
    mode: 'tauri-desktop',
    loading: false,
    snapshot: {
      instanceId: 'inst_conn_001',
      instanceName: 'Friends Realm',
      hostOs: 'windows',
      checkedAtEpochMs: 1_735_000_000_000,
      lifecycleState: 'running',
      serverRunning: true,
      lan: {
        status: 'detected',
        confidence: 'medium',
        interfaces: [
          {
            interfaceId: 'eth_1',
            adapterName: 'Ethernet',
            ipv4Address: '192.168.1.50',
            isPrimaryHint: true,
            audienceExplanation: 'Same Wi-Fi/router.',
            prerequisites: ['Firewall allows Java'],
          },
        ],
        multipleInterfacesDetected: false,
        summary: 'Detected 1 private IPv4 LAN address.',
        evidence: ['ipconfig'],
        unknownReasons: [],
      },
      tailscale: {
        provider: 'tailscale',
        status: 'connected_usable',
        confidence: 'medium',
        clientDetected: true,
        addresses: ['100.88.12.34'],
        primaryAddress: '100.88.12.34',
        summary: 'Tailscale connected.',
        guidance: 'Friends need Tailscale.',
        officialDownloadUrl: TAILSCALE_DOWNLOAD_URL,
        officialDocsUrl: TAILSCALE_DOCS_URL,
        evidence: [],
        unknownReasons: [],
      },
      zerotier: {
        provider: 'zerotier',
        status: 'not_detected',
        confidence: 'medium',
        clientDetected: false,
        addresses: [],
        primaryAddress: null,
        summary: 'ZeroTier not detected.',
        guidance: 'Optional.',
        officialDownloadUrl: ZEROTIER_DOWNLOAD_URL,
        officialDocsUrl: ZEROTIER_DOCS_URL,
        evidence: [],
        unknownReasons: [],
      },
      direct: {
        configuredPort: 25565,
        rawServerPort: '25565',
        portValid: true,
        portUsingDefault: false,
        serverIpRaw: '',
        bindAddressKind: 'blank_all_interfaces',
        bindAddressExplanation: 'Blank server-ip binds all interfaces.',
        serverPropertiesStatus: 'present',
        onlineMode: true,
        whitelistEnabled: true,
        processRunning: true,
        processPid: 1234,
        listeningStatus: 'listening',
        listeningAddress: '0.0.0.0:25565',
        listeningConfidence: 'high',
        listeningEvidence: [],
        listeningUnknownReason: null,
        portForwardingStatus: 'unknown',
        firewallStatus: 'unknown',
        publicReachabilityStatus: 'unknown',
        publicReachabilityNote: 'Public reachability is NOT checked automatically.',
        suitabilities: [
          { method: 'lan', status: 'caution', reason: 'Firewall unverified.' },
        ],
      },
      privacyNote: 'Local only.',
    },
    error: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(ConnectivityView, {
      section,
      instancesState,
      selectedInstanceId: 'inst_conn_001',
      connectivityState,
      onSelectInstance: NOOP,
      onRefreshDiagnostics: NOOP,
      onOpenInstances: NOOP,
    }),
  );

  assert.match(html, /192\.168\.1\.50:25565/);
  assert.match(html, /100\.88\.12\.34:25565/);
  assert.match(html, /Tailscale Private VPN/);
  assert.match(html, /ZeroTier Private VPN/);
  assert.match(html, /Unknown \/ Unknown/);
  assert.match(html, /Simple Mode/);
  assert.match(html, /Whitelist is enabled/);
  assert.match(html, /https:\/\/tailscale\.com\/download/);
  assert.match(html, /https:\/\/www\.zerotier\.com\/download\//);
});

test('ConnectivityView never displays a snapshot belonging to another instance', () => {
  const section = getSectionById('connectivity');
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
  const mismatchedState: NetworkConnectivitySnapshotState = {
    mode: 'tauri-desktop',
    loading: false,
    snapshot: {
      instanceId: 'inst_other_999',
      instanceName: 'Wrong Instance',
      hostOs: 'windows',
      checkedAtEpochMs: 1_735_000_000_000,
      lifecycleState: 'running',
      serverRunning: true,
      lan: {
        status: 'detected',
        confidence: 'medium',
        interfaces: [
          {
            interfaceId: 'eth_leak',
            adapterName: 'Ethernet',
            ipv4Address: '10.99.99.99',
            isPrimaryHint: true,
            audienceExplanation: 'Leak check',
            prerequisites: [],
          },
        ],
        multipleInterfacesDetected: false,
        summary: 'Should never show',
        evidence: [],
        unknownReasons: [],
      },
      tailscale: {
        provider: 'tailscale',
        status: 'not_detected',
        confidence: 'medium',
        clientDetected: false,
        addresses: [],
        primaryAddress: null,
        summary: 'Hidden',
        guidance: '',
        officialDownloadUrl: TAILSCALE_DOWNLOAD_URL,
        officialDocsUrl: TAILSCALE_DOCS_URL,
        evidence: [],
        unknownReasons: [],
      },
      zerotier: {
        provider: 'zerotier',
        status: 'not_detected',
        confidence: 'medium',
        clientDetected: false,
        addresses: [],
        primaryAddress: null,
        summary: 'Hidden',
        guidance: '',
        officialDownloadUrl: ZEROTIER_DOWNLOAD_URL,
        officialDocsUrl: ZEROTIER_DOCS_URL,
        evidence: [],
        unknownReasons: [],
      },
      direct: {
        configuredPort: 25565,
        rawServerPort: '25565',
        portValid: true,
        portUsingDefault: false,
        serverIpRaw: '',
        bindAddressKind: 'blank_all_interfaces',
        bindAddressExplanation: '',
        serverPropertiesStatus: 'present',
        onlineMode: true,
        whitelistEnabled: false,
        processRunning: true,
        processPid: 1,
        listeningStatus: 'listening',
        listeningAddress: '0.0.0.0:25565',
        listeningConfidence: 'high',
        listeningEvidence: [],
        listeningUnknownReason: null,
        portForwardingStatus: 'unknown',
        firewallStatus: 'unknown',
        publicReachabilityStatus: 'unknown',
        publicReachabilityNote: '',
        suitabilities: [],
      },
      privacyNote: '',
    },
    error: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(ConnectivityView, {
      section,
      instancesState,
      selectedInstanceId: 'inst_conn_001',
      connectivityState: mismatchedState,
      onSelectInstance: NOOP,
      onRefreshDiagnostics: NOOP,
      onOpenInstances: NOOP,
    }),
  );
  assert.doesNotMatch(html, /10\.99\.99\.99/);
  assert.doesNotMatch(html, /Should never show/);
});

test('Stage 13.1: error state suppresses stale snapshot and renders accessible alert', () => {
  const section = getSectionById('connectivity');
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
  const errState: NetworkConnectivitySnapshotState = {
    mode: 'tauri-desktop',
    loading: false,
    snapshot: {
      instanceId: 'inst_conn_001',
      instanceName: 'Friends Realm',
      hostOs: 'windows',
      checkedAtEpochMs: 1_735_000_000_000,
      lifecycleState: 'running',
      serverRunning: true,
      lan: {
        status: 'detected',
        confidence: 'medium',
        interfaces: [
          {
            interfaceId: 'eth_stale',
            adapterName: 'Ethernet',
            ipv4Address: '192.168.42.42',
            isPrimaryHint: true,
            audienceExplanation: 'Stale',
            prerequisites: [],
          },
        ],
        multipleInterfacesDetected: false,
        summary: 'STALE SUMMARY MUST NOT SHOW',
        evidence: [],
        unknownReasons: [],
      },
      tailscale: {
        provider: 'tailscale',
        status: 'not_detected',
        confidence: 'medium',
        clientDetected: false,
        addresses: [],
        primaryAddress: null,
        summary: 'Hidden',
        guidance: '',
        officialDownloadUrl: TAILSCALE_DOWNLOAD_URL,
        officialDocsUrl: TAILSCALE_DOCS_URL,
        evidence: [],
        unknownReasons: [],
      },
      zerotier: {
        provider: 'zerotier',
        status: 'not_detected',
        confidence: 'medium',
        clientDetected: false,
        addresses: [],
        primaryAddress: null,
        summary: 'Hidden',
        guidance: '',
        officialDownloadUrl: ZEROTIER_DOWNLOAD_URL,
        officialDocsUrl: ZEROTIER_DOCS_URL,
        evidence: [],
        unknownReasons: [],
      },
      direct: {
        configuredPort: 25565,
        rawServerPort: '25565',
        portValid: true,
        portUsingDefault: false,
        serverIpRaw: '',
        bindAddressKind: 'blank_all_interfaces',
        bindAddressExplanation: '',
        serverPropertiesStatus: 'present',
        onlineMode: true,
        whitelistEnabled: false,
        processRunning: true,
        processPid: 1,
        listeningStatus: 'listening',
        listeningAddress: '0.0.0.0:25565',
        listeningConfidence: 'high',
        listeningEvidence: [],
        listeningUnknownReason: null,
        portForwardingStatus: 'unknown',
        firewallStatus: 'unknown',
        publicReachabilityStatus: 'unknown',
        publicReachabilityNote: '',
        suitabilities: [],
      },
      privacyNote: '',
    },
    error: {
      code: 'BACKEND_ERROR',
      message: 'Failed to read connectivity snapshot.',
    },
  };

  const html = renderToStaticMarkup(
    React.createElement(ConnectivityView, {
      section,
      instancesState,
      selectedInstanceId: 'inst_conn_001',
      connectivityState: errState,
      onSelectInstance: NOOP,
      onRefreshDiagnostics: NOOP,
      onOpenInstances: NOOP,
    }),
  );
  assert.match(html, /role="alert"/);
  assert.match(html, /Failed to read connectivity snapshot/);
  assert.doesNotMatch(html, /192\.168\.42\.42/);
  assert.doesNotMatch(html, /STALE SUMMARY MUST NOT SHOW/);
});

test('Stage 13.1: invalid port disables Copy buttons and warns before sharing', () => {
  const section = getSectionById('connectivity');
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
  const invalidPortState: NetworkConnectivitySnapshotState = {
    mode: 'tauri-desktop',
    loading: false,
    snapshot: {
      instanceId: 'inst_conn_001',
      instanceName: 'Friends Realm',
      hostOs: 'windows',
      checkedAtEpochMs: 1_735_000_000_000,
      lifecycleState: 'running',
      serverRunning: true,
      lan: {
        status: 'detected',
        confidence: 'medium',
        interfaces: [
          {
            interfaceId: 'eth_1',
            adapterName: 'Ethernet',
            ipv4Address: '192.168.1.50',
            isPrimaryHint: true,
            audienceExplanation: 'Same Wi-Fi/router.',
            prerequisites: [],
          },
        ],
        multipleInterfacesDetected: false,
        summary: 'Detected 1 LAN interface.',
        evidence: [],
        unknownReasons: [],
      },
      tailscale: {
        provider: 'tailscale',
        status: 'connected_usable',
        confidence: 'medium',
        clientDetected: true,
        addresses: ['100.88.12.34'],
        primaryAddress: '100.88.12.34',
        summary: 'Connected.',
        guidance: '',
        officialDownloadUrl: TAILSCALE_DOWNLOAD_URL,
        officialDocsUrl: TAILSCALE_DOCS_URL,
        evidence: [],
        unknownReasons: [],
      },
      zerotier: {
        provider: 'zerotier',
        status: 'not_detected',
        confidence: 'medium',
        clientDetected: false,
        addresses: [],
        primaryAddress: null,
        summary: 'Not detected.',
        guidance: '',
        officialDownloadUrl: ZEROTIER_DOWNLOAD_URL,
        officialDocsUrl: ZEROTIER_DOCS_URL,
        evidence: [],
        unknownReasons: [],
      },
      direct: {
        configuredPort: null,
        rawServerPort: '99999',
        portValid: false,
        portUsingDefault: false,
        serverIpRaw: '',
        bindAddressKind: 'blank_all_interfaces',
        bindAddressExplanation: '',
        serverPropertiesStatus: 'present',
        onlineMode: true,
        whitelistEnabled: false,
        processRunning: true,
        processPid: 1234,
        listeningStatus: 'unknown',
        listeningAddress: null,
        listeningConfidence: 'none',
        listeningEvidence: [],
        listeningUnknownReason: 'Invalid port',
        portForwardingStatus: 'unknown',
        firewallStatus: 'unknown',
        publicReachabilityStatus: 'unknown',
        publicReachabilityNote: 'Not checked.',
        suitabilities: [],
      },
      privacyNote: 'Local only.',
    },
    error: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(ConnectivityView, {
      section,
      instancesState,
      selectedInstanceId: 'inst_conn_001',
      connectivityState: invalidPortState,
      onSelectInstance: NOOP,
      onRefreshDiagnostics: NOOP,
      onOpenInstances: NOOP,
    }),
  );
  assert.match(html, /Copy unavailable for Ethernet LAN address until server-port is valid/);
  assert.match(html, /Copy unavailable for Tailscale address until server-port is valid/);
  assert.match(html, /Configure a valid server-port before sharing this address/);
  assert.match(html, /aria-live="polite"/);
});

