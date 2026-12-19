import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  LocalProfile,
  MAX_DISPLAY_NAME_LENGTH,
  MIN_DISPLAY_NAME_LENGTH,
  PREFERRED_LANGUAGES,
  PROFILE_AVATARS,
  ProfileFormValues,
  validateDisplayName,
} from '../lib/profile';
import { ProfileAvatarIcon } from './ProfileAvatarIcon';

interface ProfileEditorDialogProps {
  profile: LocalProfile;
  saving: boolean;
  serverError: string | null;
  storageFilePath: string;
  onSave: (values: ProfileFormValues) => Promise<boolean>;
  onClose: () => void;
}

export const ProfileEditorDialog: React.FC<ProfileEditorDialogProps> = ({
  profile,
  saving,
  serverError,
  storageFilePath,
  onSave,
  onClose,
}) => {
  const [values, setValues] = useState<ProfileFormValues>({
    displayName: profile.displayName,
    avatarId: profile.avatarId,
    preferredLanguage: profile.preferredLanguage,
    preferences: { ...profile.preferences },
  });
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const check = validateDisplayName(values.displayName);
    if (!check.valid) {
      setNameError(check.error);
      return;
    }
    setNameError(null);
    const ok = await onSave({
      ...values,
      displayName: check.normalized,
    });
    if (ok) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-profile-heading"
    >
      <div className="w-full max-w-[560px] desktop-panel rounded-[4px] overflow-hidden">
        <div className="desktop-panel-header px-4 py-2.5 flex items-center justify-between gap-2">
          <h2
            id="edit-profile-heading"
            className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
          >
            Edit Local Profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile editor"
            className="w-7 h-7 rounded-[3px] flex items-center justify-center text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#22272D] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="p-4 space-y-4">
          {serverError && (
            <p
              role="alert"
              className="px-3 py-2 rounded-[3px] bg-[#121518] border border-[#5A2D2D] text-[12px] text-[#F85149]"
            >
              {serverError}
            </p>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="edit-profile-display-name"
              className="block text-[12px] font-medium text-[#E6E8EB]"
            >
              Display Name <span className="text-[#F85149]">*</span>
            </label>
            <input
              id="edit-profile-display-name"
              type="text"
              value={values.displayName}
              maxLength={MAX_DISPLAY_NAME_LENGTH + 4}
              onChange={(e) => {
                const next = e.target.value;
                setValues((prev) => ({ ...prev, displayName: next }));
                if (nameError) {
                  const check = validateDisplayName(next);
                  setNameError(check.valid ? null : check.error);
                }
              }}
              aria-invalid={Boolean(nameError)}
              className="w-full px-3 py-1.5 rounded-[3px] bg-[#101214] border border-[#30363D] text-[13px] text-[#E6E8EB] focus:outline-none focus:border-[#9AA3AD]"
            />
            <p className="text-[11px] text-[#707984]">
              {MIN_DISPLAY_NAME_LENGTH}–{MAX_DISPLAY_NAME_LENGTH} characters. Local
              profile only (no account or password).
            </p>
            {nameError && (
              <p role="alert" className="text-[11px] text-[#F85149] font-medium">
                {nameError}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <span className="block text-[12px] font-medium text-[#E6E8EB]">
              Profile Icon
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {PROFILE_AVATARS.map((avatar) => {
                const selected = values.avatarId === avatar.id;
                return (
                  <button
                    key={avatar.id}
                    type="button"
                    onClick={() =>
                      setValues((prev) => ({ ...prev, avatarId: avatar.id }))
                    }
                    aria-pressed={selected}
                    className={`px-2 py-2 rounded-[3px] border flex flex-col items-center gap-1 transition-colors ${
                      selected
                        ? 'bg-[#22272D] border-[#E6E8EB] text-[#E6E8EB]'
                        : 'bg-[#121518] border-[#30363D] text-[#9AA3AD] hover:bg-[#1C2025] hover:text-[#E6E8EB]'
                    }`}
                  >
                    <ProfileAvatarIcon avatarId={avatar.id} className="w-4 h-4" />
                    <span className="text-[11px]">{avatar.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="edit-profile-language"
              className="block text-[12px] font-medium text-[#E6E8EB]"
            >
              Preferred Language
            </label>
            <select
              id="edit-profile-language"
              value={values.preferredLanguage}
              onChange={(e) =>
                setValues((prev) => ({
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

          <div className="space-y-2 pt-2 border-t border-[#262B31]">
            <label className="flex items-start gap-2.5 text-[12px] text-[#9AA3AD] cursor-pointer">
              <input
                type="checkbox"
                checked={values.preferences.showPrereleasePapermc}
                onChange={(e) =>
                  setValues((prev) => ({
                    ...prev,
                    preferences: {
                      ...prev.preferences,
                      showPrereleasePapermc: e.target.checked,
                    },
                  }))
                }
                className="mt-0.5 rounded-[2px] accent-[#9AA3AD]"
              />
              <span>Show pre-release and RC PaperMC versions by default</span>
            </label>
            <label className="flex items-start gap-2.5 text-[12px] text-[#9AA3AD] cursor-pointer">
              <input
                type="checkbox"
                checked={values.preferences.compactWorkspaceDensity}
                onChange={(e) =>
                  setValues((prev) => ({
                    ...prev,
                    preferences: {
                      ...prev.preferences,
                      compactWorkspaceDensity: e.target.checked,
                    },
                  }))
                }
                className="mt-0.5 rounded-[2px] accent-[#9AA3AD]"
              />
              <span>Use compact workspace spacing</span>
            </label>
          </div>

          <div className="px-3 py-2 rounded-[3px] bg-[#121518] border border-[#262B31] text-[11px] text-[#707984] space-y-0.5">
            <div>
              Profile ID:{' '}
              <span className="font-mono-tabular text-[#9AA3AD]">
                {profile.profileId}
              </span>{' '}
              · Schema v{profile.schemaVersion}
            </div>
            <div className="font-mono-tabular break-words">{storageFilePath}</div>
          </div>

          <div className="pt-2 border-t border-[#262B31] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-3.5 py-1.5 rounded-[3px] text-[12px] font-semibold bg-[#E6E8EB] hover:bg-white text-[#101214] border border-[#E6E8EB] transition-colors disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Profile Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
