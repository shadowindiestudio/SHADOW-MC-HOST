import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Globe,
  HardDrive,
  Monitor,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { summarizeJavaScan } from '../lib/javaRuntime';
import {
  OFFICIAL_WEBVIEW2_URL,
  PrerequisiteStatus,
  formatPrerequisiteStatusLabel,
} from '../lib/prerequisites';
import {
  MISSING_JAVA_FUTURE_GUIDANCE,
  ReadinessCheckStatus,
  formatReadinessStatusLabel,
} from '../lib/profile';
import {
  JavaScanState,
  NetworkAvailabilityState,
  PaperCompatibilityState,
  PrerequisitesState,
  RuntimeBridgeState,
  SystemReadinessState,
} from '../lib/tauriBridge';

interface ReadinessPanelProps {
  bridgeState: RuntimeBridgeState;
  readinessState: SystemReadinessState;
  javaScanState: JavaScanState;
  networkState: NetworkAvailabilityState;
  selectedPaperVersion: string | null;
  compatibilityState: PaperCompatibilityState;
  prerequisitesState?: PrerequisitesState;
  onScanJava: () => void;
  onCheckNetwork: () => void;
  onRefreshSnapshot: () => void;
  onOpenJavaInstaller?: () => void;
}

export const ReadinessPanel: React.FC<ReadinessPanelProps> = ({
  bridgeState,
  readinessState,
  javaScanState,
  networkState,
  selectedPaperVersion,
  compatibilityState,
  prerequisitesState,
  onScanJava,
  onCheckNetwork,
  onRefreshSnapshot,
  onOpenJavaInstaller,
}) => {
  const [copiedWebViewUrl, setCopiedWebViewUrl] = useState(false);
  const javaSummary = summarizeJavaScan(javaScanState.report);

  const renderStatusLabel = (status: ReadinessCheckStatus) => {
    const color =
      status === 'ready'
        ? 'text-[#3FB950]'
        : status === 'incompatible' || status === 'action_required'
          ? 'text-[#F85149]'
          : status === 'missing' || status === 'unknown'
            ? 'text-[#D29922]'
            : 'text-[#9AA3AD]';

    const Icon =
      status === 'ready'
        ? CheckCircle2
        : status === 'incompatible' || status === 'action_required'
          ? XCircle
          : status === 'missing' || status === 'unknown'
            ? AlertTriangle
            : ShieldAlert;

    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[3px] border border-[#30363D] bg-[#171A1E] text-[11px] font-medium whitespace-nowrap ${color}`}
      >
        <Icon className="w-3 h-3 shrink-0" />
        <span>{formatReadinessStatusLabel(status)}</span>
      </span>
    );
  };

  const renderPrerequisiteBadge = (status: PrerequisiteStatus) => {
    const color =
      status === 'ready'
        ? 'text-[#3FB950]'
        : status === 'failed'
          ? 'text-[#F85149]'
          : status === 'missing' ||
              status === 'needs_attention' ||
              status === 'installation_available' ||
              status === 'cancelled' ||
              status === 'unknown'
            ? 'text-[#D29922]'
            : 'text-[#E6E8EB]';

    const Icon =
      status === 'ready'
        ? CheckCircle2
        : status === 'failed'
          ? XCircle
          : status === 'installing' || status === 'verifying'
            ? RefreshCw
            : AlertTriangle;

    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[3px] border border-[#30363D] bg-[#171A1E] text-[11px] font-medium whitespace-nowrap ${color}`}
      >
        <Icon
          className={`w-3 h-3 shrink-0 ${
            status === 'installing' || status === 'verifying'
              ? 'animate-spin'
              : ''
          }`}
        />
        <span>{formatPrerequisiteStatusLabel(status)}</span>
      </span>
    );
  };

  const prereqById = new Map(
    (prerequisitesState?.report?.items ?? []).map((item) => [item.id, item]),
  );

  // 1. Host Environment status
  const hostStatus: ReadinessCheckStatus =
    readinessState.mode === 'tauri-desktop' && readinessState.snapshot
      ? 'ready'
      : bridgeState.mode === 'tauri-desktop' && bridgeState.info
        ? 'ready'
        : 'unknown';

  const hostOsLabel =
    readinessState.snapshot?.hostOs ??
    bridgeState.info?.hostOs ??
    'Browser Preview';
  const hostArchLabel =
    readinessState.snapshot?.hostArch ??
    bridgeState.info?.hostArch ??
    'WebView2 inactive';

  // 2. Application Storage status
  const storageStatus: ReadinessCheckStatus =
    readinessState.mode === 'tauri-desktop'
      ? readinessState.snapshot?.storageStatus ??
        (readinessState.error ? 'action_required' : 'not_checked')
      : 'not_checked';

  const storageMessage =
    readinessState.mode === 'tauri-desktop'
      ? readinessState.snapshot?.storageMessage ??
        readinessState.error?.message ??
        'Application data directory check pending.'
      : 'Running in browser preview. Local Windows %AppData% storage is verified inside the Tauri desktop runtime.';

  // 3. Java Detection & Validation status (never auto-scanned silently)
  let javaStatus: ReadinessCheckStatus = 'not_checked';
  let javaHeadline = 'Java scan has not been run yet.';
  let javaDetail =
    'Scanning inspects JAVA_HOME, PATH, application-managed runtimes, and standard Windows install folders by running java -version read-only.';

  if (javaScanState.loading) {
    javaHeadline = 'Scanning local Java installations...';
    javaDetail =
      'Probing discovered Java executables with -version (read-only).';
  } else if (javaScanState.mode === 'browser-preview') {
    javaStatus = 'not_checked';
    javaHeadline =
      'Read-only Java scanning requires the Windows Tauri desktop runtime.';
    javaDetail =
      'In browser preview mode, Java installations are not probed or fabricated. Run the desktop app on Windows to inspect local Java runtimes or review guided installation.';
  } else if (javaScanState.error) {
    javaStatus = 'action_required';
    javaHeadline = `Java scan failed (${javaScanState.error.code}).`;
    javaDetail = javaScanState.error.message;
  } else if (javaScanState.hasScanned && javaScanState.report) {
    if (javaSummary.verified > 0) {
      javaStatus = 'ready';
      javaHeadline = `${javaSummary.verified} verified Java installation${
        javaSummary.verified === 1 ? '' : 's'
      } detected (${javaSummary.total} total discovered).`;
      javaDetail =
        'Executable validation succeeded. Version numbers were parsed directly from java -version output.';
    } else if (javaSummary.total === 0) {
      javaStatus = 'missing';
      javaHeadline = 'No Java installations were detected on this machine.';
      javaDetail = onOpenJavaInstaller
        ? 'No compatible Java runtime was detected. Review a user-approved Eclipse Adoptium Java installation or install Java manually.'
        : MISSING_JAVA_FUTURE_GUIDANCE;
    } else {
      javaStatus = 'action_required';
      javaHeadline = `${javaSummary.total} Java path${
        javaSummary.total === 1 ? '' : 's'
      } found, but none could be verified.`;
      javaDetail = onOpenJavaInstaller
        ? 'Discovered Java executables did not pass validation. Review a clean app-managed Adoptium installation or repair your local runtime.'
        : MISSING_JAVA_FUTURE_GUIDANCE;
    }
  }

  // 4. Java Compatibility status (strictly separated from detection!)
  let compatibilityStatus: ReadinessCheckStatus = 'unknown';
  let compatibilityDetail =
    'The required Java version depends on the selected PaperMC / Minecraft version (PaperMC 1.20.5–1.21.x uses Java 21; PaperMC 26.x uses Java 25). Select a version in PaperMC Versions to run compatibility assessment.';

  if (selectedPaperVersion && compatibilityState.report) {
    if (compatibilityState.report.overallStatus === 'ready') {
      compatibilityStatus = 'ready';
      compatibilityDetail = `At least one verified Java runtime satisfies PaperMC ${selectedPaperVersion}.`;
    } else if (compatibilityState.report.overallStatus === 'action_required') {
      compatibilityStatus = 'incompatible';
      compatibilityDetail = `Detected Java runtimes do not meet the requirement for PaperMC ${selectedPaperVersion}.`;
    } else {
      compatibilityStatus = 'unknown';
      compatibilityDetail = compatibilityState.report.requirementSourceNote;
    }
  }

  // 5. WebView2 Desktop Runtime Readiness (strictly honest; pre-launch setup belongs to Windows installer)
  const webviewItem = prereqById.get('desktop_runtime');
  const webviewStatus: ReadinessCheckStatus =
    readinessState.mode === 'tauri-desktop' && readinessState.snapshot
      ? readinessState.snapshot.webview2Status
      : 'unknown';
  const webviewVersion = readinessState.snapshot?.webview2Version ?? null;
  const webviewMessage =
    readinessState.mode === 'tauri-desktop' && readinessState.snapshot
      ? readinessState.snapshot.webview2Message
      : 'WebView2 runtime verification is unavailable in browser preview mode. Pre-launch WebView2 installation belongs to the packaged Windows installer, not in-app self-repair.';

  // 6. Network Availability (strictly explicit user-triggered check)
  const networkStatus: ReadinessCheckStatus =
    networkState.mode === 'browser-preview'
      ? 'not_checked'
      : networkState.hasChecked
        ? networkState.report?.status ?? 'action_required'
        : 'not_checked';

  const networkMessage =
    networkState.mode === 'browser-preview'
      ? 'Online connectivity probe to fill.papermc.io executes from the Rust backend inside the desktop app.'
      : networkState.loading
        ? 'Checking PaperMC Fill v3 API reachability...'
        : networkState.error
          ? `${networkState.error.code}: ${networkState.error.message}`
          : networkState.report
            ? networkState.report.message
            : 'Not checked automatically. Run Check Network only if you want to verify PaperMC API reachability now.';

  const javaPrereqItem = prereqById.get('java_runtime');
  const compatPrereqItem = prereqById.get('java_compatibility');

  const handleCopyWebViewUrl = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(OFFICIAL_WEBVIEW2_URL);
        setCopiedWebViewUrl(true);
        window.setTimeout(() => setCopiedWebViewUrl(false), 2000);
      }
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  };

  return (
    <div className="space-y-3">
      <div className="desktop-panel rounded-[4px] overflow-hidden">
        <div className="desktop-panel-header px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]">
            Local System &amp; Prerequisite Checks
          </h3>
          <button
            type="button"
            onClick={onRefreshSnapshot}
            disabled={readinessState.loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3 h-3 text-[#9AA3AD] ${
                readinessState.loading ? 'animate-spin' : ''
              }`}
            />
            <span>Refresh Host Info</span>
          </button>
        </div>

        <div className="divide-y divide-[#262B31]">
          {/* Row 1: Windows Host */}
          <div className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <Monitor className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
                <span className="text-[13px] font-medium text-[#E6E8EB]">
                  Windows Host Environment
                </span>
              </div>
              <p className="text-[12px] text-[#9AA3AD]">
                OS:{' '}
                <span className="font-mono-tabular text-[#E6E8EB]">
                  {hostOsLabel}
                </span>{' '}
                · Arch:{' '}
                <span className="font-mono-tabular text-[#E6E8EB]">
                  {hostArchLabel}
                </span>{' '}
                · Target:{' '}
                <span className="font-mono-tabular text-[#E6E8EB]">PaperMC</span>
              </p>
            </div>
            <div className="shrink-0">{renderStatusLabel(hostStatus)}</div>
          </div>

          {/* Row 2: Application Storage */}
          <div className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <HardDrive className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
                <span className="text-[13px] font-medium text-[#E6E8EB]">
                  Application Storage Readiness
                </span>
              </div>
              <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                {storageMessage}
              </p>
              {readinessState.snapshot?.storageDirectory && (
                <p className="text-[11px] font-mono-tabular text-[#707984] break-all">
                  {readinessState.snapshot.storageDirectory}
                </p>
              )}
            </div>
            <div className="shrink-0">{renderStatusLabel(storageStatus)}</div>
          </div>

          {/* Row 3: Java Detection & Guided Installation */}
          <div className="px-3.5 py-3 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <Coffee className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
                  <span className="text-[13px] font-medium text-[#E6E8EB]">
                    Java Detection &amp; Validation
                  </span>
                </div>
                <p className="text-[12px] text-[#E6E8EB]">{javaHeadline}</p>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  {javaDetail}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {javaPrereqItem
                  ? renderPrerequisiteBadge(javaPrereqItem.status)
                  : renderStatusLabel(javaStatus)}
                <button
                  type="button"
                  onClick={onScanJava}
                  disabled={javaScanState.loading}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${
                      javaScanState.loading ? 'animate-spin' : ''
                    }`}
                  />
                  <span>
                    {javaScanState.loading
                      ? 'Scanning...'
                      : javaScanState.hasScanned
                        ? 'Re-scan Java'
                        : 'Scan Java'}
                  </span>
                </button>
                {onOpenJavaInstaller && (
                  <button
                    type="button"
                    onClick={onOpenJavaInstaller}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3 h-3 text-[#9AA3AD]" />
                    <span>Review Java Installation</span>
                  </button>
                )}
              </div>
            </div>

            {javaScanState.mode === 'tauri-desktop' &&
              javaScanState.hasScanned &&
              javaScanState.report &&
              javaScanState.report.installations.length > 0 && (
                <div className="rounded-[3px] border border-[#30363D] bg-[#121518] divide-y divide-[#262B31]">
                  {javaScanState.report.installations.slice(0, 4).map((item) => (
                    <div
                      key={item.id}
                      className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="font-mono-tabular text-[#E6E8EB]">
                        {item.majorVersion !== null
                          ? `Java ${item.majorVersion} (${item.rawVersion ?? 'detected'})`
                          : 'Unidentified Java'}{' '}
                        <span className="text-[#707984]">
                          · {item.executablePath}
                        </span>
                      </span>
                      <span
                        className={
                          item.validationStatus === 'detected_valid'
                            ? 'text-[#3FB950]'
                            : item.validationStatus === 'unverified'
                              ? 'text-[#D29922]'
                              : 'text-[#F85149]'
                        }
                      >
                        {item.validationStatus === 'detected_valid'
                          ? 'Verified'
                          : item.validationStatus === 'unverified'
                            ? 'Unverified'
                            : 'Invalid'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
          </div>

          {/* Row 4: Java Compatibility */}
          <div className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <span className="text-[13px] font-medium text-[#E6E8EB]">
                Minecraft / PaperMC Java Compatibility
              </span>
              <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                {compatibilityDetail}
              </p>
            </div>
            <div className="shrink-0">
              {compatPrereqItem
                ? renderPrerequisiteBadge(compatPrereqItem.status)
                : renderStatusLabel(compatibilityStatus)}
            </div>
          </div>

          {/* Row 5: WebView2 Desktop Runtime & Official Microsoft Guidance */}
          <div className="px-3.5 py-3 space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-[#E6E8EB]">
                    Microsoft Edge WebView2 Runtime
                  </span>
                  {webviewVersion && (
                    <span className="text-[11px] font-mono-tabular text-[#9AA3AD]">
                      v{webviewVersion}
                    </span>
                  )}
                </div>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  {webviewMessage}
                </p>
                <p className="text-[11px] text-[#707984]">
                  Pre-launch WebView2 installation belongs to the packaged
                  Windows installer, not in-app self-repair.
                </p>
              </div>
              <div className="shrink-0">
                {webviewItem
                  ? renderPrerequisiteBadge(webviewItem.status)
                  : renderStatusLabel(webviewStatus)}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={OFFICIAL_WEBVIEW2_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#171A1E] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] transition-colors"
              >
                <span>Microsoft WebView2 Official Guidance</span>
                <ExternalLink className="w-3 h-3 text-[#9AA3AD]" />
              </a>
              <button
                type="button"
                onClick={() => void handleCopyWebViewUrl()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#171A1E] hover:bg-[#22272D] text-[#9AA3AD] hover:text-[#E6E8EB] border border-[#30363D] transition-colors"
              >
                <Copy className="w-3 h-3" />
                <span>{copiedWebViewUrl ? 'URL Copied' : 'Copy URL'}</span>
              </button>
            </div>
          </div>

          {/* Row 6: Optional Network Availability */}
          <div className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2">
                <Globe className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
                <span className="text-[13px] font-medium text-[#E6E8EB]">
                  PaperMC API Network Availability
                </span>
              </div>
              <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                {networkMessage}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {renderStatusLabel(networkStatus)}
              <button
                type="button"
                onClick={onCheckNetwork}
                disabled={networkState.loading}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3 h-3 text-[#9AA3AD] ${
                    networkState.loading ? 'animate-spin' : ''
                  }`}
                />
                <span>
                  {networkState.loading ? 'Checking...' : 'Check Network'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
