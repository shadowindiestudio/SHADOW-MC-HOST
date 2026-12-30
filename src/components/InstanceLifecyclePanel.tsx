import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  Play,
  RefreshCw,
  ScrollText,
  ShieldAlert,
  Square,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  INSTANCE_LIFECYCLE_STATES,
  InstanceLifecycleSnapshot,
  MINECRAFT_EULA_URL,
  ServerInstanceRecord,
  ServerReadinessState,
  formatLifecycleStateGuidance,
  formatLifecycleStateLabel,
  formatReadinessStateGuidance,
  formatReadinessStateLabel,
  isActivePaperDownloadPhase,
  isActiveServerLifecycleState,
} from '../lib/instances';
import {
  PaperBuildSummary,
  formatBuildChannelLabel,
  formatFileSizeMb,
} from '../lib/papermc';
import {
  InstanceConsoleState,
  InstanceLifecycleStateBundle,
  PaperServerDownloadState,
  PaperVersionDetailsState,
  StartPaperDownloadPayload,
} from '../lib/tauriBridge';
import { AnsiText } from './AnsiText';

interface InstanceLifecyclePanelProps {
  mode: 'tauri-desktop' | 'browser-preview';
  instance: ServerInstanceRecord;
  lifecycleState: InstanceLifecycleStateBundle;
  downloadState: PaperServerDownloadState;
  consoleState: InstanceConsoleState;
  paperDetailsState: PaperVersionDetailsState;
  onRefreshLifecycle: (instanceId: string) => void;
  onFetchVersionBuilds: (version: string) => void;
  onStartPaperDownload: (payload: StartPaperDownloadPayload) => Promise<void>;
  onCancelPaperDownload: (instanceId: string) => Promise<void>;
  onAcceptEula: (instanceId: string, accepted: boolean) => Promise<void>;
  onInitializeServer: (instanceId: string) => Promise<void>;
  onStartServer: (instanceId: string) => Promise<void>;
  onStopServer: (instanceId: string) => Promise<void>;
  onForceStopServer: (
    instanceId: string,
    confirmForceStop: boolean,
  ) => Promise<void>;
  onRefreshConsole: (instanceId: string) => void;
  onOpenConsole?: () => void;
  onScanJava: () => void;
  onOpenJavaInstaller: () => void;
}

function formatBytesMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const InstanceLifecyclePanel: React.FC<InstanceLifecyclePanelProps> = ({
  mode,
  instance,
  lifecycleState,
  downloadState,
  consoleState,
  paperDetailsState,
  onRefreshLifecycle,
  onFetchVersionBuilds,
  onStartPaperDownload,
  onCancelPaperDownload,
  onAcceptEula,
  onInitializeServer,
  onStartServer,
  onStopServer,
  onForceStopServer,
  onRefreshConsole,
  onOpenConsole,
  onScanJava,
  onOpenJavaInstaller,
}) => {
  const snapshot: InstanceLifecycleSnapshot | null = lifecycleState.snapshot;
  const effectiveState = snapshot?.lifecycleState ?? instance.lifecycleState;
  const activeProcess =
    snapshot?.processRunning ?? isActiveServerLifecycleState(effectiveState);

  const matchingBuilds: PaperBuildSummary[] =
    paperDetailsState.requestedVersion === instance.minecraftVersion &&
    paperDetailsState.report
      ? paperDetailsState.report.builds
      : [];

  const [selectedBuildId, setSelectedBuildId] = useState<string>(
    () =>
      instance.paperBuildId !== null ? String(instance.paperBuildId) : '',
  );
  const [eulaChecked, setEulaChecked] = useState(false);
  const [replaceJarConfirmOpen, setReplaceJarConfirmOpen] = useState(false);
  const [forceStopConfirmOpen, setForceStopConfirmOpen] = useState(false);
  const [autoScrollConsole, setAutoScrollConsole] = useState(true);
  const consoleScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedBuildId(
      instance.paperBuildId !== null ? String(instance.paperBuildId) : '',
    );
    setEulaChecked(false);
    setReplaceJarConfirmOpen(false);
    setForceStopConfirmOpen(false);
  }, [instance.instanceId, instance.paperBuildId]);

  useEffect(() => {
    if (
      selectedBuildId === '' &&
      matchingBuilds.length > 0 &&
      paperDetailsState.report
    ) {
      const preferred =
        paperDetailsState.report.latestStableBuildId ??
        paperDetailsState.report.latestBuildId;
      if (preferred) {
        setSelectedBuildId(String(preferred));
      }
    }
  }, [matchingBuilds.length, paperDetailsState.report, selectedBuildId]);

  const activeDownload =
    downloadState.progress &&
    downloadState.progress.instanceId === instance.instanceId
      ? downloadState.progress
      : null;
  const isDownloading =
    activeDownload !== null && isActivePaperDownloadPhase(activeDownload.phase);

  const consoleLines =
    consoleState.report &&
    consoleState.report.instanceId === instance.instanceId
      ? consoleState.report.lines
      : [];

  useEffect(() => {
    if (autoScrollConsole && consoleScrollRef.current) {
      consoleScrollRef.current.scrollTop =
        consoleScrollRef.current.scrollHeight;
    }
  }, [autoScrollConsole, consoleLines.length]);

  const parsedBuildId =
    selectedBuildId.trim().length > 0
      ? Number.parseInt(selectedBuildId, 10)
      : instance.paperBuildId;
  const validBuildId =
    parsedBuildId !== null &&
    Number.isInteger(parsedBuildId) &&
    parsedBuildId > 0
      ? parsedBuildId
      : null;

  const hasExistingJar = Boolean(snapshot?.installedJarName);
  const eulaAccepted = snapshot?.eulaStatus === 'accepted';
  const javaReady =
    Boolean(snapshot?.javaPreflight.valid) &&
    Boolean(snapshot?.javaPreflight.compatible);

  const handleRequestDownload = async () => {
    if (hasExistingJar && !replaceJarConfirmOpen) {
      setReplaceJarConfirmOpen(true);
      return;
    }
    setReplaceJarConfirmOpen(false);
    await onStartPaperDownload({
      instanceId: instance.instanceId,
      buildId: validBuildId,
      confirmReplaceExistingJar: hasExistingJar,
    });
  };

  const progressPct =
    activeDownload &&
    activeDownload.totalBytes &&
    activeDownload.totalBytes > 0
      ? Math.min(
          100,
          Math.round(
            (activeDownload.bytesDownloaded / activeDownload.totalBytes) * 100,
          ),
        )
      : null;

  const stopTimedOut = snapshot?.stopTimedOut ?? false;
  const readinessState: ServerReadinessState =
    snapshot?.readinessState ??
    (effectiveState === 'running'
      ? 'ready'
      : effectiveState === 'starting'
        ? 'starting'
        : effectiveState === 'failed'
          ? 'failed'
          : 'not_running');
  const readinessTimedOut =
    (snapshot?.readinessTimedOut ?? false) ||
    readinessState === 'unknown_timed_out';
  const unexpectedExit = snapshot?.unexpectedExit ?? false;
  const restartRequired = snapshot?.restartRequired ?? false;
  const effectiveLaunchArgs = snapshot?.effectiveLaunchArgs ?? [];

  return (
    <div className="space-y-4">
      {/* Lifecycle Status & Steps */}
      <section
        aria-label="Server lifecycle state"
        className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3.5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#9AA3AD]">
              Process State
            </span>
            <span
              data-testid="process-state-badge"
              className={`px-2 py-0.5 rounded-[3px] border text-[11px] font-medium ${
                effectiveState === 'running' || effectiveState === 'ready_to_start'
                  ? 'border-[#2C4A34] bg-[#121915] text-[#3FB950]'
                  : effectiveState === 'failed'
                    ? 'border-[#5A2D2D] bg-[#1A1314] text-[#F85149]'
                    : effectiveState === 'starting' ||
                        effectiveState === 'stopping'
                      ? 'border-[#4D3B1D] bg-[#191612] text-[#D29922]'
                      : 'border-[#30363D] bg-[#171A1E] text-[#E6E8EB]'
              }`}
            >
              {formatLifecycleStateLabel(effectiveState)}
              {snapshot?.processPid ? ` · PID ${snapshot.processPid}` : ''}
            </span>

            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#9AA3AD] ml-1">
              Readiness
            </span>
            <span
              data-testid="readiness-state-badge"
              className={`px-2 py-0.5 rounded-[3px] border text-[11px] font-medium ${
                readinessState === 'ready'
                  ? 'border-[#2C4A34] bg-[#121915] text-[#3FB950]'
                  : readinessState === 'failed'
                    ? 'border-[#5A2D2D] bg-[#1A1314] text-[#F85149]'
                    : readinessState === 'starting' ||
                        readinessState === 'unknown_timed_out'
                      ? 'border-[#4D3B1D] bg-[#191612] text-[#D29922]'
                      : 'border-[#30363D] bg-[#171A1E] text-[#9AA3AD]'
              }`}
            >
              {formatReadinessStateLabel(readinessState)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onRefreshLifecycle(instance.instanceId)}
            disabled={lifecycleState.loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3 h-3 text-[#9AA3AD] ${
                lifecycleState.loading ? 'animate-spin' : ''
              }`}
            />
            <span>Re-check Status</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1">
          {INSTANCE_LIFECYCLE_STATES.map((stage) => {
            const active = stage === effectiveState;
            return (
              <span
                key={stage}
                className={`px-2 py-0.5 rounded-[3px] border text-[10px] ${
                  active
                    ? stage === 'failed'
                      ? 'border-[#F85149] bg-[#1A1314] text-[#F85149] font-semibold'
                      : 'border-[#3FB950] bg-[#171E19] text-[#E6E8EB] font-semibold'
                    : 'border-[#262B31] bg-[#171A1E] text-[#707984]'
                }`}
              >
                {formatLifecycleStateLabel(stage)}
              </span>
            );
          })}
        </div>

        {!(activeProcess && readinessTimedOut) && (
          <p className="text-[11px] text-[#9AA3AD] leading-relaxed">
            {formatLifecycleStateGuidance(effectiveState)}
          </p>
        )}

        {activeProcess && readinessTimedOut && (
          <div
            role="alert"
            className="rounded-[3px] border border-[#4D3B1D] bg-[#191612] px-3 py-2 text-[11px] text-[#D29922] space-y-1"
          >
            <p className="font-semibold">Startup Readiness Unknown (Timed Out)</p>
            <p className="text-[#E6E8EB]">
              {formatReadinessStateGuidance(
                'unknown_timed_out',
                snapshot?.readinessTimeoutSecs,
              )}
            </p>
          </div>
        )}

        {activeProcess && restartRequired && (
          <div
            role="status"
            className="rounded-[3px] border border-[#4D3B1D] bg-[#191612] px-3 py-2 text-[11px] text-[#D29922] space-y-0.5"
          >
            <p className="font-semibold">Restart Required</p>
            <p className="text-[#E6E8EB]">
              {snapshot?.restartRequiredReason ??
                'Startup settings changed since this server was launched. Stop and start the server to apply them.'}
            </p>
          </div>
        )}

        {lifecycleState.error && (
          <div
            role="alert"
            className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3 py-2 text-[11px] text-[#F85149]"
          >
            {lifecycleState.error.message}
          </div>
        )}

        {!activeProcess && unexpectedExit && (
          <div
            role="alert"
            className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3 py-2 text-[11px] text-[#F85149] space-y-0.5"
          >
            <p className="font-semibold">
              Server Exited Unexpectedly
              {snapshot?.lastExitCode !== null &&
              snapshot?.lastExitCode !== undefined
                ? ` (Exit Code ${snapshot.lastExitCode})`
                : ''}
            </p>
            <p className="text-[#E6E8EB]">
              {snapshot?.lastError ??
                'The server stopped without a Stop Server request from this app. Your world and configuration files are safe. Review the console output before starting again.'}
            </p>
          </div>
        )}

        {snapshot?.lastError && !activeProcess && !unexpectedExit && (
          <div
            role="alert"
            className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3 py-2 text-[11px] text-[#F85149]"
          >
            <span className="font-semibold">Last process issue: </span>
            {snapshot.lastError}
          </div>
        )}
      </section>

      {/* Step 1: PaperMC JAR Installation & Verification */}
      <section
        aria-label="PaperMC server software installation"
        className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Download className="w-3.5 h-3.5 text-[#9AA3AD]" />
            <h3 className="text-[12px] font-semibold text-[#E6E8EB]">
              1. PaperMC Server Software
            </h3>
          </div>
          {snapshot?.installedJarVerified ? (
            snapshot.installedJarSha256 &&
            snapshot.jarVerificationNote?.startsWith('SHA-256 verified') ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#3FB950]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>SHA-256 verified JAR on disk</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#D29922]">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Structure verified only (no PaperMC SHA-256)</span>
              </span>
            )
          ) : (
            <span className="text-[11px] text-[#D29922]">
              Not yet installed
            </span>
          )}
        </div>

        <div className="text-[11px] text-[#9AA3AD] space-y-1">
          {snapshot?.installedJarName ? (
            <p className="font-mono-tabular text-[#E6E8EB]">
              {snapshot.installedJarName}
              {snapshot.installedPaperBuildId
                ? ` · Build #${snapshot.installedPaperBuildId}`
                : ''}
            </p>
          ) : (
            <p>
              Target: PaperMC {instance.minecraftVersion}
              {instance.paperBuildId ? ` · Build #${instance.paperBuildId}` : ''}
            </p>
          )}
          {snapshot?.jarVerificationNote && (
            <p className="text-[#9AA3AD]">{snapshot.jarVerificationNote}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="papermc-build-select" className="sr-only">
            PaperMC Build
          </label>
          <select
            id="papermc-build-select"
            value={selectedBuildId}
            onChange={(e) => setSelectedBuildId(e.target.value)}
            disabled={isDownloading || activeProcess}
            className="min-w-[200px] flex-1 px-2.5 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[11px] text-[#E6E8EB]"
          >
            <option value="">
              Latest Stable for {instance.minecraftVersion}
            </option>
            {instance.paperBuildId !== null &&
              !matchingBuilds.some((b) => b.id === instance.paperBuildId) && (
                <option value={String(instance.paperBuildId)}>
                  Configured Build #{instance.paperBuildId}
                </option>
              )}
            {matchingBuilds.map((b) => (
              <option key={b.id} value={String(b.id)}>
                Build #{b.id} · {formatBuildChannelLabel(b.channel)} (
                {formatFileSizeMb(b.fileSizeBytes)})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onFetchVersionBuilds(instance.minecraftVersion)}
            disabled={paperDetailsState.loading || isDownloading}
            className="px-2.5 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
          >
            {paperDetailsState.loading ? 'Loading Builds...' : 'Load Builds'}
          </button>

          {!isDownloading ? (
            <button
              type="button"
              onClick={() => void handleRequestDownload()}
              disabled={mode !== 'tauri-desktop' || !snapshot?.canDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[11px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {hasExistingJar ? 'Replace Server JAR' : 'Download Server JAR'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void onCancelPaperDownload(instance.instanceId)}
              disabled={downloadState.cancelling}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[11px] font-medium bg-[#1A1314] hover:bg-[#2A1B1D] text-[#F85149] border border-[#5A2D2D] disabled:opacity-50"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>
                {downloadState.cancelling ? 'Cancelling...' : 'Cancel Download'}
              </span>
            </button>
          )}
        </div>

        {replaceJarConfirmOpen && (
          <div className="rounded-[3px] border border-[#4D3B1D] bg-[#191612] p-2.5 space-y-2 text-[11px]">
            <p className="text-[#E6E8EB]">
              A server JAR already exists in{' '}
              <span className="font-mono-tabular">server/</span>. Replacing it
              will move the existing JAR safely into{' '}
              <span className="font-mono-tabular">backups/</span> before
              installing the new PaperMC build.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRequestDownload()}
                className="px-2.5 py-1 rounded-[3px] font-semibold bg-[#E6E8EB] text-[#101214]"
              >
                Confirm Backup &amp; Replace
              </button>
              <button
                type="button"
                onClick={() => setReplaceJarConfirmOpen(false)}
                className="px-2.5 py-1 rounded-[3px] bg-[#22272D] text-[#E6E8EB] border border-[#30363D]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {activeDownload && (
          <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-2.5 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#E6E8EB] font-medium">
                {activeDownload.message}
              </span>
              <span className="font-mono-tabular text-[#9AA3AD]">
                {formatBytesMb(activeDownload.bytesDownloaded)}
                {activeDownload.totalBytes
                  ? ` / ${formatBytesMb(activeDownload.totalBytes)}`
                  : ''}
              </span>
            </div>
            {isDownloading && (
              <div className="h-1.5 w-full rounded-[2px] bg-[#262B31] overflow-hidden">
                <div
                  className="h-full bg-[#3FB950] transition-all"
                  style={{ width: `${progressPct ?? 35}%` }}
                />
              </div>
            )}
            {activeDownload.verificationSummary && (
              <p className="text-[#3FB950]">
                {activeDownload.verificationSummary}
              </p>
            )}
            {activeDownload.errorDetail && (
              <p className="text-[#F85149]">{activeDownload.errorDetail}</p>
            )}
          </div>
        )}

        {downloadState.error && (
          <p role="alert" className="text-[11px] text-[#F85149]">
            {downloadState.error.message}
          </p>
        )}
      </section>

      {/* Step 2: Java Pre-flight Recheck */}
      <section
        aria-label="Java readiness preflight check"
        className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3.5 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[12px] font-semibold text-[#E6E8EB]">
            2. Java Runtime Pre-Flight Validation
          </h3>
          {javaReady ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-[#3FB950]">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                Java {snapshot?.javaPreflight.detectedActualMajor ?? '?'} Verified
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-[#D29922]">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                {mode === 'browser-preview'
                  ? 'Desktop Verification Required'
                  : 'Action Required'}
              </span>
            </span>
          )}
        </div>

        <p className="text-[11px] text-[#9AA3AD] leading-relaxed">
          {snapshot?.javaPreflight.summary ??
            'Checking assigned Java runtime against PaperMC version requirements.'}
        </p>
        {snapshot?.javaPreflight.guidance && (
          <p className="text-[11px] text-[#D29922]">
            {snapshot.javaPreflight.guidance}
          </p>
        )}

        {!javaReady && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={onScanJava}
              className="px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
            >
              Re-scan Java
            </button>
            <button
              type="button"
              onClick={onOpenJavaInstaller}
              className="px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
            >
              Open Guided Java Installer
            </button>
          </div>
        )}
      </section>

      {/* Step 3: Minecraft EULA Review & Explicit Consent */}
      <section
        aria-label="Minecraft EULA acceptance"
        className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ScrollText className="w-3.5 h-3.5 text-[#9AA3AD]" />
            <h3 className="text-[12px] font-semibold text-[#E6E8EB]">
              3. Minecraft EULA
            </h3>
          </div>
          <span
            className={`text-[11px] font-medium ${
              eulaAccepted ? 'text-[#3FB950]' : 'text-[#D29922]'
            }`}
          >
            {eulaAccepted
              ? 'eula.txt Accepted'
              : snapshot?.eulaStatus === 'declined'
                ? 'eula=false (Not Accepted)'
                : snapshot?.eulaStatus === 'malformed'
                  ? 'Malformed eula.txt'
                  : 'Acceptance Required'}
          </span>
        </div>

        <p className="text-[11px] text-[#9AA3AD] leading-relaxed">
          Running a PaperMC server requires your agreement to the official{' '}
          <a
            href={snapshot?.eulaUrl ?? MINECRAFT_EULA_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#E6E8EB] underline hover:text-white"
          >
            <span>Minecraft End User License Agreement (EULA)</span>
            <ExternalLink className="w-3 h-3" />
          </a>
          . SHADOW MC HOST writes <span className="font-mono-tabular">eula=true</span>{' '}
          only after you check the box and confirm below.
        </p>

        {!eulaAccepted && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-[11px] text-[#E6E8EB] cursor-pointer">
              <input
                type="checkbox"
                checked={eulaChecked}
                onChange={(e) => setEulaChecked(e.target.checked)}
                disabled={mode !== 'tauri-desktop' || !snapshot?.canAcceptEula}
                className="rounded-[2px] border-[#30363D] bg-[#171A1E]"
              />
              <span>I have read and agree to the Minecraft EULA</span>
            </label>

            <button
              type="button"
              onClick={() => void onAcceptEula(instance.instanceId, eulaChecked)}
              disabled={
                mode !== 'tauri-desktop' ||
                !snapshot?.canAcceptEula ||
                !eulaChecked ||
                lifecycleState.mutating
              }
              className="px-3 py-1.5 rounded-[3px] text-[11px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] disabled:opacity-40"
            >
              Accept Minecraft EULA
            </button>
          </div>
        )}
      </section>

      {/* Step 4: Server Initialization */}
      <section
        aria-label="Server initialization"
        className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3.5 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="space-y-0.5 min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Wrench className="w-3.5 h-3.5 text-[#9AA3AD]" />
            <h3 className="text-[12px] font-semibold text-[#E6E8EB]">
              4. Server Initialization
            </h3>
            {snapshot?.serverInitialized && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#3FB950]">
                <FileCheck2 className="w-3.5 h-3.5" />
                <span>Initialized</span>
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#9AA3AD]">
            Creates a safe baseline{' '}
            <span className="font-mono-tabular">server.properties</span> only if
            absent; existing world and config files are never overwritten.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onInitializeServer(instance.instanceId)}
          disabled={
            mode !== 'tauri-desktop' ||
            !snapshot?.canInitialize ||
            lifecycleState.mutating
          }
          className="px-3 py-1.5 rounded-[3px] text-[11px] font-semibold bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40 shrink-0"
        >
          {snapshot?.serverInitialized
            ? 'Server Initialized'
            : 'Initialize Server'}
        </button>
      </section>

      {/* Step 5: Process Controls & Live Console Output */}
      <section
        aria-label="Server process controls and console"
        className="rounded-[3px] border border-[#30363D] bg-[#121518] p-3.5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="w-3.5 h-3.5 text-[#9AA3AD]" />
            <h3 className="text-[12px] font-semibold text-[#E6E8EB]">
              5. Server Controls &amp; Live Console
            </h3>
          </div>

          <span className="text-[11px] font-mono-tabular text-[#9AA3AD]">
            {activeProcess
              ? `Process active${snapshot?.processPid ? ` (PID ${snapshot.processPid})` : ''}`
              : 'Server not running'}
          </span>
        </div>

        {snapshot?.blockingReason && !activeProcess && (
          <p className="text-[11px] text-[#9AA3AD]">
            <span className="text-[#E6E8EB] font-medium">Startup gate: </span>
            {snapshot.blockingReason}
          </p>
        )}

        {activeProcess && effectiveLaunchArgs.length > 0 && (
          <div className="rounded-[3px] border border-[#262B31] bg-[#0C0E10] px-2.5 py-2 space-y-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.04em] text-[#707984]">
              Active Launched JVM Arguments (Read-Only)
            </span>
            <p className="font-mono-tabular text-[10px] text-[#9AA3AD] break-all">
              {effectiveLaunchArgs.join(' ')}
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void onStartServer(instance.instanceId)}
            disabled={
              mode !== 'tauri-desktop' ||
              !snapshot?.canStart ||
              lifecycleState.mutating
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#3FB950] hover:bg-[#49c95b] text-[#101214] border border-[#3FB950] disabled:opacity-40"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Start Server</span>
          </button>

          <button
            type="button"
            onClick={() => void onStopServer(instance.instanceId)}
            disabled={
              mode !== 'tauri-desktop' ||
              !snapshot?.canStop ||
              lifecycleState.mutating
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-40"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Stop Server</span>
          </button>

          {snapshot?.canForceStop && (
            <button
              type="button"
              onClick={() => setForceStopConfirmOpen((prev) => !prev)}
              disabled={mode !== 'tauri-desktop' || lifecycleState.mutating}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium border ${
                stopTimedOut
                  ? 'bg-[#F85149] text-[#101214] border-[#F85149] font-semibold'
                  : 'bg-[#1A1314] hover:bg-[#2A1B1D] text-[#F85149] border-[#5A2D2D]'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Force Stop</span>
            </button>
          )}
        </div>

        {(stopTimedOut || forceStopConfirmOpen) && snapshot?.canForceStop && (
          <div
            role="alert"
            className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] p-3 space-y-2 text-[11px]"
          >
            <p className="text-[#E6E8EB] font-medium">
              {stopTimedOut
                ? 'Graceful stop timed out waiting for the server to save and exit.'
                : 'Force stopping terminates the Java process immediately.'}
            </p>
            <p className="text-[#9AA3AD]">
              Use Force Stop only if the server is frozen. Unsaved world changes
              in memory may not be written to disk.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setForceStopConfirmOpen(false);
                  void onForceStopServer(instance.instanceId, true);
                }}
                className="px-3 py-1 rounded-[3px] font-semibold bg-[#F85149] text-[#101214]"
              >
                Confirm Force Stop
              </button>
              <button
                type="button"
                onClick={() => setForceStopConfirmOpen(false)}
                className="px-2.5 py-1 rounded-[3px] bg-[#22272D] text-[#E6E8EB] border border-[#30363D]"
              >
                Keep Waiting
              </button>
            </div>
          </div>
        )}

        {/* Console Output Viewer */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-[#9AA3AD] font-medium">
              Console Output ({consoleLines.length} lines)
            </span>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-[#9AA3AD] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoScrollConsole}
                  onChange={(e) => setAutoScrollConsole(e.target.checked)}
                />
                <span>Auto-scroll</span>
              </label>
              <button
                type="button"
                onClick={() => onRefreshConsole(instance.instanceId)}
                disabled={consoleState.loading}
                className="px-2 py-0.5 rounded-[3px] bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D]"
              >
                Refresh Log
              </button>
              {onOpenConsole && (
                <button
                  type="button"
                  onClick={onOpenConsole}
                  className="px-2 py-0.5 rounded-[3px] bg-[#171A1E] hover:bg-[#22272D] text-[#3FB950] border border-[#2C4A34]"
                >
                  Open Full Console
                </button>
              )}
            </div>
          </div>

          <div
            ref={consoleScrollRef}
            aria-label="Live server console output"
            className="h-[220px] overflow-y-auto rounded-[3px] border border-[#262B31] bg-[#0C0E10] p-2.5 font-mono-tabular text-[11px] leading-relaxed space-y-0.5"
          >
            {consoleLines.length === 0 ? (
              <p className="text-[#707984]">
                {mode === 'browser-preview'
                  ? 'Live server stdout/stderr logs appear here when running the server in the Windows Tauri desktop app.'
                  : 'No console output recorded yet for this session.'}
              </p>
            ) : (
              consoleLines.map((entry) => (
                <div
                  key={entry.seq}
                  className={
                    entry.stream === 'stderr'
                      ? 'text-[#F85149] break-words'
                      : entry.stream === 'system'
                        ? 'text-[#9AA3AD] break-words'
                        : 'text-[#E6E8EB] break-words'
                  }
                >
                  <span className="text-[#707984] mr-2">
                    [{entry.stream.toUpperCase()}]
                  </span>
                  <span>
                    <AnsiText text={entry.line} />
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
