import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchRuntimeBridgeState,
  isTauriRuntime,
  parseTauriCommandError,
  validateFoundationInfo,
} from './tauriBridge';

test('parseTauriCommandError normalizes structured, string, and unknown errors', () => {
  assert.deepEqual(
    parseTauriCommandError({ code: 'INTERNAL_ERROR', message: 'Disk full' }),
    { code: 'INTERNAL_ERROR', message: 'Disk full' },
  );
  assert.deepEqual(parseTauriCommandError('Permission denied'), {
    code: 'COMMAND_ERROR',
    message: 'Permission denied',
  });
  assert.deepEqual(parseTauriCommandError(null), {
    code: 'UNKNOWN_ERROR',
    message: 'An unexpected error occurred while contacting the desktop backend.',
  });
});

test('validateFoundationInfo validates complete payload and rejects incomplete objects', () => {
  const valid = validateFoundationInfo({
    appName: 'SHADOW MC HOST',
    appVersion: '0.1.0',
    runtimeFramework: 'Tauri v2',
    targetServerSoftware: 'PaperMC',
    hostOs: 'windows',
    hostArch: 'x86_64',
  });
  assert.equal(valid?.appName, 'SHADOW MC HOST');
  assert.equal(valid?.targetServerSoftware, 'PaperMC');

  assert.equal(validateFoundationInfo({ appName: 'SHADOW MC HOST' }), null);
  assert.equal(validateFoundationInfo(null), null);
});

test('fetchRuntimeBridgeState reports browser-preview honestly outside Tauri', async () => {
  assert.equal(isTauriRuntime(), false);
  const state = await fetchRuntimeBridgeState();
  assert.equal(state.mode, 'browser-preview');
  assert.equal(state.connected, false);
  assert.equal(state.info, null);
  assert.equal(state.error, null);
  assert.ok(state.checkedAt);
});
