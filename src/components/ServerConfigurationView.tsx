import React from 'react';
import {
  AlertTriangle,
  Info,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { formatLifecycleStateLabel } from '../lib/instances';
import { WorkspaceSection } from '../lib/navigation';
import {
  PropertyUpdateItem,
  RestoreServerPropertiesResult,
  SaveServerPropertiesResult,
} from '../lib/serverConfig';
import {
  SaveInstanceStartupConfigPayload,
  SaveInstanceStartupConfigResult,
} from '../lib/startupConfig';
import {
  InstanceLifecycleStateBundle,
  ServerConfigLoadState,
  ServerConfigRestoreState,
  ServerConfigSaveState,
  ServerInstancesState,
  StartupConfigLoadState,
  StartupConfigSaveState,
} from '../lib/tauriBridge';
import { ServerConfigPanel } from './ServerConfigPanel';

export interface ServerConfigurationViewProps {
  section: WorkspaceSection;
  instancesState: ServerInstancesState;
  selectedInstanceId: string | null;
  lifecycleState?: InstanceLifecycleStateBundle;
  configState: ServerConfigLoadState;
  configSaving?: boolean;
  configRestoring?: boolean;
  configLastSaveResult?: SaveServerPropertiesResult | null;
  configLastRestoreResult?: RestoreServerPropertiesResult | null;
  configActionError?: string | null;
  startupConfigState: StartupConfigLoadState;
  startupConfigSaving?: boolean;
  startupConfigLastSaveResult?: SaveInstanceStartupConfigResult | null;
  startupConfigActionError?: string | null;
  onSelectInstance: (instanceId: string | null) => void;
  onReloadConfig: (instanceId: string) => void | Promise<void>;
  onSaveConfig: (payload: {
    instanceId: string;
    updates: PropertyUpdateItem[];
    expectedFileSha256: string | null;
    userConfirmed: boolean;
  }) => Promise<ServerConfigSaveState | void>;
  onRestoreConfigBackup: (payload: {
    instanceId: string;
    backupId: string;
    expectedFileSha256: string | null;
    userConfirmed: boolean;
  }) => Promise<ServerConfigRestoreState | void>;
  onClearConfigFeedback?: () => void;
  onConfigDirtyChange?: (dirty: boolean) => void;
  onReloadStartupConfig: (instanceId: string) => void | Promise<void>;
  onSaveStartupConfig: (
    payload: SaveInstanceStartupConfigPayload,
  ) => Promise<StartupConfigSaveState | void>;
  onClearStartupConfigFeedback?: () => void;
  onOpenInstances: () => void;
}

export const ServerConfigurationView: React.FC<ServerConfigurationViewProps> = ({
  section,
  instancesState,
  selectedInstanceId,
  lifecycleState,
  configState,
  configSaving = false,
  configRestoring = false,
  configLastSaveResult = null,
  configLastRestoreResult = null,
  configActionError = null,
  startupConfigState,
  startupConfigSaving = false,
  startupConfigLastSaveResult = null,
  startupConfigActionError = null,
  onSelectInstance,
  onReloadConfig,
  onSaveConfig,
  onRestoreConfigBackup,
  onClearConfigFeedback,
  onConfigDirtyChange,
  onReloadStartupConfig,
  onSaveStartupConfig,
  onClearStartupConfigFeedback,
  onOpenInstances,
}) => {
  const isPreview = instancesState.mode === 'browser-preview';
  const instances = instancesState.report?.instances ?? [];
  const selectedInstance =
    instances.find((item) => item.instanceId === selectedInstanceId) ??
    instances[0] ??
    null;

  const matchingLifecycle =
    selectedInstance &&
    lifecycleState?.snapshot?.instanceId === selectedInstance.instanceId
      ? lifecycleState.snapshot
      : null;

  const effectiveLifecycleState =
    matchingLifecycle?.lifecycleState ?? selectedInstance?.lifecycleState ?? null;

  const serverRunning = Boolean(
    effectiveLifecycleState &&
      (effectiveLifecycleState === 'starting' ||
        effectiveLifecycleState === 'running' ||
        effectiveLifecycleState === 'stopping'),
  );

  // Guard against briefly displaying another instance's config snapshot while switching.
  const scopedConfigState: ServerConfigLoadState =
    selectedInstance &&
    configState.snapshot &&
    configState.snapshot.instanceId !== selectedInstance.instanceId
      ? { ...configState, snapshot: null }
      : configState;

  const scopedStartupState: StartupConfigLoadState =
    selectedInstance &&
    startupConfigState.snapshot &&
    startupConfigState.snapshot.instanceId !== selectedInstance.instanceId
      ? { ...startupConfigState, snapshot: null }
      : startupConfigState;

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-[#30363D]">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-[#10B981] shrink-0" />
            <h1 className="text-[18px] font-semibold tracking-[-0.01em] text-[#E6E8EB]">
              {section.label}
            </h1>
          </div>
          <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
            {section.summary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {instances.length > 0 && (
            <label className="flex items-center gap-2 text-[12px] text-[#9AA3AD]">
              <span className="sr-only">Select server instance</span>
              <select
                aria-label="Select server instance"
                value={selectedInstance?.instanceId ?? ''}
                onChange={(e) => onSelectInstance(e.target.value || null)}
                className="px-2.5 py-1.5 rounded-[3px] bg-[#171A1E] border border-[#30363D] text-[#E6E8EB] text-[12px] max-w-[240px]"
              >
                {instances.map((item) => (
                  <option key={item.instanceId} value={item.instanceId}>
                    {item.name} ({item.minecraftVersion})
                  </option>
                ))}
              </select>
            </label>
          )}

          {selectedInstance && (
            <button
              type="button"
              disabled={isPreview || scopedConfigState.loading || scopedStartupState.loading}
              onClick={() => {
                void onReloadConfig(selectedInstance.instanceId);
                void onReloadStartupConfig(selectedInstance.instanceId);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  scopedConfigState.loading || scopedStartupState.loading
                    ? 'animate-spin'
                    : ''
                }`}
              />
              <span>Reload</span>
            </button>
          )}
        </div>
      </div>

      {isPreview && (
        <div className="rounded-[3px] border border-[#30363D] bg-[#171A1E] p-3.5 flex items-start gap-2.5 text-[12px]">
          <Info className="w-4 h-4 text-[#38BDF8] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[#E6E8EB]">
              Browser Preview Mode — Local Server Files Unavailable
            </p>
            <p className="text-[#9AA3AD] leading-relaxed">
              Reading and saving <span className="font-mono-tabular">server.properties</span>,
              configuration backups, and startup memory settings requires the Windows Tauri
              desktop app. No simulated config files are loaded here.
            </p>
          </div>
        </div>
      )}

      {!selectedInstance ? (
        <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-8 text-center space-y-3">
          <div className="w-10 h-10 rounded-[4px] bg-[#171A1E] border border-[#30363D] flex items-center justify-center mx-auto">
            <SlidersHorizontal className="w-5 h-5 text-[#707984]" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-[14px] font-semibold text-[#E6E8EB]">
              {section.emptyStateTitle}
            </h2>
            <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
              {section.emptyStateDescription}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenInstances}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[3px] text-[12px] font-semibold bg-[#10B981] hover:bg-[#059669] text-[#101214]"
          >
            <span>Go to Server Instances</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Selected instance status + impact legend */}
          <div className="rounded-[4px] border border-[#30363D] bg-[#121518] p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-[12px]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-semibold text-[#E6E8EB] truncate">
                {selectedInstance.name}
              </span>
              <span className="text-[#707984]">·</span>
              <span className="text-[#9AA3AD] font-mono-tabular">
                PaperMC {selectedInstance.minecraftVersion}
              </span>
              {effectiveLifecycleState && (
                <>
                  <span className="text-[#707984]">·</span>
                  <span className="px-2 py-0.5 rounded-[2px] border border-[#30363D] bg-[#171A1E] text-[#E6E8EB] text-[11px]">
                    {formatLifecycleStateLabel(effectiveLifecycleState)}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9AA3AD]">
              <span className="px-2 py-0.5 rounded-[2px] border border-[#30363D] bg-[#171A1E]">
                Restart required: most properties &amp; JVM flags
              </span>
              <span className="px-2 py-0.5 rounded-[2px] border border-[#30363D] bg-[#171A1E]">
                Stopped only: backup restore
              </span>
              <span className="px-2 py-0.5 rounded-[2px] border border-[#30363D] bg-[#171A1E]">
                Confirmation required: saves &amp; restores
              </span>
            </div>
          </div>

          {serverRunning && (
            <div className="rounded-[3px] border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 flex items-start gap-2 text-[12px] text-[#E6E8EB]">
              <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                This server is currently active. Changes to{' '}
                <span className="font-mono-tabular">server.properties</span> and startup
                memory settings only take effect after the next restart. Restoring a
                configuration backup requires stopping the server first.
              </p>
            </div>
          )}

          {/* Direct reuse of existing Stage 08 + Stage 09 configuration panel */}
          <ServerConfigPanel
            mode={instancesState.mode}
            instanceId={selectedInstance.instanceId}
            instanceName={selectedInstance.name}
            serverRunning={serverRunning}
            configState={scopedConfigState}
            saving={configSaving}
            restoring={configRestoring}
            lastSaveResult={configLastSaveResult}
            lastRestoreResult={configLastRestoreResult}
            actionError={configActionError}
            onReloadConfig={onReloadConfig}
            onSaveConfig={onSaveConfig}
            onRestoreBackup={onRestoreConfigBackup}
            onClearActionFeedback={onClearConfigFeedback}
            onDirtyChange={onConfigDirtyChange}
            startupState={scopedStartupState}
            startupSaving={startupConfigSaving}
            startupLastSaveResult={startupConfigLastSaveResult}
            startupActionError={startupConfigActionError}
            onReloadStartupConfig={onReloadStartupConfig}
            onSaveStartupConfig={onSaveStartupConfig}
            onClearStartupFeedback={onClearStartupConfigFeedback}
          />
        </div>
      )}
    </div>
  );
};
