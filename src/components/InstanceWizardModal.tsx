import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Coffee,
  FolderPlus,
  HardDrive,
  RefreshCw,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_MEMORY_MAX_MB,
  DEFAULT_MEMORY_MIN_MB,
  MAX_INSTANCE_NAME_LENGTH,
  MAX_MEMORY_MB,
  MEMORY_PRESETS,
  MIN_MEMORY_MB,
  ServerInstanceRecord,
  buildProposedInstancePathPreview,
  formatMemoryAllocation,
  parseAndValidateMemoryDraftStrings,
  resolveWizardJavaSelection,
  validateInstanceName,
  validateMinecraftVersionInput,
} from '../lib/instances';
import { filterPaperVersions, formatBuildChannelLabel } from '../lib/papermc';
import {
  CreateServerInstancePayload,
  JavaScanState,
  PaperCatalogState,
  PaperCompatibilityState,
  PaperVersionDetailsState,
} from '../lib/tauriBridge';

type WizardStepId = 'name' | 'version' | 'java' | 'resources' | 'review';

const WIZARD_STEPS: ReadonlyArray<{ id: WizardStepId; label: string }> = [
  { id: 'name', label: '1. Name' },
  { id: 'version', label: '2. Version' },
  { id: 'java', label: '3. Java' },
  { id: 'resources', label: '4. Memory & Path' },
  { id: 'review', label: '5. Review' },
];

interface InstanceWizardModalProps {
  mode: 'tauri-desktop' | 'browser-preview';
  instancesRoot: string | null;
  existingInstances: readonly ServerInstanceRecord[];
  paperCatalogState: PaperCatalogState;
  paperDetailsState: PaperVersionDetailsState;
  paperCompatibilityState: PaperCompatibilityState;
  javaScanState: JavaScanState;
  selectedPaperVersion: string | null;
  defaultIncludePrereleases: boolean;
  defaultMemoryMinMb?: number;
  defaultMemoryMaxMb?: number;
  saving: boolean;
  submitError: string | null;
  onFetchPaperVersions: (forceRefresh: boolean) => void;
  onSelectPaperVersion: (version: string) => void;
  onScanJava: () => void;
  onOpenJavaInstaller: () => void;
  onCreateInstance: (payload: CreateServerInstancePayload) => Promise<boolean>;
  onClose: () => void;
}

export const InstanceWizardModal: React.FC<InstanceWizardModalProps> = ({
  mode,
  instancesRoot,
  existingInstances,
  paperCatalogState,
  paperDetailsState,
  paperCompatibilityState,
  javaScanState,
  selectedPaperVersion,
  defaultIncludePrereleases,
  defaultMemoryMinMb,
  defaultMemoryMaxMb,
  saving,
  submitError,
  onFetchPaperVersions,
  onSelectPaperVersion,
  onScanJava,
  onOpenJavaInstaller,
  onCreateInstance,
  onClose,
}) => {
  const [step, setStep] = useState<WizardStepId>('name');
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);

  const initialVersion =
    selectedPaperVersion ??
    paperCatalogState.catalog?.latestVersion ??
    '1.21.11';
  const [minecraftVersion, setMinecraftVersion] = useState(initialVersion);
  const [versionQuery, setVersionQuery] = useState('');
  const [includePrereleases, setIncludePrereleases] = useState(
    defaultIncludePrereleases,
  );
  const [selectedBuildId, setSelectedBuildId] = useState<number | null>(null);

  const [selectedJavaId, setSelectedJavaId] = useState<string | null>(null);
  const [autoSelectedJavaId, setAutoSelectedJavaId] = useState<string | null>(
    null,
  );
  const [javaManuallySelected, setJavaManuallySelected] = useState(false);
  const [memoryMinDraft, setMemoryMinDraft] = useState<string>(
    String(defaultMemoryMinMb ?? DEFAULT_MEMORY_MIN_MB),
  );
  const [memoryMaxDraft, setMemoryMaxDraft] = useState<string>(
    String(defaultMemoryMaxMb ?? DEFAULT_MEMORY_MAX_MB),
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  // Automatically pick recommended Java runtime when compatibility data matches the version,
  // while never overriding an explicit manual selection (including "Assign later").
  useEffect(() => {
    const compat = paperCompatibilityState.report;
    const recommendedJavaId =
      compat && compat.versionId === minecraftVersion.trim()
        ? compat.recommendedInstallationId
        : null;
    const firstValidJavaId =
      javaScanState.report?.installations.find(
        (i) => i.validationStatus === 'detected_valid',
      )?.id ?? null;

    const resolved = resolveWizardJavaSelection({
      currentSelectedJavaId: selectedJavaId,
      autoSelectedJavaId,
      javaManuallySelected,
      recommendedJavaId,
      firstValidJavaId,
    });

    if (
      resolved.selectedJavaId !== selectedJavaId ||
      resolved.autoSelectedJavaId !== autoSelectedJavaId
    ) {
      setSelectedJavaId(resolved.selectedJavaId);
      setAutoSelectedJavaId(resolved.autoSelectedJavaId);
    }
  }, [
    autoSelectedJavaId,
    javaManuallySelected,
    javaScanState.report,
    minecraftVersion,
    paperCompatibilityState.report,
    selectedJavaId,
  ]);

  const nameCheck = useMemo(
    () => validateInstanceName(name, existingInstances),
    [name, existingInstances],
  );
  const versionCheck = useMemo(
    () => validateMinecraftVersionInput(minecraftVersion),
    [minecraftVersion],
  );
  const memoryCheck = useMemo(
    () => parseAndValidateMemoryDraftStrings(memoryMinDraft, memoryMaxDraft),
    [memoryMinDraft, memoryMaxDraft],
  );
  const memoryMinMb = memoryCheck.minMb ?? DEFAULT_MEMORY_MIN_MB;
  const memoryMaxMb = memoryCheck.maxMb ?? DEFAULT_MEMORY_MAX_MB;

  const availableVersions = useMemo(
    () =>
      filterPaperVersions(
        paperCatalogState.catalog?.versions ?? [],
        versionQuery,
        includePrereleases,
      ),
    [paperCatalogState.catalog?.versions, versionQuery, includePrereleases],
  );

  const matchingDetails =
    paperDetailsState.report &&
    paperDetailsState.report.versionId === minecraftVersion.trim()
      ? paperDetailsState.report
      : null;

  const matchingCompat =
    paperCompatibilityState.report &&
    paperCompatibilityState.report.versionId === minecraftVersion.trim()
      ? paperCompatibilityState.report
      : null;

  const selectedJavaInstallation = useMemo(
    () =>
      javaScanState.report?.installations.find(
        (item) => item.id === selectedJavaId,
      ) ?? null,
    [javaScanState.report?.installations, selectedJavaId],
  );

  const stepIndex = WIZARD_STEPS.findIndex((s) => s.id === step);
  const canProceedFromStep = (): boolean => {
    switch (step) {
      case 'name':
        return nameCheck.valid;
      case 'version':
        return versionCheck.valid;
      case 'java':
        return true;
      case 'resources':
        return memoryCheck.valid;
      case 'review':
        return nameCheck.valid && versionCheck.valid && memoryCheck.valid;
    }
  };

  const handleNext = () => {
    if (step === 'name') {
      setNameTouched(true);
    }
    if (!canProceedFromStep()) {
      return;
    }
    if (step === 'name' && mode === 'tauri-desktop' && !paperCatalogState.hasFetched && !paperCatalogState.loading) {
      onFetchPaperVersions(false);
    }
    const next = WIZARD_STEPS[stepIndex + 1];
    if (next) {
      setStep(next.id);
    }
  };

  const handleBack = () => {
    const prev = WIZARD_STEPS[stepIndex - 1];
    if (prev) {
      setStep(prev.id);
    }
  };

  const handleSelectCatalogVersion = (ver: string) => {
    setMinecraftVersion(ver);
    setSelectedBuildId(null);
    if (mode === 'tauri-desktop') {
      onSelectPaperVersion(ver);
    }
  };

  const handleConfirmCreate = async () => {
    setNameTouched(true);
    if (
      !nameCheck.valid ||
      !versionCheck.valid ||
      !memoryCheck.valid ||
      memoryCheck.minMb === null ||
      memoryCheck.maxMb === null ||
      saving
    ) {
      return;
    }
    const ok = await onCreateInstance({
      name: nameCheck.normalized,
      minecraftVersion: versionCheck.normalized,
      serverSoftware: 'papermc',
      paperBuildId: selectedBuildId,
      selectedJavaId: selectedJavaInstallation?.id ?? null,
      selectedJavaPath: selectedJavaInstallation?.executablePath ?? null,
      selectedJavaMajor: selectedJavaInstallation?.majorVersion ?? null,
      memoryMinMb: memoryCheck.minMb,
      memoryMaxMb: memoryCheck.maxMb,
    });
    if (ok) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="instance-wizard-heading"
    >
      <div className="w-full max-w-[720px] max-h-[92vh] flex flex-col desktop-panel rounded-[4px] overflow-hidden">
        {/* Header */}
        <div className="desktop-panel-header px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FolderPlus className="w-4 h-4 text-[#3FB950] shrink-0" />
            <h2
              id="instance-wizard-heading"
              className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB] truncate"
            >
              New PaperMC Server Instance Wizard
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close new server instance wizard"
            className="w-7 h-7 rounded-[3px] flex items-center justify-center text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#22272D] transition-colors disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Indicator Strip */}
        <nav
          aria-label="Instance creation steps"
          className="px-4 py-2 bg-[#14171B] border-b border-[#262B31] flex flex-wrap items-center gap-1.5 shrink-0"
        >
          {WIZARD_STEPS.map((item, idx) => {
            const isCurrent = item.id === step;
            const isPast = idx < stepIndex;
            return (
              <button
                key={item.id}
                type="button"
                disabled={idx > stepIndex || saving}
                onClick={() => {
                  if (idx <= stepIndex) {
                    setStep(item.id);
                  }
                }}
                className={`px-2 py-1 rounded-[3px] text-[11px] font-medium border transition-colors ${
                  isCurrent
                    ? 'bg-[#22272D] border-[#424A54] text-[#E6E8EB]'
                    : isPast
                      ? 'bg-[#171A1E] border-[#2C4A34] text-[#3FB950] hover:bg-[#1C2025]'
                      : 'bg-transparent border-transparent text-[#707984] cursor-default'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Step Body */}
        <div className="p-4 overflow-y-auto space-y-4 bg-[#101214] flex-1">
          {submitError && (
            <div
              role="alert"
              className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3.5 py-2.5 text-[12px] text-[#F85149]"
            >
              {submitError}
            </div>
          )}

          {/* Step 1: Name */}
          {step === 'name' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-[14px] font-semibold text-[#E6E8EB]">
                  Name Your Server Instance
                </h3>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  Give this Minecraft server a clear name so you can tell it
                  apart from other worlds later. SHADOW MC HOST automatically
                  assigns a safe internal folder ID underneath your app data
                  directory.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="wizard-instance-name"
                  className="block text-[12px] font-medium text-[#E6E8EB]"
                >
                  Instance Name <span className="text-[#F85149]">*</span>
                </label>
                <input
                  id="wizard-instance-name"
                  type="text"
                  value={name}
                  maxLength={MAX_INSTANCE_NAME_LENGTH + 4}
                  placeholder="e.g. Survival Realm"
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!nameTouched) {
                      setNameTouched(true);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[13px] text-[#E6E8EB] placeholder:text-[#707984] focus:outline-none focus:border-[#9AA3AD]"
                />
                <div className="flex items-center justify-between text-[11px]">
                  <span
                    className={
                      nameTouched && !nameCheck.valid
                        ? 'text-[#F85149]'
                        : 'text-[#707984]'
                    }
                  >
                    {nameTouched && !nameCheck.valid
                      ? nameCheck.error
                      : '2–48 characters. Must be unique among existing instances.'}
                  </span>
                  <span className="font-mono-tabular text-[#707984]">
                    {[...name.trim()].length}/{MAX_INSTANCE_NAME_LENGTH}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Step 2: Software & Version */}
          {step === 'version' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-[14px] font-semibold text-[#E6E8EB]">
                  PaperMC Software &amp; Minecraft Version
                </h3>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  SHADOW MC HOST targets <span className="text-[#E6E8EB]">PaperMC</span>{' '}
                  for performance and plugin compatibility. Choose the Minecraft
                  version this instance will run.
                </p>
              </div>

              <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] px-3.5 py-2.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#3FB950] shrink-0" />
                  <div>
                    <p className="text-[12px] font-semibold text-[#E6E8EB]">
                      Server Software: PaperMC
                    </p>
                    <p className="text-[11px] text-[#9AA3AD]">
                      Metadata stored in instance.json · Download the PaperMC JAR
                      next from the instance workspace
                    </p>
                  </div>
                </div>
              </div>

              {/* Live PaperMC Catalog (Desktop) or Honest Manual Entry */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="wizard-mc-version-input"
                    className="text-[12px] font-medium text-[#E6E8EB]"
                  >
                    Target Minecraft Version <span className="text-[#F85149]">*</span>
                  </label>
                  {mode === 'tauri-desktop' && (
                    <button
                      type="button"
                      onClick={() => onFetchPaperVersions(true)}
                      disabled={paperCatalogState.loading}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] text-[11px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${
                          paperCatalogState.loading ? 'animate-spin' : ''
                        }`}
                      />
                      <span>
                        {paperCatalogState.catalog
                          ? 'Refresh PaperMC Catalog'
                          : 'Load PaperMC Versions'}
                      </span>
                    </button>
                  )}
                </div>

                <input
                  id="wizard-mc-version-input"
                  type="text"
                  value={minecraftVersion}
                  onChange={(e) => {
                    setMinecraftVersion(e.target.value);
                    setSelectedBuildId(null);
                  }}
                  placeholder="e.g. 1.21.11"
                  className="w-full px-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] font-mono-tabular text-[13px] text-[#E6E8EB] focus:outline-none focus:border-[#9AA3AD]"
                />
                {!versionCheck.valid && (
                  <p className="text-[11px] text-[#F85149]">{versionCheck.error}</p>
                )}
              </div>

              {mode === 'browser-preview' && (
                <div className="rounded-[3px] border border-[#4D3B1D] bg-[#191612] px-3 py-2 text-[11px] text-[#D29922]">
                  Browser preview does not query PaperMC Fill v3 live. Enter any
                  valid Minecraft version format (such as 1.21.11) to test the
                  setup workflow.
                </div>
              )}

              {paperCatalogState.error && (
                <div className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3 py-2 text-[11px] text-[#F85149]">
                  Could not load PaperMC catalog ({paperCatalogState.error.code}):{' '}
                  {paperCatalogState.error.message}. You can still enter a target
                  version manually above.
                </div>
              )}

              {paperCatalogState.catalog &&
                paperCatalogState.catalog.versions.length > 0 && (
                  <div className="desktop-panel rounded-[4px] p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <input
                        type="text"
                        value={versionQuery}
                        onChange={(e) => setVersionQuery(e.target.value)}
                        placeholder="Filter PaperMC versions..."
                        aria-label="Filter PaperMC versions"
                        className="flex-1 min-w-[160px] px-2.5 py-1 rounded-[3px] bg-[#121518] border border-[#30363D] text-[12px] text-[#E6E8EB] placeholder:text-[#707984] focus:outline-none focus:border-[#9AA3AD]"
                      />
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#9AA3AD] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includePrereleases}
                          onChange={(e) =>
                            setIncludePrereleases(e.target.checked)
                          }
                          className="accent-[#9AA3AD]"
                        />
                        <span>Show pre-releases</span>
                      </label>
                    </div>

                    <div className="max-h-[150px] overflow-y-auto grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                      {availableVersions.slice(0, 45).map((ver) => {
                        const isPicked = minecraftVersion.trim() === ver;
                        return (
                          <button
                            key={ver}
                            type="button"
                            onClick={() => handleSelectCatalogVersion(ver)}
                            className={`px-2 py-1 rounded-[3px] text-[11px] font-mono-tabular border text-left truncate transition-colors ${
                              isPicked
                                ? 'bg-[#22272D] border-[#3FB950] text-[#E6E8EB] font-semibold'
                                : 'bg-[#171A1E] border-[#30363D] text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#22272D]'
                            }`}
                          >
                            {ver}
                          </button>
                        );
                      })}
                    </div>

                    {matchingDetails && matchingDetails.builds.length > 0 && (
                      <div className="pt-2 border-t border-[#262B31] space-y-1">
                        <label
                          htmlFor="wizard-paper-build-select"
                          className="block text-[11px] font-medium text-[#9AA3AD]"
                        >
                          Optional PaperMC Build Reference (for download)
                        </label>
                        <select
                          id="wizard-paper-build-select"
                          value={selectedBuildId ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSelectedBuildId(val ? Number(val) : null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-[3px] bg-[#121518] border border-[#30363D] text-[12px] text-[#E6E8EB] focus:outline-none focus:border-[#9AA3AD]"
                        >
                          <option value="">
                            Decide at download time (Latest Stable)
                          </option>
                          {matchingDetails.builds.slice(0, 15).map((b) => (
                            <option key={b.id} value={b.id}>
                              Build #{b.id} · {formatBuildChannelLabel(b.channel)}
                              {b.fileName ? ` · ${b.fileName}` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
            </div>
          )}

          {/* Step 3: Java Runtime & Compatibility */}
          {step === 'java' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-[14px] font-semibold text-[#E6E8EB]">
                  Java Runtime &amp; Compatibility Check
                </h3>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  Assign a verified local Java installation for{' '}
                  <span className="font-mono-tabular text-[#E6E8EB]">
                    PaperMC {versionCheck.normalized || minecraftVersion}
                  </span>
                  , or skip assignment for now and install Java later before
                  starting the server.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onScanJava}
                  disabled={javaScanState.loading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      javaScanState.loading ? 'animate-spin' : ''
                    }`}
                  />
                  <span>
                    {javaScanState.loading
                      ? 'Scanning Java...'
                      : javaScanState.hasScanned
                        ? 'Re-scan Java Runtimes'
                        : 'Scan Java Runtimes'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onOpenJavaInstaller}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#171A1E] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D]"
                >
                  <Coffee className="w-3.5 h-3.5 text-[#9AA3AD]" />
                  <span>Guided Java Installer</span>
                </button>
              </div>

              {matchingCompat && (
                <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] px-3.5 py-2.5 text-[12px] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#E6E8EB] font-medium">
                      PaperMC {matchingCompat.versionId} Requirement
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#9AA3AD]">
                      {matchingCompat.minimumJavaVersion
                        ? `Java ${matchingCompat.minimumJavaVersion}+`
                        : matchingCompat.documentedRangeLabel ?? 'Version-dependent'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#9AA3AD]">
                    {matchingCompat.requirementSourceNote}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <label className="flex items-start gap-2.5 p-3 rounded-[3px] border border-[#30363D] bg-[#171A1E] cursor-pointer">
                  <input
                    type="radio"
                    name="wizard-java-choice"
                    checked={selectedJavaId === null}
                    onChange={() => {
                      setJavaManuallySelected(true);
                      setAutoSelectedJavaId(null);
                      setSelectedJavaId(null);
                    }}
                    className="mt-0.5 accent-[#9AA3AD]"
                  />
                  <div className="text-[12px]">
                    <p className="font-medium text-[#E6E8EB]">
                      Assign Java runtime later
                    </p>
                    <p className="text-[11px] text-[#9AA3AD]">
                      Safe if you plan to install or scan Java before
                      initializing and starting the server.
                    </p>
                  </div>
                </label>

                {javaScanState.report?.installations.map((inst) => {
                  const assessment = matchingCompat?.assessments.find(
                    (a) => a.installationId === inst.id,
                  );
                  const isCompatible = assessment?.status === 'compatible';
                  const isIncompatible = assessment?.status === 'incompatible';
                  return (
                    <label
                      key={inst.id}
                      className={`flex items-start gap-2.5 p-3 rounded-[3px] border cursor-pointer transition-colors ${
                        selectedJavaId === inst.id
                          ? 'border-[#3FB950] bg-[#171E19]'
                          : 'border-[#30363D] bg-[#171A1E] hover:bg-[#1C2025]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="wizard-java-choice"
                        checked={selectedJavaId === inst.id}
                        onChange={() => {
                          setJavaManuallySelected(true);
                          setAutoSelectedJavaId(null);
                          setSelectedJavaId(inst.id);
                        }}
                        className="mt-0.5 accent-[#3FB950]"
                      />
                      <div className="min-w-0 flex-1 space-y-1 text-[12px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#E6E8EB]">
                            Java {inst.majorVersion ?? 'Unknown'} ·{' '}
                            {inst.vendor ?? 'Unknown vendor'}
                          </span>
                          {isCompatible ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#3FB950]">
                              <CheckCircle2 className="w-3 h-3" />
                              Compatible
                            </span>
                          ) : isIncompatible ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#F85149]">
                              <AlertTriangle className="w-3 h-3" />
                              Incompatible
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#D29922]">
                              {assessment?.summaryLabel ??
                                inst.validationStatus}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono-tabular text-[#9AA3AD] break-all">
                          {inst.executablePath}
                        </p>
                      </div>
                    </label>
                  );
                })}

                {(!javaScanState.hasScanned ||
                  (javaScanState.report &&
                    javaScanState.report.installations.length === 0)) && (
                  <p className="text-[11px] text-[#9AA3AD]">
                    {mode === 'browser-preview'
                      ? 'Browser preview does not scan Windows Java folders. You can create an instance with unassigned Java and verify Java on Windows.'
                      : 'No detected Java runtimes available yet. Scan Java above, run Guided Java Installer, or choose "Assign Java runtime later".'}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Step 4: Memory & Local Path */}
          {step === 'resources' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-[14px] font-semibold text-[#E6E8EB]">
                  Memory Allocation &amp; Safe Folder Layout
                </h3>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  Choose conservative RAM bounds (in MiB) for this server. Leave
                  headroom for Windows and other apps running on your PC.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {MEMORY_PRESETS.map((preset) => {
                  const active =
                    memoryCheck.valid &&
                    memoryCheck.minMb === preset.minMb &&
                    memoryCheck.maxMb === preset.maxMb;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setMemoryMinDraft(String(preset.minMb));
                        setMemoryMaxDraft(String(preset.maxMb));
                      }}
                      className={`p-2.5 rounded-[3px] border text-left space-y-1 transition-colors ${
                        active
                          ? 'bg-[#22272D] border-[#3FB950]'
                          : 'bg-[#171A1E] border-[#30363D] hover:bg-[#1C2025]'
                      }`}
                    >
                      <p className="text-[12px] font-semibold text-[#E6E8EB]">
                        {preset.label}
                      </p>
                      <p className="text-[11px] text-[#9AA3AD] leading-snug">
                        {preset.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="wizard-memory-min"
                    className="block text-[12px] font-medium text-[#E6E8EB]"
                  >
                    Minimum Memory (-Xms, MiB)
                  </label>
                  <input
                    id="wizard-memory-min"
                    type="number"
                    min={MIN_MEMORY_MB}
                    max={MAX_MEMORY_MB}
                    step={256}
                    value={memoryMinDraft}
                    onChange={(e) => setMemoryMinDraft(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] font-mono-tabular text-[13px] text-[#E6E8EB] focus:outline-none focus:border-[#9AA3AD]"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="wizard-memory-max"
                    className="block text-[12px] font-medium text-[#E6E8EB]"
                  >
                    Maximum Memory (-Xmx, MiB)
                  </label>
                  <input
                    id="wizard-memory-max"
                    type="number"
                    min={MIN_MEMORY_MB}
                    max={MAX_MEMORY_MB}
                    step={256}
                    value={memoryMaxDraft}
                    onChange={(e) => setMemoryMaxDraft(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] font-mono-tabular text-[13px] text-[#E6E8EB] focus:outline-none focus:border-[#9AA3AD]"
                  />
                </div>
              </div>

              {!memoryCheck.valid && (
                <p className="text-[11px] text-[#F85149]">{memoryCheck.error}</p>
              )}

              <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-3 space-y-1.5 text-[12px]">
                <div className="flex items-center gap-2 text-[#E6E8EB] font-medium">
                  <HardDrive className="w-3.5 h-3.5 text-[#9AA3AD]" />
                  <span>App-Managed Instance Directory Structure</span>
                </div>
                <p className="text-[11px] font-mono-tabular text-[#9AA3AD] break-all">
                  {buildProposedInstancePathPreview(instancesRoot, mode)}
                </p>
                <p className="text-[11px] text-[#707984]">
                  Creates isolated subfolders{' '}
                  <span className="font-mono-tabular text-[#9AA3AD]">server/</span>,{' '}
                  <span className="font-mono-tabular text-[#9AA3AD]">logs/</span>,{' '}
                  <span className="font-mono-tabular text-[#9AA3AD]">backups/</span>,
                  and{' '}
                  <span className="font-mono-tabular text-[#9AA3AD]">
                    instance.json
                  </span>
                  . Never overwrites existing folders.
                </p>
              </div>
            </div>
          )}

          {/* Step 5: Summary & Confirm */}
          {step === 'review' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h3 className="text-[14px] font-semibold text-[#E6E8EB]">
                  Review Instance Configuration
                </h3>
                <p className="text-[12px] text-[#9AA3AD]">
                  Confirm these settings to create the server instance metadata
                  and dedicated local directories.
                </p>
              </div>

              <dl className="divide-y divide-[#262B31] border border-[#30363D] rounded-[3px] bg-[#171A1E] px-3.5 text-[12px]">
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-[#9AA3AD]">Instance Name</dt>
                  <dd className="font-semibold text-[#E6E8EB]">
                    {nameCheck.normalized}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-[#9AA3AD]">Server Software</dt>
                  <dd className="text-[#E6E8EB]">PaperMC</dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-[#9AA3AD]">Minecraft Version</dt>
                  <dd className="font-mono-tabular text-[#E6E8EB]">
                    {versionCheck.normalized}
                    {selectedBuildId ? ` (Build #${selectedBuildId})` : ''}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-[#9AA3AD]">Assigned Java</dt>
                  <dd className="font-mono-tabular text-[#E6E8EB] text-right">
                    {selectedJavaInstallation
                      ? `Java ${selectedJavaInstallation.majorVersion ?? '?'} (${selectedJavaInstallation.vendor ?? 'Detected'})`
                      : 'Unassigned (assign before launch)'}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-[#9AA3AD]">Memory Allocation</dt>
                  <dd className="font-mono-tabular text-[#E6E8EB]">
                    {formatMemoryAllocation(memoryMinMb, memoryMaxMb)}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-[#9AA3AD]">Initial Lifecycle Stage</dt>
                  <dd className="font-medium text-[#3FB950]">
                    Instance Created (ready for PaperMC JAR download)
                  </dd>
                </div>
              </dl>

              <div className="rounded-[3px] border border-[#30363D] bg-[#121518] px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-[#9AA3AD]">
                <ShieldCheck className="w-4 h-4 text-[#3FB950] shrink-0 mt-0.5" />
                <span>
                  This step creates the instance configuration and isolated
                  directories first. You can download the PaperMC JAR and accept
                  the Minecraft EULA in the instance workspace afterward.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#171A1E] border-t border-[#30363D] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={stepIndex === 0 ? onClose : handleBack}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
          >
            {stepIndex === 0 ? (
              <span>Cancel</span>
            ) : (
              <>
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </>
            )}
          </button>

          {step !== 'review' ? (
            <button
              type="button"
              onClick={handleNext}
              disabled={!canProceedFromStep() || saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] disabled:opacity-40"
            >
              <span>Continue</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleConfirmCreate()}
              disabled={!canProceedFromStep() || saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#3FB950] hover:bg-[#49c95b] text-[#0D1117] border border-[#3FB950] disabled:opacity-40"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>{saving ? 'Creating Instance...' : 'Create Server Instance'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
