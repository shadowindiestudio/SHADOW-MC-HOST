import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCommandError, sanitizeDiagnosticText } from './errors';
import { parseTauriCommandError } from './tauriBridge';

test('sanitizeDiagnosticText redacts tokens, passwords, control/bidi characters, and caps length', () => {
  const raw =
    'Auth failed\r\n\u{202E}Bearer secret.jwt.token rcon.password=s3cr3t password=pw1 api_key=abc secret=xyz token=tok1';
  const cleaned = sanitizeDiagnosticText(raw);
  assert.doesNotMatch(cleaned, /secret\.jwt\.token/);
  assert.doesNotMatch(cleaned, /s3cr3t/);
  assert.doesNotMatch(cleaned, /pw1/);
  assert.doesNotMatch(cleaned, /abc/);
  assert.doesNotMatch(cleaned, /xyz/);
  assert.doesNotMatch(cleaned, /tok1/);
  assert.doesNotMatch(cleaned, /[\r\n\u202E]/);
  assert.match(cleaned, /\[REDACTED\]/);

  const long = 'x'.repeat(900);
  const capped = sanitizeDiagnosticText(long);
  assert.ok(capped.length <= 601);
  assert.ok(capped.endsWith('…'));
});

test('classifyCommandError preserves cancelled and uncertain outcome semantics', () => {
  const cancelled = classifyCommandError({
    code: 'OPERATION_CANCELLED',
    message: 'Cancelled by user.',
  });
  assert.equal(cancelled.outcomeKind, 'cancelled');
  assert.equal(cancelled.category, 'cancelled');

  const unknown = classifyCommandError({
    code: 'OUTCOME_UNKNOWN',
    message: 'Process exited during write.',
  });
  assert.equal(unknown.outcomeKind, 'outcome_unknown');
  assert.equal(unknown.retrySafe, false);
  assert.equal(unknown.requiresManualIntervention, true);
  assert.match(unknown.dataSafetyNote, /cannot be guaranteed/i);
});

test('classifyCommandError distinguishes recovery, integrity, conflict, permission, and validation errors', () => {
  const recovery = classifyCommandError({
    code: 'RECOVERY_REQUIRED',
    message: 'Ambiguous restore transaction found.',
  });
  assert.equal(recovery.outcomeKind, 'manual_intervention_required');
  assert.equal(recovery.retrySafe, false);

  const integrity = classifyCommandError({
    code: 'INTEGRITY_ERROR',
    message: 'SHA-256 mismatch on world/level.dat',
  });
  assert.equal(integrity.category, 'integrity_failure');
  assert.equal(integrity.retrySafe, false);

  const conflict = classifyCommandError({
    code: 'STATE_CONFLICT',
    message: 'Backup is running.',
  });
  assert.equal(conflict.category, 'state_conflict');
  assert.equal(conflict.retrySafe, true);

  const perm = classifyCommandError({
    code: 'PERMISSION_DENIED',
    message: 'Access denied.',
  });
  assert.equal(perm.category, 'permission_denied');
  assert.equal(perm.requiresManualIntervention, true);

  const validation = classifyCommandError({
    code: 'INVALID_INPUT',
    message: 'Label too long.',
  });
  assert.equal(validation.category, 'validation');
  assert.equal(validation.retrySafe, true);
  assert.match(validation.dataSafetyNote, /did not modify server data/i);

  const unexpected = classifyCommandError({
    code: 'INTERNAL_ERROR',
    message: 'Boom.',
  });
  assert.equal(unexpected.retrySafe, false);
  assert.match(unexpected.dataSafetyNote, /cannot be guaranteed/i);
});

test('parseTauriCommandError sanitizes backend error messages', () => {
  const parsed = parseTauriCommandError({
    code: 'NETWORK_ERROR',
    message: 'Request failed with Bearer abc123secret\u{202E}',
  });
  assert.equal(parsed.code, 'NETWORK_ERROR');
  assert.doesNotMatch(parsed.message, /abc123secret/);
  assert.doesNotMatch(parsed.message, /\u202E/);
  assert.match(parsed.message, /\[REDACTED\]/);
});

test('s151 sanitizeDiagnosticText redacts extended variants, preserves prose, and protects truncation boundary', () => {
  const variants =
    'password = secretOne; PASSWORD: secretTwo, "password": "my spaced pass", api-key=keyDash apiKey=keyCamel access_token=accTok123 refresh_token=refTok456 RCON_PASSWORD=rconBang! Authorization: Bearer jwt.part.sig';
  const cleaned = sanitizeDiagnosticText(variants);
  for (const leaked of [
    'secretOne',
    'secretTwo',
    'my spaced pass',
    'keyDash',
    'keyCamel',
    'accTok123',
    'refTok456',
    'rconBang!',
    'jwt.part.sig',
  ]) {
    assert.equal(
      cleaned.includes(leaked),
      false,
      `Expected '${leaked}' to be redacted in: ${cleaned}`,
    );
  }
  assert.match(cleaned, /"\[REDACTED\]"/);

  const prose = 'Invalid token count in manifest near secret garden setting.';
  assert.equal(sanitizeDiagnosticText(prose), prose);

  const prefix = 'p'.repeat(588);
  const boundary = `${prefix} password=SUPERSECRETVALUE999999999`;
  const truncated = sanitizeDiagnosticText(boundary);
  assert.equal(truncated.includes('SUPERSECRET'), false);
  assert.ok(truncated.endsWith('…'));
});

test('s151 classifyCommandError covers all 14 Rust AppError codes honestly', () => {
  const cases: Array<[string, string, boolean]> = [
    ['INTERNAL_ERROR', 'internal', false],
    ['INVALID_INPUT', 'validation', true],
    ['NETWORK_ERROR', 'network_unavailable', true],
    ['API_RESPONSE_ERROR', 'network_unavailable', true],
    ['VERSION_NOT_FOUND', 'not_found', true],
    ['PERMISSION_DENIED', 'permission_denied', true],
    ['NOT_FOUND', 'not_found', true],
    ['FILE_ACCESS_ERROR', 'file_access', false],
    ['INTEGRITY_ERROR', 'integrity_failure', false],
    ['OPERATION_CANCELLED', 'cancelled', true],
    ['STATE_CONFLICT', 'state_conflict', true],
    ['RECOVERY_REQUIRED', 'recovery_required', false],
    ['UNSUPPORTED_ENVIRONMENT', 'unsupported_environment', false],
    ['OUTCOME_UNKNOWN', 'outcome_unknown', false],
  ];
  for (const [code, expectedCategory, expectedRetry] of cases) {
    const diag = classifyCommandError({ code, message: `Sample for ${code}` });
    assert.equal(diag.category, expectedCategory, `category mismatch for ${code}`);
    assert.equal(diag.retrySafe, expectedRetry, `retrySafe mismatch for ${code}`);
    assert.equal(diag.technicalCode, code);
  }
});
