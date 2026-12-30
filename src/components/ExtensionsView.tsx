import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Info,
  Puzzle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  ExtensionDiscoveryStatus,
  MAX_MODULE_MANIFEST_BYTES,
  MODULE_MANIFEST_SCHEMA_VERSION,
  formatExtensionStatusLabel,
} from '../lib/extensions';
import { classifyCommandError } from '../lib/errors';
import { WorkspaceSection } from '../lib/navigation';
import { ExtensionDiscoveryState } from '../lib/tauriBridge';

export interface ExtensionsViewProps {
  section: WorkspaceSection;
  extensionsState: ExtensionDiscoveryState;
  onRefresh: () => void;
  defaultAdvancedMode?: boolean;
}

const EXAMPLE_MANIFEST_JSON = `{
  "schemaVersion": ${MODULE_MANIFEST_SCHEMA_VERSION},
  "id": "example-module",
  "name": "Example Module",
  "version": "0.1.0",
  "type": "tool",
  "enabled": false,
  "description": "Metadata-only extension example."
}`;

function statusBadgeClasses(status: ExtensionDiscoveryStatus): string {
  switch (status) {
    case 'valid':
      return 'bg-[#3FB950]/15 text-[#3FB950] border-[#3FB950]/30';
    case 'duplicate_id':
    case 'unsupported_schema':
      return 'bg-[#D29922]/15 text-[#E3B341] border-[#D29922]/30';
    case 'invalid':
    case 'unsafe_path':
      return 'bg-[#F85149]/15 text-[#FF7B72] border-[#F85149]/30';
  }
}

export const ExtensionsView: React.FC<ExtensionsViewProps> = ({
  section,
  extensionsState,
  onRefresh,
  defaultAdvancedMode = false,
}) => {
  const [advancedMode, setAdvancedMode] = useState(defaultAdvancedMode);
  useEffect(() => {
    setAdvancedMode(defaultAdvancedMode);
  }, [defaultAdvancedMode]);

  const isPreview = extensionsState.mode === 'browser-preview';
  const report = !extensionsState.error ? extensionsState.report : null;
  const diagnostic = extensionsState.error
    ? classifyCommandError(extensionsState.error)
    : null;

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#30363D]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-[#707984] font-medium">
            <Puzzle className="w-3.5 h-3.5 text-[#58A6FF]" />
            <span>{section.stageLabel}</span>
          </div>
          <h1 className="text-[20px] font-semibold text-[#E6E8EB] tracking-tight mt-0.5">
            {section.label}
          </h1>
          <p className="text-[13px] text-[#9AA3AD] mt-1">
            Minimal V1 extension scaffolding for future SHADOW MC HOST add-ons. Discovered manifests are inspected strictly as read-only metadata.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            aria-pressed={advancedMode}
            onClick={() => setAdvancedMode((prev) => !prev)}
            className={`px-3 py-1.5 rounded-[3px] text-[12px] font-medium border transition-colors focus-visible:outline-2 focus-visible:outline-[#9AA3AD] ${
              advancedMode
                ? 'bg-[#58A6FF]/15 text-[#58A6FF] border-[#58A6FF]/40'
                : 'bg-[#1C2025] text-[#9AA3AD] border-[#30363D] hover:text-[#E6E8EB]'
            }`}
          >
            {advancedMode ? 'Advanced Mode: On' : 'Simple Mode'}
          </button>

          <button
            type="button"
            disabled={isPreview || extensionsState.loading}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#1C2025] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${extensionsState.loading ? 'animate-spin' : ''}`}
            />
            <span>Refresh Discovery</span>
          </button>
        </div>
      </div>

      {/* Inert V1 Scaffolding Notice */}
      <div
        role="status"
        className="flex items-start gap-3 p-3.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[12.5px] text-[#9AA3AD]"
      >
        <ShieldCheck className="w-4 h-4 text-[#3FB950] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="text-[#E6E8EB] font-medium">
            Inert Scaffolding Only — No Extension Code Executed
          </p>
          <p>
            Full extension installation, downloads, and marketplace features are not available in V1. Any discovered{' '}
            <span className="font-mono-tabular text-[#E6E8EB]">module.json</span>{' '}
            files are validated strictly as metadata. No external scripts, binaries, or dynamic libraries are loaded or run.
          </p>
        </div>
      </div>

      {/* Honest Browser Preview Banner */}
      {isPreview && (
        <div
          role="status"
          className="flex items-start gap-3 p-3.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[12.5px] text-[#9AA3AD]"
        >
          <Info className="w-4 h-4 text-[#58A6FF] shrink-0 mt-0.5" />
          <div>
            <p className="text-[#E6E8EB] font-medium">
              Browser Preview Mode — Local Modules Directory Unavailable
            </p>
            <p className="mt-0.5">
              Read-only scanning of the managed{' '}
              <span className="font-mono-tabular text-[#E6E8EB]">modules/</span>{' '}
              folder requires the Windows Tauri desktop app. No simulated extensions are shown here.
            </p>
          </div>
        </div>
      )}

      {/* Structured Error Banner */}
      {diagnostic && (
        <div
          role="alert"
          className="flex items-start gap-3 p-3.5 rounded-[3px] bg-[#F85149]/10 border border-[#F85149]/35 text-[12.5px] text-[#FF7B72]"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <p className="font-medium">{diagnostic.title}</p>
            <p className="text-[#E6E8EB]">{diagnostic.plainExplanation}</p>
            <p className="text-[#9AA3AD]">{diagnostic.dataSafetyNote}</p>
            <p className="text-[#9AA3AD]">Next step: {diagnostic.nextStep}</p>
            {advancedMode && (
              <p className="text-[11.5px] font-mono-tabular text-[#9AA3AD] break-all pt-1 border-t border-[#F85149]/25">
                {diagnostic.technicalCode}: {diagnostic.sanitizedDetail}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Summary Cards */}
      {report && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-[3px] bg-[#171A1E] border border-[#30363D]">
            <p className="text-[11px] uppercase tracking-wider text-[#707984] font-medium">
              Valid Manifests
            </p>
            <p className="text-[18px] font-semibold text-[#E6E8EB] mt-1 font-mono-tabular">
              {report.validCount}
            </p>
            <p className="text-[11.5px] text-[#9AA3AD] mt-0.5">
              Metadata only · inactive in V1
            </p>
          </div>

          <div className="p-3.5 rounded-[3px] bg-[#171A1E] border border-[#30363D]">
            <p className="text-[11px] uppercase tracking-wider text-[#707984] font-medium">
              Rejected / Invalid
            </p>
            <p className="text-[18px] font-semibold text-[#E6E8EB] mt-1 font-mono-tabular">
              {report.invalidCount}
            </p>
            <p className="text-[11.5px] text-[#9AA3AD] mt-0.5">
              Failed schema, size, or safety checks
            </p>
          </div>

          <div className="p-3.5 rounded-[3px] bg-[#171A1E] border border-[#30363D]">
            <p className="text-[11px] uppercase tracking-wider text-[#707984] font-medium">
              Duplicate IDs
            </p>
            <p className="text-[18px] font-semibold text-[#E6E8EB] mt-1 font-mono-tabular">
              {report.duplicateCount}
            </p>
            <p className="text-[11.5px] text-[#9AA3AD] mt-0.5">
              Execution supported: No (V1)
            </p>
          </div>
        </div>
      )}

      {/* Discovered Manifests List */}
      <section
        aria-label="Discovered extension manifests"
        className="rounded-[3px] bg-[#171A1E] border border-[#30363D] overflow-hidden"
      >
        <div className="px-4 py-3 bg-[#1C2025] border-b border-[#30363D] flex items-center justify-between gap-2">
          <h2 className="text-[13px] font-semibold text-[#E6E8EB]">
            Discovered Local Manifests
          </h2>
          <span className="text-[11.5px] text-[#707984] font-mono-tabular">
            {report ? `${report.extensions.length} entry(ies)` : 'Unavailable'}
          </span>
        </div>

        {!report ? (
          <div className="p-8 text-center space-y-2">
            <Puzzle className="w-7 h-7 text-[#707984] mx-auto" />
            <p className="text-[13.5px] font-medium text-[#E6E8EB]">
              {isPreview
                ? 'Run SHADOW MC HOST on Windows to inspect local manifests'
                : 'No extension discovery report loaded yet'}
            </p>
            <p className="text-[12px] text-[#9AA3AD]">
              Discovery is read-only and never creates directories or executes code.
            </p>
          </div>
        ) : !report.directoryExists ? (
          <div className="p-8 text-center space-y-2">
            <Puzzle className="w-7 h-7 text-[#707984] mx-auto" />
            <p className="text-[13.5px] font-medium text-[#E6E8EB]">
              No <span className="font-mono-tabular">modules/</span> directory exists yet
            </p>
            <p className="text-[12px] text-[#9AA3AD]">
              No extension manifests have been placed in the managed modules directory. SHADOW MC HOST does not automatically install or execute add-ons.
            </p>
          </div>
        ) : report.extensions.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Puzzle className="w-7 h-7 text-[#707984] mx-auto" />
            <p className="text-[13.5px] font-medium text-[#E6E8EB]">
              No extension manifests discovered
            </p>
            <p className="text-[12px] text-[#9AA3AD]">
              The managed <span className="font-mono-tabular">modules/</span> directory is empty.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#30363D]">
            {report.truncated && (
              <div className="px-4 py-2.5 bg-[#D29922]/10 text-[12px] text-[#E3B341] flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Directory scan was bounded to protect performance; additional entries were skipped.
                </span>
              </div>
            )}
            {report.extensions.map((ext) => (
              <div
                key={`${ext.directoryName}-${ext.status}-${ext.manifest?.id ?? 'none'}`}
                className="p-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-semibold text-[#E6E8EB] truncate">
                      {ext.manifest ? ext.manifest.name : ext.directoryName}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-[3px] text-[11px] font-medium border ${statusBadgeClasses(ext.status)}`}
                    >
                      {formatExtensionStatusLabel(ext.status)}
                    </span>
                    {ext.manifest && (
                      <span className="px-2 py-0.5 rounded-[3px] text-[11px] text-[#9AA3AD] bg-[#22272D] border border-[#30363D] font-mono-tabular">
                        v{ext.manifest.version} · {ext.manifest.type}
                      </span>
                    )}
                  </div>
                  {ext.manifest && (
                    <p className="text-[12px] text-[#9AA3AD]">
                      {ext.manifest.description}
                    </p>
                  )}
                  <p className="text-[11.5px] text-[#707984]">{ext.message}</p>
                  {advancedMode && (
                    <p className="text-[11px] font-mono-tabular text-[#707984]">
                      folder: {ext.directoryName}
                      {ext.manifest ? ` · id: ${ext.manifest.id}` : ''} · executable: false
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Advanced Mode: Canonical Directory, Schema Reference & Inert Hook Contract */}
      {advancedMode && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-[3px] bg-[#171A1E] border border-[#30363D] space-y-2.5 text-[12px]">
            <h2 className="text-[13px] font-semibold text-[#E6E8EB] pb-2 border-b border-[#30363D]">
              Canonical Manifest Contract (v{MODULE_MANIFEST_SCHEMA_VERSION})
            </h2>
            <p className="text-[#9AA3AD]">
              Directory:{' '}
              <span className="font-mono-tabular text-[#E6E8EB] break-all">
                {report?.canonicalDirectory ?? '<app_data_dir>/modules/'}
              </span>
            </p>
            <p className="text-[#9AA3AD]">
              Limits: UTF-8 only, max{' '}
              <span className="font-mono-tabular text-[#E6E8EB]">
                {MAX_MODULE_MANIFEST_BYTES / 1024} KiB
              </span>{' '}
              per <span className="font-mono-tabular text-[#E6E8EB]">module.json</span>, unknown fields rejected, symlinks/reparse points rejected.
            </p>
            <pre className="p-3 rounded-[3px] bg-[#101214] border border-[#30363D] text-[11px] font-mono-tabular text-[#E6E8EB] overflow-x-auto">
              {EXAMPLE_MANIFEST_JSON}
            </pre>
          </div>

          <div className="p-4 rounded-[3px] bg-[#171A1E] border border-[#30363D] space-y-2.5 text-[12px]">
            <h2 className="text-[13px] font-semibold text-[#E6E8EB] pb-2 border-b border-[#30363D]">
              Reserved Rust Lifecycle Hooks (Inert)
            </h2>
            <p className="text-[#9AA3AD]">
              Internal trait placeholders reserved for future versions. No callbacks, dynamic libraries, or external processes are executed in V1.
            </p>
            <ul className="space-y-1 font-mono-tabular text-[11.5px] text-[#E6E8EB]">
              {(
                report?.lifecycleHooks ?? [
                  'before_server_start',
                  'after_server_ready',
                  'before_server_stop',
                  'after_server_stop',
                  'application_shutdown',
                ]
              ).map((hook) => (
                <li
                  key={hook}
                  className="px-2.5 py-1.5 rounded-[3px] bg-[#101214] border border-[#30363D]"
                >
                  {hook}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
