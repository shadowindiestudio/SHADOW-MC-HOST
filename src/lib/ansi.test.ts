import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatConsoleTimestamp,
  parseAnsiSegments,
  stripAnsiForSearch,
} from './ansi';

test('parseAnsiSegments handles plain text, ANSI SGR colors, styles, and reset codes', () => {
  const input =
    '\x1b[32;1m[12:34:56 INFO]:\x1b[0m Done (4.2s)! \x1b[91;4mAlert\x1b[0m';
  const result = parseAnsiSegments(input);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.segments, [
    { text: '[12:34:56 INFO]:', fg: 'green', bold: true },
    { text: ' Done (4.2s)! ' },
    { text: 'Alert', fg: 'bright_red', underline: true },
  ]);
});

test('parseAnsiSegments safely strips malformed, incomplete, OSC, and control sequences without garbage', () => {
  const malformed =
    'Start\x1b[31;999;BAD!Middle\x1b]0;WindowTitle\x07\x00\x07End\x1b[38;5';
  const result = parseAnsiSegments(malformed);
  const combined = result.segments.map((s) => s.text).join('');
  assert.equal(combined.includes('\x1b'), false);
  assert.equal(combined.includes('\x07'), false);
  assert.equal(combined.includes('\x00'), false);
  assert.match(combined, /^Start.*Middle.*End$/);
});

test('parseAnsiSegments enforces character and segment caps on hostile lines', () => {
  const longLine = 'A'.repeat(5000);
  const capped = parseAnsiSegments(longLine, 200);
  assert.equal(capped.truncated, true);
  assert.equal(capped.segments.map((s) => s.text).join('').length, 200);

  const manySegments = Array.from(
    { length: 200 },
    (_, i) => `\x1b[${31 + (i % 6)}mX`,
  ).join('');
  const segCapped = parseAnsiSegments(manySegments, 5000, 10);
  assert.equal(segCapped.truncated, true);
  assert.equal(segCapped.segments.length, 10);
});

test('stripAnsiForSearch matches visible text across ANSI color boundaries', () => {
  const line = '\x1b[33m[WARN]\x1b[0m Player \x1b[1mSteve\x1b[0m <script>alert(1)</script>';
  const plain = stripAnsiForSearch(line);
  assert.equal(plain, '[WARN] Player Steve <script>alert(1)</script>');
});

test('formatConsoleTimestamp formats valid timestamps and handles invalid values safely', () => {
  assert.equal(formatConsoleTimestamp(0), '—');
  assert.equal(formatConsoleTimestamp(Number.NaN), '—');
  const sample = formatConsoleTimestamp(new Date(2026, 11, 27, 9, 5, 3).getTime());
  assert.equal(sample, '09:05:03');
});

test('Stage 11.1: strips C1/bidi controls, consumes overlong CSI/OSC without leakage, preserves surrogate pairs, and searches past 1024 segments', () => {
  const dirty = 'A\u0085\u009b31m\u202espoof\u2066B';
  assert.equal(stripAnsiForSearch(dirty), 'AspoofB');
  assert.equal(
    parseAnsiSegments(dirty).segments.map((s) => s.text).join(''),
    'AspoofB',
  );

  // Overlong CSI (>64 param bytes) and OSC (>256 bytes) must not leak trailing parameters or payload.
  const longCsi = `Start\x1b[${'1;'.repeat(50)}mEnd`;
  assert.equal(stripAnsiForSearch(longCsi), 'StartEnd');
  assert.equal(
    parseAnsiSegments(longCsi).segments.map((s) => s.text).join(''),
    'StartEnd',
  );

  const longOsc = `Before\x1b]0;${'x'.repeat(320)}\x07After`;
  assert.equal(stripAnsiForSearch(longOsc), 'BeforeAfter');
  assert.equal(
    parseAnsiSegments(longOsc).segments.map((s) => s.text).join(''),
    'BeforeAfter',
  );

  // UTF-16 surrogate pair must not be split when hitting charCap.
  const emojiRes = parseAnsiSegments('🚀🔥', 1);
  assert.equal(emojiRes.truncated, true);
  assert.equal(emojiRes.segments.map((s) => s.text).join(''), '🚀');

  // stripAnsiForSearch must preserve trailing tokens even past 1,024 SGR transitions.
  const manySgr =
    Array.from({ length: 1100 }, (_, i) => `\x1b[${31 + (i % 6)}mZ`).join('') +
    'NEEDLE_AT_TAIL';
  assert.equal(stripAnsiForSearch(manySgr).endsWith('NEEDLE_AT_TAIL'), true);
});

