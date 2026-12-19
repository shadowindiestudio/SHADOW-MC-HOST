import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coffee,
  Download,
  FolderSearch,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  JavaFilterOption,
  JavaInstallation,
  filterJavaInstallations,
  formatCompatibilityLabel,
  formatValidationLabel,
  summarizeJavaScan,
} from '../lib/javaRuntime';
import { WorkspaceSection } from '../lib/navigation';
import { JavaScanState } from '../lib/tauriBridge';

interface JavaRuntimeViewProps {
  section: WorkspaceSection;
  javaScanState: JavaScanState;
  onScanJava: () => void;
  onOpenPaperMc?: () => void;
  onOpenJavaInstaller?: () => void;
}

export const JavaRuntimeView: React.FC<JavaRuntimeViewProps> = ({
  section,
  javaScanState,
  onScanJava,
  onOpenPaperMc,
  onOpenJavaInstaller,
}) => {
  const [filter, setFilter] = useState<JavaFilterOption>('all');
  const [showLocations, setShowLocations] = useState(false);

  const summary = summarizeJavaScan(javaScanState.report);
  const installations = javaScanState.report?.installations ?? [];
  const filteredInstallations = filterJavaInstallations(installations, filter);

  const renderStatusBadge = (item: JavaInstallation) => {
    if (item.validationStatus === 'detected_valid') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[3px] border border-[#30363D] bg-[#171A1E] text-[11px] font-medium text-[#3FB950] whitespace-nowrap">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>{formatValidationLabel(item.validationStatus)}</span>
        </span>
      );
    }
    if (item.validationStatus === 'unverified') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[3px] border border-[#30363D] bg-[#171A1E] text-[11px] font-medium text-[#D29922] whitespace-nowrap">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>{formatValidationLabel(item.validationStatus)}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[3px] border border-[#30363D] bg-[#171A1E] text-[11px] font-medium text-[#F85149] whitespace-nowrap">
        <XCircle className="w-3 h-3 shrink-0" />
        <span>{formatValidationLabel(item.validationStatus)}</span>
      </span>
    );
  };

  return (
    <div className="w-full max-w-[1360px] px-4 sm:px-5 py-4 space-y-4">
      {/* Compact Header & Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#262B31]">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#707984]">
            <span className="font-medium text-[#9AA3AD]">
              {section.stageLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>Read-only local inspection</span>
            {javaScanState.checkedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">
                  Last checked {javaScanState.checkedAt}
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

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          {onOpenJavaInstaller && (
            <button
              type="button"
              onClick={onOpenJavaInstaller}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
            >
              <Download className="w-3.5 h-3.5 text-[#9AA3AD]" />
              <span>Install Managed Java</span>
            </button>
          )}
          <button
            type="button"
            onClick={onScanJava}
            disabled={javaScanState.loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors whitespace-nowrap disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${javaScanState.loading ? 'animate-spin' : ''}`}
            />
            <span>
              {javaScanState.loading
                ? 'Scanning Java...'
                : javaScanState.hasScanned
                  ? 'Refresh Java Scan'
                  : 'Scan Java Installations'}
            </span>
          </button>
        </div>
      </div>

      {/* Browser Preview Honest Notice */}
      {javaScanState.mode === 'browser-preview' && (
        <section
          aria-labelledby="java-preview-heading"
          className="desktop-panel rounded-[4px] overflow-hidden"
        >
          <div className="desktop-panel-header px-3.5 py-2 flex items-center gap-2">
            <Coffee className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
            <h2
              id="java-preview-heading"
              className="text-[12px] font-semibold text-[#E6E8EB]"
            >
              Java detection requires the native Tauri desktop runtime
            </h2>
          </div>
          <div className="p-3.5 space-y-2 text-[12px] text-[#9AA3AD]">
            <p className="leading-relaxed max-w-3xl">
              This screen is currently running in browser preview mode. Real Java
              discovery scans{' '}
              <span className="font-mono-tabular text-[#E6E8EB]">JAVA_HOME</span>
              , <span className="font-mono-tabular text-[#E6E8EB]">PATH</span>,
              and standard Windows Java directories from the Rust backend inside
              WebView2. No mock Java installations are shown here.
            </p>
            <p className="text-[11px] text-[#707984]">
              Launch the desktop window on Windows with{' '}
              <span className="font-mono-tabular text-[#E6E8EB]">
                npm run tauri dev
              </span>{' '}
              to inspect your local Java runtimes.
            </p>
          </div>
        </section>
      )}

      {/* Loading State during active scan (hides stale previous results) */}
      {javaScanState.loading && (
        <section
          aria-live="polite"
          aria-label="Java scan in progress"
          className="desktop-panel rounded-[4px] p-4 space-y-1.5"
        >
          <div className="flex items-center gap-2 text-[#E6E8EB]">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#9AA3AD] shrink-0" />
            <h2 className="text-[13px] font-semibold">
              Scanning local Java installations...
            </h2>
          </div>
          <p className="text-[12px] text-[#9AA3AD]">
            Inspecting{' '}
            <span className="font-mono-tabular text-[#E6E8EB]">JAVA_HOME</span>,
            absolute{' '}
            <span className="font-mono-tabular text-[#E6E8EB]">PATH</span>{' '}
            entries, and standard Windows vendor directories.
          </p>
        </section>
      )}

      {/* Initial Tauri Desktop State (before user triggers scan) */}
      {javaScanState.mode === 'tauri-desktop' &&
        !javaScanState.loading &&
        !javaScanState.hasScanned &&
        !javaScanState.error && (
          <section
            aria-labelledby="java-ready-heading"
            className="desktop-panel rounded-[4px] overflow-hidden"
          >
            <div className="desktop-panel-header px-3.5 py-2 flex items-center gap-2">
              <Coffee className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
              <h2
                id="java-ready-heading"
                className="text-[12px] font-semibold text-[#E6E8EB]"
              >
                Ready to scan local Java installations
              </h2>
            </div>
            <div className="p-3.5">
              <p className="text-[12px] text-[#9AA3AD] leading-relaxed max-w-3xl">
                Click{' '}
                <span className="text-[#E6E8EB] font-medium">
                  Scan Java Installations
                </span>{' '}
                to inspect{' '}
                <span className="font-mono-tabular text-[#E6E8EB]">
                  JAVA_HOME
                </span>
                , absolute{' '}
                <span className="font-mono-tabular text-[#E6E8EB]">PATH</span>{' '}
                entries, and standard Windows Java folders. Detected executables
                are probed read-only with{' '}
                <span className="font-mono-tabular text-[#E6E8EB]">-version</span>
                .
              </p>
            </div>
          </section>
        )}

      {/* Tauri Error State */}
      {javaScanState.mode === 'tauri-desktop' &&
        !javaScanState.loading &&
        javaScanState.error && (
          <section
            aria-labelledby="java-error-heading"
            className="desktop-panel rounded-[4px] p-3.5 space-y-1.5 border-[#5A2D2D]"
          >
            <div className="flex items-center gap-2 text-[#F85149]">
              <XCircle className="w-4 h-4 shrink-0" />
              <h2 id="java-error-heading" className="text-[13px] font-semibold">
                Java scan failed ({javaScanState.error.code})
              </h2>
            </div>
            <p className="text-[12px] text-[#9AA3AD]">
              {javaScanState.error.message}
            </p>
          </section>
        )}

      {/* Tauri Detection Summary & Results */}
      {javaScanState.mode === 'tauri-desktop' &&
        !javaScanState.loading &&
        javaScanState.report && (
          <>
            <section
              aria-label="Java scan summary"
              className="desktop-panel rounded-[4px] overflow-hidden"
            >
              <div className="bg-[#262B31] grid grid-cols-2 sm:grid-cols-4 gap-px">
                <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
                  <p className="text-[11px] text-[#707984]">Total Discovered</p>
                  <p className="text-[18px] font-semibold font-mono-tabular text-[#E6E8EB]">
                    {summary.total}
                  </p>
                </div>
                <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
                  <p className="text-[11px] text-[#707984]">Version Verified</p>
                  <p className="text-[18px] font-semibold font-mono-tabular text-[#3FB950]">
                    {summary.verified}
                  </p>
                </div>
                <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
                  <p className="text-[11px] text-[#707984]">Unverified</p>
                  <p className="text-[18px] font-semibold font-mono-tabular text-[#D29922]">
                    {summary.unverified}
                  </p>
                </div>
                <div className="bg-[#1C2025] px-3.5 py-2.5 space-y-0.5">
                  <p className="text-[11px] text-[#707984]">
                    Invalid / Inaccessible
                  </p>
                  <p className="text-[18px] font-semibold font-mono-tabular text-[#F85149]">
                    {summary.invalid}
                  </p>
                </div>
              </div>

              <div className="bg-[#171A1E] border-t border-[#262B31] px-3.5 py-2 flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#9AA3AD]">
                <div className="flex flex-wrap items-center gap-2">
                  <span>
                    Host OS:{' '}
                    <span className="font-mono-tabular text-[#E6E8EB]">
                      {javaScanState.report.hostOs}
                    </span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    PaperMC compatibility:{' '}
                    {onOpenPaperMc ? (
                      <button
                        type="button"
                        onClick={onOpenPaperMc}
                        className="text-[#E6E8EB] underline decoration-[#424A54] underline-offset-2 hover:text-white font-medium transition-colors"
                      >
                        Evaluate on PaperMC Versions
                      </button>
                    ) : (
                      <span className="text-[#9AA3AD]">
                        Separated until a target PaperMC version is selected
                      </span>
                    )}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setShowLocations((prev) => !prev)}
                  aria-expanded={showLocations}
                  className="inline-flex items-center gap-1 text-[11px] text-[#9AA3AD] hover:text-[#E6E8EB] transition-colors focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
                >
                  <span>
                    Inspected locations (
                    {javaScanState.report.checkedLocations.length})
                  </span>
                  {showLocations ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {showLocations && (
                <div className="border-t border-[#262B31] bg-[#121518] px-3.5 py-2.5 text-[11px] text-[#9AA3AD] space-y-1.5">
                  <p className="font-medium text-[#E6E8EB]">
                    Read-only locations inspected:
                  </p>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 font-mono-tabular text-[11px] text-[#9AA3AD]">
                    {javaScanState.report.checkedLocations.map((loc, index) => (
                      <li
                        key={`${index}-${loc}`}
                        className="truncate"
                        title={loc}
                      >
                        {loc}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* Empty State when 0 installations found */}
            {summary.total === 0 ? (
              <section
                aria-labelledby="java-empty-heading"
                className="desktop-panel rounded-[4px] p-4 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <FolderSearch className="w-4 h-4 text-[#D29922] shrink-0" />
                  <h2
                    id="java-empty-heading"
                    className="text-[13px] font-semibold text-[#E6E8EB]"
                  >
                    {section.emptyStateTitle}
                  </h2>
                </div>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed max-w-3xl">
                  {section.emptyStateDescription}
                </p>
                <p className="text-[11px] text-[#707984]">
                  SHADOW MC HOST performs read-only detection and never installs
                  Java automatically without your approval.
                </p>
                {onOpenJavaInstaller && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={onOpenJavaInstaller}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
                    >
                      <Download className="w-3.5 h-3.5 text-[#9AA3AD]" />
                      <span>Review Guided Java Installation</span>
                    </button>
                  </div>
                )}
              </section>
            ) : (
              <section
                aria-labelledby="java-list-heading"
                className="desktop-panel rounded-[4px] overflow-hidden"
              >
                <div className="desktop-panel-header px-3.5 py-2 flex flex-wrap items-center justify-between gap-3">
                  <h2
                    id="java-list-heading"
                    className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
                  >
                    Detected Java Executables
                  </h2>

                  <div
                    role="group"
                    aria-label="Filter Java installations"
                    className="flex flex-wrap items-center gap-1 p-0.5 rounded-[3px] bg-[#101214] border border-[#30363D]"
                  >
                    {(
                      [
                        { id: 'all', label: `All (${summary.total})` },
                        {
                          id: 'verified',
                          label: `Verified (${summary.verified})`,
                        },
                        {
                          id: 'attention',
                          label: `Unverified / Invalid (${
                            summary.unverified + summary.invalid
                          })`,
                        },
                      ] as const
                    ).map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setFilter(option.id)}
                        className={`px-2 py-0.5 text-[11px] rounded-[2px] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#9AA3AD] ${
                          filter === option.id
                            ? 'bg-[#22272D] text-[#E6E8EB] font-medium'
                            : 'text-[#707984] hover:text-[#E6E8EB]'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredInstallations.length === 0 ? (
                  <div className="p-4 text-[12px] text-[#9AA3AD]">
                    No Java installations match the selected filter.
                  </div>
                ) : (
                  <div className="divide-y divide-[#262B31]">
                    {filteredInstallations.map((item) => (
                      <article
                        key={item.id}
                        className="px-3.5 py-3 space-y-2 hover:bg-[#1E2329] transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                            <h3 className="text-[13px] font-semibold text-[#E6E8EB]">
                              {item.majorVersion !== null
                                ? `Java ${item.majorVersion}`
                                : 'Unidentified Java Executable'}
                            </h3>
                            {item.rawVersion && (
                              <span className="text-[12px] font-mono-tabular text-[#9AA3AD]">
                                {item.rawVersion}
                              </span>
                            )}
                            {item.vendor && (
                              <span className="text-[11px] text-[#707984]">
                                · {item.vendor}
                              </span>
                            )}
                            {item.architecture && (
                              <span className="text-[11px] font-mono-tabular text-[#707984]">
                                · {item.architecture}
                              </span>
                            )}
                          </div>

                          {renderStatusBadge(item)}
                        </div>

                        <div className="px-2.5 py-1.5 rounded-[3px] bg-[#121518] border border-[#262B31] font-mono-tabular text-[11px] text-[#E6E8EB] break-all">
                          {item.executablePath}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#707984]">
                          {item.runtimeName && (
                            <>
                              <span className="text-[#9AA3AD]">
                                {item.runtimeName}
                              </span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span>
                            Discovery:{' '}
                            <span className="text-[#9AA3AD]">
                              {item.discoverySources.join(', ')}
                            </span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            PaperMC:{' '}
                            <span className="text-[#9AA3AD]">
                              {formatCompatibilityLabel(
                                item.compatibilityStatus,
                              )}
                            </span>
                          </span>
                        </div>

                        <p className="text-[11px] text-[#707984] leading-relaxed">
                          {item.compatibilityNote}
                        </p>

                        {item.diagnosticMessage && (
                          <p className="text-[11px] text-[#D29922] leading-relaxed">
                            Diagnostic: {item.diagnosticMessage}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
    </div>
  );
};
