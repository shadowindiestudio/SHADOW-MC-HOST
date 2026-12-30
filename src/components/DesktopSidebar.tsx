import React from 'react';
import {
  Archive,
  Box,
  Coffee,
  FolderGit2,
  LayoutDashboard,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Puzzle,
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
  papermc: Box,
  instances: FolderGit2,
  console: Terminal,
  configuration: SlidersHorizontal,
  players: Users,
  connectivity: Network,
  backups: Archive,
  extensions: Puzzle,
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
        className={`w-full flex items-center gap-2 rounded-[3px] text-left transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#9AA3AD] ${
          isCompact ? 'justify-center px-2 py-2' : 'justify-between px-2.5 py-1.5'
        } ${
          isActive
            ? 'bg-[#22272D] text-[#E6E8EB] font-medium border border-[#30363D]'
            : 'text-[#9AA3AD] border border-transparent hover:bg-[#1C2025] hover:text-[#E6E8EB]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Icon
            className={`w-4 h-4 shrink-0 ${
              isActive ? 'text-[#E6E8EB]' : 'text-[#707984]'
            }`}
          />
          {!isCompact && (
            <span className="text-[13px] truncate whitespace-nowrap">
              {section.label}
            </span>
          )}
        </span>
        {!isCompact && !section.implemented && (
          <span className="text-[11px] text-[#707984] shrink-0 whitespace-nowrap">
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
          className="fixed inset-0 z-30 bg-black/70 md:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary desktop navigation"
        className={`fixed inset-y-0 left-0 z-40 flex flex-col bg-[#171A1E] border-r border-[#30363D] transition-transform duration-150 md:static md:translate-x-0 shrink-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'md:w-[58px]' : 'w-[244px]'}`}
      >
        {/* Sidebar Brand Zone */}
        <div
          className={`flex items-center border-b border-[#30363D] shrink-0 ${
            collapsed
              ? 'flex-col justify-center gap-1.5 py-2 px-1.5'
              : 'h-12 justify-between gap-2 px-2.5'
          }`}
        >
          {!collapsed && (
            <div className="flex items-center min-w-0">
              <BrandMark
                variant="full"
                size="sm"
                className="max-w-[172px]"
              />
            </div>
          )}

          {collapsed && (
            <>
              <BrandMark variant="symbol" size="sm" decorative />
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Expand navigation sidebar"
                className="hidden md:flex items-center justify-center w-7 h-7 rounded-[3px] text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#22272D] transition-colors focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </>
          )}

          {!collapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse navigation sidebar"
              className="hidden md:flex items-center justify-center w-7 h-7 rounded-[3px] text-[#707984] hover:text-[#E6E8EB] hover:bg-[#22272D] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="flex md:hidden items-center justify-center w-7 h-7 rounded-[3px] text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#22272D] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {NAV_GROUPS.map((group) => {
            const sections = getSectionsByGroup(group.id);
            return (
              <div key={group.id} className="space-y-1">
                {!collapsed && (
                  <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-[0.04em] text-[#707984]">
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
        <div className="border-t border-[#30363D] px-3 py-2.5 shrink-0">
          {collapsed ? (
            <p className="text-[11px] font-mono-tabular text-center text-[#707984]">
              0.1
            </p>
          ) : (
            <div className="flex items-center justify-between text-[11px] text-[#707984]">
              <span className="whitespace-nowrap">PaperMC Windows Host</span>
              <span className="font-mono-tabular whitespace-nowrap">v0.1.0</span>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
