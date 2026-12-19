import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { summarizeJavaScan } from '../lib/javaRuntime';
import {
  MAX_DISPLAY_NAME_LENGTH,
  MIN_DISPLAY_NAME_LENGTH,
  ONBOARDING_STEPS,
  OnboardingStepId,
  PREFERRED_LANGUAGES,
  PROFILE_AVATARS,
  ProfileFormValues,
  StartupProfileState,
  createDefaultProfileFormValues,
  formatAvatarLabel,
  formatLanguageLabel,
  validateDisplayName,
} from '../lib/profile';
import {
  JavaScanState,
  NetworkAvailabilityState,
  PaperCompatibilityState,
  PrerequisitesState,
  RuntimeBridgeState,
  SystemReadinessState,
} from '../lib/tauriBridge';
import { BrandMark } from './BrandMark';
import { ProfileAvatarIcon } from './ProfileAvatarIcon';
import { ReadinessPanel } from './ReadinessPanel';

interface OnboardingFlowProps {
  mode: 'tauri-desktop' | 'browser-preview';
  startupState: StartupProfileState | null;
  saving: boolean;
  persistenceError: string | null;
  bridgeState: RuntimeBridgeState;
  readinessState: SystemReadinessState;
  javaScanState: JavaScanState;
  networkState: NetworkAvailabilityState;
  selectedPaperVersion: string | null;
  compatibilityState: PaperCompatibilityState;
  prerequisitesState?: PrerequisitesState;
  onSaveDraft: (step: OnboardingStepId, values: ProfileFormValues) => Promise<boolean>;
  onCompleteOnboarding: (values: ProfileFormValues) => Promise<boolean>;
  onResetCorruptedProfile: () => Promise<void>;
  onScanJava: () => void;
  onCheckNetwork: () => void;
  onRefreshReadiness: () => void;
  onOpenJavaInstaller?: () => void;
  canCancelToDashboard?: boolean;
  onCancelToDashboard?: () => void;
}

function initialValuesFromStartup(
  startup: StartupProfileState | null,
): ProfileFormValues {
  if (startup?.onboardingDraft) {
    return {
      displayName: startup.onboardingDraft.displayName,
      avatarId: startup.onboardingDraft.avatarId,
      preferredLanguage: startup.onboardingDraft.preferredLanguage,
      preferences: { ...startup.onboardingDraft.preferences },
    };
  }
  if (startup?.profile) {
    return {
      displayName: startup.profile.displayName,
      avatarId: startup.profile.avatarId,
      preferredLanguage: startup.profile.preferredLanguage,
      preferences: { ...startup.profile.preferences },
    };
  }
  return createDefaultProfileFormValues();
}

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  mode,
  startupState,
  saving,
  persistenceError,
  bridgeState,
  readinessState,
  javaScanState,
  networkState,
  selectedPaperVersion,
  compatibilityState,
  prerequisitesState,
  onSaveDraft,
  onCompleteOnboarding,
  onResetCorruptedProfile,
  onScanJava,
  onCheckNetwork,
  onRefreshReadiness,
  onOpenJavaInstaller,
  canCancelToDashboard = false,
  onCancelToDashboard,
}) => {
  const [step, setStep] = useState<OnboardingStepId>('welcome');
  const [formValues, setFormValues] = useState<ProfileFormValues>(() =>
    initialValuesFromStartup(startupState),
  );
  const [nameError, setNameError] = useState<string | null>(null);
  const [initializedDraftId, setInitializedDraftId] = useState<string | null>(
    null,
  );

  // Sync form fields once when an interrupted draft or existing profile loads.
  useEffect(() => {
    const draft = startupState?.onboardingDraft;
    if (draft && draft.profileId !== initializedDraftId) {
      setFormValues({
        displayName: draft.displayName,
        avatarId: draft.avatarId,
        preferredLanguage: draft.preferredLanguage,
        preferences: { ...draft.preferences },
      });
      setInitializedDraftId(draft.profileId);
    }
  }, [startupState, initializedDraftId]);

  const hasInterruptedDraft =
    startupState?.status === 'interrupted_onboarding' &&
    Boolean(startupState.onboardingDraft);
  const isCorrupted = startupState?.status === 'corrupted';
  const resumeStep: OnboardingStepId =
    startupState?.onboardingDraft?.currentStep ?? 'profile';

  const currentStepIndex = ONBOARDING_STEPS.findIndex((s) => s.id === step);
  const javaSummary = summarizeJavaScan(javaScanState.report);

  const handleStartFresh = async () => {
    const seededValues =
      canCancelToDashboard && startupState?.profile
        ? {
            displayName: startupState.profile.displayName,
            avatarId: startupState.profile.avatarId,
            preferredLanguage: startupState.profile.preferredLanguage,
            preferences: { ...startupState.profile.preferences },
          }
        : createDefaultProfileFormValues();
    setFormValues(seededValues);
    setNameError(null);
    if (!canCancelToDashboard) {
      await onSaveDraft('profile', seededValues);
    }
    setStep('profile');
  };

  const handleContinueDraft = () => {
    if (startupState?.onboardingDraft) {
      setFormValues({
        displayName: startupState.onboardingDraft.displayName,
        avatarId: startupState.onboardingDraft.avatarId,
        preferredLanguage: startupState.onboardingDraft.preferredLanguage,
        preferences: { ...startupState.onboardingDraft.preferences },
      });
    }
    setNameError(null);
    setStep(resumeStep === 'welcome' ? 'profile' : resumeStep);
  };

  const handleSubmitProfileStep = async (event: React.FormEvent) => {
    event.preventDefault();
    const validation = validateDisplayName(formValues.displayName);
    if (!validation.valid) {
      setNameError(validation.error);
      return;
    }
    setNameError(null);
    const cleanedValues: ProfileFormValues = {
      ...formValues,
      displayName: validation.normalized,
    };
    setFormValues(cleanedValues);
    if (canCancelToDashboard) {
      setStep('readiness');
      return;
    }
    const saved = await onSaveDraft('readiness', cleanedValues);
    if (saved) {
      setStep('readiness');
    }
  };

  const handleContinueToSummary = async () => {
    const validation = validateDisplayName(formValues.displayName);
    if (!validation.valid) {
      setNameError(validation.error);
      setStep('profile');
      return;
    }
    if (canCancelToDashboard) {
      setStep('summary');
      return;
    }
    const saved = await onSaveDraft('summary', {
      ...formValues,
      displayName: validation.normalized,
    });
    if (saved) {
      setStep('summary');
    }
  };

  const handleFinishSetup = async () => {
    const validation = validateDisplayName(formValues.displayName);
    if (!validation.valid) {
      setNameError(validation.error);
      setStep('profile');
      return;
    }
    await onCompleteOnboarding({
      ...formValues,
      displayName: validation.normalized,
    });
  };

  return (
    <div className="min-h-screen w-full bg-[#101214] text-[#E6E8EB] flex flex-col">
      {/* Desktop Setup Header */}
      <header className="h-11 shrink-0 bg-[#171A1E] border-b border-[#30363D] px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <BrandMark className="w-6 h-6 shrink-0" />
          <span className="text-[13px] font-semibold tracking-[0.02em] text-[#E6E8EB] whitespace-nowrap">
            SHADOW MC HOST
          </span>
          <span className="text-[#30363D] hidden sm:inline" aria-hidden="true">
            /
          </span>
          <span className="text-[12px] text-[#9AA3AD] hidden sm:inline whitespace-nowrap">
            First-Launch Setup
          </span>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-[#9AA3AD] shrink-0">
          <span className="hidden md:inline whitespace-nowrap">
            {mode === 'tauri-desktop'
              ? 'Tauri v2 Desktop'
              : 'Browser Preview Session'}
          </span>
          {canCancelToDashboard && onCancelToDashboard && (
            <button
              type="button"
              onClick={onCancelToDashboard}
              className="px-2.5 py-1 rounded-[3px] border border-[#30363D] bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] text-[11px] font-medium transition-colors whitespace-nowrap"
            >
              Return to Dashboard
            </button>
          )}
          <span className="font-mono-tabular px-2 py-0.5 rounded-[3px] border border-[#30363D] bg-[#22272D] text-[#E6E8EB] whitespace-nowrap">
            Step {currentStepIndex + 1} / {ONBOARDING_STEPS.length}
          </span>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 flex flex-col items-center">
        <div className="w-full max-w-[880px] space-y-4">
          {/* Step Progress Bar */}
          {!isCorrupted && (
            <nav
              aria-label="Onboarding setup steps"
              className="rounded-[4px] border border-[#30363D] bg-[#262B31] grid grid-cols-2 sm:grid-cols-4 gap-px overflow-hidden"
            >
              {ONBOARDING_STEPS.map((item, index) => {
                const isActive = item.id === step;
                const isCompleted = index < currentStepIndex;
                const canJumpBack = index < currentStepIndex;

                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!canJumpBack}
                    onClick={() => {
                      if (canJumpBack) {
                        setStep(item.id);
                      }
                    }}
                    aria-current={isActive ? 'step' : undefined}
                    className={`px-3 py-2 flex items-center gap-2 text-left transition-colors ${
                      isActive
                        ? 'bg-[#22272D] text-[#E6E8EB]'
                        : isCompleted
                          ? 'bg-[#171A1E] text-[#E6E8EB] hover:bg-[#1E2329] cursor-pointer'
                          : 'bg-[#171A1E] text-[#707984] cursor-default'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-[3px] border text-[11px] font-mono-tabular flex items-center justify-center shrink-0 ${
                        isActive
                          ? 'border-[#E6E8EB] bg-[#E6E8EB] text-[#101214] font-semibold'
                          : isCompleted
                            ? 'border-[#30363D] bg-[#22272D] text-[#3FB950]'
                            : 'border-[#30363D] bg-[#101214] text-[#707984]'
                      }`}
                    >
                      {isCompleted ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        item.stepNumber
                      )}
                    </span>
                    <span className="text-[12px] font-medium truncate">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </nav>
          )}

          {/* Persistent backend/validation error notice */}
          {persistenceError && (
            <div
              role="alert"
              className="desktop-panel rounded-[4px] px-3.5 py-2.5 border-[#5A2D2D] flex items-start gap-2.5 text-[12px] text-[#F85149]"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{persistenceError}</span>
            </div>
          )}

          {/* Corrupted Profile Recovery State */}
          {isCorrupted ? (
            <section
              aria-labelledby="corrupted-profile-heading"
              className="desktop-panel rounded-[4px] overflow-hidden"
            >
              <div className="desktop-panel-header px-4 py-2.5 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#D29922] shrink-0" />
                <h1
                  id="corrupted-profile-heading"
                  className="text-[13px] font-semibold text-[#E6E8EB]"
                >
                  Existing Local Profile Could Not Be Loaded
                </h1>
              </div>

              <div className="p-4 sm:p-5 space-y-4">
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  SHADOW MC HOST found an existing profile file, but it could not
                  be parsed or validated. Your existing file was left untouched on
                  disk to prevent silent data loss.
                </p>

                {startupState?.corruptionError && (
                  <div className="px-3 py-2 rounded-[3px] bg-[#121518] border border-[#30363D] text-[11px] font-mono-tabular text-[#D29922] break-words">
                    {startupState.corruptionError}
                  </div>
                )}

                {startupState?.profileFilePath && (
                  <p className="text-[11px] font-mono-tabular text-[#707984] break-all">
                    File: {startupState.profileFilePath}
                  </p>
                )}

                <div className="pt-2 border-t border-[#262B31] flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => void onResetCorruptedProfile()}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors disabled:opacity-60"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Back Up Corrupted File &amp; Start Fresh Setup</span>
                  </button>
                </div>
              </div>
            </section>
          ) : step === 'welcome' ? (
            /* Step 1: Welcome */
            <section
              aria-labelledby="onboarding-welcome-heading"
              className="desktop-panel rounded-[4px] overflow-hidden"
            >
              <div className="desktop-panel-header px-4 py-2.5 flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]">
                  Welcome to SHADOW MC HOST
                </span>
                <span className="text-[11px] font-mono-tabular text-[#707984]">
                  Windows 10/11 · PaperMC
                </span>
              </div>

              <div className="p-4 sm:p-5 space-y-5">
                <div className="flex items-start gap-3.5">
                  <BrandMark className="w-10 h-10 shrink-0" />
                  <div className="space-y-1.5 min-w-0">
                    <h1
                      id="onboarding-welcome-heading"
                      className="text-[18px] font-semibold text-[#E6E8EB] tracking-[-0.01em]"
                    >
                      Set up your local Minecraft server workspace
                    </h1>
                    <p className="text-[12px] text-[#9AA3AD] leading-relaxed max-w-2xl">
                      SHADOW MC HOST is a local-first Windows desktop application
                      for setting up, configuring, and safely operating PaperMC
                      Minecraft Java Edition servers without command-line setup.
                    </p>
                  </div>
                </div>

                <div className="rounded-[3px] border border-[#30363D] bg-[#121518] divide-y divide-[#262B31] text-[12px]">
                  <div className="px-3.5 py-2.5 flex items-baseline justify-between gap-4">
                    <span className="text-[#9AA3AD]">1. Local Profile</span>
                    <span className="text-[#707984] text-right">
                      Choose a local display name, icon, and preferences stored on
                      this PC.
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-baseline justify-between gap-4">
                    <span className="text-[#9AA3AD]">2. System Readiness</span>
                    <span className="text-[#707984] text-right">
                      Verify storage readiness and run a user-triggered Java
                      runtime scan.
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-baseline justify-between gap-4">
                    <span className="text-[#9AA3AD]">3. Desktop Workspace</span>
                    <span className="text-[#707984] text-right">
                      Review setup summary and open the SHADOW MC HOST dashboard.
                    </span>
                  </div>
                </div>

                {hasInterruptedDraft && startupState?.onboardingDraft && (
                  <div className="px-3.5 py-2.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] space-y-1">
                    <p className="text-[12px] font-medium text-[#E6E8EB]">
                      Previous setup in progress found
                    </p>
                    <p className="text-[11px] text-[#9AA3AD]">
                      Saved draft{' '}
                      {startupState.onboardingDraft.displayName
                        ? `for "${startupState.onboardingDraft.displayName}"`
                        : 'with local preferences'}{' '}
                      at step:{' '}
                      <span className="font-mono-tabular text-[#E6E8EB]">
                        {startupState.onboardingDraft.currentStep}
                      </span>
                      .
                    </p>
                  </div>
                )}

                {mode === 'browser-preview' && (
                  <p className="text-[11px] text-[#707984]">
                    Browser preview note: setup state is stored for this browser
                    session only. Native Windows AppData persistence activates inside
                    the Tauri desktop app.
                  </p>
                )}

                <div className="pt-2 border-t border-[#262B31] flex flex-wrap items-center justify-end gap-2.5">
                  {hasInterruptedDraft ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleStartFresh()}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors disabled:opacity-60"
                      >
                        <span>Start New Setup</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleContinueDraft}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors disabled:opacity-60"
                      >
                        <span>Continue Existing Setup</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleStartFresh()}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors disabled:opacity-60"
                    >
                      <span>Start Setup</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </section>
          ) : step === 'profile' ? (
            /* Step 2: Create Local Profile */
            <section
              aria-labelledby="onboarding-profile-heading"
              className="desktop-panel rounded-[4px] overflow-hidden"
            >
              <div className="desktop-panel-header px-4 py-2.5 flex items-center justify-between gap-2">
                <h1
                  id="onboarding-profile-heading"
                  className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
                >
                  Create Local Application Profile
                </h1>
                <span className="text-[11px] text-[#707984]">
                  No account or password required
                </span>
              </div>

              <form
                onSubmit={(e) => void handleSubmitProfileStep(e)}
                noValidate
                className="p-4 sm:p-5 space-y-4"
              >
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  This lightweight local profile personalizes your desktop
                  workspace and preferences on this Windows computer. It is not a
                  login or cloud account.
                </p>

                {/* Display Name */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="onboarding-display-name"
                    className="block text-[12px] font-medium text-[#E6E8EB]"
                  >
                    Display Name <span className="text-[#F85149]">*</span>
                  </label>
                  <input
                    id="onboarding-display-name"
                    type="text"
                    value={formValues.displayName}
                    maxLength={MAX_DISPLAY_NAME_LENGTH + 4}
                    placeholder="e.g. ServerAdmin"
                    onChange={(e) => {
                      const next = e.target.value;
                      setFormValues((prev) => ({ ...prev, displayName: next }));
                      if (nameError) {
                        const check = validateDisplayName(next);
                        setNameError(check.valid ? null : check.error);
                      }
                    }}
                    aria-invalid={Boolean(nameError)}
                    aria-describedby="display-name-help"
                    className="w-full max-w-md px-3 py-1.5 rounded-[3px] bg-[#101214] border border-[#30363D] text-[13px] text-[#E6E8EB] placeholder:text-[#707984] focus:outline-none focus:border-[#9AA3AD]"
                  />
                  <p id="display-name-help" className="text-[11px] text-[#707984]">
                    {MIN_DISPLAY_NAME_LENGTH}–{MAX_DISPLAY_NAME_LENGTH} characters.
                    Leading and trailing whitespace is trimmed automatically.
                  </p>
                  {nameError && (
                    <p
                      role="alert"
                      className="text-[11px] text-[#F85149] font-medium"
                    >
                      {nameError}
                    </p>
                  )}
                </div>

                {/* Built-in Avatar Icon */}
                <div className="space-y-1.5">
                  <span className="block text-[12px] font-medium text-[#E6E8EB]">
                    Profile Icon (Optional)
                  </span>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {PROFILE_AVATARS.map((avatar) => {
                      const selected = formValues.avatarId === avatar.id;
                      return (
                        <button
                          key={avatar.id}
                          type="button"
                          onClick={() =>
                            setFormValues((prev) => ({
                              ...prev,
                              avatarId: avatar.id,
                            }))
                          }
                          aria-pressed={selected}
                          className={`px-2.5 py-2 rounded-[3px] border flex flex-col items-center gap-1 transition-colors ${
                            selected
                              ? 'bg-[#22272D] border-[#E6E8EB] text-[#E6E8EB]'
                              : 'bg-[#121518] border-[#30363D] text-[#9AA3AD] hover:bg-[#1C2025] hover:text-[#E6E8EB]'
                          }`}
                        >
                          <ProfileAvatarIcon
                            avatarId={avatar.id}
                            className="w-4 h-4"
                          />
                          <span className="text-[11px]">{avatar.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Preferred Language */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="onboarding-language"
                    className="block text-[12px] font-medium text-[#E6E8EB]"
                  >
                    Preferred Language
                  </label>
                  <select
                    id="onboarding-language"
                    value={formValues.preferredLanguage}
                    onChange={(e) =>
                      setFormValues((prev) => ({
                        ...prev,
                        preferredLanguage: e.target.value as 'en',
                      }))
                    }
                    className="w-full max-w-xs px-3 py-1.5 rounded-[3px] bg-[#101214] border border-[#30363D] text-[12px] text-[#E6E8EB] focus:outline-none focus:border-[#9AA3AD]"
                  >
                    {PREFERRED_LANGUAGES.map((lang) => (
                      <option key={lang.id} value={lang.id}>
                        {lang.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Supported Preferences */}
                <div className="space-y-2 pt-1 border-t border-[#262B31]">
                  <span className="block text-[12px] font-medium text-[#E6E8EB]">
                    Application Preferences
                  </span>
                  <label className="flex items-start gap-2.5 text-[12px] text-[#9AA3AD] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formValues.preferences.showPrereleasePapermc}
                      onChange={(e) =>
                        setFormValues((prev) => ({
                          ...prev,
                          preferences: {
                            ...prev.preferences,
                            showPrereleasePapermc: e.target.checked,
                          },
                        }))
                      }
                      className="mt-0.5 rounded-[2px] accent-[#9AA3AD]"
                    />
                    <span>
                      Include pre-release and RC PaperMC versions by default in
                      PaperMC Versions
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 text-[12px] text-[#9AA3AD] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formValues.preferences.compactWorkspaceDensity}
                      onChange={(e) =>
                        setFormValues((prev) => ({
                          ...prev,
                          preferences: {
                            ...prev.preferences,
                            compactWorkspaceDensity: e.target.checked,
                          },
                        }))
                      }
                      className="mt-0.5 rounded-[2px] accent-[#9AA3AD]"
                    />
                    <span>Use compact workspace spacing across panels</span>
                  </label>
                </div>

                <div className="pt-3 border-t border-[#262B31] flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setStep('welcome')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 text-[#9AA3AD]" />
                    <span>Back</span>
                  </button>

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors disabled:opacity-60"
                  >
                    <span>
                      {saving ? 'Saving...' : 'Save & Check Readiness'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            </section>
          ) : step === 'readiness' ? (
            /* Step 3: System Readiness Check */
            <section
              aria-labelledby="onboarding-readiness-heading"
              className="space-y-4"
            >
              <div className="desktop-panel rounded-[4px] p-4 space-y-1">
                <h1
                  id="onboarding-readiness-heading"
                  className="text-[16px] font-semibold text-[#E6E8EB]"
                >
                  System Readiness Check
                </h1>
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  Review your local storage, Windows environment, and optionally
                  trigger a read-only Java installation scan before entering the
                  workspace.
                </p>
              </div>

              <ReadinessPanel
                bridgeState={bridgeState}
                readinessState={readinessState}
                javaScanState={javaScanState}
                networkState={networkState}
                selectedPaperVersion={selectedPaperVersion}
                compatibilityState={compatibilityState}
                prerequisitesState={prerequisitesState}
                onScanJava={onScanJava}
                onCheckNetwork={onCheckNetwork}
                onRefreshSnapshot={onRefreshReadiness}
                onOpenJavaInstaller={onOpenJavaInstaller}
              />

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setStep('profile')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-[#9AA3AD]" />
                  <span>Back to Profile</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleContinueToSummary()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors disabled:opacity-60"
                >
                  <span>Review Summary</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </section>
          ) : (
            /* Step 4: Review Setup Summary */
            <section
              aria-labelledby="onboarding-summary-heading"
              className="desktop-panel rounded-[4px] overflow-hidden"
            >
              <div className="desktop-panel-header px-4 py-2.5 flex items-center justify-between gap-2">
                <h1
                  id="onboarding-summary-heading"
                  className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
                >
                  Review Setup Summary
                </h1>
                <span className="text-[11px] font-mono-tabular text-[#707984]">
                  Ready to finish
                </span>
              </div>

              <div className="p-4 sm:p-5 space-y-4">
                <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
                  Confirm your local profile and readiness overview below. You
                  can edit your profile or re-run readiness checks from the
                  dashboard at any time.
                </p>

                <div className="rounded-[3px] border border-[#30363D] bg-[#121518] divide-y divide-[#262B31] text-[12px]">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[#9AA3AD]">Display Name</span>
                    <span className="font-semibold text-[#E6E8EB] flex items-center gap-2">
                      <ProfileAvatarIcon
                        avatarId={formValues.avatarId}
                        className="w-3.5 h-3.5 text-[#9AA3AD]"
                      />
                      <span>{formValues.displayName}</span>
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[#9AA3AD]">Profile Icon</span>
                    <span className="text-[#E6E8EB]">
                      {formatAvatarLabel(formValues.avatarId)}
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[#9AA3AD]">Preferred Language</span>
                    <span className="text-[#E6E8EB]">
                      {formatLanguageLabel(formValues.preferredLanguage)}
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[#9AA3AD]">PaperMC Pre-releases</span>
                    <span className="font-mono-tabular text-[#E6E8EB]">
                      {formValues.preferences.showPrereleasePapermc
                        ? 'Shown by default'
                        : 'Stable releases only'}
                    </span>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[#9AA3AD]">Java Scan Status</span>
                    <span className="font-mono-tabular text-[#E6E8EB]">
                      {javaScanState.mode === 'browser-preview'
                        ? 'Desktop runtime required'
                        : javaScanState.hasScanned
                          ? `${javaSummary.verified} verified (${javaSummary.total} scanned)`
                          : 'Not checked yet'}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#262B31] flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setStep('readiness')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 text-[#9AA3AD]" />
                    <span>Back to Readiness</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleFinishSetup()}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors disabled:opacity-60"
                  >
                    <span>
                      {saving
                        ? 'Saving Profile...'
                        : 'Complete Setup & Enter Dashboard'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
};
