import React from 'react';
import { Menu, RefreshCw } from 'lucide-react';
import { WorkspaceSection } from '../lib/navigation';
import { RuntimeBridgeState } from '../lib/tauriBridge';

interface DesktopHeaderProps {
  activeSection: WorkspaceSection;
  bridgeState: RuntimeBridgeState;
  onRefreshBridge: () => void;
  onOpenMobileMenu: () => void;
}

export const DesktopHeader: React.FC<DesktopHeaderProps> = ({
  activeSection,
  bridgeState,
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
    <header className="h-14 shrink-0 bg-[#11151B] border-b border-[#232B36] px-4 sm:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="flex md:hidden items-center justify-center w-9 h-9 rounded-[5px] text-slate-300 hover:bg-[#171D25] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-emerald-500"
        >
          <Menu className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-slate-400 whitespace-nowrap hidden sm:inline">
            SHADOW MC HOST
          </span>
          <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
            /
          </span>
          <span className="font-semibold text-slate-100 truncate whitespace-nowrap">
            {activeSection.label}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-4 shrink-0">
        <span className="hidden lg:inline text-xs text-slate-400 whitespace-nowrap">
          {runtimeSummary}
        </span>

        <button
          type="button"
          onClick={onRefreshBridge}
          disabled={bridgeState.loading}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-[5px] text-xs font-medium bg-[#171D25] hover:bg-[#1E2530] text-slate-100 border border-[#2B3543] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-emerald-500"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-emerald-400 ${
              bridgeState.loading ? 'animate-spin' : ''
            }`}
          />
          <span>Check Runtime Bridge</span>
        </button>
      </div>
    </header>
  );
};
