import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  HelpCircle,
  Info,
  Network,
  RefreshCw,
  Shield,
  ShieldAlert,
  Wifi,
} from 'lucide-react';
import { formatLifecycleStateLabel } from '../lib/instances';
import { WorkspaceSection } from '../lib/navigation';
import {
  PrivateNetworkDiagnostics,
  SuitabilityStatus,
  TAILSCALE_DOCS_URL,
  TAILSCALE_DOWNLOAD_URL,
  ZEROTIER_DOCS_URL,
  ZEROTIER_DOWNLOAD_URL,
  buildConnectionInstruction,
  formatLanStatusLabel,
  formatListeningStatusLabel,
  formatPrivateNetworkStatusLabel,
  formatSuitabilityLabel,
  getRecommendedConnectionSummary,
} from '../lib/connectivity';
import {
  NetworkConnectivitySnapshotState,
  ServerInstancesState,
} from '../lib/tauriBridge';

const REFRESH_COOLDOWN_MS = 1500;

export interface ConnectivityViewProps {
  section: WorkspaceSection;
  instancesState: ServerInstancesState;
  selectedInstanceId: string | null;
  connectivityState: NetworkConnectivitySnapshotState;
  onSelectInstance: (instanceId: string | null) => void;
  onRefreshDiagnostics: (instanceId: string) => void;
  onOpenInstances: () => void;
  defaultAdvancedMode?: boolean;
}

function suitabilityBadgeClasses(status: SuitabilityStatus): string {
  switch (status) {
    case 'suitable':
      return 'bg-[#3FB950]/15 text-[#3FB950] border-[#3FB950]/30';
    case 'caution':
      return 'bg-[#D29922]/15 text-[#E3B341] border-[#D29922]/30';
    case 'blocked':
      return 'bg-[#F85149]/15 text-[#FF7B72] border-[#F85149]/30';
    case 'unknown':
      return 'bg-[#22272D] text-[#9AA3AD] border-[#30363D]';
  }
}

export const ConnectivityView: React.FC<ConnectivityViewProps> = ({
  section,
  instancesState,
  selectedInstanceId,
  connectivityState,
  onSelectInstance,
  onRefreshDiagnostics,
  onOpenInstances,
  defaultAdvancedMode = false,
}) => {
  const [advancedMode, setAdvancedMode] = useState(defaultAdvancedMode);
  useEffect(() => {
    setAdvancedMode(defaultAdvancedMode);
  }, [defaultAdvancedMode]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [cooldownActive, setCooldownActive] = useState(false);
  const cooldownTimerRef = useRef<number | null>(null);
  const lastRefreshAtRef = useRef<number>(0);
  const copyTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (cooldownTimerRef.current !== null) {
        window.clearTimeout(cooldownTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Clear copy indicator on instance switch.
  useEffect(() => {
    setCopiedKey(null);
  }, [selectedInstanceId]);

  const instances = instancesState.report?.instances ?? [];
  const selectedInstance =
    instances.find((item) => item.instanceId === selectedInstanceId) ??
    instances[0] ??
    null;

  // Strictly refuse to display a stale snapshot when an error is active or instance mismatches.
  const snapshot =
    !connectivityState.error &&
    selectedInstance &&
    connectivityState.snapshot &&
    connectivityState.snapshot.instanceId === selectedInstance.instanceId
      ? connectivityState.snapshot
      : null;

  const isPreview = connectivityState.mode === 'browser-preview';
  const port = snapshot?.direct.configuredPort ?? null;

  const handleCopy = (key: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setCopiedKey(null);
      }
    }, 1800);
  };

  const handleRefresh = () => {
    const now = Date.now();
    if (
      !selectedInstance ||
      isPreview ||
      connectivityState.loading ||
      cooldownActive ||
      now - lastRefreshAtRef.current < REFRESH_COOLDOWN_MS
    ) {
      return;
    }
    lastRefreshAtRef.current = now;
    setCooldownActive(true);
    if (cooldownTimerRef.current !== null) {
      window.clearTimeout(cooldownTimerRef.current);
    }
    cooldownTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setCooldownActive(false);
      }
    }, REFRESH_COOLDOWN_MS);
    onRefreshDiagnostics(selectedInstance.instanceId);
  };

  const renderCopyButton = (
    key: string,
    text: string,
    label: string,
    disabled = false,
  ) => {
    const isCopied = copiedKey === key;
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => handleCopy(key, text)}
        aria-label={disabled ? `Copy unavailable for ${label} until server-port is valid` : `Copy ${label}`}
        title={disabled ? 'Configure a valid server-port in server.properties before copying' : undefined}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#9AA3AD] transition-colors shrink-0"
      >
        {isCopied ? (
          <>
            <Check className="w-3 h-3 text-[#3FB950]" />
            <span>Copied</span>
          </>
        ) : (
          <>
            <Copy className="w-3 h-3 text-[#9AA3AD]" />
            <span>Copy</span>
          </>
        )}
      </button>
    );
  };

  const renderVpnCard = (
    title: string,
    badgeLabel: string,
    diag: PrivateNetworkDiagnostics | null,
    fallbackDownload: string,
    fallbackDocs: string,
    copyPrefix: string,
  ) => {
    const status = diag?.status ?? null;
    const statusClass =
      status === 'connected_usable'
        ? 'bg-[#3FB950]/15 text-[#3FB950] border-[#3FB950]/30'
        : status === 'installed_disconnected' || status === 'connected_no_address'
          ? 'bg-[#D29922]/15 text-[#E3B341] border-[#D29922]/30'
          : 'bg-[#22272D] text-[#9AA3AD] border-[#30363D]';

    const usableAddr =
      status === 'connected_usable' && diag?.primaryAddress ? diag.primaryAddress : null;
    const instruction =
      usableAddr && port !== null ? buildConnectionInstruction(usableAddr, port) : null;

    return (
      <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Shield className="w-4 h-4 text-[#58A6FF] shrink-0" />
              <h2 className="text-[14px] font-semibold text-[#E6E8EB]">{title}</h2>
              <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#1C2025] text-[#9AA3AD] border border-[#30363D]">
                {badgeLabel}
              </span>
            </div>
            <p className="text-[12px] text-[#9AA3AD]">
              Optional encrypted private network for friends outside your home network. No router port forwarding required.
            </p>
          </div>
          <span className={`px-2 py-0.5 rounded-[2px] text-[11px] font-medium border shrink-0 ${statusClass}`}>
            {diag ? formatPrivateNetworkStatusLabel(diag.status) : isPreview ? 'Desktop runtime required' : 'Not checked yet'}
          </span>
        </div>

        {diag ? (
          <div className="space-y-2.5 text-[12px]">
            <p className="text-[#E6E8EB] leading-relaxed">{diag.summary}</p>
            <p className="text-[#9AA3AD] leading-relaxed">{diag.guidance}</p>

            {usableAddr && (
              <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-[#9AA3AD]">
                      Detected {badgeLabel} address
                    </span>
                    <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#58A6FF]/15 text-[#58A6FF] border border-[#58A6FF]/30">
                      {badgeLabel}
                    </span>
                  </div>
                  <p className="font-mono-tabular text-[13px] font-semibold text-[#E6E8EB] break-all">
                    {instruction ?? usableAddr}
                  </p>
                  <p className="text-[11px] text-[#707984]">
                    {port !== null
                      ? `For authorized ${title} peers only. Port ${port} must be allowed by Windows Firewall.`
                      : 'Configure a valid server-port before sharing this address.'}
                  </p>
                </div>
                {renderCopyButton(
                  `${copyPrefix}-primary`,
                  instruction ?? usableAddr,
                  `${title} address`,
                  port === null,
                )}
              </div>
            )}

            {advancedMode && (
              <div className="rounded-[3px] border border-[#262B31] bg-[#121518] p-3 space-y-1.5 text-[11px] text-[#9AA3AD]">
                <p>
                  <span className="text-[#707984]">Detection confidence:</span>{' '}
                  <span className="text-[#E6E8EB] font-mono-tabular">{diag.confidence}</span>
                </p>
                <p>
                  <span className="text-[#707984]">Client detected locally:</span>{' '}
                  <span className="text-[#E6E8EB]">{diag.clientDetected ? 'Yes' : 'No'}</span>
                </p>
                {diag.addresses.length > 0 && (
                  <p>
                    <span className="text-[#707984]">All usable private addresses:</span>{' '}
                    <span className="text-[#E6E8EB] font-mono-tabular">
                      {diag.addresses.join(', ')}
                    </span>
                  </p>
                )}
                {diag.evidence.length > 0 && (
                  <div>
                    <p className="text-[#707984]">Evidence:</p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {diag.evidence.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {diag.unknownReasons.length > 0 && (
                  <div>
                    <p className="text-[#707984]">Why reachability remains unverified:</p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {diag.unknownReasons.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="text-[12px] text-[#9AA3AD]">
            {isPreview
              ? `Read-only local ${title} detection runs only inside the native Windows Tauri desktop app. No status or address is simulated.`
              : `Click Refresh Diagnostics to check whether ${title} is installed locally.`}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px]">
          <a
            href={diag?.officialDownloadUrl ?? fallbackDownload}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#58A6FF] hover:underline"
          >
            <span>Official {title} Download</span>
            <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href={diag?.officialDocsUrl ?? fallbackDocs}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#9AA3AD] hover:text-[#E6E8EB] hover:underline"
          >
            <span>Official Documentation</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </section>
    );
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-[1400px] mx-auto">
      {/* Header & Mode Toggle */}
      <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Network className="w-4 h-4 text-[#58A6FF]" />
              <h1 className="text-[16px] font-semibold text-[#E6E8EB]">
                {section.label}
              </h1>
              <span className="text-[11px] font-mono-tabular text-[#707984]">
                {section.stageLabel}
              </span>
            </div>
            <p className="text-[12px] text-[#9AA3AD] max-w-2xl">
              {section.summary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAdvancedMode((prev) => !prev)}
              aria-pressed={advancedMode}
              className={`px-2.5 py-1.5 rounded-[3px] text-[12px] font-medium border focus-visible:outline-2 focus-visible:outline-[#9AA3AD] transition-colors ${
                advancedMode
                  ? 'bg-[#22272D] text-[#E6E8EB] border-[#58A6FF]'
                  : 'bg-[#1C2025] text-[#9AA3AD] border-[#30363D] hover:text-[#E6E8EB]'
              }`}
            >
              {advancedMode ? 'Advanced Mode' : 'Simple Mode'}
            </button>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={!selectedInstance || isPreview || connectivityState.loading || cooldownActive}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#9AA3AD] transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#9AA3AD] ${
                  connectivityState.loading ? 'animate-spin' : ''
                }`}
              />
              <span>
                {connectivityState.loading ? 'Checking...' : 'Refresh Diagnostics'}
              </span>
            </button>
          </div>
          <span className="sr-only" aria-live="polite">
            {copiedKey ? 'Connection address copied to clipboard.' : ''}
          </span>
        </div>

        {isPreview && (
          <div className="rounded-[3px] border border-[#D29922]/40 bg-[#D29922]/10 px-3 py-2 text-[12px] text-[#E3B341]">
            Browser Preview Mode: Read-only LAN adapter enumeration, Tailscale/ZeroTier detection, and socket listening checks only operate inside the native Windows Tauri desktop app. No addresses or network states are simulated.
          </div>
        )}

        {instances.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label
              htmlFor="connectivity-instance-select"
              className="text-[12px] text-[#9AA3AD]"
            >
              Server instance:
            </label>
            <select
              id="connectivity-instance-select"
              value={selectedInstance?.instanceId ?? ''}
              onChange={(e) => onSelectInstance(e.target.value || null)}
              className="px-2.5 py-1.5 rounded-[3px] bg-[#121518] border border-[#30363D] text-[12px] text-[#E6E8EB] focus:outline-none focus:border-[#58A6FF]"
            >
              {instances.map((inst) => (
                <option key={inst.instanceId} value={inst.instanceId}>
                  {inst.name} ({formatLifecycleStateLabel(inst.lifecycleState)})
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      {/* No instance selected */}
      {!selectedInstance ? (
        <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-8 text-center space-y-3">
          <Network className="w-7 h-7 text-[#707984] mx-auto" />
          <h2 className="text-[14px] font-semibold text-[#E6E8EB]">
            No server instances available yet
          </h2>
          <p className="text-[12px] text-[#9AA3AD] max-w-md mx-auto">
            Create or select a PaperMC server instance first so the assistant can inspect its configured port, bind address, and local listening status.
          </p>
          <button
            type="button"
            onClick={onOpenInstances}
            className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] transition-colors"
          >
            Open Server Instances
          </button>
        </section>
      ) : (
        <>
          {connectivityState.error && (
            <div
              role="alert"
              className="rounded-[3px] border border-[#5A2D2D] bg-[#F85149]/10 px-4 py-3 text-[12px] text-[#FF7B72] flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  Diagnostics unavailable ({connectivityState.error.code})
                </p>
                <p className="text-[#E6E8EB]/90">{connectivityState.error.message}</p>
              </div>
            </div>
          )}

          {/* Recommendation & Server Status Banner */}
          {snapshot && (
            <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Info className="w-4 h-4 text-[#58A6FF] shrink-0" />
                  <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
                    Recommended Next Step
                  </h2>
                </div>
                <span className="px-2 py-0.5 rounded-[2px] text-[11px] font-medium bg-[#1C2025] text-[#E6E8EB] border border-[#30363D]">
                  Server: {formatLifecycleStateLabel(snapshot.lifecycleState)} · Port:{' '}
                  {snapshot.direct.configuredPort ?? 'Invalid'}
                </span>
              </div>
              <p className="text-[12px] text-[#E6E8EB] leading-relaxed">
                {getRecommendedConnectionSummary(snapshot)}
              </p>
              {!snapshot.serverRunning && (
                <div className="rounded-[3px] border border-[#D29922]/40 bg-[#D29922]/10 px-3 py-2 text-[12px] text-[#E3B341] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    This server is not currently running. Active listening and real connection reachability cannot be confirmed until you start the server.
                  </span>
                </div>
              )}
              <p className="text-[11px] text-[#707984]">{snapshot.privacyNote}</p>
            </section>
          )}

          {/* 1. LAN Section */}
          <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Wifi className="w-4 h-4 text-[#58A6FF] shrink-0" />
                  <h2 className="text-[14px] font-semibold text-[#E6E8EB]">
                    LAN Connection
                  </h2>
                  <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#1C2025] text-[#9AA3AD] border border-[#30363D]">
                    Same Wi-Fi / Router
                  </span>
                </div>
                <p className="text-[12px] text-[#9AA3AD]">
                  For players connected to the exact same home network or router.
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-[2px] text-[11px] font-medium bg-[#22272D] text-[#E6E8EB] border border-[#30363D] shrink-0">
                {snapshot
                  ? formatLanStatusLabel(snapshot.lan.status)
                  : isPreview
                    ? 'Desktop runtime required'
                    : 'Not checked yet'}
              </span>
            </div>

            {snapshot ? (
              <div className="space-y-3 text-[12px]">
                <p className="text-[#E6E8EB] leading-relaxed">{snapshot.lan.summary}</p>
                {snapshot.lan.multipleInterfacesDetected && (
                  <p className="text-[11px] text-[#E3B341]">
                    Multiple local network adapters were detected. Try the primary Wi-Fi or Ethernet address first if another adapter does not work.
                  </p>
                )}

                {snapshot.lan.interfaces.length > 0 && (
                  <div className="space-y-2.5">
                    {snapshot.lan.interfaces.map((iface) => {
                      const instruction =
                        port !== null
                          ? buildConnectionInstruction(iface.ipv4Address, port)
                          : iface.ipv4Address;
                      return (
                        <div
                          key={iface.interfaceId}
                          className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-[#E6E8EB]">
                                  {iface.adapterName}
                                </span>
                                <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#3FB950]/15 text-[#3FB950] border border-[#3FB950]/30">
                                  LAN
                                </span>
                                {iface.isPrimaryHint && (
                                  <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#1C2025] text-[#9AA3AD] border border-[#30363D]">
                                    Primary adapter hint
                                  </span>
                                )}
                              </div>
                              <p className="font-mono-tabular text-[13px] font-semibold text-[#E6E8EB] break-all">
                                {instruction}
                              </p>
                            </div>
                            {renderCopyButton(
                              `lan-${iface.interfaceId}`,
                              instruction,
                              `${iface.adapterName} LAN address`,
                              port === null,
                            )}
                          </div>
                          <p className="text-[11px] text-[#9AA3AD]">
                            {iface.audienceExplanation}
                            {port !== null
                              ? ` Port needed: ${port}.`
                              : ' Configure a valid server-port before sharing this address.'}
                          </p>
                          <ul className="list-disc pl-4 text-[11px] text-[#707984] space-y-0.5">
                            {iface.prerequisites.map((req, idx) => (
                              <li key={idx}>{req}</li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                )}

                {advancedMode && (
                  <div className="rounded-[3px] border border-[#262B31] bg-[#121518] p-3 space-y-1.5 text-[11px] text-[#9AA3AD]">
                    <p>
                      <span className="text-[#707984]">Detection confidence:</span>{' '}
                      <span className="text-[#E6E8EB] font-mono-tabular">
                        {snapshot.lan.confidence}
                      </span>
                    </p>
                    {snapshot.lan.evidence.length > 0 && (
                      <div>
                        <p className="text-[#707984]">Evidence:</p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {snapshot.lan.evidence.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {snapshot.lan.unknownReasons.length > 0 && (
                      <div>
                        <p className="text-[#707984]">Limitations / unknown factors:</p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {snapshot.lan.unknownReasons.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[12px] text-[#9AA3AD]">
                {isPreview
                  ? 'Read-only LAN IPv4 detection runs only inside the native Windows Tauri desktop app. Loopback (127.0.0.1) is never shown as a LAN address.'
                  : 'Click Refresh Diagnostics to inspect local private IPv4 network adapters.'}
              </p>
            )}
          </section>

          {/* 2 & 3. Optional Tailscale and ZeroTier */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {renderVpnCard(
              'Tailscale',
              'Tailscale Private VPN',
              snapshot?.tailscale ?? null,
              TAILSCALE_DOWNLOAD_URL,
              TAILSCALE_DOCS_URL,
              'ts',
            )}
            {renderVpnCard(
              'ZeroTier',
              'ZeroTier Private VPN',
              snapshot?.zerotier ?? null,
              ZEROTIER_DOWNLOAD_URL,
              ZEROTIER_DOCS_URL,
              'zt',
            )}
          </div>

          {/* 4. Advanced Direct / Public Connection Diagnostics */}
          <section className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-[#9AA3AD] shrink-0" />
                  <h2 className="text-[14px] font-semibold text-[#E6E8EB]">
                    Advanced Direct / Public Connection Diagnostics
                  </h2>
                  <span className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[#1C2025] text-[#9AA3AD] border border-[#30363D]">
                    Read-only · No system changes
                  </span>
                </div>
                <p className="text-[12px] text-[#9AA3AD]">
                  Inspect server.properties bind settings, listening state, and what still requires manual router or firewall checks.
                </p>
              </div>
            </div>

            {snapshot ? (
              <div className="space-y-3 text-[12px]">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-2.5">
                    <p className="text-[11px] text-[#707984]">Configured server-port</p>
                    <p className="font-mono-tabular text-[13px] font-semibold text-[#E6E8EB]">
                      {snapshot.direct.configuredPort !== null
                        ? `${snapshot.direct.configuredPort}${snapshot.direct.portUsingDefault ? ' (default)' : ''}`
                        : `Invalid (${snapshot.direct.rawServerPort ?? 'empty'})`}
                    </p>
                  </div>
                  <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-2.5">
                    <p className="text-[11px] text-[#707984]">Listening status</p>
                    <p className="text-[13px] font-semibold text-[#E6E8EB]">
                      {formatListeningStatusLabel(snapshot.direct.listeningStatus)}
                    </p>
                    {snapshot.direct.listeningAddress && (
                      <p className="text-[11px] font-mono-tabular text-[#9AA3AD]">
                        Bound: {snapshot.direct.listeningAddress}
                      </p>
                    )}
                  </div>
                  <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-2.5">
                    <p className="text-[11px] text-[#707984]">Port forwarding / Firewall</p>
                    <p className="text-[13px] font-semibold text-[#9AA3AD]">
                      Unknown / Unknown
                    </p>
                    <p className="text-[11px] text-[#707984]">Not modified or tested</p>
                  </div>
                  <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-2.5">
                    <p className="text-[11px] text-[#707984]">Public internet reachability</p>
                    <p className="text-[13px] font-semibold text-[#9AA3AD]">Unknown</p>
                    <p className="text-[11px] text-[#707984]">No external probe run</p>
                  </div>
                </div>

                <div className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3 space-y-1.5">
                  <p className="text-[11px] font-medium text-[#9AA3AD]">
                    server-ip bind setting:{' '}
                    <span className="font-mono-tabular text-[#E6E8EB]">
                      {snapshot.direct.serverIpRaw && snapshot.direct.serverIpRaw.trim().length > 0
                        ? snapshot.direct.serverIpRaw
                        : '(blank — default)'}
                    </span>
                  </p>
                  <p className="text-[#E6E8EB] leading-relaxed">
                    {snapshot.direct.bindAddressExplanation}
                  </p>
                  {snapshot.direct.onlineMode === false && (
                    <p className="text-[11px] text-[#FF7B72]">
                      Security warning: online-mode is set to false. Avoid exposing this server publicly without strict access controls.
                    </p>
                  )}
                  {snapshot.direct.whitelistEnabled === true && (
                    <p className="text-[11px] text-[#9AA3AD]">
                      Whitelist is enabled (white-list=true): friends must also be added in Player Management before joining.
                    </p>
                  )}
                </div>

                <div className="rounded-[3px] border border-[#D29922]/30 bg-[#D29922]/10 p-3 text-[11px] text-[#E3B341] leading-relaxed">
                  {snapshot.direct.publicReachabilityNote}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {snapshot.direct.suitabilities.map((item) => (
                    <div
                      key={item.method}
                      className="rounded-[3px] border border-[#30363D] bg-[#121518] p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#E6E8EB] uppercase text-[11px]">
                          {item.method === 'direct_public' ? 'Direct / Public' : item.method}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium border ${suitabilityBadgeClasses(
                            item.status,
                          )}`}
                        >
                          {formatSuitabilityLabel(item.status)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#9AA3AD]">{item.reason}</p>
                    </div>
                  ))}
                </div>

                {advancedMode && (
                  <div className="rounded-[3px] border border-[#262B31] bg-[#121518] p-3 space-y-1.5 text-[11px] text-[#9AA3AD]">
                    <p>
                      <span className="text-[#707984]">server.properties status:</span>{' '}
                      <span className="font-mono-tabular text-[#E6E8EB]">
                        {snapshot.direct.serverPropertiesStatus}
                      </span>
                    </p>
                    <p>
                      <span className="text-[#707984]">Process PID:</span>{' '}
                      <span className="font-mono-tabular text-[#E6E8EB]">
                        {snapshot.direct.processPid ?? '—'}
                      </span>
                    </p>
                    <p>
                      <span className="text-[#707984]">Listening confidence:</span>{' '}
                      <span className="font-mono-tabular text-[#E6E8EB]">
                        {snapshot.direct.listeningConfidence}
                      </span>
                    </p>
                    {snapshot.direct.listeningUnknownReason && (
                      <p>
                        <span className="text-[#707984]">Reason unknown:</span>{' '}
                        <span className="text-[#E6E8EB]">
                          {snapshot.direct.listeningUnknownReason}
                        </span>
                      </p>
                    )}
                    {snapshot.direct.listeningEvidence.length > 0 && (
                      <div>
                        <p className="text-[#707984]">Listening evidence:</p>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {snapshot.direct.listeningEvidence.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[12px] text-[#9AA3AD]">
                {isPreview
                  ? 'Direct-connection diagnostics read server.properties and local listening sockets inside the native Windows Tauri desktop app. Router forwarding, firewall, and public reachability are never assumed or modified.'
                  : 'Click Refresh Diagnostics to inspect server-port, server-ip, and local listening status.'}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
};
