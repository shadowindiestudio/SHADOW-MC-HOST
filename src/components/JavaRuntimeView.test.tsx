import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JavaRuntimeView } from './JavaRuntimeView';
import { getSectionById } from '../lib/navigation';
import type { JavaScanState } from '../lib/tauriBridge';

const JAVA_SECTION = getSectionById('java');

test('JavaRuntimeView renders honest browser-preview notice without mock Java data', () => {
  const previewState: JavaScanState = {
    mode: 'browser-preview',
    loading: false,
    hasScanned: false,
    report: null,
    error: null,
    checkedAt: '12:00:00 PM',
  };

  const html = renderToStaticMarkup(
    React.createElement(JavaRuntimeView, {
      section: JAVA_SECTION,
      javaScanState: previewState,
      onScanJava: () => {},
    }),
  );

  assert.match(html, /Java detection requires the native Tauri desktop runtime/);
  assert.match(html, /No mock Java installations are shown here/);
  assert.doesNotMatch(html, /OpenJDK 64-Bit/);
});

test('JavaRuntimeView renders empty state when Tauri scan detects zero installations', () => {
  const emptyState: JavaScanState = {
    mode: 'tauri-desktop',
    loading: false,
    hasScanned: true,
    report: {
      scannedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      checkedLocations: ['JAVA_HOME (not set)', 'System PATH'],
      installations: [],
    },
    error: null,
    checkedAt: '12:01:00 PM',
  };

  const html = renderToStaticMarkup(
    React.createElement(JavaRuntimeView, {
      section: JAVA_SECTION,
      javaScanState: emptyState,
      onScanJava: () => {},
    }),
  );

  assert.match(html, /No Java installations detected on this system/);
  assert.match(html, /Refresh Java Scan/);
  assert.match(html, /Inspected locations \(2\)/);
});

test('JavaRuntimeView renders detected valid and invalid Java installations clearly', () => {
  const detectedState: JavaScanState = {
    mode: 'tauri-desktop',
    loading: false,
    hasScanned: true,
    report: {
      scannedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      checkedLocations: ['System PATH'],
      installations: [
        {
          id: 'java-21',
          executablePath: 'C:\\Program Files\\Eclipse Adoptium\\jdk-21\\bin\\java.exe',
          discoverySources: ['PATH'],
          validationStatus: 'detected_valid',
          rawVersion: '21.0.5',
          majorVersion: 21,
          vendor: 'Eclipse Adoptium',
          runtimeName: 'OpenJDK Runtime Environment Temurin-21.0.5+11',
          architecture: '64-bit',
          compatibilityStatus: 'pending_target_version',
          compatibilityNote:
            'Java 21 (version 21.0.5) detected. PaperMC compatibility will be evaluated once a target Minecraft version is selected in a future stage.',
          diagnosticMessage: null,
        },
        {
          id: 'java-broken',
          executablePath: 'C:\\Broken\\java.exe',
          discoverySources: ['JAVA_HOME'],
          validationStatus: 'invalid',
          rawVersion: null,
          majorVersion: null,
          vendor: null,
          runtimeName: null,
          architecture: null,
          compatibilityStatus: 'not_applicable',
          compatibilityNote:
            'This executable could not be validated and cannot be used for PaperMC servers.',
          diagnosticMessage: 'Java executable path does not exist on disk.',
        },
      ],
    },
    error: null,
    checkedAt: '12:02:00 PM',
  };

  const html = renderToStaticMarkup(
    React.createElement(JavaRuntimeView, {
      section: JAVA_SECTION,
      javaScanState: detectedState,
      onScanJava: () => {},
    }),
  );

  assert.match(html, /Java 21/);
  assert.match(html, /21\.0\.5/);
  assert.match(html, /Eclipse Adoptium/);
  assert.match(html, /Version Verified/);
  assert.match(html, /Awaiting PaperMC Target/);
  assert.match(html, /Invalid \/ Inaccessible/);
  assert.match(html, /Java executable path does not exist on disk\./);
});

test('JavaRuntimeView renders scan error state cleanly', () => {
  const errorState: JavaScanState = {
    mode: 'tauri-desktop',
    loading: false,
    hasScanned: true,
    report: null,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Failed to read environment variables.',
    },
    checkedAt: '12:03:00 PM',
  };

  const html = renderToStaticMarkup(
    React.createElement(JavaRuntimeView, {
      section: JAVA_SECTION,
      javaScanState: errorState,
      onScanJava: () => {},
    }),
  );

  assert.match(html, /Java scan failed \(INTERNAL_ERROR\)/);
  assert.match(html, /Failed to read environment variables\./);
});

test('JavaRuntimeView renders explicit ready-to-scan state in Tauri desktop before first scan', () => {
  const readyState: JavaScanState = {
    mode: 'tauri-desktop',
    loading: false,
    hasScanned: false,
    report: null,
    error: null,
    checkedAt: null,
  };

  const html = renderToStaticMarkup(
    React.createElement(JavaRuntimeView, {
      section: JAVA_SECTION,
      javaScanState: readyState,
      onScanJava: () => {},
    }),
  );

  assert.match(html, /Ready to scan local Java installations/);
  assert.match(html, /Scan Java Installations/);
  assert.doesNotMatch(html, /Detected Java Executables/);
});

test('JavaRuntimeView shows scanning banner and hides stale results while loading', () => {
  const loadingState: JavaScanState = {
    mode: 'tauri-desktop',
    loading: true,
    hasScanned: true,
    report: {
      scannedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      checkedLocations: ['System PATH'],
      installations: [
        {
          id: 'stale-java-17',
          executablePath: 'C:\\Program Files\\Zulu\\zulu-17\\bin\\java.exe',
          discoverySources: ['PATH'],
          validationStatus: 'detected_valid',
          rawVersion: '17.0.12',
          majorVersion: 17,
          vendor: 'Azul Zulu',
          runtimeName: 'OpenJDK Runtime Environment Zulu17.52+17-CA',
          architecture: '64-bit',
          compatibilityStatus: 'pending_target_version',
          compatibilityNote: 'Stale note that must stay hidden during scan.',
          diagnosticMessage: null,
        },
      ],
    },
    error: null,
    checkedAt: '12:04:00 PM',
  };

  const html = renderToStaticMarkup(
    React.createElement(JavaRuntimeView, {
      section: JAVA_SECTION,
      javaScanState: loadingState,
      onScanJava: () => {},
    }),
  );

  assert.match(html, /Scanning local Java installations\.\.\./);
  assert.match(html, /Scanning Java\.\.\./);
  assert.doesNotMatch(html, /Detected Java Executables/);
  assert.doesNotMatch(html, /Stale note that must stay hidden during scan\./);
});

test('JavaRuntimeView renders multiple Java versions including paths with spaces and unverified binaries', () => {
  const multiState: JavaScanState = {
    mode: 'tauri-desktop',
    loading: false,
    hasScanned: true,
    report: {
      scannedAtEpochMs: 1734000000000,
      hostOs: 'windows',
      checkedLocations: [
        'JAVA_HOME (C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.5)',
        'C:\\Program Files (x86)\\Java',
      ],
      installations: [
        {
          id: 'java-21',
          executablePath:
            'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.5+11\\bin\\java.exe',
          discoverySources: ['JAVA_HOME', 'PATH'],
          validationStatus: 'detected_valid',
          rawVersion: '21.0.5',
          majorVersion: 21,
          vendor: 'Eclipse Adoptium',
          runtimeName: 'OpenJDK Runtime Environment Temurin-21.0.5+11',
          architecture: '64-bit',
          compatibilityStatus: 'pending_target_version',
          compatibilityNote:
            'Java 21 (version 21.0.5) detected. PaperMC compatibility pending.',
          diagnosticMessage: null,
        },
        {
          id: 'java-8',
          executablePath:
            'C:\\Program Files\\Java\\jdk1.8.0_412\\bin\\java.exe',
          discoverySources: ['C:\\Program Files\\Java'],
          validationStatus: 'detected_valid',
          rawVersion: '1.8.0_412',
          majorVersion: 8,
          vendor: 'Oracle',
          runtimeName: 'Java(TM) SE Runtime Environment (build 1.8.0_412-b08)',
          architecture: '64-bit',
          compatibilityStatus: 'pending_target_version',
          compatibilityNote:
            'Java 8 (version 1.8.0_412) detected. PaperMC compatibility pending.',
          diagnosticMessage: null,
        },
        {
          id: 'java-unverified',
          executablePath: 'D:\\Custom Java Build\\bin\\java.exe',
          discoverySources: ['PATH'],
          validationStatus: 'unverified',
          rawVersion: null,
          majorVersion: null,
          vendor: null,
          runtimeName: null,
          architecture: null,
          compatibilityStatus: 'not_applicable',
          compatibilityNote:
            'Compatibility cannot be evaluated because the Java version could not be verified.',
          diagnosticMessage: 'Custom build banner',
        },
      ],
    },
    error: null,
    checkedAt: '12:05:00 PM',
  };

  const html = renderToStaticMarkup(
    React.createElement(JavaRuntimeView, {
      section: JAVA_SECTION,
      javaScanState: multiState,
      onScanJava: () => {},
    }),
  );

  assert.match(html, /Java 21/);
  assert.match(html, /Java 8/);
  assert.match(html, /1\.8\.0_412/);
  assert.match(html, /Unidentified Java Executable/);
  assert.match(html, /D:\\Custom Java Build\\bin\\java\.exe/);
  assert.match(html, /Unverified Version/);
  assert.match(html, /All \(3\)/);
  assert.match(html, /Verified \(2\)/);
  assert.match(html, /Unverified \/ Invalid \(1\)/);
});
