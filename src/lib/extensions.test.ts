import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MODULE_MANIFEST_SCHEMA_VERSION,
  formatExtensionStatusLabel,
  isValidModuleId,
  isValidModuleVersion,
  validateExtensionDiscoveryReport,
  validateExtensionManifest,
} from './extensions';
import { TauriBridgeAdapter, discoverExtensions } from './tauriBridge';

const VALID_MANIFEST = {
  schemaVersion: MODULE_MANIFEST_SCHEMA_VERSION,
  id: 'example-module',
  name: 'Example Module',
  version: '0.1.0',
  type: 'tool',
  enabled: false,
  description: 'Metadata-only example module.',
};

const VALID_REPORT = {
  canonicalDirectory: 'C:\\AppData\\modules',
  directoryExists: true,
  executionSupported: false,
  truncated: false,
  validCount: 1,
  invalidCount: 0,
  duplicateCount: 0,
  extensions: [
    {
      directoryName: 'example-module',
      status: 'valid',
      manifest: VALID_MANIFEST,
      executable: false,
      message: 'Valid manifest metadata (inactive; no code is executed).',
    },
  ],
  lifecycleHooks: ['before_server_start', 'application_shutdown'],
  note: 'Metadata only.',
};

test('isValidModuleId and isValidModuleVersion reject traversal and invalid values', () => {
  assert.equal(isValidModuleId('example-module'), true);
  assert.equal(isValidModuleId('mod_1'), true);
  assert.equal(isValidModuleId('../escape'), false);
  assert.equal(isValidModuleId('UPPERCASE'), false);
  assert.equal(isValidModuleId('ab'), false);
  assert.equal(isValidModuleId('has space'), false);
  assert.equal(isValidModuleId(' leading'), false);

  assert.equal(isValidModuleVersion('0.1.0'), true);
  assert.equal(isValidModuleVersion('1.21.11'), true);
  assert.equal(isValidModuleVersion('1.0'), false);
  assert.equal(isValidModuleVersion('1.0.0-alpha'), false);
});

test('validateExtensionManifest rejects unknown fields, wrong schemaVersion, and bad bounds', () => {
  assert.ok(validateExtensionManifest(VALID_MANIFEST));
  assert.equal(
    validateExtensionManifest({ ...VALID_MANIFEST, entrypoint: 'evil.exe' }),
    null,
  );
  assert.equal(
    validateExtensionManifest({ ...VALID_MANIFEST, schemaVersion: 2 }),
    null,
  );
  assert.equal(
    validateExtensionManifest({ ...VALID_MANIFEST, type: 'shell' }),
    null,
  );
  assert.equal(
    validateExtensionManifest({ ...VALID_MANIFEST, name: 'x'.repeat(65) }),
    null,
  );
  assert.equal(
    validateExtensionManifest({ ...VALID_MANIFEST, description: 'x'.repeat(281) }),
    null,
  );
});

test('validateExtensionDiscoveryReport enforces inert V1 invariants (no execution)', () => {
  assert.ok(validateExtensionDiscoveryReport(VALID_REPORT));
  assert.equal(
    validateExtensionDiscoveryReport({ ...VALID_REPORT, executionSupported: true }),
    null,
  );
  assert.equal(
    validateExtensionDiscoveryReport({
      ...VALID_REPORT,
      extensions: [{ ...VALID_REPORT.extensions[0], executable: true }],
    }),
    null,
  );
  assert.equal(formatExtensionStatusLabel('valid'), 'Valid (Inert)');
  assert.equal(formatExtensionStatusLabel('unsafe_path'), 'Rejected Path');
});

test('discoverExtensions stays honest in browser preview and rejects unsafe payloads', async () => {
  const previewAdapter: TauriBridgeAdapter = {
    isTauri: () => false,
    invokeCmd: async () => {
      throw new Error('Must not invoke Tauri in browser preview');
    },
  };
  const preview = await discoverExtensions(previewAdapter);
  assert.equal(preview.mode, 'browser-preview');
  assert.equal(preview.report, null);
  assert.equal(preview.error, null);

  const okAdapter: TauriBridgeAdapter = {
    isTauri: () => true,
    invokeCmd: async () => VALID_REPORT,
  };
  const ok = await discoverExtensions(okAdapter);
  assert.equal(ok.mode, 'tauri-desktop');
  assert.equal(ok.report?.validCount, 1);
  assert.equal(ok.report?.executionSupported, false);

  const unsafeAdapter: TauriBridgeAdapter = {
    isTauri: () => true,
    invokeCmd: async () => ({ ...VALID_REPORT, executionSupported: true }),
  };
  const bad = await discoverExtensions(unsafeAdapter);
  assert.equal(bad.report, null);
  assert.equal(bad.error?.code, 'INVALID_PAYLOAD');
});

test('s151 enforces Rust parity on leading zeros, control/bidi chars, code-point length, and message sanitization', () => {
  assert.equal(isValidModuleVersion('0.1.0'), true);
  assert.equal(isValidModuleVersion('01.2.3'), false);
  assert.equal(isValidModuleVersion('1.02.3'), false);
  assert.equal(isValidModuleVersion('1.2.03'), false);

  assert.equal(
    validateExtensionManifest({ ...VALID_MANIFEST, name: 'Bad\u202EName' }),
    null,
  );
  assert.equal(
    validateExtensionManifest({ ...VALID_MANIFEST, description: 'Line1\nLine2' }),
    null,
  );

  // 64 Unicode code points (emoji are 2 UTF-16 code units each) must pass just like Rust chars().count().
  const sixtyFourEmoji = '🧩'.repeat(64);
  assert.ok(validateExtensionManifest({ ...VALID_MANIFEST, name: sixtyFourEmoji }));
  assert.equal(
    validateExtensionManifest({ ...VALID_MANIFEST, name: '🧩'.repeat(65) }),
    null,
  );

  const sanitizedReport = validateExtensionDiscoveryReport({
    ...VALID_REPORT,
    extensions: [
      {
        ...VALID_REPORT.extensions[0],
        message: 'Manifest error\u202E password=supersecret',
      },
    ],
  });
  assert.ok(sanitizedReport);
  assert.equal(sanitizedReport.extensions[0].message.includes('supersecret'), false);
  assert.equal(sanitizedReport.extensions[0].message.includes('\u202E'), false);
  assert.match(sanitizedReport.extensions[0].message, /\[REDACTED\]/);
});
