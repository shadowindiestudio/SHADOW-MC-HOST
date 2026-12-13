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
    <div className="w-full max-w-[1360px] px-4 sm:px-5 py-4 space-y-4">
      <div className="space-y-0.5 pb-3 border-b border-[#262B31]">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#707984]">
          <span className="font-medium text-[#9AA3AD]">
            {section.stageLabel}
          </span>
          <span aria-hidden="true">·</span>
          <span>Not yet implemented</span>
        </div>
        <h1 className="text-[18px] font-semibold text-[#E6E8EB] tracking-[-0.01em]">
          {section.label}
        </h1>
        <p className="text-[12px] text-[#9AA3AD] max-w-2xl">
          {section.summary}
        </p>
      </div>

      <section
        aria-labelledby="planned-empty-heading"
        className="desktop-panel rounded-[4px] overflow-hidden"
      >
        <div className="desktop-panel-header px-3.5 py-2 flex items-center gap-2">
          <Compass className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0" />
          <h2
            id="planned-empty-heading"
            className="text-[12px] font-semibold text-[#E6E8EB]"
          >
            {section.emptyStateTitle}
          </h2>
        </div>

        <div className="p-3.5 space-y-4">
          <p className="text-[12px] text-[#9AA3AD] leading-relaxed max-w-2xl">
            {section.emptyStateDescription}
          </p>

          <div className="border-t border-[#262B31] pt-3 space-y-2">
            <h3 className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#707984]">
              Required development prerequisites
            </h3>
            <ul className="divide-y divide-[#262B31] border border-[#30363D] rounded-[3px] bg-[#121518] text-[12px] text-[#E6E8EB]">
              {section.prerequisites.map((req, index) => (
                <li key={req} className="px-3 py-2 flex items-baseline gap-2.5">
                  <span className="text-[11px] font-mono-tabular text-[#707984]">
                    0{index + 1}.
                  </span>
                  <span>{req}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="border-t border-[#262B31] pt-3 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => onReturnToDashboard('dashboard')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#9AA3AD]" />
              <span>Return to Dashboard</span>
            </button>

            <span className="text-[11px] text-[#707984] hidden sm:inline">
              Built progressively in upcoming stages
            </span>
          </div>
        </div>
      </section>
    </div>
  );
};
