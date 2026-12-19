import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  APPROVED_JAVA_MAJORS,
  ApprovedJavaMajor,
  OFFICIAL_ADOPTIUM_URL,
  formatBytesToMiB,
  formatJavaInstallPhaseLabel,
  getRecommendedJavaOptions,
  isActiveJavaInstallPhase,
} from '../lib/prerequisites';
import { JavaInstallJobState, JavaInstallOptionsState } from '../lib/tauriBridge';

interface JavaInstallModalProps {
  mode: 'tauri-desktop' | 'browser-preview';
  selectedPaperVersion: string | null;
  recommendedJavaMajor: number | null;
  optionsState: JavaInstallOptionsState;
  jobState: JavaInstallJobState;
  onFetchOptions: (major: ApprovedJavaMajor) => void;
  onStartInstall: (planId: string, userConfirmed: boolean) => void;
  onCancelInstall: (operationId: string) => void;
  onResetInstall: () => void;
  onClose: () => void;
}

type PreviewSimPhase =
  | 'off'
  | 'consent'
  | 'downloading'
  | 'verifying_archive'
  | 'installing'
  | 'verifying_runtime'
  | 'cancelled'
  | 'completed_preview';

export const JavaInstallModal: React.FC<JavaInstallModalProps> = ({
  mode,
  selectedPaperVersion,
  recommendedJavaMajor,
  optionsState,
  jobState,
  onFetchOptions,
  onStartInstall,
  onCancelInstall,
  onResetInstall,
  onClose,
}) => {
  const initialMajor: ApprovedJavaMajor =
    recommendedJavaMajor &&
    APPROVED_JAVA_MAJORS.includes(recommendedJavaMajor as ApprovedJavaMajor)
      ? (recommendedJavaMajor as ApprovedJavaMajor)
      : 21;

  const [targetMajor, setTargetMajor] = useState<ApprovedJavaMajor>(initialMajor);
  const [consentChecked, setConsentChecked] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Explicitly labeled Browser-Preview-Only UI simulation state (never writes files or alters Java readiness)
  const [previewSimPhase, setPreviewSimPhase] = useState<PreviewSimPhase>('off');
  const [previewSimConsent, setPreviewSimConsent] = useState(false);
  const simTimersRef = useRef<number[]>([]);

  const clearPreviewSimTimers = () => {
    for (const id of simTimersRef.current) {
      window.clearTimeout(id);
    }
    simTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearPreviewSimTimers();
    };
  }, []);

  const job = jobState.job;
  const activeRealJob = Boolean(job && isActiveJavaInstallPhase(job.phase));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !activeRealJob) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeRealJob, onClose]);

  useEffect(() => {
    setConsentChecked(false);
  }, [optionsState.report?.plan?.planId, targetMajor]);

  const choices = getRecommendedJavaOptions(recommendedJavaMajor);
  const rawPlan = optionsState.report?.plan ?? null;
  const plan =
    rawPlan && rawPlan.majorVersion === targetMajor ? rawPlan : null;
  const hasMismatchedPlan = Boolean(
    rawPlan && rawPlan.majorVersion !== targetMajor && !optionsState.loading,
  );
  const matchingUnavailableReason =
    optionsState.report &&
    optionsState.report.targetMajorVersion === targetMajor &&
    !plan
      ? optionsState.report.unavailableReason
      : null;
  const matchingError =
    optionsState.error &&
    (optionsState.requestedMajor === null ||
      optionsState.requestedMajor === targetMajor)
      ? optionsState.error
      : null;

  const handleCopyManualUrl = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(
          plan?.manualFallbackUrl ?? OFFICIAL_ADOPTIUM_URL,
        );
        setCopiedUrl(true);
        window.setTimeout(() => setCopiedUrl(false), 2000);
      }
    } catch {
      // Clipboard may be unavailable in restricted contexts; link remains visible.
    }
  };

  const handleStartPreviewSimulation = () => {
    if (!previewSimConsent) {
      return;
    }
    clearPreviewSimTimers();
    setPreviewSimPhase('downloading');
    simTimersRef.current.push(
      window.setTimeout(() => setPreviewSimPhase('verifying_archive'), 700),
      window.setTimeout(() => setPreviewSimPhase('installing'), 1400),
      window.setTimeout(() => setPreviewSimPhase('verifying_runtime'), 2100),
      window.setTimeout(() => setPreviewSimPhase('completed_preview'), 2700),
    );
  };

  const handleCancelPreviewSimulation = () => {
    clearPreviewSimTimers();
    setPreviewSimPhase('cancelled');
  };

  const progressPct =
    job && job.totalBytes && job.totalBytes > 0
      ? Math.min(100, Math.round((job.bytesDownloaded / job.totalBytes) * 100))
      : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="java-install-modal-heading"
    >
      <div className="w-full max-w-[680px] max-h-[92vh] flex flex-col desktop-panel rounded-[4px] overflow-hidden">
        {/* Header */}
        <div className="desktop-panel-header px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Download className="w-4 h-4 text-[#9AA3AD] shrink-0" />
            <h2
              id="java-install-modal-heading"
              className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB] truncate"
            >
              Guided Java Runtime Installation
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={activeRealJob}
            aria-label="Close guided Java installation dialog"
            className="w-7 h-7 rounded-[3px] flex items-center justify-center text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#22272D] transition-colors disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4 bg-[#101214]">
          {/* Plain-language PaperMC Java dependency context */}
          <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] px-3.5 py-2.5 space-y-1 text-[12px]">
            <p className="text-[#E6E8EB] font-medium">
              App-managed runtime installation · No system PATH or registry edits
            </p>
            <p className="text-[#9AA3AD] leading-relaxed">
              The Java version you need depends on your PaperMC / Minecraft
              version
              {selectedPaperVersion ? (
                <>
                  {' '}
                  (currently targeting{' '}
                  <span className="font-mono-tabular text-[#E6E8EB]">
                    PaperMC {selectedPaperVersion}
                  </span>
                  {recommendedJavaMajor ? (
                    <>
                      {' '}
                      which uses{' '}
                      <span className="font-mono-tabular text-[#E6E8EB]">
                        Java {recommendedJavaMajor}
                      </span>
                    </>
                  ) : null}
                  )
                </>
              ) : (
                ' (PaperMC 1.20.5–1.21.x uses Java 21; PaperMC 26.x uses Java 25)'
              )}
              . Nothing downloads or installs until you review and confirm.
            </p>
          </div>

          {/* Active / Finished Real Desktop Job View */}
          {job && (
            <section
              aria-live="polite"
              aria-label="Java installation progress"
              className="desktop-panel rounded-[4px] overflow-hidden"
            >
              <div className="desktop-panel-header px-3.5 py-2 flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#E6E8EB]">
                  {formatJavaInstallPhaseLabel(job.phase)}
                </span>
                <span className="text-[11px] font-mono-tabular text-[#9AA3AD]">
                  Java {job.majorVersion}
                </span>
              </div>

              <div className="p-3.5 space-y-3 text-[12px]">
                <p className="text-[#E6E8EB] leading-relaxed">{job.message}</p>

                {/* Progress bar ONLY shown when an active real phase is running */}
                {isActiveJavaInstallPhase(job.phase) && (
                  <div className="space-y-1.5">
                    <div className="h-2 w-full rounded-[2px] bg-[#101214] border border-[#30363D] overflow-hidden">
                      <div
                        className="h-full bg-[#E6E8EB] transition-[width] duration-200"
                        style={{
                          width: `${
                            job.phase === 'downloading'
                              ? progressPct ?? 12
                              : job.phase === 'verifying_archive'
                                ? 75
                                : job.phase === 'installing'
                                  ? 88
                                  : 96
                          }%`,
                        }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-[#9AA3AD]">
                      <span>
                        {formatBytesToMiB(job.bytesDownloaded)}
                        {job.totalBytes
                          ? ` / ${formatBytesToMiB(job.totalBytes)}`
                          : ''}
                      </span>
                      {progressPct !== null && job.phase === 'downloading' && (
                        <span>{progressPct}%</span>
                      )}
                    </div>
                  </div>
                )}

                {job.phase === 'completed_verified' && job.verifiedInstallation && (
                  <div className="rounded-[3px] border border-[#2C4A34] bg-[#121915] px-3 py-2.5 space-y-1">
                    <div className="flex items-center gap-2 text-[#3FB950] font-medium">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Verified executable: Java{' '}
                        {job.verifiedInstallation.majorVersion ?? job.majorVersion}{' '}
                        ({job.verifiedInstallation.rawVersion ?? 'verified'})
                      </span>
                    </div>
                    <p className="text-[11px] font-mono-tabular text-[#9AA3AD] break-all">
                      {job.verifiedInstallation.executablePath}
                    </p>
                  </div>
                )}

                {job.phase === 'failed' && (
                  <div className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3 py-2.5 space-y-2">
                    <div className="flex items-center gap-2 text-[#F85149] font-medium">
                      <XCircle className="w-4 h-4 shrink-0" />
                      <span>Installation did not complete</span>
                    </div>
                    {job.errorDetail && (
                      <p className="text-[11px] text-[#E6E8EB] leading-relaxed">
                        {job.errorDetail}
                      </p>
                    )}
                    <p className="text-[11px] text-[#9AA3AD]">
                      Existing Java installations on your system were preserved.
                    </p>
                  </div>
                )}

                {job.phase === 'cancelled' && (
                  <div className="rounded-[3px] border border-[#4D3B1D] bg-[#191612] px-3 py-2.5 space-y-1">
                    <div className="flex items-center gap-2 text-[#D29922] font-medium">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Cancelled by user</span>
                    </div>
                    <p className="text-[11px] text-[#9AA3AD]">
                      Temporary download and staging files were removed.
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {activeRealJob ? (
                    <button
                      type="button"
                      onClick={() => onCancelInstall(job.operationId)}
                      disabled={jobState.cancelling}
                      className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors disabled:opacity-60"
                    >
                      {jobState.cancelling
                        ? 'Cancelling...'
                        : 'Cancel Installation'}
                    </button>
                  ) : (
                    <>
                      <a
                        href={OFFICIAL_ADOPTIUM_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#171A1E] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] transition-colors"
                      >
                        <span>Official Adoptium Page</span>
                        <ExternalLink className="w-3.5 h-3.5 text-[#9AA3AD]" />
                      </a>
                      <button
                        type="button"
                        onClick={onResetInstall}
                        className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
                      >
                        {job.phase === 'completed_verified'
                          ? 'Install Another Version'
                          : 'Retry / Choose Version'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Plan Selection + Consent Review (when no active/terminal real job is locked on screen) */}
          {!job && (
            <>
              {/* Step 1: Choose Java Version */}
              <div className="space-y-2">
                <label
                  htmlFor="java-target-major-select"
                  className="block text-[12px] font-medium text-[#E6E8EB]"
                >
                  Target Eclipse Adoptium (Temurin) Java Version
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    id="java-target-major-select"
                    value={targetMajor}
                    onChange={(e) => {
                      const next = Number(e.target.value) as ApprovedJavaMajor;
                      setTargetMajor(next);
                      setPreviewSimPhase('off');
                    }}
                    className="flex-1 px-3 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[12px] text-[#E6E8EB] focus:outline-none focus:border-[#9AA3AD]"
                  >
                    {choices.map((choice) => (
                      <option key={choice.major} value={choice.major}>
                        {choice.label} — {choice.guidance}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => onFetchOptions(targetMajor)}
                    disabled={optionsState.loading}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors whitespace-nowrap disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        optionsState.loading ? 'animate-spin' : ''
                      }`}
                    />
                    <span>
                      {optionsState.loading
                        ? 'Checking Adoptium...'
                        : 'Check Official Release'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Error fetching release details */}
              {matchingError && (
                <div
                  role="alert"
                  className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3.5 py-2.5 space-y-1 text-[12px]"
                >
                  <p className="text-[#F85149] font-medium">
                    Could not retrieve release plan ({matchingError.code})
                  </p>
                  <p className="text-[#9AA3AD]">{matchingError.message}</p>
                </div>
              )}

              {mode === 'tauri-desktop' && hasMismatchedPlan && (
                <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] px-3.5 py-2.5 text-[12px] text-[#9AA3AD]">
                  Selected Java {targetMajor}. Click{' '}
                  <span className="text-[#E6E8EB] font-medium">
                    Check Official Release
                  </span>{' '}
                  to load the verified Adoptium download URL and SHA-256 checksum
                  for Java {targetMajor}.
                </div>
              )}

              {/* Browser Preview Honest Notice + Optional Simulated Consent Flow */}
              {mode === 'browser-preview' && (
                <section
                  aria-label="Browser preview installation boundary"
                  className="desktop-panel rounded-[4px] overflow-hidden"
                >
                  <div className="desktop-panel-header px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[#E6E8EB]">
                      Desktop Runtime Required for Real Download
                    </span>
                    <span className="text-[11px] font-mono-tabular text-[#D29922]">
                      Browser Preview
                    </span>
                  </div>
                  <div className="p-3.5 space-y-3 text-[12px]">
                    <p className="text-[#9AA3AD] leading-relaxed">
                      In browser preview mode, SHADOW MC HOST cannot download
                      archives, verify SHA-256 digests on disk, or run{' '}
                      <span className="font-mono-tabular text-[#E6E8EB]">
                        java.exe -version
                      </span>
                      . Preview mode never marks Java as installed or ready.
                    </p>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={OFFICIAL_ADOPTIUM_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
                      >
                        <span>Open Official Adoptium Downloads</span>
                        <ExternalLink className="w-3.5 h-3.5 text-[#9AA3AD]" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyManualUrl()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#171A1E] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#9AA3AD]" />
                        <span>{copiedUrl ? 'URL Copied' : 'Copy Official URL'}</span>
                      </button>
                      {previewSimPhase === 'off' && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewSimConsent(false);
                            setPreviewSimPhase('consent');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#171A1E] hover:bg-[#22272D] text-[#9AA3AD] hover:text-[#E6E8EB] border border-[#30363D] transition-colors"
                        >
                          <span>Preview Consent UI (Simulated Only)</span>
                        </button>
                      )}
                    </div>

                    {previewSimPhase !== 'off' && (
                      <div className="rounded-[3px] border border-[#4D3B1D] bg-[#151412] p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#D29922]">
                            UI Preview Simulation Only — No Files Changed
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              clearPreviewSimTimers();
                              setPreviewSimPhase('off');
                            }}
                            className="text-[11px] text-[#9AA3AD] hover:text-[#E6E8EB]"
                          >
                            Close Preview
                          </button>
                        </div>

                        {previewSimPhase === 'consent' && (
                          <div className="space-y-2.5 text-[11px] text-[#9AA3AD]">
                            <p>
                              Example consent review for{' '}
                              <span className="text-[#E6E8EB] font-medium">
                                Eclipse Adoptium Temurin Java {targetMajor} JRE
                              </span>
                              . Real SHA-256 checksum, download size, and
                              %AppData% path are retrieved live from the Rust
                              backend on Windows.
                            </p>
                            <label className="flex items-start gap-2 text-[#E6E8EB] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={previewSimConsent}
                                onChange={(e) =>
                                  setPreviewSimConsent(e.target.checked)
                                }
                                className="mt-0.5 accent-[#9AA3AD]"
                              />
                              <span>
                                I understand this preview simulation changes no
                                files and demonstrates the consent gate only.
                              </span>
                            </label>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={!previewSimConsent}
                                onClick={handleStartPreviewSimulation}
                                className="px-3 py-1 rounded-[3px] text-[11px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] disabled:opacity-40"
                              >
                                Run UI Stage Preview
                              </button>
                            </div>
                          </div>
                        )}

                        {(previewSimPhase === 'downloading' ||
                          previewSimPhase === 'verifying_archive' ||
                          previewSimPhase === 'installing' ||
                          previewSimPhase === 'verifying_runtime') && (
                          <div className="space-y-2 text-[11px]">
                            <p className="text-[#E6E8EB]">
                              Simulated stage:{' '}
                              <span className="font-mono-tabular">
                                {formatJavaInstallPhaseLabel(previewSimPhase)}
                              </span>
                            </p>
                            <button
                              type="button"
                              onClick={handleCancelPreviewSimulation}
                              className="px-2.5 py-1 rounded-[3px] bg-[#22272D] text-[#E6E8EB] border border-[#30363D]"
                            >
                              Cancel Preview
                            </button>
                          </div>
                        )}

                        {previewSimPhase === 'cancelled' && (
                          <p className="text-[11px] text-[#D29922]">
                            Preview cancelled. No network calls or disk changes
                            were performed.
                          </p>
                        )}

                        {previewSimPhase === 'completed_preview' && (
                          <p className="text-[11px] text-[#9AA3AD]">
                            UI flow preview complete. Java remains unverified
                            until you run SHADOW MC HOST on Windows 10/11.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* Tauri Desktop: Unavailable reason (e.g. non-Windows dev host or offline) */}
              {mode === 'tauri-desktop' &&
                optionsState.report &&
                !plan &&
                matchingUnavailableReason && (
                  <section className="desktop-panel rounded-[4px] p-3.5 space-y-2.5 text-[12px]">
                    <div className="flex items-center gap-2 text-[#D29922] font-medium">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Guided installation unavailable</span>
                    </div>
                    <p className="text-[#9AA3AD] leading-relaxed">
                      {matchingUnavailableReason}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={optionsState.report.manualInstructionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
                      >
                        <span>Official Adoptium Manual Downloads</span>
                        <ExternalLink className="w-3.5 h-3.5 text-[#9AA3AD]" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyManualUrl()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#171A1E] hover:bg-[#22272D] text-[#E6E8EB] border border-[#30363D] transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#9AA3AD]" />
                        <span>{copiedUrl ? 'URL Copied' : 'Copy URL'}</span>
                      </button>
                    </div>
                  </section>
                )}

              {/* Tauri Desktop: Explicit User Consent Review Screen */}
              {mode === 'tauri-desktop' && plan && (
                <section
                  aria-labelledby="java-consent-review-heading"
                  className="desktop-panel rounded-[4px] overflow-hidden"
                >
                  <div className="desktop-panel-header px-3.5 py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#3FB950] shrink-0" />
                      <h3
                        id="java-consent-review-heading"
                        className="text-[12px] font-semibold text-[#E6E8EB]"
                      >
                        Review &amp; Approve Installation Plan
                      </h3>
                    </div>
                    <span className="text-[11px] font-mono-tabular text-[#9AA3AD]">
                      {plan.releaseName}
                    </span>
                  </div>

                  <div className="p-3.5 space-y-3 text-[12px]">
                    <dl className="divide-y divide-[#262B31] border border-[#30363D] rounded-[3px] bg-[#121518] px-3">
                      <div className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <dt className="text-[#9AA3AD]">Component &amp; Publisher</dt>
                        <dd className="text-[#E6E8EB] font-medium">
                          {plan.publisher} · Java {plan.majorVersion} ({plan.imageType})
                        </dd>
                      </div>
                      <div className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <dt className="text-[#9AA3AD]">Package File</dt>
                        <dd className="font-mono-tabular text-[11px] text-[#E6E8EB] break-all">
                          {plan.packageFileName} ({formatBytesToMiB(plan.downloadSizeBytes)})
                        </dd>
                      </div>
                      <div className="py-2 flex flex-col gap-0.5">
                        <dt className="text-[#9AA3AD]">Official Download URL</dt>
                        <dd className="font-mono-tabular text-[11px] text-[#9AA3AD] break-all">
                          {plan.downloadUrl}
                        </dd>
                      </div>
                      <div className="py-2 flex flex-col gap-0.5">
                        <dt className="text-[#9AA3AD]">SHA-256 Checksum</dt>
                        <dd className="font-mono-tabular text-[11px] text-[#9AA3AD] break-all">
                          {plan.sha256}
                        </dd>
                      </div>
                      <div className="py-2 flex flex-col gap-0.5">
                        <dt className="text-[#9AA3AD]">App-Managed Destination</dt>
                        <dd className="font-mono-tabular text-[11px] text-[#E6E8EB] break-all">
                          {plan.destinationDirectory}
                        </dd>
                      </div>
                      <div className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <dt className="text-[#9AA3AD]">Administrator Permission</dt>
                        <dd className="font-mono-tabular text-[#3FB950]">
                          Not required (user AppData scope)
                        </dd>
                      </div>
                    </dl>

                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.03em] text-[#9AA3AD]">
                        Exact Actions Performed Upon Confirmation
                      </p>
                      <ul className="space-y-1 text-[11px] text-[#9AA3AD] list-disc pl-4">
                        {plan.changesSummary.map((line, index) => (
                          <li key={index}>{line}</li>
                        ))}
                      </ul>
                    </div>

                    {jobState.error && (
                      <div
                        role="alert"
                        className="rounded-[3px] border border-[#5A2D2D] bg-[#1A1314] px-3 py-2 text-[11px] text-[#F85149]"
                      >
                        {jobState.error.code}: {jobState.error.message}
                      </div>
                    )}

                    <label className="flex items-start gap-2.5 pt-1 text-[12px] text-[#E6E8EB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={consentChecked}
                        onChange={(e) => setConsentChecked(e.target.checked)}
                        className="mt-0.5 accent-[#9AA3AD]"
                      />
                      <span>
                        I approve downloading{' '}
                        <span className="font-mono-tabular">
                          {plan.packageFileName}
                        </span>{' '}
                        from Eclipse Adoptium and installing it into my
                        application-managed folder.
                      </span>
                    </label>

                    <div className="pt-2 border-t border-[#262B31] flex flex-wrap items-center justify-between gap-2">
                      <a
                        href={plan.manualFallbackUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[11px] text-[#9AA3AD] hover:text-[#E6E8EB]"
                      >
                        <span>Manual Adoptium Download</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>

                      <button
                        type="button"
                        disabled={!consentChecked || jobState.starting}
                        onClick={() =>
                          onStartInstall(plan.planId, consentChecked)
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors disabled:opacity-40"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>
                          {jobState.starting
                            ? 'Starting...'
                            : `Install Java ${plan.majorVersion}`}
                        </span>
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#171A1E] border-t border-[#30363D] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-[#707984]">
            Existing system Java installations are never overwritten.
          </span>
          <button
            type="button"
            onClick={onClose}
            disabled={activeRealJob}
            className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors disabled:opacity-40"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
