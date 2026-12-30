import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NetworkConnectivitySnapshot,
  TAILSCALE_DOCS_URL,
  TAILSCALE_DOWNLOAD_URL,
  ZEROTIER_DOCS_URL,
  ZEROTIER_DOWNLOAD_URL,
  buildConnectionInstruction,
  formatListeningStatusLabel,
  formatPrivateNetworkStatusLabel,
  getRecommendedConnectionSummary,
  isPrivateLanIpv4,
  isValidIpv4,
  isValidIpv6,
  isValidPort,
  validateNetworkConnectivitySnapshot,
} from './connectivity';
import { fetchNetworkConnectivitySnapshot } from './tauriBridge';

function makeValidSnapshot(
  overrides: Partial<NetworkConnectivitySnapshot> = {},
): NetworkConnectivitySnapshot {
  return {
    instanceId: 'inst_stage13_001',
    instanceName: 'Survival World',
    hostOs: 'windows',
    checkedAtEpochMs: 1_735_000_000_000,
    lifecycleState: 'running',
    serverRunning: true,
    lan: {
      status: 'detected',
      confidence: 'medium',
      interfaces: [
        {
          interfaceId: 'ethernet_192.168.1.50',
          adapterName: 'Ethernet',
          ipv4Address: '192.168.1.50',
          isPrimaryHint: true,
          audienceExplanation: 'Same Wi-Fi or router.',
          prerequisites: ['Same router', 'Firewall allows Java'],
        },
        {
          interfaceId: 'wifi_10.0.0.15',
          adapterName: 'Wi-Fi',
          ipv4Address: '10.0.0.15',
          isPrimaryHint: false,
          audienceExplanation: 'Same Wi-Fi or router.',
          prerequisites: ['Same router'],
        },
      ],
      multipleInterfacesDetected: true,
      summary: 'Detected 2 LAN addresses.',
      evidence: ['ipconfig'],
      unknownReasons: ['Firewall unverified'],
    },
    tailscale: {
      provider: 'tailscale',
      status: 'connected_usable',
      confidence: 'medium',
      clientDetected: true,
      addresses: ['100.88.12.34', 'fd7a:115c:a1e0::1'],
      primaryAddress: '100.88.12.34',
      summary: 'Connected with address.',
      guidance: 'Friends must join your Tailnet.',
      officialDownloadUrl: TAILSCALE_DOWNLOAD_URL,
      officialDocsUrl: TAILSCALE_DOCS_URL,
      evidence: ['BackendState=Running'],
      unknownReasons: ['Peer access unverified'],
    },
    zerotier: {
      provider: 'zerotier',
      status: 'not_detected',
      confidence: 'medium',
      clientDetected: false,
      addresses: [],
      primaryAddress: null,
      summary: 'Not detected.',
      guidance: 'Optional.',
      officialDownloadUrl: ZEROTIER_DOWNLOAD_URL,
      officialDocsUrl: ZEROTIER_DOCS_URL,
      evidence: ['Checked standard folders'],
      unknownReasons: ['Custom path not scanned'],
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
      whitelistEnabled: false,
      processRunning: true,
      processPid: 4321,
      listeningStatus: 'listening',
      listeningAddress: '0.0.0.0:25565',
      listeningConfidence: 'high',
      listeningEvidence: ['netstat confirmed'],
      listeningUnknownReason: null,
      portForwardingStatus: 'unknown',
      firewallStatus: 'unknown',
      publicReachabilityStatus: 'unknown',
      publicReachabilityNote: 'Public reachability is not tested.',
      suitabilities: [
        { method: 'lan', status: 'caution', reason: 'Firewall unverified.' },
        { method: 'tailscale', status: 'caution', reason: 'Peer access unverified.' },
        { method: 'zerotier', status: 'unknown', reason: 'Not detected.' },
        { method: 'direct_public', status: 'unknown', reason: 'Not tested.' },
      ],
    },
    privacyNote: 'Local only.',
    ...overrides,
  };
}

test('LAN IPv4 validator accepts RFC 1918 and rejects loopback, unspecified, CGNAT, link-local, multicast, public', () => {
  assert.equal(isPrivateLanIpv4('192.168.1.50'), true);
  assert.equal(isPrivateLanIpv4('10.0.0.2'), true);
  assert.equal(isPrivateLanIpv4('172.16.0.1'), true);
  assert.equal(isPrivateLanIpv4('172.31.255.254'), true);

  assert.equal(isPrivateLanIpv4('127.0.0.1'), false);
  assert.equal(isPrivateLanIpv4('0.0.0.0'), false);
  assert.equal(isPrivateLanIpv4('169.254.1.2'), false);
  assert.equal(isPrivateLanIpv4('224.0.0.1'), false);
  assert.equal(isPrivateLanIpv4('255.255.255.255'), false);
  assert.equal(isPrivateLanIpv4('100.64.0.1'), false);
  assert.equal(isPrivateLanIpv4('8.8.8.8'), false);
  assert.equal(isPrivateLanIpv4('192.168.01.1'), false);
  assert.equal(isValidIpv4('999.1.1.1'), false);
});

test('IPv6, port, and connection instruction formatting work cleanly', () => {
  assert.equal(isValidIpv6('fd7a:115c:a1e0::1'), true);
  assert.equal(isValidIpv6('::1'), true);
  assert.equal(isValidIpv6('not::valid::ip'), false);
  assert.equal(isValidPort(25565), true);
  assert.equal(isValidPort(0), false);
  assert.equal(isValidPort(65536), false);
  assert.equal(buildConnectionInstruction('192.168.1.50', 25565), '192.168.1.50:25565');
  assert.equal(
    buildConnectionInstruction('fd7a:115c:a1e0::1', 25566),
    '[fd7a:115c:a1e0::1]:25566',
  );
});

test('validateNetworkConnectivitySnapshot accepts valid payload and rejects malformed, unsafe, or mismatched payloads', () => {
  const valid = makeValidSnapshot();
  assert.ok(validateNetworkConnectivitySnapshot(valid, 'inst_stage13_001'));

  // Cross-instance mismatch rejected
  assert.equal(validateNetworkConnectivitySnapshot(valid, 'inst_other_999'), null);

  // Loopback smuggled into LAN interfaces rejected
  const badLan = makeValidSnapshot({
    lan: {
      ...valid.lan,
      interfaces: [{ ...valid.lan.interfaces[0], ipv4Address: '127.0.0.1' }],
    },
  });
  assert.equal(validateNetworkConnectivitySnapshot(badLan), null);

  // Untrusted or cross-provider URL rejected
  const badUrl = makeValidSnapshot({
    tailscale: {
      ...valid.tailscale,
      officialDownloadUrl: 'https://evil.example/download',
    },
  });
  assert.equal(validateNetworkConnectivitySnapshot(badUrl), null);

  const swappedProviderUrl = makeValidSnapshot({
    tailscale: {
      ...valid.tailscale,
      officialDownloadUrl: ZEROTIER_DOWNLOAD_URL,
    },
  });
  assert.equal(validateNetworkConnectivitySnapshot(swappedProviderUrl), null);

  // Contradictory connected_usable without address rejected
  const emptyUsable = makeValidSnapshot({
    tailscale: {
      ...valid.tailscale,
      status: 'connected_usable',
      addresses: [],
      primaryAddress: null,
    },
  });
  assert.equal(validateNetworkConnectivitySnapshot(emptyUsable), null);

  // Non-unknown public reachability claim rejected
  const fakePublic = makeValidSnapshot({
    direct: {
      ...valid.direct,
      publicReachabilityStatus: 'reachable' as unknown as 'unknown',
    },
  });
  assert.equal(validateNetworkConnectivitySnapshot(fakePublic), null);

  // Invalid port rejected
  const badPort = makeValidSnapshot({
    direct: { ...valid.direct, configuredPort: 70000 },
  });
  assert.equal(validateNetworkConnectivitySnapshot(badPort), null);
});

test('recommendation and label formatters never claim public reachability or ready-when-stopped', () => {
  const stopped = makeValidSnapshot({
    lifecycleState: 'stopped',
    serverRunning: false,
    direct: {
      ...makeValidSnapshot().direct,
      listeningStatus: 'server_stopped',
    },
  });
  assert.match(getRecommendedConnectionSummary(stopped), /Start the server first/i);
  assert.equal(formatListeningStatusLabel('server_stopped'), 'Server stopped (not active)');

  const loopback = makeValidSnapshot({
    direct: {
      ...makeValidSnapshot().direct,
      bindAddressKind: 'loopback_only',
    },
  });
  assert.match(getRecommendedConnectionSummary(loopback), /blocking other computers/i);

  const invalidPort = makeValidSnapshot({
    direct: {
      ...makeValidSnapshot().direct,
      portValid: false,
      configuredPort: null,
    },
  });
  assert.match(getRecommendedConnectionSummary(invalidPort), /invalid server-port/i);

  assert.equal(formatPrivateNetworkStatusLabel('not_detected'), 'Not detected');
  assert.equal(
    formatPrivateNetworkStatusLabel('installed_status_unknown'),
    'Installed · Status unknown',
  );
  assert.equal(
    formatPrivateNetworkStatusLabel('installed_disconnected'),
    'Installed · Disconnected',
  );
  assert.equal(
    formatPrivateNetworkStatusLabel('connected_usable'),
    'Connected · Address detected',
  );
  assert.equal(
    formatPrivateNetworkStatusLabel('connected_no_address'),
    'Connected · No usable address',
  );
  assert.equal(
    formatPrivateNetworkStatusLabel('detection_unavailable'),
    'Detection unavailable',
  );
});

test('fetchNetworkConnectivitySnapshot handles browser preview honestly, rejects invalid IDs and mismatched payloads', async () => {
  const preview = await fetchNetworkConnectivitySnapshot('inst_stage13_001', {
    isTauri: () => false,
    invokeCmd: async () => {
      throw new Error('must not be called in preview');
    },
  });
  assert.equal(preview.mode, 'browser-preview');
  assert.equal(preview.snapshot, null);
  assert.equal(preview.error, null);

  const invalidId = await fetchNetworkConnectivitySnapshot('../bad', {
    isTauri: () => true,
    invokeCmd: async () => makeValidSnapshot(),
  });
  assert.equal(invalidId.error?.code, 'INVALID_INPUT');

  const mismatched = await fetchNetworkConnectivitySnapshot('inst_stage13_999', {
    isTauri: () => true,
    invokeCmd: async () => makeValidSnapshot({ instanceId: 'inst_stage13_001' }),
  });
  assert.equal(mismatched.snapshot, null);
  assert.equal(mismatched.error?.code, 'INVALID_PAYLOAD');

  const ok = await fetchNetworkConnectivitySnapshot('inst_stage13_001', {
    isTauri: () => true,
    invokeCmd: async (cmd) => {
      assert.equal(cmd, 'get_network_connectivity_snapshot');
      return makeValidSnapshot();
    },
  });
  assert.equal(ok.mode, 'tauri-desktop');
  assert.equal(ok.error, null);
  assert.equal(ok.snapshot?.instanceId, 'inst_stage13_001');
});

test('Stage 13.1: strict IPv6 rejects malformed colon patterns', () => {
  assert.equal(isValidIpv6(':1:2:3:4:5:6:7:8'), false);
  assert.equal(isValidIpv6('1:2:3:4:5:6:7:8:'), false);
  assert.equal(isValidIpv6(':::'), false);
  assert.equal(isValidIpv6(':::1'), false);
  assert.equal(isValidIpv6('1:::2'), false);
  assert.equal(isValidIpv6('::'), true);
  assert.equal(isValidIpv6('::1'), true);
  assert.equal(isValidIpv6('fd7a:115c:a1e0::1'), true);
  assert.equal(isValidIpv6('2001:0db8:0000:0000:0000:0000:0000:0001'), true);
});

test('Stage 13.1: validator rejects contradictory LAN, direct, and lifecycle fields', () => {
  const valid = makeValidSnapshot();

  // lan.status === 'detected' with empty interfaces
  assert.equal(
    validateNetworkConnectivitySnapshot(
      makeValidSnapshot({
        lan: { ...valid.lan, status: 'detected', interfaces: [], multipleInterfacesDetected: false },
      }),
    ),
    null,
  );

  // multipleInterfacesDetected mismatch
  assert.equal(
    validateNetworkConnectivitySnapshot(
      makeValidSnapshot({
        lan: { ...valid.lan, multipleInterfacesDetected: false },
      }),
    ),
    null,
  );

  // serverRunning vs lifecycleState mismatch
  assert.equal(
    validateNetworkConnectivitySnapshot(
      makeValidSnapshot({ lifecycleState: 'stopped', serverRunning: true }),
    ),
    null,
  );

  // stopped server claiming listening
  assert.equal(
    validateNetworkConnectivitySnapshot(
      makeValidSnapshot({
        lifecycleState: 'stopped',
        serverRunning: false,
        direct: { ...valid.direct, listeningStatus: 'listening' },
      }),
    ),
    null,
  );

  // portValid: false with non-null configuredPort
  assert.equal(
    validateNetworkConnectivitySnapshot(
      makeValidSnapshot({
        direct: { ...valid.direct, portValid: false, configuredPort: 25565 },
      }),
    ),
    null,
  );

  // invalid serverPropertiesStatus
  assert.equal(
    validateNetworkConnectivitySnapshot(
      makeValidSnapshot({
        direct: { ...valid.direct, serverPropertiesStatus: 'corrupted_mystery' },
      }),
    ),
    null,
  );

  // unknown suitability method
  assert.equal(
    validateNetworkConnectivitySnapshot(
      makeValidSnapshot({
        direct: {
          ...valid.direct,
          suitabilities: [{ method: 'ngrok', status: 'caution', reason: 'fake' }],
        },
      }),
    ),
    null,
  );

  // invalid listeningAddress
  assert.equal(
    validateNetworkConnectivitySnapshot(
      makeValidSnapshot({
        direct: { ...valid.direct, listeningAddress: 'not-a-socket' },
      }),
    ),
    null,
  );

  // unsafe epoch ms
  assert.equal(
    validateNetworkConnectivitySnapshot(
      makeValidSnapshot({ checkedAtEpochMs: Number.MAX_SAFE_INTEGER + 1000 }),
    ),
    null,
  );
});

test('Stage 13.1: unavailable server.properties produces accurate guidance', () => {
  const unavailable = makeValidSnapshot({
    direct: {
      ...makeValidSnapshot().direct,
      serverPropertiesStatus: 'unavailable',
      portValid: false,
      configuredPort: null,
    },
  });
  assert.match(getRecommendedConnectionSummary(unavailable), /could not be read/i);
});

