import React from 'react';
import { ArrowLeft, Compass } from 'lucide-react';
import { WorkspaceSection, WorkspaceSectionId } from '../lib/navigation';

interface PlannedModuleViewProps {
  section: WorkspaceSection;
  onReturnToDashboard: (id: WorkspaceSectionId) => void;
}

export const PlannedModuleView: React.FC<PlannedModuleViewProps> = ({
  section,
  onReturnToDashboard,
}) => {
  return (
    <div className="max-w-4xl mx-auto px-5 sm:px-8 py-8 space-y-7">
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>{section.stageLabel}</span>
          <span aria-hidden="true">·</span>
          <span>Not yet implemented</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-50 text-balance">
          {section.label}
        </h1>
        <p className="text-sm sm:text-[15px] text-slate-400 max-w-2xl leading-relaxed">
          {section.summary}
        </p>
      </div>

      <section
        aria-labelledby="planned-empty-heading"
        className="rounded-lg border border-slate-800/90 bg-[#111622] p-6 sm:p-7 space-y-6"
      >
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-blue-400 shrink-0" />
            <h2
              id="planned-empty-heading"
              className="text-base font-semibold text-slate-100"
            >
              {section.emptyStateTitle}
            </h2>
          </div>
          <p className="text-sm text-slate-400 leading-relaxed max-w-2xl">
            {section.emptyStateDescription}
          </p>
        </div>

        <div className="border-t border-slate-800/70 pt-5 space-y-3">
          <h3 className="text-xs font-medium text-slate-400">
            Required development prerequisites
          </h3>
          <ul className="space-y-2 text-sm text-slate-300">
            {section.prerequisites.map((req, index) => (
              <li key={req} className="flex items-baseline gap-3">
                <span className="text-xs font-mono-tabular text-slate-500">
                  0{index + 1}.
                </span>
                <span>{req}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-slate-800/70 pt-5 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onReturnToDashboard('dashboard')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700/80 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-500"
          >
            <ArrowLeft className="w-4 h-4 text-slate-300" />
            <span>Return to Dashboard</span>
          </button>

          <span className="text-xs text-slate-500 hidden sm:inline">
            Built progressively in upcoming stages
          </span>
        </div>
      </section>
    </div>
  );
};
