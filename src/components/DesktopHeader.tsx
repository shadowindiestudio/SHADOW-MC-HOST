import React from 'react';
import { Menu, RefreshCw } from 'lucide-react';
import { WorkspaceSection } from '../lib/navigation';
import { LocalProfile } from '../lib/profile';
import { RuntimeBridgeState } from '../lib/tauriBridge';
import { BrandMark } from './BrandMark';
import { ProfileAvatarIcon } from './ProfileAvatarIcon';

interface DesktopHeaderProps {
  activeSection: WorkspaceSection;
  bridgeState: RuntimeBridgeState;
  localProfile?: LocalProfile | null;
  onOpenProfileEditor?: () => void;
  onRefreshBridge: () => void;
  onOpenMobileMenu: () => void;
}

export const DesktopHeader: React.FC<DesktopHeaderProps> = ({
  activeSection,
  bridgeState,
  localProfile = null,
  onOpenProfileEditor,
  onRefreshBridge,
  onOpenMobileMenu,
}) => {
  const runtimeSummary =
    bridgeState.mode === 'tauri-desktop'
      ? bridgeState.connected
        ? 'Tauri v2 Desktop · Connected'
        : 'Tauri v2 Desktop · Bridge Error'
      : 'Browser Preview · Tauri IPC Inactive';

  return (
    <header className="h-11 shrink-0 bg-[#171A1E] border-b border-[#30363D] px-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="flex md:hidden items-center justify-center w-8 h-8 rounded-[3px] text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#22272D] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
        >
          <Menu className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1.5 text-[13px] min-w-0">
          <BrandMark
            variant="symbol"
            size="xs"
            decorative
            className="hidden sm:inline-flex"
          />
          <span className="text-[#707984] whitespace-nowrap hidden sm:inline">
            SHADOW MC HOST
          </span>
          <span className="text-[#30363D] hidden sm:inline" aria-hidden="true">
            /
          </span>
          <span className="font-semibold text-[#E6E8EB] truncate whitespace-nowrap">
            {activeSection.label}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <span className="hidden lg:inline text-[12px] text-[#9AA3AD] whitespace-nowrap">
          {runtimeSummary}
        </span>

        {localProfile && onOpenProfileEditor && (
          <button
            type="button"
            onClick={onOpenProfileEditor}
            aria-label={`Edit local profile ${localProfile.displayName}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[12px] font-medium bg-[#1C2025] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
          >
            <ProfileAvatarIcon
              avatarId={localProfile.avatarId}
              className="w-3.5 h-3.5 text-[#9AA3AD] shrink-0"
            />
            <span className="max-w-[92px] sm:max-w-[140px] truncate">
              {localProfile.displayName}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onRefreshBridge}
          disabled={bridgeState.loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#9AA3AD]"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-[#9AA3AD] ${
              bridgeState.loading ? 'animate-spin' : ''
            }`}
          />
          <span className="hidden sm:inline">Check Bridge</span>
          <span className="sm:hidden">Bridge</span>
        </button>
      </div>
    </header>
  );
};
