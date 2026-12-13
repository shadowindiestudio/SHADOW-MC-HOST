import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coffee,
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
}

export const JavaRuntimeView: React.FC<JavaRuntimeViewProps> = ({
  section,
  javaScanState,
  onScanJava,
}) => {
  const [filter, setFilter] = useState<JavaFilterOption>('all');
  const [showLocations, setShowLocations] = useState(false);

  const summary = summarizeJavaScan(javaScanState.report);
  const installations = javaScanState.report?.installations ?? [];
  const filteredInstallations = filterJavaInstallations(installations, filter);

  const renderStatusBadge = (item: JavaInstallation) => {
    if (item.validationStatus === 'detected_valid') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{formatValidationLabel(item.validationStatus)}</span>
        </span>
      );
    }
    if (item.validationStatus === 'unverified') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{formatValidationLabel(item.validationStatus)}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{formatValidationLabel(item.validationStatus)}</span>
      </span>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 space-y-7">
      {/* Header + Scan Action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>{section.stageLabel}</span>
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
          <h1 className="text-2xl font-semibold text-slate-50 text-balance">
            {section.label}
          </h1>
          <p className="text-sm sm:text-[15px] text-slate-400 max-w-2xl leading-relaxed">
            {section.summary}
          </p>
        </div>

        <button
          type="button"
          onClick={onScanJava}
          disabled={javaScanState.loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-[5px] text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          <RefreshCw
            className={`w-4 h-4 ${javaScanState.loading ? 'animate-spin' : ''}`}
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

      {/* Browser Preview Honest Notice */}
      {javaScanState.mode === 'browser-preview' && (
        <section
          aria-labelledby="java-preview-heading"
          className="deepslate-panel rounded-[6px] p-6 sm:p-7 space-y-4"
        >
          <div className="flex items-start gap-3">
            <Coffee className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-2">
              <h2
                id="java-preview-heading"
                className="text-base font-semibold text-slate-100"
              >
                Java detection requires the native Tauri desktop runtime
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed max-w-2xl">
                This screen is currently running in browser preview mode. Real
                Java discovery scans <span className="font-mono-tabular text-slate-300">JAVA_HOME</span>,{' '}
                <span className="font-mono-tabular text-slate-300">PATH</span>, and standard Windows
                Java directories from the Rust backend inside WebView2. No mock
                Java installations are shown here.
              </p>
              <p className="text-xs text-slate-500">
                Launch the desktop window on Windows with{' '}
                <span className="font-mono-tabular text-slate-300">
                  npm run tauri dev
                </span>{' '}
                to inspect your local Java runtimes.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Loading State during active scan (hides stale previous results) */}
      {javaScanState.loading && (
        <section
          aria-live="polite"
          aria-label="Java scan in progress"
          className="deepslate-panel rounded-[6px] p-6 sm:p-7 space-y-2.5"
        >
          <div className="flex items-center gap-2.5 text-emerald-400">
            <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            <h2 className="text-base font-semibold text-slate-100">
              Scanning local Java installations...
            </h2>
          </div>
          <p className="text-sm text-slate-400 leading-relaxed max-w-2xl">
            Inspecting <span className="font-mono-tabular text-slate-300">JAVA_HOME</span>,{' '}
            absolute <span className="font-mono-tabular text-slate-300">PATH</span> entries,
            and standard Windows vendor directories.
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
            className="deepslate-panel rounded-[6px] p-6 sm:p-7 space-y-3"
          >
            <div className="flex items-start gap-3">
              <Coffee className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <h2
                  id="java-ready-heading"
                  className="text-base font-semibold text-slate-100"
                >
                  Ready to scan local Java installations
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed max-w-2xl">
                  Click <span className="text-slate-200 font-medium">Scan Java Installations</span>{' '}
                  to inspect <span className="font-mono-tabular text-slate-300">JAVA_HOME</span>,{' '}
                  absolute <span className="font-mono-tabular text-slate-300">PATH</span> entries,
                  and standard Windows Java folders. Detected executables are probed
                  read-only with <span className="font-mono-tabular text-slate-300">-version</span>.
                </p>
              </div>
            </div>
          </section>
        )}

      {/* Tauri Error State */}
      {javaScanState.mode === 'tauri-desktop' &&
        !javaScanState.loading &&
        javaScanState.error && (
          <section
            aria-labelledby="java-error-heading"
            className="deepslate-panel rounded-[6px] p-6 space-y-2.5"
          >
            <div className="flex items-center gap-2.5 text-rose-400">
              <XCircle className="w-5 h-5 shrink-0" />
              <h2 id="java-error-heading" className="text-base font-semibold">
                Java scan failed ({javaScanState.error.code})
              </h2>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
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
              className="deepslate-panel rounded-[6px] p-5 space-y-4"
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-[#232B36]">
                <div className="space-y-1 pr-3">
                  <p className="text-xs text-slate-400">Total Discovered</p>
                  <p className="text-xl font-semibold font-mono-tabular text-slate-100">
                    {summary.total}
                  </p>
                </div>
                <div className="space-y-1 sm:pl-4 pr-3">
                  <p className="text-xs text-slate-400">Version Verified</p>
                  <p className="text-xl font-semibold font-mono-tabular text-emerald-400">
                    {summary.verified}
                  </p>
                </div>
                <div className="space-y-1 sm:pl-4 pr-3 pt-3 sm:pt-0">
                  <p className="text-xs text-slate-400">Unverified</p>
                  <p className="text-xl font-semibold font-mono-tabular text-amber-300">
                    {summary.unverified}
                  </p>
                </div>
                <div className="space-y-1 sm:pl-4 pt-3 sm:pt-0">
                  <p className="text-xs text-slate-400">Invalid / Inaccessible</p>
                  <p className="text-xl font-semibold font-mono-tabular text-rose-400">
                    {summary.invalid}
                  </p>
                </div>
              </div>

              <div className="border-t border-[#232B36] pt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
                <span>
                  Host OS:{' '}
                  <span className="font-mono-tabular text-slate-200">
                    {javaScanState.report.hostOs}
                  </span>
                  <span className="mx-2" aria-hidden="true">·</span>
                  PaperMC validation:{' '}
                  <span className="text-slate-300">
                    Separated until a target PaperMC version is selected
                  </span>
                </span>

                <button
                  type="button"
                  onClick={() => setShowLocations((prev) => !prev)}
                  aria-expanded={showLocations}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-emerald-400 transition-colors focus-visible:outline-2 focus-visible:outline-emerald-500 rounded-sm"
                >
                  <span>
                    Inspected locations ({javaScanState.report.checkedLocations.length})
                  </span>
                  {showLocations ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {showLocations && (
                <div className="border-t border-[#232B36] pt-3 text-xs text-slate-400 space-y-1.5">
                  <p className="font-medium text-slate-300">
                    Read-only locations inspected:
                  </p>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 font-mono-tabular text-[11px] text-slate-400">
                    {javaScanState.report.checkedLocations.map((loc, index) => (
                      <li key={`${index}-${loc}`} className="truncate" title={loc}>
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
              className="deepslate-panel rounded-[6px] p-6 sm:p-7 space-y-3"
            >
              <div className="flex items-center gap-2.5">
                <FolderSearch className="w-5 h-5 text-amber-300 shrink-0" />
                <h2
                  id="java-empty-heading"
                  className="text-base font-semibold text-slate-100"
                >
                  {section.emptyStateTitle}
                </h2>
              </div>
              <p className="text-sm text-slate-400 leading-relaxed max-w-2xl">
                {section.emptyStateDescription}
              </p>
              <p className="text-xs text-slate-500">
                SHADOW MC HOST performs read-only detection and will not modify
                your system or install Java automatically.
              </p>
            </section>
          ) : (
            <section
              aria-labelledby="java-list-heading"
              className="deepslate-panel rounded-[6px] overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-[#232B36] flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="java-list-heading"
                  className="text-sm font-semibold text-slate-100"
                >
                  Detected Java Executables
                </h2>

                <div
                  role="group"
                  aria-label="Filter Java installations"
                  className="flex items-center gap-1 p-0.5 rounded-[5px] bg-[#0B0E11] border border-[#232B36]"
                >
                  {(
                    [
                      { id: 'all', label: `All (${summary.total})` },
                      { id: 'verified', label: `Verified (${summary.verified})` },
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
                      className={`px-2.5 py-1 text-xs rounded-[4px] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-emerald-500 ${
                        filter === option.id
                          ? 'bg-[#171D25] text-emerald-400 font-medium'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredInstallations.length === 0 ? (
                <div className="p-6 text-sm text-slate-400">
                  No Java installations match the selected filter.
                </div>
              ) : (
                <div className="divide-y divide-[#232B36]">
                  {filteredInstallations.map((item) => (
                    <article key={item.id} className="p-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-baseline gap-2.5">
                          <h3 className="text-sm font-semibold text-slate-100">
                            {item.majorVersion !== null
                              ? `Java ${item.majorVersion}`
                              : 'Unidentified Java Executable'}
                          </h3>
                          {item.rawVersion && (
                            <span className="text-xs font-mono-tabular text-slate-300">
                              {item.rawVersion}
                            </span>
                          )}
                          {item.vendor && (
                            <>
                              <span className="text-slate-600" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-xs text-slate-400">
                                {item.vendor}
                              </span>
                            </>
                          )}
                          {item.architecture && (
                            <>
                              <span className="text-slate-600" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-xs font-mono-tabular text-slate-400">
                                {item.architecture}
                              </span>
                            </>
                          )}
                        </div>

                        {renderStatusBadge(item)}
                      </div>

                      <p className="text-xs font-mono-tabular text-slate-300 break-all">
                        {item.executablePath}
                      </p>

                      {item.runtimeName && (
                        <p className="text-xs text-slate-400">
                          {item.runtimeName}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 pt-0.5">
                        <span>
                          Discovery:{' '}
                          <span className="text-slate-300">
                            {item.discoverySources.join(', ')}
                          </span>
                        </span>
                        <span className="text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span>
                          PaperMC:{' '}
                          <span className="text-slate-300">
                            {formatCompatibilityLabel(item.compatibilityStatus)}
                          </span>
                        </span>
                      </div>

                      <p className="text-xs text-slate-500 leading-relaxed">
                        {item.compatibilityNote}
                      </p>

                      {item.diagnosticMessage && (
                        <p className="text-xs text-amber-300/90 leading-relaxed">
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
