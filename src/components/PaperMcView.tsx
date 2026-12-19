import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  CheckCircle2,
  Coffee,
  Layers,
  RefreshCw,
  Search,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { WorkspaceSection, WorkspaceSectionId } from '../lib/navigation';
import {
  CompatibilityConfidence,
  JavaExecutableValidity,
  PaperBuildChannel,
  filterPaperVersions,
  formatBuildChannelLabel,
  formatBuildTimestamp,
  formatCompatibilityConfidenceLabel,
  formatExecutableValidityLabel,
  formatFileSizeMb,
  formatOverallCompatibilityLabel,
  formatSupportStatusLabel,
} from '../lib/papermc';
import {
  JavaScanState,
  PaperCatalogState,
  PaperCompatibilityState,
  PaperVersionDetailsState,
} from '../lib/tauriBridge';

interface PaperMcViewProps {
  section: WorkspaceSection;
  catalogState: PaperCatalogState;
  detailsState: PaperVersionDetailsState;
  compatibilityState: PaperCompatibilityState;
  javaScanState: JavaScanState;
  selectedVersion: string | null;
  defaultIncludePrereleases?: boolean;
  onFetchVersions: (forceRefresh: boolean) => void;
  onSelectVersion: (version: string, forceRefresh?: boolean) => void;
  onScanJava: () => void;
  onSelectSection: (id: WorkspaceSectionId) => void;
}

export const PaperMcView: React.FC<PaperMcViewProps> = ({
  section,
  catalogState,
  detailsState,
  compatibilityState,
  javaScanState,
  selectedVersion,
  defaultIncludePrereleases = false,
  onFetchVersions,
  onSelectVersion,
  onScanJava,
  onSelectSection,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [includePrereleases, setIncludePrereleases] = useState(
    Boolean(defaultIncludePrereleases),
  );
  const [showAllBuilds, setShowAllBuilds] = useState(false);
  const prevDefaultRef = useRef(Boolean(defaultIncludePrereleases));

  useEffect(() => {
    const nextDefault = Boolean(defaultIncludePrereleases);
    if (nextDefault !== prevDefaultRef.current) {
      prevDefaultRef.current = nextDefault;
      setIncludePrereleases(nextDefault);
    }
  }, [defaultIncludePrereleases]);

  const allVersions = catalogState.catalog?.versions ?? [];
  const filteredVersions = useMemo(
    () => filterPaperVersions(allVersions, searchQuery, includePrereleases),
    [allVersions, searchQuery, includePrereleases],
  );

  const visibleBuilds = useMemo(() => {
    const builds = detailsState.report?.builds ?? [];
    return showAllBuilds ? builds : builds.slice(0, 15);
  }, [detailsState.report, showAllBuilds]);

  const renderChannelTag = (channel: PaperBuildChannel, raw: string) => {
    const label =
      channel === 'unknown' ? raw : formatBuildChannelLabel(channel);
    const styles =
      channel === 'recommended' || channel === 'stable'
        ? 'text-[#3FB950] border-[#30363D] bg-[#171A1E]'
        : channel === 'beta'
          ? 'text-[#D29922] border-[#30363D] bg-[#171A1E]'
          : 'text-[#9AA3AD] border-[#30363D] bg-[#171A1E]';

    return (
      <span
        className={`inline-flex items-center px-1.5 py-0.5 rounded-[3px] border text-[11px] font-medium whitespace-nowrap ${styles}`}
      >
        {label}
      </span>
    );
  };

  const renderExecutableValidity = (validity: JavaExecutableValidity) => {
    const color =
      validity === 'detected_valid'
        ? 'text-[#E6E8EB]'
        : validity === 'unverified'
          ? 'text-[#D29922]'
          : 'text-[#F85149]';
    return (
      <span className={`text-[11px] font-medium ${color}`}>
        {formatExecutableValidityLabel(validity)}
      </span>
    );
  };

  const renderMinimumRequirementCell = (met: boolean | null) => {
    if (met === true) {
      return (
        <span className="text-[11px] font-medium text-[#3FB950]">Met</span>
      );
    }
    if (met === false) {
      return (
        <span className="text-[11px] font-medium text-[#F85149]">
          Below minimum
        </span>
      );
    }
    return <span className="text-[11px] text-[#707984]">Unknown</span>;
  };

  const renderConfidenceBadge = (
    confidence: CompatibilityConfidence,
    summaryLabel: string,
  ) => {
    if (confidence === 'confirmed') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3FB950]">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>{summaryLabel}</span>
        </span>
      );
    }
    if (confidence === 'incompatible') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#F85149]">
          <XCircle className="w-3 h-3 shrink-0" />
          <span>{summaryLabel}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#D29922]">
        <AlertTriangle className="w-3 h-3 shrink-0" />
        <span>
          {formatCompatibilityConfidenceLabel(confidence)} · {summaryLabel}
        </span>
      </span>
    );
  };

  return (
    <div className="w-full max-w-[1360px] px-4 sm:px-5 py-4 space-y-4">
      {/* Compact Header & Fetch Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#262B31]">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#707984]">
            <span className="font-medium text-[#9AA3AD]">
              {section.stageLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>Read-only PaperMC Fill v3 API metadata</span>
            {catalogState.checkedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">
                  Last checked {catalogState.checkedAt}
                </span>
              </>
            )}
          </div>
          <h1 className="text-[18px] font-semibold text-[#E6E8EB] tracking-[-0.01em]">
            {section.label}
          </h1>
          <p className="text-[12px] text-[#9AA3AD] max-w-2xl">
            {section.summary}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onFetchVersions(true)}
          disabled={catalogState.loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${catalogState.loading ? 'animate-spin' : ''}`}
          />
          <span>
            {catalogState.loading
              ? 'Loading Versions...'
              : catalogState.hasFetched
                ? 'Refresh Versions'
                : 'Fetch PaperMC Versions'}
          </span>
        </button>
      </div>

      {/* Browser Preview Honest Notice */}
      {catalogState.mode === 'browser-preview' && (
        <section
          aria-labelledby="papermc-preview-heading"
          className="desktop-panel rounded-[4px] overflow-hidden"
        >
          <div className="desktop-panel-header px-3.5 py-2 flex items-center gap-2">
            <Box className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
            <h2
              id="papermc-preview-heading"
              className="text-[12px] font-semibold text-[#E6E8EB]"
            >
              PaperMC version discovery requires the native Tauri desktop runtime
            </h2>
          </div>
          <div className="p-3.5 space-y-2 text-[12px] text-[#9AA3AD]">
            <p className="leading-relaxed max-w-3xl">
              This screen is currently running in browser preview mode. Live
              requests to{' '}
              <span className="font-mono-tabular text-[#E6E8EB]">
                fill.papermc.io
              </span>{' '}
              and Java compatibility checks execute inside the Rust backend
              within WebView2. No fabricated PaperMC versions or builds are
              shown here.
            </p>
            <p className="text-[11px] text-[#707984]">
              Launch the desktop window on Windows with{' '}
              <span className="font-mono-tabular text-[#E6E8EB]">
                npm run tauri dev
              </span>{' '}
              to query live PaperMC versions and assess local Java runtimes.
            </p>
          </div>
        </section>
      )}

      {/* Initial Ready-to-Fetch Desktop State */}
      {catalogState.mode === 'tauri-desktop' &&
        !catalogState.loading &&
        !catalogState.hasFetched &&
        !catalogState.error && (
          <section
            aria-labelledby="papermc-ready-heading"
            className="desktop-panel rounded-[4px] overflow-hidden"
          >
            <div className="desktop-panel-header px-3.5 py-2 flex items-center gap-2">
              <Box className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
              <h2
                id="papermc-ready-heading"
                className="text-[12px] font-semibold text-[#E6E8EB]"
              >
                Ready to fetch PaperMC Minecraft versions
              </h2>
            </div>
            <div className="p-3.5">
              <p className="text-[12px] text-[#9AA3AD] leading-relaxed max-w-3xl">
                Click{' '}
                <span className="text-[#E6E8EB] font-medium">
                  Fetch PaperMC Versions
                </span>{' '}
                to query the official PaperMC API from the Rust backend and
                compare versions against your local Java installations.
              </p>
            </div>
          </section>
        )}

      {/* Catalog Loading State */}
      {catalogState.loading && (
        <section
          aria-live="polite"
          aria-label="Loading PaperMC versions"
          className="desktop-panel rounded-[4px] p-4 space-y-1.5"
        >
          <div className="flex items-center gap-2 text-[#E6E8EB]">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#9AA3AD] shrink-0" />
            <h2 className="text-[13px] font-semibold">
              Querying PaperMC version catalog...
            </h2>
          </div>
          <p className="text-[12px] text-[#9AA3AD]">
            Requesting project metadata from{' '}
            <span className="font-mono-tabular text-[#E6E8EB]">
              fill.papermc.io/v3/projects/paper
            </span>
            .
          </p>
        </section>
      )}

      {/* Catalog Error State with Retry */}
      {catalogState.mode === 'tauri-desktop' &&
        !catalogState.loading &&
        catalogState.error && (
          <section
            aria-labelledby="papermc-error-heading"
            className="desktop-panel rounded-[4px] p-3.5 space-y-3 border-[#5A2D2D]"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[#F85149]">
                <XCircle className="w-4 h-4 shrink-0" />
                <h2
                  id="papermc-error-heading"
                  className="text-[13px] font-semibold"
                >
                  Failed to load PaperMC versions ({catalogState.error.code})
                </h2>
              </div>
              <p className="text-[12px] text-[#9AA3AD]">
                {catalogState.error.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onFetchVersions(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#9AA3AD]" />
              <span>Retry Version Discovery</span>
            </button>
          </section>
        )}

      {/* Catalog Empty State */}
      {catalogState.mode === 'tauri-desktop' &&
        !catalogState.loading &&
        !catalogState.error &&
        catalogState.catalog &&
        allVersions.length === 0 && (
          <section
            aria-labelledby="papermc-empty-heading"
            className="desktop-panel rounded-[4px] p-4 space-y-1.5"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#D29922] shrink-0" />
              <h2
                id="papermc-empty-heading"
                className="text-[13px] font-semibold text-[#E6E8EB]"
              >
                {section.emptyStateTitle}
              </h2>
            </div>
            <p className="text-[12px] text-[#9AA3AD] leading-relaxed max-w-3xl">
              {section.emptyStateDescription}
            </p>
          </section>
        )}

      {/* Master-Detail Desktop Workbench */}
      {catalogState.mode === 'tauri-desktop' &&
        !catalogState.loading &&
        !catalogState.error &&
        catalogState.catalog &&
        allVersions.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Master List: Minecraft Versions */}
            <section
              aria-labelledby="version-list-heading"
              className="lg:col-span-4 desktop-panel rounded-[4px] overflow-hidden"
            >
              <div className="desktop-panel-header px-3 py-2 flex items-center justify-between gap-2">
                <h2
                  id="version-list-heading"
                  className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
                >
                  Minecraft Versions
                </h2>
                <span className="text-[11px] font-mono-tabular text-[#707984]">
                  {filteredVersions.length} / {allVersions.length}
                </span>
              </div>

              <div className="p-2.5 border-b border-[#262B31] space-y-2 bg-[#171A1E]">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#707984] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter versions (e.g. 1.21, 26.3)"
                    aria-label="Filter Minecraft versions"
                    className="w-full pl-8 pr-2.5 py-1 rounded-[3px] bg-[#101214] border border-[#30363D] text-[12px] text-[#E6E8EB] placeholder:text-[#707984] focus:outline-none focus:border-[#9AA3AD]"
                  />
                </div>

                <label className="flex items-center gap-2 text-[11px] text-[#9AA3AD] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includePrereleases}
                    onChange={(e) => setIncludePrereleases(e.target.checked)}
                    className="rounded-[2px] accent-[#9AA3AD]"
                  />
                  <span>Include pre-release and RC versions</span>
                </label>
              </div>

              <div className="max-h-[500px] overflow-y-auto divide-y divide-[#262B31]">
                {filteredVersions.length === 0 ? (
                  <div className="p-3.5 text-[12px] text-[#707984]">
                    No PaperMC versions match your filter.
                  </div>
                ) : (
                  filteredVersions.map((version) => {
                    const isSelected = selectedVersion === version;
                    const isLatest =
                      catalogState.catalog?.latestVersion === version;

                    return (
                      <button
                        key={version}
                        type="button"
                        onClick={() => {
                          setShowAllBuilds(false);
                          onSelectVersion(version, false);
                        }}
                        aria-pressed={isSelected}
                        className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors border-l-2 focus-visible:outline-2 focus-visible:outline-[#9AA3AD] ${
                          isSelected
                            ? 'bg-[#22272D] text-[#E6E8EB] border-l-[#E6E8EB]'
                            : 'border-l-transparent hover:bg-[#1E2329] text-[#9AA3AD]'
                        }`}
                      >
                        <span className="font-mono-tabular text-[12px] font-medium">
                          {version}
                        </span>
                        {isLatest && (
                          <span className="px-1.5 py-0.5 rounded-[3px] border border-[#30363D] bg-[#171A1E] text-[10px] font-medium text-[#E6E8EB] whitespace-nowrap">
                            Latest
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Right Detail Workbench */}
            <div className="lg:col-span-8 space-y-4">
              {!selectedVersion ? (
                <section className="desktop-panel rounded-[4px] p-4 text-[12px] text-[#9AA3AD]">
                  Select a Minecraft version from the list to inspect builds and
                  evaluate local Java compatibility.
                </section>
              ) : (
                <>
                  {/* Selected Version Overview */}
                  <section
                    aria-labelledby="selected-version-heading"
                    className="desktop-panel rounded-[4px] overflow-hidden"
                  >
                    <div className="desktop-panel-header px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-baseline gap-2">
                        <h2
                          id="selected-version-heading"
                          className="text-[14px] font-semibold font-mono-tabular text-[#E6E8EB]"
                        >
                          PaperMC {selectedVersion}
                        </h2>
                        <span className="text-[11px] text-[#707984]">
                          Target Version Details
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectVersion(selectedVersion, true)}
                        disabled={detailsState.loading}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
                      >
                        <RefreshCw
                          className={`w-3 h-3 text-[#9AA3AD] ${
                            detailsState.loading ? 'animate-spin' : ''
                          }`}
                        />
                        <span>Refresh Version Details</span>
                      </button>
                    </div>

                    {detailsState.loading ? (
                      <div className="p-3.5 flex items-center gap-2 text-[12px] text-[#9AA3AD]">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#9AA3AD] shrink-0" />
                        <span>
                          Loading version details and build history for{' '}
                          {selectedVersion}...
                        </span>
                      </div>
                    ) : detailsState.error ? (
                      <div className="p-3.5 space-y-2.5">
                        <div className="flex items-center gap-2 text-[#F85149] text-[12px] font-medium">
                          <XCircle className="w-4 h-4 shrink-0" />
                          <span>
                            Could not load version details (
                            {detailsState.error.code})
                          </span>
                        </div>
                        <p className="text-[12px] text-[#9AA3AD]">
                          {detailsState.error.message}
                        </p>
                        <button
                          type="button"
                          onClick={() => onSelectVersion(selectedVersion, true)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
                        >
                          <RefreshCw className="w-3 h-3 text-[#9AA3AD]" />
                          <span>Retry Version Details</span>
                        </button>
                      </div>
                    ) : detailsState.report ? (
                      <div className="bg-[#262B31] grid grid-cols-2 sm:grid-cols-4 gap-px">
                        <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
                          <p className="text-[11px] text-[#707984]">
                            Support Status
                          </p>
                          <p
                            className={`text-[12px] font-medium ${
                              detailsState.report.supportStatus === 'supported'
                                ? 'text-[#3FB950]'
                                : detailsState.report.supportStatus ===
                                    'unsupported'
                                  ? 'text-[#D29922]'
                                  : 'text-[#9AA3AD]'
                            }`}
                          >
                            {formatSupportStatusLabel(
                              detailsState.report.supportStatus,
                            )}
                          </p>
                          {detailsState.report.supportEnd && (
                            <p className="text-[11px] font-mono-tabular text-[#707984]">
                              End: {detailsState.report.supportEnd}
                            </p>
                          )}
                        </div>

                        <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
                          <p className="text-[11px] text-[#707984]">
                            API Minimum Java
                          </p>
                          <p className="text-[13px] font-semibold font-mono-tabular text-[#E6E8EB]">
                            {detailsState.report.minimumJavaVersion !== null
                              ? `Java ${detailsState.report.minimumJavaVersion}`
                              : 'Not specified'}
                          </p>
                        </div>

                        <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
                          <p className="text-[11px] text-[#707984]">
                            Latest Build
                          </p>
                          <p className="text-[13px] font-semibold font-mono-tabular text-[#E6E8EB]">
                            {detailsState.report.latestBuildId !== null
                              ? `#${detailsState.report.latestBuildId}`
                              : 'None'}
                          </p>
                          {detailsState.report.latestStableBuildId !== null && (
                            <p className="text-[11px] font-mono-tabular text-[#3FB950]">
                              Stable: #{detailsState.report.latestStableBuildId}
                            </p>
                          )}
                        </div>

                        <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
                          <p className="text-[11px] text-[#707984]">
                            Metadata Source
                          </p>
                          <p className="text-[12px] text-[#E6E8EB]">
                            {detailsState.report.fromCache
                              ? 'Cached (5m TTL)'
                              : 'Live Fill v3 API'}
                          </p>
                          <p className="text-[11px] font-mono-tabular text-[#707984]">
                            {detailsState.report.recommendedFlagsCount} JVM flags
                          </p>
                        </div>
                      </div>
                    ) : null}
                  </section>

                  {/* Separated Java Compatibility Assessment Matrix */}
                  <section
                    aria-labelledby="compatibility-heading"
                    className="desktop-panel rounded-[4px] overflow-hidden"
                  >
                    <div className="desktop-panel-header px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Coffee className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
                        <h3
                          id="compatibility-heading"
                          className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
                        >
                          Java Compatibility Assessment
                        </h3>
                      </div>

                      <button
                        type="button"
                        onClick={onScanJava}
                        disabled={javaScanState.loading}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`w-3 h-3 text-[#9AA3AD] ${
                            javaScanState.loading ? 'animate-spin' : ''
                          }`}
                        />
                        <span>
                          {javaScanState.loading
                            ? 'Scanning Java...'
                            : javaScanState.hasScanned
                              ? 'Re-scan Java'
                              : 'Scan Local Java'}
                        </span>
                      </button>
                    </div>

                    <div className="p-3.5">
                      {!javaScanState.hasScanned && !javaScanState.loading ? (
                        <div className="space-y-2.5">
                          <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                            Local Java installations have not been scanned yet.
                            Scan your system to check whether an installed Java
                            runtime satisfies PaperMC {selectedVersion}.
                          </p>
                          <button
                            type="button"
                            onClick={() => onSelectSection('java')}
                            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#E6E8EB] underline decoration-[#424A54] underline-offset-2 hover:text-white transition-colors"
                          >
                            <span>Open Java Runtime workspace</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : javaScanState.error ? (
                        <div className="space-y-1 text-[12px] text-[#F85149]">
                          <p className="font-medium">
                            Java scan failed ({javaScanState.error.code})
                          </p>
                          <p className="text-[#9AA3AD]">
                            {javaScanState.error.message}
                          </p>
                        </div>
                      ) : compatibilityState.loading ? (
                        <div className="flex items-center gap-2 text-[12px] text-[#9AA3AD]">
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#9AA3AD]" />
                          <span>Evaluating compatibility rules...</span>
                        </div>
                      ) : compatibilityState.error ? (
                        <div className="text-[12px] text-[#F85149] space-y-1">
                          <p className="font-medium">
                            Compatibility evaluation failed (
                            {compatibilityState.error.code})
                          </p>
                          <p className="text-[#9AA3AD]">
                            {compatibilityState.error.message}
                          </p>
                        </div>
                      ) : compatibilityState.report ? (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {compatibilityState.report.overallStatus ===
                              'ready' ? (
                                <CheckCircle2 className="w-4 h-4 text-[#3FB950] shrink-0" />
                              ) : compatibilityState.report.overallStatus ===
                                'action_required' ? (
                                <ShieldAlert className="w-4 h-4 text-[#F85149] shrink-0" />
                              ) : (
                                <AlertTriangle className="w-4 h-4 text-[#D29922] shrink-0" />
                              )}
                              <span className="text-[13px] font-semibold text-[#E6E8EB]">
                                {formatOverallCompatibilityLabel(
                                  compatibilityState.report.overallStatus,
                                )}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-tabular">
                              <span className="text-[#3FB950]">
                                {compatibilityState.report.compatibleCount}{' '}
                                compatible
                              </span>
                              <span className="text-[#F85149]">
                                {compatibilityState.report.incompatibleCount}{' '}
                                incompatible
                              </span>
                              <span className="text-[#D29922]">
                                {compatibilityState.report.unknownCount}{' '}
                                unverified
                              </span>
                            </div>
                          </div>

                          <p className="text-[11px] text-[#9AA3AD] leading-relaxed">
                            {compatibilityState.report.requirementSourceNote}
                          </p>

                          {compatibilityState.report.overallStatus !==
                            'ready' && (
                            <div className="px-3 py-2 rounded-[3px] bg-[#121518] border border-[#30363D] text-[12px] text-[#D29922] leading-relaxed">
                              {compatibilityState.report.assessments.length ===
                              0
                                ? 'No Java runtimes were found on this machine. Install a documented OpenJDK runtime matching this PaperMC version before creating a server in future stages.'
                                : compatibilityState.report.overallStatus ===
                                    'action_required'
                                  ? 'None of your detected Java executables satisfy this PaperMC version requirement. Install a compatible Java version or select another PaperMC version.'
                                  : 'No verified compatible Java version was confirmed for this PaperMC release. Review the runtime compatibility signals below carefully before proceeding.'}
                            </div>
                          )}

                          {compatibilityState.report.assessments.length > 0 && (
                            <div className="border border-[#30363D] rounded-[3px] divide-y divide-[#262B31] bg-[#121518]">
                              {compatibilityState.report.assessments.map(
                                (item) => (
                                  <div
                                    key={item.installationId}
                                    className="p-3 space-y-2"
                                  >
                                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                                      <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                                        <span className="text-[12px] font-semibold text-[#E6E8EB]">
                                          {item.majorVersion !== null
                                            ? `Java ${item.majorVersion}`
                                            : 'Unidentified Java'}
                                        </span>
                                        {item.rawVersion && (
                                          <span className="text-[11px] font-mono-tabular text-[#9AA3AD]">
                                            {item.rawVersion}
                                          </span>
                                        )}
                                        {item.vendor && (
                                          <span className="text-[11px] text-[#707984]">
                                            · {item.vendor}
                                          </span>
                                        )}
                                      </div>

                                      {renderConfidenceBadge(
                                        item.compatibilityConfidence,
                                        item.summaryLabel,
                                      )}
                                    </div>

                                    {/* 4 Separated Compatibility Signals */}
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 px-2.5 py-2 rounded-[3px] bg-[#171A1E] border border-[#262B31]">
                                      <div>
                                        <p className="text-[10px] uppercase tracking-[0.03em] text-[#707984]">
                                          Executable Validity
                                        </p>
                                        {renderExecutableValidity(
                                          item.executableValidity,
                                        )}
                                      </div>
                                      <div>
                                        <p className="text-[10px] uppercase tracking-[0.03em] text-[#707984]">
                                          Minimum Req.
                                        </p>
                                        {renderMinimumRequirementCell(
                                          item.minimumRequirementMet,
                                        )}
                                      </div>
                                      <div>
                                        <p className="text-[10px] uppercase tracking-[0.03em] text-[#707984]">
                                          Recommended Target
                                        </p>
                                        <span
                                          className={`text-[11px] font-medium ${
                                            item.matchesRecommended
                                              ? 'text-[#E6E8EB]'
                                              : 'text-[#707984]'
                                          }`}
                                        >
                                          {item.matchesRecommended
                                            ? 'Recommended'
                                            : 'Differs'}
                                        </span>
                                      </div>
                                      <div>
                                        <p className="text-[10px] uppercase tracking-[0.03em] text-[#707984]">
                                          Confidence
                                        </p>
                                        <span
                                          className={`text-[11px] font-medium ${
                                            item.compatibilityConfidence ===
                                            'confirmed'
                                              ? 'text-[#3FB950]'
                                              : item.compatibilityConfidence ===
                                                  'incompatible'
                                                ? 'text-[#F85149]'
                                                : 'text-[#D29922]'
                                          }`}
                                        >
                                          {formatCompatibilityConfidenceLabel(
                                            item.compatibilityConfidence,
                                          )}
                                        </span>
                                      </div>
                                    </div>

                                    <p className="text-[11px] font-mono-tabular text-[#707984] break-all">
                                      {item.executablePath}
                                    </p>

                                    <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                                      {item.explanation}
                                    </p>
                                  </div>
                                ),
                              )}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  </section>

                  {/* Available Builds Table */}
                  {detailsState.report &&
                    !detailsState.loading &&
                    !detailsState.error && (
                      <section
                        aria-labelledby="builds-heading"
                        className="desktop-panel rounded-[4px] overflow-hidden"
                      >
                        <div className="desktop-panel-header px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Layers className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
                            <h3
                              id="builds-heading"
                              className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
                            >
                              Available PaperMC Builds (
                              {detailsState.report.builds.length})
                            </h3>
                          </div>

                          <span className="text-[11px] text-[#707984]">
                            Metadata only · Downloads added in next stage
                          </span>
                        </div>

                        {detailsState.report.builds.length === 0 ? (
                          <div className="p-3.5 text-[12px] text-[#9AA3AD]">
                            No builds are currently listed by PaperMC for
                            version {detailsState.report.versionId}.
                          </div>
                        ) : (
                          <>
                            <div className="divide-y divide-[#262B31]">
                              {visibleBuilds.map((build) => (
                                <div
                                  key={build.id}
                                  className="px-3.5 py-2.5 space-y-1 hover:bg-[#1E2329] transition-colors"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-[12px] font-semibold font-mono-tabular text-[#E6E8EB]">
                                        Build #{build.id}
                                      </span>
                                      {renderChannelTag(
                                        build.channel,
                                        build.channelRaw,
                                      )}
                                      {build.fileName && (
                                        <span className="text-[11px] font-mono-tabular text-[#9AA3AD]">
                                          {build.fileName}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-[#707984]">
                                      <span>
                                        {formatFileSizeMb(build.fileSizeBytes)}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span>
                                        {formatBuildTimestamp(build.time)}
                                      </span>
                                    </div>
                                  </div>

                                  {build.latestCommitSummary && (
                                    <p className="text-[11px] text-[#9AA3AD] leading-relaxed">
                                      {build.latestCommitSummary}
                                      {build.commitCount > 1
                                        ? ` (+${build.commitCount - 1} more commit${
                                            build.commitCount - 1 === 1
                                              ? ''
                                              : 's'
                                          })`
                                        : ''}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>

                            {detailsState.report.builds.length > 15 && (
                              <div className="px-3.5 py-2 border-t border-[#262B31] bg-[#171A1E]">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowAllBuilds((prev) => !prev)
                                  }
                                  className="text-[11px] font-medium text-[#E6E8EB] underline decoration-[#424A54] underline-offset-2 hover:text-white transition-colors"
                                >
                                  {showAllBuilds
                                    ? 'Show latest 15 builds'
                                    : `Show all ${detailsState.report.builds.length} builds`}
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </section>
                    )}
                </>
              )}
            </div>
          </div>
        )}
    </div>
  );
};
