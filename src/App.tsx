import React, { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_SECTION_ID,
  WorkspaceSectionId,
  getSectionById,
} from './lib/navigation';
import {
  RuntimeBridgeState,
  fetchRuntimeBridgeState,
  isTauriRuntime,
} from './lib/tauriBridge';
import { DesktopSidebar } from './components/DesktopSidebar';
import { DesktopHeader } from './components/DesktopHeader';
import { DashboardView } from './components/DashboardView';
import { PlannedModuleView } from './components/PlannedModuleView';

export default function App() {
  const [activeSectionId, setActiveSectionId] =
    useState<WorkspaceSectionId>(DEFAULT_SECTION_ID);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bridgeState, setBridgeState] = useState<RuntimeBridgeState>(() => ({
    mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
    connected: false,
    loading: true,
    info: null,
    error: null,
    checkedAt: null,
  }));

  const refreshBridge = useCallback(async () => {
    setBridgeState((prev) => ({ ...prev, loading: true }));
    const nextState = await fetchRuntimeBridgeState();
    setBridgeState(nextState);
  }, []);

  useEffect(() => {
    void refreshBridge();
  }, [refreshBridge]);

  const activeSection = getSectionById(activeSectionId);

  return (
    <div className="h-screen w-full overflow-hidden flex bg-[#0B0E14] text-slate-100">
      <DesktopSidebar
        activeSectionId={activeSectionId}
        onSelectSection={setActiveSectionId}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <DesktopHeader
          activeSection={activeSection}
          bridgeState={bridgeState}
          onRefreshBridge={refreshBridge}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 overflow-y-auto bg-[#0B0E14]">
          {activeSection.id === 'dashboard' ? (
            <DashboardView
              section={activeSection}
              bridgeState={bridgeState}
              onSelectSection={setActiveSectionId}
            />
          ) : (
            <PlannedModuleView
              section={activeSection}
              onReturnToDashboard={setActiveSectionId}
            />
          )}
        </main>
      </div>
    </div>
  );
}
