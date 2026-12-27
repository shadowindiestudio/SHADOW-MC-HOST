import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_PLAYER_REASON_BYTES,
  PlayerActionResult,
  PlayerAdminSnapshot,
  filterPlayersBySearch,
  formatActionOutcomeLabel,
  formatOnlineQueryStatusLabel,
  validatePlayerActionResult,
  validatePlayerAdminSnapshot,
  validatePlayerNameClient,
  validatePlayerReasonClient,
  validatePlayerUuidClient,
} from './players';
import {
  TauriBridgeAdapter,
  fetchPlayerAdminSnapshot,
  kickOnlinePlayer,
  manageOperator,
  managePlayerBan,
  manageWhitelist,
  queryOnlinePlayers,
} from './tauriBridge';

function makeValidSnapshot(
  overrides: Partial<PlayerAdminSnapshot> = {},
): PlayerAdminSnapshot {
  return {
    instanceId: 'survival-01',
    lifecycleState: 'stopped',
    processRunning: false,
    runId: null,
    stdinAvailable: false,
    serverDirExists: true,
    offlineEditingSupported: true,
    offlineEditingNote: 'Server stopped; offline JSON edits create a verified backup.',
    online: {
      status: 'server_not_running',
      onlineCount: null,
      maxPlayers: null,
      players: [],
      checkedAtEpochMs: 1700000000000,
      message: 'Server is not running.',
      rawEvidenceLine: null,
    },
    whitelist: {
      fileName: 'whitelist.json',
      status: 'valid',
      sha256: 'abc123',
      entryCount: 1,
      errorMessage: null,
      entries: [
        {
          name: 'Steve',
          uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5',
          isOnline: false,
          isOp: false,
          isBanned: false,
        },
      ],
    },
    operators: {
      fileName: 'ops.json',
      status: 'missing',
      sha256: null,
      entryCount: 0,
      errorMessage: null,
      entries: [],
    },
    bans: {
      fileName: 'banned-players.json',
      status: 'missing',
      sha256: null,
      entryCount: 0,
      errorMessage: null,
      entries: [],
    },
    history: [
      {
        name: 'Steve',
        uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5',
        lastEvent: 'Joined the server',
        lastEventTime: '12:34:56',
        sourceNote: 'logs/latest.log',
        isOp: false,
        isWhitelisted: true,
        isBanned: false,
      },
    ],
    historyAvailable: true,
    historyNote: 'Historical only — not live.',
    knownUuidCount: 1,
    fetchedAtEpochMs: 1700000000000,
    ...overrides,
  };
}

function makeValidActionResult(
  overrides: Partial<PlayerActionResult> = {},
): PlayerActionResult {
  return {
    instanceId: 'survival-01',
    runId: null,
    action: 'whitelist_add',
    targetName: 'Alex',
    targetUuid: 'ec561538-f3fd-461d-aff5-086b22154bce',
    outcome: 'applied_offline',
    message: 'Added Alex to whitelist.json offline.',
    backupPath: 'backups/player-permissions/whitelist.json.bak',
    evidenceLine: null,
    executedVia: 'offline_json',
    snapshot: makeValidSnapshot(),
    ...overrides,
  };
}

function previewAdapter(): TauriBridgeAdapter {
  return {
    isTauri: () => false,
    invokeCmd: async () => {
      throw new Error('Must not invoke Tauri command in browser preview');
    },
  };
}

function mockTauriAdapter(
  handler: (cmd: string, args?: Record<string, unknown>) => unknown,
): TauriBridgeAdapter {
  return {
    isTauri: () => true,
    invokeCmd: async (cmd, args) => handler(cmd, args),
  };
}

test('validatePlayerNameClient enforces Minecraft username rules and rejects injections', () => {
  assert.deepEqual(validatePlayerNameClient('Steve'), { valid: true, name: 'Steve' });
  assert.deepEqual(validatePlayerNameClient('Abc'), { valid: true, name: 'Abc' });
  assert.deepEqual(validatePlayerNameClient('Player_123456789'), {
    valid: true,
    name: 'Player_123456789',
  });

  assert.equal(validatePlayerNameClient('').valid, false);
  assert.equal(validatePlayerNameClient('ab').valid, false);
  assert.equal(validatePlayerNameClient('ABCDEFGHIJKLMNOPQ').valid, false);
  assert.equal(validatePlayerNameClient(' Steve').valid, false);
  assert.equal(validatePlayerNameClient('Steve ').valid, false);
  assert.equal(validatePlayerNameClient('Steve\nstop').valid, false);
  assert.equal(validatePlayerNameClient('Steve\rop').valid, false);
  assert.equal(validatePlayerNameClient('Steve\0').valid, false);
  assert.equal(validatePlayerNameClient('Steve\u202e').valid, false);
  assert.equal(validatePlayerNameClient('Steve;say hi').valid, false);
  assert.equal(validatePlayerNameClient('Steve-1').valid, false);
  assert.equal(validatePlayerNameClient('@a').valid, false);
});

test('validatePlayerUuidClient normalizes valid UUIDs and rejects malformed ones', () => {
  assert.deepEqual(
    validatePlayerUuidClient('069A79F4-44E9-4726-A5BE-FCA90E38AAF5'),
    { valid: true, uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5' },
  );
  assert.equal(validatePlayerUuidClient('').valid, false);
  assert.equal(validatePlayerUuidClient(' 069a79f4-44e9-4726-a5be-fca90e38aaf5').valid, false);
  assert.equal(validatePlayerUuidClient('069a79f444e94726a5befca90e38aaf5').valid, false);
  assert.equal(validatePlayerUuidClient('not-a-uuid').valid, false);
});

test('validatePlayerReasonClient trims optional text and rejects controls, bidi, and oversize UTF-8', () => {
  assert.deepEqual(validatePlayerReasonClient(''), { valid: true, reason: null });
  assert.deepEqual(validatePlayerReasonClient('   '), { valid: true, reason: null });
  assert.deepEqual(validatePlayerReasonClient('  Griefing spawn  '), {
    valid: true,
    reason: 'Griefing spawn',
  });

  assert.equal(validatePlayerReasonClient('Line 1\nstop').valid, false);
  assert.equal(validatePlayerReasonClient('Line 1\rstop').valid, false);
  assert.equal(validatePlayerReasonClient('Bad\0reason').valid, false);
  assert.equal(validatePlayerReasonClient('Bad\u009b31mreason').valid, false);
  assert.equal(validatePlayerReasonClient('Bad\u202ereason').valid, false);
  assert.equal(validatePlayerReasonClient('Bad\u2066reason').valid, false);
  assert.equal(
    validatePlayerReasonClient('a'.repeat(MAX_PLAYER_REASON_BYTES)).valid,
    true,
  );
  assert.equal(
    validatePlayerReasonClient('a'.repeat(MAX_PLAYER_REASON_BYTES + 1)).valid,
    false,
  );
  // Multi-byte UTF-8 check: 101 x 'é' = 202 bytes > 200
  assert.equal(validatePlayerReasonClient('é'.repeat(101)).valid, false);
});

test('validatePlayerAdminSnapshot and validatePlayerActionResult validate shapes strictly', () => {
  const validSnap = makeValidSnapshot();
  assert.deepEqual(validatePlayerAdminSnapshot(validSnap), validSnap);
  assert.equal(validatePlayerAdminSnapshot(null), null);
  assert.equal(
    validatePlayerAdminSnapshot({ ...validSnap, instanceId: '../escape' }),
    null,
  );
  assert.equal(
    validatePlayerAdminSnapshot({
      ...validSnap,
      online: { ...validSnap.online, status: 'fake_status' },
    }),
    null,
  );
  assert.equal(
    validatePlayerAdminSnapshot({
      ...validSnap,
      whitelist: { ...validSnap.whitelist, status: 'bogus' },
    }),
    null,
  );

  const validRes = makeValidActionResult();
  assert.deepEqual(validatePlayerActionResult(validRes), validRes);
  assert.equal(
    validatePlayerActionResult({ ...validRes, outcome: 'magic_ok' }),
    null,
  );
  assert.equal(
    validatePlayerActionResult({ ...validRes, snapshot: null }),
    null,
  );
});

test('filterPlayersBySearch and label formatters behave deterministically', () => {
  const items = [
    { name: 'Steve', uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5' },
    { name: 'Alex', uuid: null },
  ];
  assert.equal(filterPlayersBySearch(items, '').length, 2);
  assert.deepEqual(filterPlayersBySearch(items, 'ste'), [items[0]]);
  assert.deepEqual(filterPlayersBySearch(items, 'FCA90E38'), [items[0]]);
  assert.deepEqual(filterPlayersBySearch(items, 'alex'), [items[1]]);
  assert.equal(filterPlayersBySearch(items, 'nobody').length, 0);

  assert.equal(formatOnlineQueryStatusLabel('server_not_running'), 'Server offline');
  assert.equal(formatOnlineQueryStatusLabel('no_players_online'), '0 online');
  assert.equal(formatOnlineQueryStatusLabel('refreshed'), 'Live refreshed');
  assert.equal(formatOnlineQueryStatusLabel('stale'), 'Last observed (stale)');
  assert.equal(formatOnlineQueryStatusLabel('timeout'), 'Query timed out');
  assert.equal(formatOnlineQueryStatusLabel('unavailable'), 'Unavailable');

  assert.equal(formatActionOutcomeLabel('confirmed'), 'Confirmed by PaperMC');
  assert.equal(formatActionOutcomeLabel('rejected'), 'Rejected by PaperMC');
  assert.equal(
    formatActionOutcomeLabel('unknown_timeout'),
    'Outcome unknown (timed out)',
  );
  assert.equal(formatActionOutcomeLabel('submitted'), 'Submitted to console');
  assert.equal(
    formatActionOutcomeLabel('applied_offline'),
    'Saved offline (backup verified)',
  );
});

test('Stage 12 IPC bridges behave honestly in browser preview mode', async () => {
  const adapter = previewAdapter();

  const snap = await fetchPlayerAdminSnapshot('survival-01', false, adapter);
  assert.equal(snap.mode, 'browser-preview');
  assert.equal(snap.snapshot, null);
  assert.equal(snap.error, null);

  const online = await queryOnlinePlayers('survival-01', null, adapter);
  assert.equal(online.mode, 'browser-preview');
  assert.equal(online.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const wl = await manageWhitelist(
    {
      instanceId: 'survival-01',
      action: 'add',
      playerName: 'Steve',
      userConfirmed: true,
    },
    adapter,
  );
  assert.equal(wl.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const op = await manageOperator(
    {
      instanceId: 'survival-01',
      action: 'grant',
      playerName: 'Steve',
      userConfirmed: true,
    },
    adapter,
  );
  assert.equal(op.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const kick = await kickOnlinePlayer(
    {
      instanceId: 'survival-01',
      playerName: 'Steve',
      reason: 'AFK',
      userConfirmed: true,
    },
    adapter,
  );
  assert.equal(kick.error?.code, 'DESKTOP_RUNTIME_REQUIRED');

  const ban = await managePlayerBan(
    {
      instanceId: 'survival-01',
      action: 'ban',
      playerName: 'Griefer1',
      reason: 'Griefing',
      userConfirmed: true,
    },
    adapter,
  );
  assert.equal(ban.error?.code, 'DESKTOP_RUNTIME_REQUIRED');
});

test('Stage 12 mutating IPC bridges enforce confirmation and input validation before invoking backend', async () => {
  let calls = 0;
  const adapter = mockTauriAdapter(() => {
    calls += 1;
    return makeValidActionResult();
  });

  const wlUnconfirmed = await manageWhitelist(
    { instanceId: 'survival-01', action: 'add', playerName: 'Steve', userConfirmed: false },
    adapter,
  );
  assert.equal(wlUnconfirmed.error?.code, 'INVALID_INPUT');

  const opUnconfirmed = await manageOperator(
    { instanceId: 'survival-01', action: 'grant', playerName: 'Steve', userConfirmed: false },
    adapter,
  );
  assert.equal(opUnconfirmed.error?.code, 'INVALID_INPUT');

  const kickUnconfirmed = await kickOnlinePlayer(
    { instanceId: 'survival-01', playerName: 'Steve', userConfirmed: false },
    adapter,
  );
  assert.equal(kickUnconfirmed.error?.code, 'INVALID_INPUT');

  const banUnconfirmed = await managePlayerBan(
    { instanceId: 'survival-01', action: 'ban', playerName: 'Steve', userConfirmed: false },
    adapter,
  );
  assert.equal(banUnconfirmed.error?.code, 'INVALID_INPUT');

  const badName = await manageWhitelist(
    { instanceId: 'survival-01', action: 'add', playerName: 'Steve\nstop', userConfirmed: true },
    adapter,
  );
  assert.equal(badName.error?.code, 'INVALID_INPUT');

  const badUuid = await manageOperator(
    {
      instanceId: 'survival-01',
      action: 'grant',
      playerName: 'Steve',
      playerUuid: 'bad-uuid',
      userConfirmed: true,
    },
    adapter,
  );
  assert.equal(badUuid.error?.code, 'INVALID_INPUT');

  const badReason = await kickOnlinePlayer(
    {
      instanceId: 'survival-01',
      playerName: 'Steve',
      reason: 'bye\nstop',
      userConfirmed: true,
    },
    adapter,
  );
  assert.equal(badReason.error?.code, 'INVALID_INPUT');

  assert.equal(calls, 0);
});

test('Stage 12 IPC bridges round-trip valid payloads and reject malformed backend responses', async () => {
  const received: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
  const adapter = mockTauriAdapter((cmd, args) => {
    received.push({ cmd, args });
    if (cmd === 'get_player_admin_snapshot' || cmd === 'query_online_players') {
      return makeValidSnapshot();
    }
    return makeValidActionResult({
      action: cmd,
      outcome: 'confirmed',
    });
  });

  const snap = await fetchPlayerAdminSnapshot('survival-01', true, adapter);
  assert.equal(snap.error, null);
  assert.equal(snap.snapshot?.instanceId, 'survival-01');

  const online = await queryOnlinePlayers('survival-01', 7, adapter);
  assert.equal(online.error, null);
  assert.deepEqual(received[1], {
    cmd: 'query_online_players',
    args: { input: { instanceId: 'survival-01', expectedRunId: 7 } },
  });

  const wl = await manageWhitelist(
    {
      instanceId: 'survival-01',
      action: 'add',
      playerName: 'Alex',
      playerUuid: 'EC561538-F3FD-461D-AFF5-086B22154BCE',
      expectedFileSha256: 'abc123',
      userConfirmed: true,
    },
    adapter,
  );
  assert.equal(wl.error, null);
  assert.equal(
    (received[2].args?.input as Record<string, unknown>).playerUuid,
    'ec561538-f3fd-461d-aff5-086b22154bce',
  );

  const badAdapter = mockTauriAdapter(() => ({ broken: true }));
  const badSnap = await fetchPlayerAdminSnapshot('survival-01', false, badAdapter);
  assert.equal(badSnap.error?.code, 'INVALID_PAYLOAD');
  const badAction = await managePlayerBan(
    {
      instanceId: 'survival-01',
      action: 'unban',
      playerName: 'Steve',
      userConfirmed: true,
    },
    badAdapter,
  );
  assert.equal(badAction.error?.code, 'INVALID_PAYLOAD');
});

test('Stage 12.1: reason safety, strict payload validation, and cross-instance rejection', async () => {
  // Unsafe formatting / separator / zero-width characters rejected
  assert.equal(validatePlayerReasonClient('§cFake red').valid, false);
  assert.equal(validatePlayerReasonClient('line\u2028break').valid, false);
  assert.equal(validatePlayerReasonClient('para\u2029break').valid, false);
  assert.equal(validatePlayerReasonClient('zw\u200bspace').valid, false);
  assert.equal(validatePlayerReasonClient('bom\ufeffhere').valid, false);
  // Safe quotes, backslashes, spaces, punctuation, and ordinary Unicode preserved
  assert.deepEqual(validatePlayerReasonClient('Rule "2" \\ café!'), {
    valid: true,
    reason: 'Rule "2" \\ café!',
  });

  // Strict lifecycleState, executedVia, non-empty action, and finite checkedAtEpochMs
  const baseSnap = makeValidSnapshot();
  assert.equal(
    validatePlayerAdminSnapshot({ ...baseSnap, lifecycleState: 'made_up' }),
    null,
  );
  assert.equal(
    validatePlayerAdminSnapshot({
      ...baseSnap,
      online: { ...baseSnap.online, checkedAtEpochMs: Number.NaN },
    }),
    null,
  );
  const baseRes = makeValidActionResult();
  assert.equal(
    validatePlayerActionResult({ ...baseRes, executedVia: 'rcon_secret' }),
    null,
  );
  assert.equal(validatePlayerActionResult({ ...baseRes, action: '   ' }), null);
  assert.equal(
    validatePlayerActionResult({
      ...baseRes,
      snapshot: makeValidSnapshot({ instanceId: 'other-instance' }),
    }),
    null,
  );

  // Cross-instance mismatch rejected by every Stage 12 bridge function
  const mismatchAdapter = mockTauriAdapter((cmd) => {
    if (cmd === 'get_player_admin_snapshot' || cmd === 'query_online_players') {
      return makeValidSnapshot({ instanceId: 'wrong-server' });
    }
    return makeValidActionResult({
      instanceId: 'wrong-server',
      snapshot: makeValidSnapshot({ instanceId: 'wrong-server' }),
    });
  });

  assert.equal(
    (await fetchPlayerAdminSnapshot('survival-01', false, mismatchAdapter)).error
      ?.code,
    'INVALID_PAYLOAD',
  );
  assert.equal(
    (await queryOnlinePlayers('survival-01', null, mismatchAdapter)).error?.code,
    'INVALID_PAYLOAD',
  );
  assert.equal(
    (
      await manageWhitelist(
        {
          instanceId: 'survival-01',
          action: 'add',
          playerName: 'Steve',
          userConfirmed: true,
        },
        mismatchAdapter,
      )
    ).error?.code,
    'INVALID_PAYLOAD',
  );
  assert.equal(
    (
      await manageOperator(
        {
          instanceId: 'survival-01',
          action: 'grant',
          playerName: 'Steve',
          userConfirmed: true,
        },
        mismatchAdapter,
      )
    ).error?.code,
    'INVALID_PAYLOAD',
  );
  assert.equal(
    (
      await kickOnlinePlayer(
        {
          instanceId: 'survival-01',
          playerName: 'Steve',
          userConfirmed: true,
        },
        mismatchAdapter,
      )
    ).error?.code,
    'INVALID_PAYLOAD',
  );
  assert.equal(
    (
      await managePlayerBan(
        {
          instanceId: 'survival-01',
          action: 'ban',
          playerName: 'Steve',
          userConfirmed: true,
        },
        mismatchAdapter,
      )
    ).error?.code,
    'INVALID_PAYLOAD',
  );
});
