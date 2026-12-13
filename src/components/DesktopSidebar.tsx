import React from 'react';
import {
  Archive,
  Coffee,
  FolderGit2,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  SlidersHorizontal,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import {
  NAV_GROUPS,
  WorkspaceSection,
  WorkspaceSectionId,
  getSectionsByGroup,
} from '../lib/navigation';
import { BrandMark } from './BrandMark';

interface DesktopSidebarProps {
  activeSectionId: WorkspaceSectionId;
  onSelectSection: (id: WorkspaceSectionId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const SECTION_ICONS: Record<
  WorkspaceSectionId,
  React.ComponentType<{ className?: string }>
> = {
  dashboard: LayoutDashboard,
  java: Coffee,
  instances: FolderGit2,
  console: Terminal,
  configuration: SlidersHorizontal,
  players: Users,
  backups: Archive,
  settings: Settings,
};

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  activeSectionId,
  onSelectSection,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}) => {
  const renderNavItem = (section: WorkspaceSection, isCompact: boolean) => {
    const Icon = SECTION_ICONS[section.id];
    const isActive = activeSectionId === section.id;

    return (
      <button
        key={section.id}
        type="button"
        onClick={() => {
          onSelectSection(section.id);
          onCloseMobile();
        }}
        aria-current={isActive ? 'page' : undefined}
        title={isCompact ? `${section.label} (${section.stageLabel})` : undefined}
        className={`w-full flex items-center gap-2.5 rounded-[5px] text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 ${
          isCompact ? 'justify-center px-2 py-2.5' : 'justify-between px-2.5 py-2'
        } ${
          isActive
            ? 'bg-emerald-500/12 text-slate-50 font-medium border border-emerald-500/30'
            : 'text-slate-400 border border-transparent hover:bg-[#171D25] hover:text-slate-200'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon
            className={`w-4 h-4 shrink-0 ${
              isActive ? 'text-emerald-400' : 'text-slate-500'
            }`}
          />
          {!isCompact && (
            <span className="text-[13px] truncate whitespace-nowrap">
              {section.label}
            </span>
          )}
        </span>
        {!isCompact && !section.implemented && (
          <span className="text-[11px] text-slate-500 shrink-0 whitespace-nowrap">
            Planned
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/65 md:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary desktop navigation"
        className={`fixed inset-y-0 left-0 z-40 flex flex-col bg-[#11151B] border-r border-[#232B36] transition-transform duration-200 md:static md:translate-x-0 shrink-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'md:w-[68px]' : 'w-[276px]'}`}
      >
        {/* Sidebar Brand Zone */}
        <div
          className={`h-14 flex items-center border-b border-[#232B36] shrink-0 ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!collapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandMark className="w-7 h-7 shrink-0" />
              <span className="text-sm font-semibold text-slate-100 whitespace-nowrap truncate">
                SHADOW MC HOST
              </span>
            </div>
          )}

          {collapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand navigation sidebar"
              className="hidden md:flex items-center justify-center w-9 h-9 rounded-[5px] text-slate-400 hover:text-slate-100 hover:bg-[#171D25] transition-colors focus-visible:outline-2 focus-visible:outline-emerald-500"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}

          {!collapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse navigation sidebar"
              className="hidden md:flex items-center justify-center w-8 h-8 rounded-[5px] text-slate-400 hover:text-slate-100 hover:bg-[#171D25] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-500"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="flex md:hidden items-center justify-center w-8 h-8 rounded-[5px] text-slate-400 hover:text-slate-100 hover:bg-[#171D25] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {NAV_GROUPS.map((group) => {
            const sections = getSectionsByGroup(group.id);
            return (
              <div key={group.id} className="space-y-1">
                {!collapsed && (
                  <p className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-500 tracking-wide">
                    {group.label}
                  </p>
                )}
                <div className="space-y-0.5">
                  {sections.map((section) => renderNavItem(section, collapsed))}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Footer Architecture Summary */}
        <div className="border-t border-[#232B36] px-4 py-3 shrink-0">
          {collapsed ? (
            <p className="text-[11px] font-mono-tabular text-center text-slate-500">
              v0.1
            </p>
          ) : (
            <div className="flex items-center justify-between text-[12px] text-slate-500">
              <span className="whitespace-nowrap">PaperMC Desktop</span>
              <span className="font-mono-tabular whitespace-nowrap">v0.1.0</span>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
