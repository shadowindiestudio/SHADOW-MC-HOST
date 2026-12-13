import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SECTION_ID,
  WorkspaceSectionId,
  getSectionById,
} from './lib/navigation';
import {
  JavaScanState,
  PaperCatalogState,
  PaperCompatibilityState,
  PaperVersionDetailsState,
  RuntimeBridgeState,
  assessPaperJavaCompatibility,
  fetchPaperVersionDetails,
  fetchPaperVersions,
  fetchRuntimeBridgeState,
  isTauriRuntime,
  scanJavaInstallations,
} from './lib/tauriBridge';
import { DesktopSidebar } from './components/DesktopSidebar';
import { DesktopHeader } from './components/DesktopHeader';
import { DashboardView } from './components/DashboardView';
import { JavaRuntimeView } from './components/JavaRuntimeView';
import { PaperMcView } from './components/PaperMcView';
import { PlannedModuleView } from './components/PlannedModuleView';

export default function App() {
  const [activeSectionId, setActiveSectionId] =
    useState<WorkspaceSectionId>(DEFAULT_SECTION_ID);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const bridgeSeqRef = useRef(0);
  const scanSeqRef = useRef(0);
  const paperCatalogSeqRef = useRef(0);
  const paperDetailsSeqRef = useRef(0);
  const paperCompatSeqRef = useRef(0);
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

  const [paperCatalogState, setPaperCatalogState] = useState<PaperCatalogState>(
    () => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      hasFetched: false,
      catalog: null,
      error: null,
      checkedAt: null,
    }),
  );

  const [selectedPaperVersion, setSelectedPaperVersion] = useState<
    string | null
  >(null);

  const [paperDetailsState, setPaperDetailsState] =
    useState<PaperVersionDetailsState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      requestedVersion: null,
      report: null,
      error: null,
      checkedAt: null,
    }));

  const [paperCompatibilityState, setPaperCompatibilityState] =
    useState<PaperCompatibilityState>(() => ({
      mode: isTauriRuntime() ? 'tauri-desktop' : 'browser-preview',
      loading: false,
      report: null,
      error: null,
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

  const selectPaperVersion = useCallback(
    async (version: string, forceRefresh = false) => {
      setSelectedPaperVersion(version);
      const seq = ++paperDetailsSeqRef.current;
      setPaperDetailsState((prev) => ({
        ...prev,
        loading: true,
        requestedVersion: version,
        report: null,
        error: null,
      }));
      const nextDetails = await fetchPaperVersionDetails(version, forceRefresh);
      if (!mountedRef.current || seq !== paperDetailsSeqRef.current) {
        return;
      }
      setPaperDetailsState(nextDetails);
    },
    [],
  );

  const loadPaperVersions = useCallback(
    async (forceRefresh = false) => {
      const seq = ++paperCatalogSeqRef.current;
      setPaperCatalogState((prev) => ({
        ...prev,
        loading: true,
        error: null,
      }));
      const nextCatalog = await fetchPaperVersions(forceRefresh);
      if (!mountedRef.current || seq !== paperCatalogSeqRef.current) {
        return;
      }
      setPaperCatalogState(nextCatalog);

      if (nextCatalog.catalog && nextCatalog.catalog.versions.length > 0) {
        const defaultTarget =
          selectedPaperVersion &&
          nextCatalog.catalog.versions.includes(selectedPaperVersion)
            ? selectedPaperVersion
            : (nextCatalog.catalog.latestVersion ??
              nextCatalog.catalog.versions[0]);
        if (defaultTarget) {
          void selectPaperVersion(defaultTarget, forceRefresh);
        }
      }
    },
    [selectedPaperVersion, selectPaperVersion],
  );

  // Run Java compatibility assessment whenever the selected version details or Java scan results change.
  useEffect(() => {
    if (!isTauriRuntime()) {
      return;
    }
    if (!selectedPaperVersion || !javaScanState.hasScanned || !javaScanState.report) {
      setPaperCompatibilityState((prev) => ({
        ...prev,
        loading: false,
        report: null,
        error: null,
      }));
      return;
    }
    if (
      paperDetailsState.loading ||
      paperDetailsState.requestedVersion !== selectedPaperVersion ||
      !paperDetailsState.report
    ) {
      return;
    }

    const seq = ++paperCompatSeqRef.current;
    setPaperCompatibilityState((prev) => ({
      ...prev,
      loading: true,
      error: null,
    }));

    void assessPaperJavaCompatibility(
      selectedPaperVersion,
      paperDetailsState.report.minimumJavaVersion,
      javaScanState.report.installations,
    ).then((nextCompat) => {
      if (!mountedRef.current || seq !== paperCompatSeqRef.current) {
        return;
      }
      setPaperCompatibilityState(nextCompat);
    });
  }, [
    selectedPaperVersion,
    paperDetailsState.loading,
    paperDetailsState.requestedVersion,
    paperDetailsState.report,
    javaScanState.hasScanned,
    javaScanState.report,
  ]);

  useEffect(() => {
    void refreshBridge();
  }, [refreshBridge]);

  const activeSection = getSectionById(activeSectionId);

  return (
    <div className="h-screen w-full overflow-hidden flex bg-[#101214] text-[#E6E8EB]">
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

        <main className="flex-1 overflow-y-auto bg-[#101214]">
          {activeSection.id === 'dashboard' ? (
            <DashboardView
              section={activeSection}
              bridgeState={bridgeState}
              javaScanState={javaScanState}
              paperCatalogState={paperCatalogState}
              selectedPaperVersion={selectedPaperVersion}
              onSelectSection={setActiveSectionId}
            />
          ) : activeSection.id === 'java' ? (
            <JavaRuntimeView
              section={activeSection}
              javaScanState={javaScanState}
              onScanJava={runJavaScan}
              onOpenPaperMc={() => setActiveSectionId('papermc')}
            />
          ) : activeSection.id === 'papermc' ? (
            <PaperMcView
              section={activeSection}
              catalogState={paperCatalogState}
              detailsState={paperDetailsState}
              compatibilityState={paperCompatibilityState}
              javaScanState={javaScanState}
              selectedVersion={selectedPaperVersion}
              onFetchVersions={loadPaperVersions}
              onSelectVersion={selectPaperVersion}
              onScanJava={runJavaScan}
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
