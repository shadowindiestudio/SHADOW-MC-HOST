import {
  INSTANCE_LIFECYCLE_STATES,
  InstanceLifecycleState,
} from './instances';

export const DEFAULT_MINECRAFT_PORT = 25565;

export const TAILSCALE_DOWNLOAD_URL = 'https://tailscale.com/download';
export const TAILSCALE_DOCS_URL = 'https://tailscale.com/kb';
export const ZEROTIER_DOWNLOAD_URL = 'https://www.zerotier.com/download/';
export const ZEROTIER_DOCS_URL = 'https://docs.zerotier.com/';

export type DetectionConfidence = 'high' | 'medium' | 'low' | 'none';

export type LanDetectionStatus =
  | 'detected'
  | 'no_usable_interfaces'
  | 'unavailable'
  | 'unsupported'
  | 'failed';

export type PrivateNetworkClientStatus =
  | 'not_detected'
  | 'installed_status_unknown'
  | 'installed_disconnected'
  | 'connected_usable'
  | 'connected_no_address'
  | 'detection_unavailable';

export type ListeningStatus =
  | 'server_stopped'
  | 'server_starting'
  | 'server_stopping'
  | 'server_failed'
  | 'listening'
  | 'not_listening'
  | 'unknown';

export type BindAddressKind =
  | 'blank_all_interfaces'
  | 'unspecified_all_interfaces'
  | 'private_ipv4'
  | 'loopback_only'
  | 'specific_ipv4_or_ipv6'
  | 'invalid'
  | 'unknown';

export type SuitabilityStatus = 'suitable' | 'caution' | 'blocked' | 'unknown';

export interface LanInterfaceCandidate {
  interfaceId: string;
  adapterName: string;
  ipv4Address: string;
  isPrimaryHint: boolean;
  audienceExplanation: string;
  prerequisites: string[];
}

export interface LanDiagnostics {
  status: LanDetectionStatus;
  confidence: DetectionConfidence;
  interfaces: LanInterfaceCandidate[];
  multipleInterfacesDetected: boolean;
  summary: string;
  evidence: string[];
  unknownReasons: string[];
}

export interface PrivateNetworkDiagnostics {
  provider: string;
  status: PrivateNetworkClientStatus;
  confidence: DetectionConfidence;
  clientDetected: boolean;
  addresses: string[];
  primaryAddress: string | null;
  summary: string;
  guidance: string;
  officialDownloadUrl: string;
  officialDocsUrl: string;
  evidence: string[];
  unknownReasons: string[];
}

export interface MethodSuitability {
  method: string;
  status: SuitabilityStatus;
  reason: string;
}

export interface DirectConnectionDiagnostics {
  configuredPort: number | null;
  rawServerPort: string | null;
  portValid: boolean;
  portUsingDefault: boolean;
  serverIpRaw: string | null;
  bindAddressKind: BindAddressKind;
  bindAddressExplanation: string;
  serverPropertiesStatus: string;
  onlineMode: boolean | null;
  whitelistEnabled: boolean | null;
  processRunning: boolean;
  processPid: number | null;
  listeningStatus: ListeningStatus;
  listeningAddress: string | null;
  listeningConfidence: DetectionConfidence;
  listeningEvidence: string[];
  listeningUnknownReason: string | null;
  portForwardingStatus: 'unknown';
  firewallStatus: 'unknown';
  publicReachabilityStatus: 'unknown';
  publicReachabilityNote: string;
  suitabilities: MethodSuitability[];
}

export interface NetworkConnectivitySnapshot {
  instanceId: string;
  instanceName: string;
  hostOs: string;
  checkedAtEpochMs: number;
  lifecycleState: InstanceLifecycleState;
  serverRunning: boolean;
  lan: LanDiagnostics;
  tailscale: PrivateNetworkDiagnostics;
  zerotier: PrivateNetworkDiagnostics;
  direct: DirectConnectionDiagnostics;
  privacyNote: string;
}

const VALID_CONFIDENCE = new Set<DetectionConfidence>([
  'high',
  'medium',
  'low',
  'none',
]);

const VALID_LAN_STATUS = new Set<LanDetectionStatus>([
  'detected',
  'no_usable_interfaces',
  'unavailable',
  'unsupported',
  'failed',
]);

const VALID_VPN_STATUS = new Set<PrivateNetworkClientStatus>([
  'not_detected',
  'installed_status_unknown',
  'installed_disconnected',
  'connected_usable',
  'connected_no_address',
  'detection_unavailable',
]);

const VALID_LISTENING_STATUS = new Set<ListeningStatus>([
  'server_stopped',
  'server_starting',
  'server_stopping',
  'server_failed',
  'listening',
  'not_listening',
  'unknown',
]);

const VALID_BIND_KIND = new Set<BindAddressKind>([
  'blank_all_interfaces',
  'unspecified_all_interfaces',
  'private_ipv4',
  'loopback_only',
  'specific_ipv4_or_ipv6',
  'invalid',
  'unknown',
]);

const VALID_SUITABILITY = new Set<SuitabilityStatus>([
  'suitable',
  'caution',
  'blocked',
  'unknown',
]);

const VALID_LIFECYCLE = new Set<InstanceLifecycleState>(
  INSTANCE_LIFECYCLE_STATES,
);

const VALID_SERVER_PROPS_STATUS = new Set<string>([
  'present',
  'missing',
  'malformed',
  'unavailable',
]);

const VALID_SUITABILITY_METHODS = new Set<string>([
  'lan',
  'tailscale',
  'zerotier',
  'direct_public',
]);

const OFFICIAL_URL_ALLOWLIST = new Set<string>([
  TAILSCALE_DOWNLOAD_URL,
  TAILSCALE_DOCS_URL,
  ZEROTIER_DOWNLOAD_URL,
  ZEROTIER_DOCS_URL,
]);

export function parseIpv4Octets(value: string): [number, number, number, number] | null {
  const trimmed = value.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    if (part.length > 1 && part.startsWith('0')) {
      return null;
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return null;
    }
    octets.push(n);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

export function isValidIpv4(value: string): boolean {
  return parseIpv4Octets(value) !== null;
}

export function isPrivateLanIpv4(value: string): boolean {
  const o = parseIpv4Octets(value);
  if (!o) {
    return false;
  }
  const [a, b] = o;
  // Exclude loopback, unspecified, link-local, multicast, broadcast, and CGNAT (100.64/10).
  if (a === 127 || a === 0 || (a === 169 && b === 254) || a >= 224) {
    return false;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return false;
  }
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function isValidIpv6(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes(' ') || !trimmed.includes(':')) {
    return false;
  }
  if (!/^[0-9a-fA-F:]+$/.test(trimmed)) {
    return false;
  }
  if (trimmed.includes(':::')) {
    return false;
  }
  if (trimmed.startsWith(':') && !trimmed.startsWith('::')) {
    return false;
  }
  if (trimmed.endsWith(':') && !trimmed.endsWith('::')) {
    return false;
  }
  const doubleColons = trimmed.split('::').length - 1;
  if (doubleColons > 1) {
    return false;
  }
  if (doubleColons === 0) {
    const parts = trimmed.split(':');
    return (
      parts.length === 8 &&
      parts.every((s) => s.length >= 1 && s.length <= 4)
    );
  }
  const [left, right] = trimmed.split('::');
  const leftParts = left.length > 0 ? left.split(':') : [];
  const rightParts = right.length > 0 ? right.split(':') : [];
  if (leftParts.length + rightParts.length >= 8) {
    return false;
  }
  return [...leftParts, ...rightParts].every(
    (s) => s.length >= 1 && s.length <= 4,
  );
}

export function isValidIpAddress(value: string): boolean {
  return isValidIpv4(value) || isValidIpv6(value);
}

export function isValidSocketAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']:');
    if (closeIdx <= 1) {
      return false;
    }
    const host = trimmed.slice(1, closeIdx);
    const portStr = trimmed.slice(closeIdx + 2);
    if (!/^\d+$/.test(portStr)) {
      return false;
    }
    return isValidIpv6(host) && isValidPort(Number(portStr));
  }
  const colonIdx = trimmed.lastIndexOf(':');
  if (colonIdx <= 0) {
    return false;
  }
  const host = trimmed.slice(0, colonIdx);
  const portStr = trimmed.slice(colonIdx + 1);
  if (!/^\d+$/.test(portStr)) {
    return false;
  }
  const port = Number(portStr);
  if (!isValidPort(port)) {
    return false;
  }
  return host === '*' || isValidIpv4(host);
}

export function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function isStringArray(val: unknown): val is string[] {
  return Array.isArray(val) && val.every((x) => typeof x === 'string');
}

function isNullableString(val: unknown): val is string | null {
  return val === null || typeof val === 'string';
}

function validateLanDiagnostics(raw: unknown): LanDiagnostics | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const o = raw as Record<string, unknown>;
  if (
    !VALID_LAN_STATUS.has(o.status as LanDetectionStatus) ||
    !VALID_CONFIDENCE.has(o.confidence as DetectionConfidence) ||
    !Array.isArray(o.interfaces) ||
    typeof o.multipleInterfacesDetected !== 'boolean' ||
    typeof o.summary !== 'string' ||
    !isStringArray(o.evidence) ||
    !isStringArray(o.unknownReasons)
  ) {
    return null;
  }

  const interfaces: LanInterfaceCandidate[] = [];
  for (const item of o.interfaces) {
    if (!item || typeof item !== 'object') {
      return null;
    }
    const i = item as Record<string, unknown>;
    if (
      typeof i.interfaceId !== 'string' ||
      i.interfaceId.trim().length === 0 ||
      typeof i.adapterName !== 'string' ||
      typeof i.ipv4Address !== 'string' ||
      !isPrivateLanIpv4(i.ipv4Address) ||
      typeof i.isPrimaryHint !== 'boolean' ||
      typeof i.audienceExplanation !== 'string' ||
      !isStringArray(i.prerequisites)
    ) {
      return null;
    }
    interfaces.push({
      interfaceId: i.interfaceId,
      adapterName: i.adapterName,
      ipv4Address: i.ipv4Address,
      isPrimaryHint: i.isPrimaryHint,
      audienceExplanation: i.audienceExplanation,
      prerequisites: i.prerequisites,
    });
  }

  if (o.status === 'detected' && interfaces.length === 0) {
    return null;
  }
  if (o.status !== 'detected' && interfaces.length > 0) {
    return null;
  }
  if (o.multipleInterfacesDetected !== (interfaces.length > 1)) {
    return null;
  }

  return {
    status: o.status as LanDetectionStatus,
    confidence: o.confidence as DetectionConfidence,
    interfaces,
    multipleInterfacesDetected: o.multipleInterfacesDetected,
    summary: o.summary,
    evidence: o.evidence,
    unknownReasons: o.unknownReasons,
  };
}

function validatePrivateNetworkDiagnostics(
  raw: unknown,
  expectedProvider: 'tailscale' | 'zerotier',
): PrivateNetworkDiagnostics | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const o = raw as Record<string, unknown>;
  const expectedDownloadUrl =
    expectedProvider === 'tailscale' ? TAILSCALE_DOWNLOAD_URL : ZEROTIER_DOWNLOAD_URL;
  const expectedDocsUrl =
    expectedProvider === 'tailscale' ? TAILSCALE_DOCS_URL : ZEROTIER_DOCS_URL;
  if (
    o.provider !== expectedProvider ||
    !VALID_VPN_STATUS.has(o.status as PrivateNetworkClientStatus) ||
    !VALID_CONFIDENCE.has(o.confidence as DetectionConfidence) ||
    typeof o.clientDetected !== 'boolean' ||
    !isStringArray(o.addresses) ||
    !isNullableString(o.primaryAddress) ||
    typeof o.summary !== 'string' ||
    typeof o.guidance !== 'string' ||
    typeof o.officialDownloadUrl !== 'string' ||
    typeof o.officialDocsUrl !== 'string' ||
    o.officialDownloadUrl !== expectedDownloadUrl ||
    o.officialDocsUrl !== expectedDocsUrl ||
    !OFFICIAL_URL_ALLOWLIST.has(o.officialDownloadUrl) ||
    !OFFICIAL_URL_ALLOWLIST.has(o.officialDocsUrl) ||
    !isStringArray(o.evidence) ||
    !isStringArray(o.unknownReasons)
  ) {
    return null;
  }

  for (const addr of o.addresses) {
    if (!isValidIpAddress(addr)) {
      return null;
    }
  }
  if (o.primaryAddress !== null && !isValidIpAddress(o.primaryAddress)) {
    return null;
  }
  if (
    o.status === 'connected_usable' &&
    (o.addresses.length === 0 || o.primaryAddress === null || !o.clientDetected)
  ) {
    return null;
  }

  return {
    provider: o.provider as string,
    status: o.status as PrivateNetworkClientStatus,
    confidence: o.confidence as DetectionConfidence,
    clientDetected: o.clientDetected,
    addresses: o.addresses,
    primaryAddress: o.primaryAddress,
    summary: o.summary,
    guidance: o.guidance,
    officialDownloadUrl: o.officialDownloadUrl,
    officialDocsUrl: o.officialDocsUrl,
    evidence: o.evidence,
    unknownReasons: o.unknownReasons,
  };
}

function validateDirectDiagnostics(raw: unknown): DirectConnectionDiagnostics | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const o = raw as Record<string, unknown>;
  const portOk =
    o.configuredPort === null ||
    (typeof o.configuredPort === 'number' && isValidPort(o.configuredPort));
  const pidOk =
    o.processPid === null ||
    (typeof o.processPid === 'number' && Number.isInteger(o.processPid) && o.processPid > 0);
  if (
    !portOk ||
    !isNullableString(o.rawServerPort) ||
    typeof o.portValid !== 'boolean' ||
    typeof o.portUsingDefault !== 'boolean' ||
    !isNullableString(o.serverIpRaw) ||
    !VALID_BIND_KIND.has(o.bindAddressKind as BindAddressKind) ||
    typeof o.bindAddressExplanation !== 'string' ||
    typeof o.serverPropertiesStatus !== 'string' ||
    !VALID_SERVER_PROPS_STATUS.has(o.serverPropertiesStatus) ||
    (o.onlineMode !== null && typeof o.onlineMode !== 'boolean') ||
    (o.whitelistEnabled !== null && typeof o.whitelistEnabled !== 'boolean') ||
    typeof o.processRunning !== 'boolean' ||
    !pidOk ||
    !VALID_LISTENING_STATUS.has(o.listeningStatus as ListeningStatus) ||
    !isNullableString(o.listeningAddress) ||
    (o.listeningAddress !== null && !isValidSocketAddress(o.listeningAddress)) ||
    !VALID_CONFIDENCE.has(o.listeningConfidence as DetectionConfidence) ||
    !isStringArray(o.listeningEvidence) ||
    !isNullableString(o.listeningUnknownReason) ||
    o.portForwardingStatus !== 'unknown' ||
    o.firewallStatus !== 'unknown' ||
    o.publicReachabilityStatus !== 'unknown' ||
    typeof o.publicReachabilityNote !== 'string' ||
    !Array.isArray(o.suitabilities)
  ) {
    return null;
  }
  if (!o.portValid && o.configuredPort !== null) {
    return null;
  }
  if (o.portValid && o.configuredPort === null) {
    return null;
  }

  const suitabilities: MethodSuitability[] = [];
  for (const s of o.suitabilities) {
    if (!s || typeof s !== 'object') {
      return null;
    }
    const item = s as Record<string, unknown>;
    if (
      typeof item.method !== 'string' ||
      !VALID_SUITABILITY_METHODS.has(item.method) ||
      !VALID_SUITABILITY.has(item.status as SuitabilityStatus) ||
      typeof item.reason !== 'string'
    ) {
      return null;
    }
    suitabilities.push({
      method: item.method,
      status: item.status as SuitabilityStatus,
      reason: item.reason,
    });
  }

  return {
    configuredPort: o.configuredPort as number | null,
    rawServerPort: o.rawServerPort as string | null,
    portValid: o.portValid,
    portUsingDefault: o.portUsingDefault,
    serverIpRaw: o.serverIpRaw as string | null,
    bindAddressKind: o.bindAddressKind as BindAddressKind,
    bindAddressExplanation: o.bindAddressExplanation,
    serverPropertiesStatus: o.serverPropertiesStatus,
    onlineMode: o.onlineMode as boolean | null,
    whitelistEnabled: o.whitelistEnabled as boolean | null,
    processRunning: o.processRunning,
    processPid: o.processPid as number | null,
    listeningStatus: o.listeningStatus as ListeningStatus,
    listeningAddress: o.listeningAddress as string | null,
    listeningConfidence: o.listeningConfidence as DetectionConfidence,
    listeningEvidence: o.listeningEvidence,
    listeningUnknownReason: o.listeningUnknownReason as string | null,
    portForwardingStatus: 'unknown',
    firewallStatus: 'unknown',
    publicReachabilityStatus: 'unknown',
    publicReachabilityNote: o.publicReachabilityNote,
    suitabilities,
  };
}

export function validateNetworkConnectivitySnapshot(
  raw: unknown,
  expectedInstanceId?: string,
): NetworkConnectivitySnapshot | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const o = raw as Record<string, unknown>;
  if (
    typeof o.instanceId !== 'string' ||
    o.instanceId.trim().length === 0 ||
    typeof o.instanceName !== 'string' ||
    typeof o.hostOs !== 'string' ||
    typeof o.checkedAtEpochMs !== 'number' ||
    !Number.isFinite(o.checkedAtEpochMs) ||
    o.checkedAtEpochMs < 0 ||
    o.checkedAtEpochMs > Number.MAX_SAFE_INTEGER ||
    !VALID_LIFECYCLE.has(o.lifecycleState as InstanceLifecycleState) ||
    typeof o.serverRunning !== 'boolean' ||
    typeof o.privacyNote !== 'string'
  ) {
    return null;
  }
  if (o.serverRunning !== (o.lifecycleState === 'running')) {
    return null;
  }
  if (expectedInstanceId && o.instanceId !== expectedInstanceId.trim()) {
    return null;
  }

  const lan = validateLanDiagnostics(o.lan);
  const tailscale = validatePrivateNetworkDiagnostics(o.tailscale, 'tailscale');
  const zerotier = validatePrivateNetworkDiagnostics(o.zerotier, 'zerotier');
  const direct = validateDirectDiagnostics(o.direct);
  if (!lan || !tailscale || !zerotier || !direct) {
    return null;
  }
  if (
    o.lifecycleState === 'stopped' &&
    direct.listeningStatus !== 'server_stopped'
  ) {
    return null;
  }

  return {
    instanceId: o.instanceId,
    instanceName: o.instanceName,
    hostOs: o.hostOs,
    checkedAtEpochMs: o.checkedAtEpochMs,
    lifecycleState: o.lifecycleState as InstanceLifecycleState,
    serverRunning: o.serverRunning,
    lan,
    tailscale,
    zerotier,
    direct,
    privacyNote: o.privacyNote,
  };
}

export function buildConnectionInstruction(address: string, port: number): string {
  const trimmed = address.trim();
  const formattedHost = isValidIpv6(trimmed) ? `[${trimmed}]` : trimmed;
  return `${formattedHost}:${port}`;
}

export function formatPrivateNetworkStatusLabel(status: PrivateNetworkClientStatus): string {
  switch (status) {
    case 'not_detected':
      return 'Not detected';
    case 'installed_status_unknown':
      return 'Installed · Status unknown';
    case 'installed_disconnected':
      return 'Installed · Disconnected';
    case 'connected_usable':
      return 'Connected · Address detected';
    case 'connected_no_address':
      return 'Connected · No usable address';
    case 'detection_unavailable':
      return 'Detection unavailable';
  }
}

export function formatListeningStatusLabel(status: ListeningStatus): string {
  switch (status) {
    case 'server_stopped':
      return 'Server stopped (not active)';
    case 'server_starting':
      return 'Server starting';
    case 'server_stopping':
      return 'Server stopping';
    case 'server_failed':
      return 'Server failed';
    case 'listening':
      return 'Listening on TCP port';
    case 'not_listening':
      return 'Not listening on expected port';
    case 'unknown':
      return 'Unknown';
  }
}

export function formatLanStatusLabel(status: LanDetectionStatus): string {
  switch (status) {
    case 'detected':
      return 'Private LAN address detected';
    case 'no_usable_interfaces':
      return 'No usable LAN address found';
    case 'unavailable':
      return 'Detection unavailable';
    case 'unsupported':
      return 'Not supported on this OS';
    case 'failed':
      return 'Detection failed';
  }
}

export function formatSuitabilityLabel(status: SuitabilityStatus): string {
  switch (status) {
    case 'suitable':
      return 'Suitable';
    case 'caution':
      return 'Needs verification';
    case 'blocked':
      return 'Blocked';
    case 'unknown':
      return 'Unknown';
  }
}

export function getRecommendedConnectionSummary(
  snapshot: NetworkConnectivitySnapshot,
): string {
  if (snapshot.direct.serverPropertiesStatus === 'unavailable') {
    return 'server.properties could not be read right now. Fix the unreadable configuration file before sharing a connection address.';
  }
  if (!snapshot.direct.portValid) {
    return 'Fix the invalid server-port value in server.properties before sharing any connection address.';
  }
  if (
    snapshot.direct.bindAddressKind === 'loopback_only' ||
    snapshot.direct.bindAddressKind === 'invalid'
  ) {
    return 'server-ip is currently blocking other computers from connecting. Clear server-ip (leave it blank) and restart the server.';
  }
  if (!snapshot.serverRunning) {
    return 'Start the server first. While it is stopped, active listening and connection readiness cannot be checked.';
  }
  if (snapshot.direct.listeningStatus === 'not_listening') {
    return 'The server is running, but the configured TCP port did not show up as listening for this server process. Check the Server Console for startup errors or port conflicts.';
  }
  if (snapshot.lan.status === 'detected' && snapshot.lan.interfaces.length > 0) {
    return 'For friends on the same Wi-Fi/router, try the detected LAN address below. For friends in other homes, Tailscale or ZeroTier is usually simpler and safer than router port forwarding.';
  }
  if (snapshot.tailscale.status === 'connected_usable') {
    return 'Tailscale is connected with a private address. Friends authorized in your Tailnet can try that address once firewall rules allow Minecraft.';
  }
  if (snapshot.zerotier.status === 'connected_usable') {
    return 'ZeroTier is connected with a private address. Friends authorized in your ZeroTier network can try that address once firewall rules allow Minecraft.';
  }
  return 'Connection options could not be confirmed automatically. Review the LAN, Tailscale, ZeroTier, and Advanced sections below.';
}
