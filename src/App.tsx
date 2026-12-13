import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SECTION_ID,
  WorkspaceSectionId,
  getSectionById,
} from './lib/navigation';
import {
  JavaScanState,
  RuntimeBridgeState,
  fetchRuntimeBridgeState,
  isTauriRuntime,
  scanJavaInstallations,
} from './lib/tauriBridge';
import { DesktopSidebar } from './components/DesktopSidebar';
import { DesktopHeader } from './components/DesktopHeader';
import { DashboardView } from './components/DashboardView';
import { JavaRuntimeView } from './components/JavaRuntimeView';
import { PlannedModuleView } from './components/PlannedModuleView';

export default function App() {
  const [activeSectionId, setActiveSectionId] =
    useState<WorkspaceSectionId>(DEFAULT_SECTION_ID);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const bridgeSeqRef = useRef(0);
  const scanSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const [bridgeState, setBridgeState] = useState<RuntimeBridgeState>(() => ({
    mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
    connected: false,
    loading: true,
    info: null,
    error: null,
    checkedAt: null,
  }));

  const [javaScanState, setJavaScanState] = useState<JavaScanState>(() => ({
    mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
    loading: false,
    hasScanned: false,
    report: null,
    error: null,
    checkedAt: null,
  }));

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshBridge = useCallback(async () => {
    const seq = ++bridgeSeqRef.current;
    setBridgeState((prev) => ({ ...prev, loading: true }));
    const nextState = await fetchRuntimeBridgeState();
    if (!mountedRef.current || seq !== bridgeSeqRef.current) {
      return;
    }
    setBridgeState(nextState);
  }, []);

  const runJavaScan = useCallback(async () => {
    const seq = ++scanSeqRef.current;
    setJavaScanState((prev) => ({
      ...prev,
      loading: true,
      report: null,
      error: null,
    }));
    const nextScan = await scanJavaInstallations();
    if (!mountedRef.current || seq !== scanSeqRef.current) {
      return;
    }
    setJavaScanState(nextScan);
  }, []);

  useEffect(() => {
    void refreshBridge();
  }, [refreshBridge]);

  const activeSection = getSectionById(activeSectionId);

  return (
    <div className="h-screen w-full overflow-hidden flex bg-[#0B0E11] text-slate-100">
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

        <main className="flex-1 overflow-y-auto bg-[#0B0E11]">
          {activeSection.id === 'dashboard' ? (
            <DashboardView
              section={activeSection}
              bridgeState={bridgeState}
              javaScanState={javaScanState}
              onSelectSection={setActiveSectionId}
            />
          ) : activeSection.id === 'java' ? (
            <JavaRuntimeView
              section={activeSection}
              javaScanState={javaScanState}
              onScanJava={runJavaScan}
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
