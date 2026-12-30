import React from 'react';
import {
  ArrowRight,
  Box,
  Coffee,
  FolderGit2,
  Layers,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { summarizeJavaScan } from '../lib/javaRuntime';
import {
  WorkspaceSection,
  WorkspaceSectionId,
  getPlannedManagementSections,
} from '../lib/navigation';
import {
  LocalProfile,
  formatAvatarLabel,
  formatLanguageLabel,
} from '../lib/profile';
import {
  JavaScanState,
  NetworkAvailabilityState,
  PaperCatalogState,
  RuntimeBridgeState,
  ServerInstancesState,
  SystemReadinessState,
} from '../lib/tauriBridge';
import { BrandMark } from './BrandMark';
import { ProfileAvatarIcon } from './ProfileAvatarIcon';

interface DashboardViewProps {
  section: WorkspaceSection;
  bridgeState: RuntimeBridgeState;
  javaScanState: JavaScanState;
  paperCatalogState: PaperCatalogState;
  instancesState: ServerInstancesState;
  selectedPaperVersion: string | null;
  localProfile: LocalProfile | null;
  startupStoragePath: string | null;
  readinessState: SystemReadinessState;
  networkState: NetworkAvailabilityState;
  onSelectSection: (id: WorkspaceSectionId) => void;
  onOpenProfileEditor: () => void;
  onOpenSystemReadiness: () => void;
  onRevisitSetup: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  section,
  bridgeState,
  javaScanState,
  paperCatalogState,
  instancesState,
  selectedPaperVersion,
  localProfile,
  startupStoragePath,
  readinessState,
  networkState,
  onSelectSection,
  onOpenProfileEditor,
  onOpenSystemReadiness,
  onRevisitSetup,
}) => {
  const plannedModules = getPlannedManagementSections();
  const javaSummary = summarizeJavaScan(javaScanState.report);
  const instancesCount = instancesState.report?.instances.length ?? 0;
  const instancesStatusText = instancesState.loading
    ? 'Loading...'
    : instancesState.error
      ? `Error (${instancesState.error.code})`
      : `${instancesCount} configured instance${instancesCount === 1 ? '' : 's'}`;

  const javaStatusText =
    javaScanState.mode === 'browser-preview'
      ? 'Desktop runtime required'
      : javaScanState.loading
        ? 'Scanning...'
        : javaScanState.error
          ? `Scan error (${javaScanState.error.code})`
          : javaScanState.hasScanned
            ? javaSummary.verified > 0
              ? `${javaSummary.verified} verified runtime${
                  javaSummary.verified === 1 ? '' : 's'
                }`
              : 'No verified Java'
            : 'Not yet scanned';

  const paperStatusText =
    paperCatalogState.mode === 'browser-preview'
      ? 'Desktop runtime required'
      : paperCatalogState.loading
        ? 'Querying Fill v3...'
        : paperCatalogState.error
          ? `API error (${paperCatalogState.error.code})`
          : paperCatalogState.catalog
            ? selectedPaperVersion
              ? `${selectedPaperVersion} (${paperCatalogState.catalog.versions.length} versions)`
              : `${paperCatalogState.catalog.versions.length} versions loaded`
            : 'Not yet fetched';

  const bridgeStatusLabel =
    bridgeState.mode === 'tauri-desktop'
      ? bridgeState.connected
        ? 'Connected'
        : bridgeState.loading
          ? 'Checking...'
          : 'Bridge Error'
      : 'Preview Mode';

  return (
    <div className="w-full max-w-[1360px] px-4 sm:px-5 py-4 space-y-4">
      {/* Workbench Page Header */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#262B31]">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#707984]">
            <span className="font-medium text-[#9AA3AD]">{section.stageLabel}</span>
            <span aria-hidden="true">·</span>
            <span>Windows 10 &amp; 11 Desktop</span>
            <span aria-hidden="true">·</span>
            <span>Target Engine: PaperMC</span>
          </div>
          <h1 className="text-[18px] font-semibold text-[#E6E8EB] tracking-[-0.01em]">
            SHADOW MC HOST Workspace
          </h1>
          <p className="text-[12px] text-[#9AA3AD] max-w-2xl">
            Local-first desktop control center for PaperMC Minecraft Java Edition
            server setup, runtime validation, and lifecycle management.
          </p>
        </div>
        <BrandMark
          variant="full"
          size="md"
          decorative
          className="hidden sm:inline-flex self-start sm:self-center"
        />
      </section>

      {/* 4-Cell Real Status Summary Strip */}
      <section
        aria-label="Workspace readiness overview"
        className="rounded-[4px] border border-[#30363D] bg-[#262B31] grid grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden"
      >
        <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
          <p className="text-[11px] text-[#707984] uppercase tracking-[0.03em]">
            Desktop Bridge
          </p>
          <p
            className={`text-[12px] sm:text-[13px] font-semibold font-mono-tabular leading-snug ${
              bridgeState.mode === 'tauri-desktop' && bridgeState.connected
                ? 'text-[#3FB950]'
                : bridgeState.error
                  ? 'text-[#F85149]'
                  : 'text-[#E6E8EB]'
            }`}
          >
            {bridgeStatusLabel}
          </p>
        </div>

        <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
          <p className="text-[11px] text-[#707984] uppercase tracking-[0.03em]">
            Java Runtimes
          </p>
          <p className="text-[12px] sm:text-[13px] font-semibold font-mono-tabular text-[#E6E8EB] leading-snug">
            {javaStatusText}
          </p>
        </div>

        <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
          <p className="text-[11px] text-[#707984] uppercase tracking-[0.03em]">
            PaperMC Catalog
          </p>
          <p className="text-[12px] sm:text-[13px] font-semibold font-mono-tabular text-[#E6E8EB] leading-snug">
            {paperStatusText}
          </p>
        </div>

        <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
          <p className="text-[11px] text-[#707984] uppercase tracking-[0.03em]">
            Architecture
          </p>
          <p className="text-[12px] sm:text-[13px] font-semibold font-mono-tabular text-[#9AA3AD] leading-snug">
            Rust + Tauri v2
          </p>
        </div>
      </section>

      {/* Local Application Profile & System Readiness Panel */}
      <section
        aria-labelledby="local-profile-heading"
        className="desktop-panel rounded-[4px] overflow-hidden"
      >
        <div className="desktop-panel-header px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
          <h2
            id="local-profile-heading"
            className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
          >
            Local Application Profile &amp; Readiness
          </h2>
          <span className="text-[11px] text-[#707984]">
            Stored locally on this PC · No login or cloud sync
          </span>
        </div>

        <div className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[3px] border border-[#30363D] bg-[#171A1E] flex items-center justify-center shrink-0">
              <ProfileAvatarIcon
                avatarId={localProfile?.avatarId ?? 'cube'}
                className="w-4 h-4 text-[#E6E8EB]"
              />
            </div>

            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-[14px] font-semibold text-[#E6E8EB]">
                  {localProfile?.displayName ?? 'Local Profile Unavailable'}
                </span>
                {localProfile && (
                  <span className="text-[11px] text-[#9AA3AD]">
                    {formatAvatarLabel(localProfile.avatarId)} ·{' '}
                    {formatLanguageLabel(localProfile.preferredLanguage)}
                  </span>
                )}
              </div>

              {localProfile && (
                <p className="text-[11px] text-[#9AA3AD]">
                  PaperMC pre-releases:{' '}
                  <span className="font-mono-tabular text-[#E6E8EB]">
                    {localProfile.preferences.showPrereleasePapermc
                      ? 'Shown'
                      : 'Hidden'}
                  </span>{' '}
                  · Spacing:{' '}
                  <span className="font-mono-tabular text-[#E6E8EB]">
                    {localProfile.preferences.compactWorkspaceDensity
                      ? 'Compact'
                      : 'Standard'}
                  </span>{' '}
                  · Storage:{' '}
                  <span className="font-mono-tabular text-[#E6E8EB]">
                    {readinessState.mode === 'tauri-desktop' &&
                    readinessState.snapshot?.storageStatus === 'ready'
                      ? 'Ready'
                      : bridgeState.mode === 'browser-preview'
                        ? 'Session preview'
                        : 'Pending'}
                  </span>{' '}
                  · Network:{' '}
                  <span className="font-mono-tabular text-[#E6E8EB]">
                    {networkState.hasChecked && networkState.report
                      ? networkState.report.status === 'ready'
                        ? 'Reachable'
                        : 'Check failed'
                      : 'Not checked'}
                  </span>
                </p>
              )}

              {startupStoragePath && (
                <p className="text-[11px] font-mono-tabular text-[#707984] break-words">
                  Profile file: {startupStoragePath}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {localProfile && (
              <button
                type="button"
                onClick={onOpenProfileEditor}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#9AA3AD]" />
                <span>Edit Profile</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenSystemReadiness}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#9AA3AD]" />
              <span>System Readiness</span>
            </button>
            <button
              type="button"
              onClick={onRevisitSetup}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#171A1E] hover:bg-[#22272D] text-[#9AA3AD] hover:text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Revisit Setup</span>
            </button>
          </div>
        </div>
      </section>

      {/* Active Modules + Runtime Bridge Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Active Workbench Modules */}
        <section
          aria-labelledby="active-tools-heading"
          className="lg:col-span-6 desktop-panel rounded-[4px] flex flex-col overflow-hidden"
        >
          <div className="desktop-panel-header px-3.5 py-2 flex items-center justify-between gap-2">
            <h2
              id="active-tools-heading"
              className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
            >
              Available Setup Tools
            </h2>
            <span className="text-[11px] font-mono-tabular text-[#707984]">
              Active Modules
            </span>
          </div>

          <div className="divide-y divide-[#262B31] flex-1 flex flex-col justify-between">
            {/* Java Runtime Readiness */}
            <div className="p-3.5 flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Coffee className="w-4 h-4 text-[#9AA3AD] shrink-0" />
                    <h3 className="text-[13px] font-semibold text-[#E6E8EB]">
                      Java Runtime Readiness
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono-tabular text-[#707984]">
                    Runtime
                  </span>
                </div>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  Inspect local Java executables across{' '}
                  <span className="font-mono-tabular text-[#E6E8EB]">
                    JAVA_HOME
                  </span>
                  ,{' '}
                  <span className="font-mono-tabular text-[#E6E8EB]">PATH</span>,
                  and standard Windows install folders.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[#707984]">
                  Status:{' '}
                  <span className="font-mono-tabular text-[#9AA3AD]">
                    {javaStatusText}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onSelectSection('java')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
                >
                  <span>Open Java Runtime</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#9AA3AD]" />
                </button>
              </div>
            </div>

            {/* PaperMC Version Discovery */}
            <div className="p-3.5 flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Box className="w-4 h-4 text-[#9AA3AD] shrink-0" />
                    <h3 className="text-[13px] font-semibold text-[#E6E8EB]">
                      PaperMC Versions &amp; Compatibility
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono-tabular text-[#707984]">
                    Catalog
                  </span>
                </div>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  Query the official PaperMC Fill v3 API for Minecraft versions,
                  build metadata, and local Java compatibility checks.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[#707984]">
                  Status:{' '}
                  <span className="font-mono-tabular text-[#9AA3AD]">
                    {paperStatusText}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onSelectSection('papermc')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
                >
                  <span>Open PaperMC Versions</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#9AA3AD]" />
                </button>
              </div>
            </div>

            {/* Server Instances */}
            <div className="p-3.5 flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FolderGit2 className="w-4 h-4 text-[#9AA3AD] shrink-0" />
                    <h3 className="text-[13px] font-semibold text-[#E6E8EB]">
                      Server Instances
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono-tabular text-[#707984]">
                    Lifecycle
                  </span>
                </div>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  Create local PaperMC instances, install verified server JARs,
                  accept the Minecraft EULA, and control live server processes.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[#707984]">
                  Status:{' '}
                  <span className="font-mono-tabular text-[#9AA3AD]">
                    {instancesStatusText}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onSelectSection('instances')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
                >
                  <span>Open Server Instances</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Desktop Runtime Bridge Diagnostics */}
        <section
          aria-labelledby="runtime-bridge-heading"
          className="lg:col-span-6 desktop-panel rounded-[4px] flex flex-col justify-between overflow-hidden"
        >
          <div>
            <div className="desktop-panel-header px-3.5 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
                <h2
                  id="runtime-bridge-heading"
                  className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
                >
                  Desktop Runtime Bridge
                </h2>
              </div>
              {bridgeState.checkedAt && (
                <span className="text-[11px] font-mono-tabular text-[#707984] whitespace-nowrap">
                  Checked {bridgeState.checkedAt}
                </span>
              )}
            </div>

            <div className="p-3.5">
              {bridgeState.mode === 'tauri-desktop' && bridgeState.info ? (
                <dl className="divide-y divide-[#262B31] text-[12px]">
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-[#9AA3AD]">Runtime Framework</dt>
                    <dd className="font-mono-tabular text-[#E6E8EB]">
                      {bridgeState.info.runtimeFramework}
                    </dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-[#9AA3AD]">Application Version</dt>
                    <dd className="font-mono-tabular text-[#E6E8EB]">
                      {bridgeState.info.appVersion}
                    </dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-[#9AA3AD]">Host Platform</dt>
                    <dd className="font-mono-tabular text-[#E6E8EB]">
                      {bridgeState.info.hostOs} ({bridgeState.info.hostArch})
                    </dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-[#9AA3AD]">Target Server Software</dt>
                    <dd className="font-mono-tabular text-[#E6E8EB]">
                      {bridgeState.info.targetServerSoftware}
                    </dd>
                  </div>
                </dl>
              ) : bridgeState.error ? (
                <div className="space-y-1.5 text-[12px]">
                  <p className="text-[#F85149] font-medium">
                    Backend command returned an error ({bridgeState.error.code})
                  </p>
                  <p className="text-[#9AA3AD] leading-relaxed">
                    {bridgeState.error.message}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5 text-[12px]">
                  <p className="text-[#9AA3AD] leading-relaxed">
                    Running in browser preview mode. The Tauri v2 desktop IPC
                    bridge and PaperMC API client activate only inside the
                    native Windows WebView2 window.
                  </p>
                  <dl className="divide-y divide-[#262B31] text-[12px]">
                    <div className="py-1.5 flex items-center justify-between gap-4">
                      <dt className="text-[#707984]">Backend Layer</dt>
                      <dd className="font-mono-tabular text-[#E6E8EB]">
                        Rust + Tauri v2
                      </dd>
                    </div>
                    <div className="py-1.5 flex items-start justify-between gap-4">
                      <dt className="text-[#707984] shrink-0">IPC Commands</dt>
                      <dd className="font-mono-tabular text-[11px] text-[#9AA3AD] text-right">
                        63 registered Tauri v2 IPC commands (61 called directly by UI, 2
                        embedded-subset helper endpoints)
                      </dd>
                    </div>
                    <div className="py-1.5 flex items-center justify-between gap-4">
                      <dt className="text-[#707984]">Windows Dev Launch</dt>
                      <dd className="font-mono-tabular text-[#E6E8EB]">
                        npm run tauri dev
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
            </div>
          </div>

          <p className="px-3.5 py-2 text-[11px] text-[#707984] bg-[#171A1E] border-t border-[#262B31]">
            Capabilities remain restricted to minimal Tauri defaults with no
            unrestricted filesystem or shell access exposed to the frontend.
          </p>
        </section>
      </div>

      {/* Planned Functional Modules Directory (only rendered if unimplemented routes exist) */}
      {plannedModules.length > 0 && (
        <section
          aria-labelledby="planned-modules-heading"
          className="desktop-panel rounded-[4px] overflow-hidden"
        >
          <div className="desktop-panel-header px-3.5 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
              <h2
                id="planned-modules-heading"
                className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
              >
                Planned Functional Modules
              </h2>
            </div>
            <span className="text-[11px] font-mono-tabular text-[#707984]">
              {plannedModules.length} upcoming modules
            </span>
          </div>

          <div className="divide-y divide-[#262B31]">
            {plannedModules.map((item, index) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-4 text-left hover:bg-[#22272D] transition-colors group focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
              >
                <div className="min-w-0 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                  <span className="text-[11px] font-mono-tabular text-[#707984] shrink-0">
                    0{index + 1}
                  </span>
                  <span className="text-[13px] font-medium text-[#E6E8EB] shrink-0">
                    {item.label}
                  </span>
                  <span className="text-[12px] text-[#9AA3AD] truncate">
                    {item.summary}
                  </span>
                </div>
                <span className="px-1.5 py-0.5 rounded-[3px] border border-[#30363D] bg-[#171A1E] text-[11px] text-[#707984] group-hover:text-[#E6E8EB] shrink-0 whitespace-nowrap">
                  Planned
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
