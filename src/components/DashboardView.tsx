import React from 'react';
import { ArrowRight, FolderOpen, Layers, ShieldCheck } from 'lucide-react';
import {
  WorkspaceSection,
  WorkspaceSectionId,
  getPlannedManagementSections,
} from '../lib/navigation';
import { RuntimeBridgeState } from '../lib/tauriBridge';

interface DashboardViewProps {
  section: WorkspaceSection;
  bridgeState: RuntimeBridgeState;
  onSelectSection: (id: WorkspaceSectionId) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  section,
  bridgeState,
  onSelectSection,
}) => {
  const plannedModules = getPlannedManagementSections();

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 space-y-8">
      {/* Welcome & Architectural Context */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>{section.stageLabel}</span>
          <span aria-hidden="true">·</span>
          <span>Windows 10 &amp; 11 Desktop</span>
          <span aria-hidden="true">·</span>
          <span>Target Engine: PaperMC</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-slate-50 text-balance">
          Welcome to SHADOW MC HOST
        </h1>
        <p className="text-sm sm:text-[15px] text-slate-400 max-w-2xl leading-relaxed">
          A local-first desktop control center for creating, configuring, and
          safely maintaining PaperMC Minecraft Java Edition servers without
          relying on command-line workflows.
        </p>
      </section>

      {/* Primary Empty State — Server Instances */}
      <section
        aria-labelledby="server-empty-heading"
        className="rounded-lg border border-slate-800/90 bg-[#111622] p-6 sm:p-7"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
          <div className="space-y-2.5 max-w-xl">
            <div className="flex items-center gap-2.5 text-slate-200">
              <FolderOpen className="w-5 h-5 text-blue-400 shrink-0" />
              <h2
                id="server-empty-heading"
                className="text-base font-semibold text-slate-100"
              >
                {section.emptyStateTitle}
              </h2>
            </div>
            <p className="text-sm text-slate-400 leading-relaxed">
              {section.emptyStateDescription}
            </p>
            <div className="pt-1 text-xs text-slate-500">
              Active instances: <span className="font-mono-tabular text-slate-300">0</span>
              <span className="mx-2" aria-hidden="true">·</span>
              Java detection: <span className="text-slate-300">Not yet implemented</span>
            </div>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onSelectSection('instances')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium bg-blue-600 hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            >
              <span>Inspect Server Instances Module</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Two-Column Foundation Status & Upcoming Modules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Column 1: Desktop Runtime Bridge */}
        <section
          aria-labelledby="runtime-bridge-heading"
          className="rounded-lg border border-slate-800/90 bg-[#111622] p-6 flex flex-col justify-between gap-5"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
                <h2
                  id="runtime-bridge-heading"
                  className="text-sm font-semibold text-slate-100"
                >
                  Desktop Runtime Bridge
                </h2>
              </div>
              {bridgeState.checkedAt && (
                <span className="text-xs font-mono-tabular text-slate-500 whitespace-nowrap">
                  Checked {bridgeState.checkedAt}
                </span>
              )}
            </div>

            {bridgeState.mode === 'tauri-desktop' && bridgeState.info ? (
              <dl className="divide-y divide-slate-800/70 text-sm">
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-slate-400">Runtime Framework</dt>
                  <dd className="font-mono-tabular text-slate-100">
                    {bridgeState.info.runtimeFramework}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-slate-400">Application Version</dt>
                  <dd className="font-mono-tabular text-slate-100">
                    {bridgeState.info.appVersion}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-slate-400">Host Platform</dt>
                  <dd className="font-mono-tabular text-slate-100">
                    {bridgeState.info.hostOs} ({bridgeState.info.hostArch})
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-slate-400">Target Server Software</dt>
                  <dd className="font-mono-tabular text-slate-100">
                    {bridgeState.info.targetServerSoftware}
                  </dd>
                </div>
              </dl>
            ) : bridgeState.error ? (
              <div className="space-y-2 text-sm">
                <p className="text-amber-300 font-medium">
                  Backend command returned an error ({bridgeState.error.code})
                </p>
                <p className="text-slate-400 leading-relaxed">
                  {bridgeState.error.message}
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <p className="text-slate-300 leading-relaxed">
                  Running in browser preview mode. The Tauri v2 desktop IPC bridge
                  only activates inside the native Windows WebView2 window.
                </p>
                <dl className="divide-y divide-slate-800/70 text-xs">
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-slate-400">Backend Layer</dt>
                    <dd className="font-mono-tabular text-slate-200">
                      Rust + Tauri v2
                    </dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-slate-400">IPC Command Registered</dt>
                    <dd className="font-mono-tabular text-slate-200">
                      get_app_foundation_info
                    </dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-slate-400">Windows Dev Launch</dt>
                    <dd className="font-mono-tabular text-slate-200">
                      npm run tauri dev
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-500 pt-2 border-t border-slate-800/70">
            Capabilities are restricted to minimal Tauri defaults with no
            unrestricted filesystem or shell access exposed.
          </p>
        </section>

        {/* Column 2: Planned Functional Modules */}
        <section
          aria-labelledby="planned-modules-heading"
          className="rounded-lg border border-slate-800/90 bg-[#111622] p-6 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Layers className="w-4 h-4 text-blue-400 shrink-0" />
                <h2
                  id="planned-modules-heading"
                  className="text-sm font-semibold text-slate-100"
                >
                  Planned Functional Modules
                </h2>
              </div>
              <span className="text-xs font-mono-tabular text-slate-500">
                {plannedModules.length} modules
              </span>
            </div>

            <div className="divide-y divide-slate-800/70">
              {plannedModules.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  className="w-full py-2.5 flex items-start justify-between gap-4 text-left hover:text-slate-100 group transition-colors focus-visible:outline-2 focus-visible:outline-blue-500 rounded-sm"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-slate-200 group-hover:text-blue-400 transition-colors">
                      {item.label}
                    </p>
                    <p className="text-xs text-slate-500 leading-snug">
                      {item.summary}
                    </p>
                  </div>
                  <span className="text-xs text-slate-500 group-hover:text-slate-300 shrink-0 whitespace-nowrap pt-0.5">
                    Planned
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
