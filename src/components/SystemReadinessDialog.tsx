import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import {
  JavaScanState,
  NetworkAvailabilityState,
  PaperCompatibilityState,
  PrerequisitesState,
  RuntimeBridgeState,
  SystemReadinessState,
} from '../lib/tauriBridge';
import { ReadinessPanel } from './ReadinessPanel';

interface SystemReadinessDialogProps {
  bridgeState: RuntimeBridgeState;
  readinessState: SystemReadinessState;
  javaScanState: JavaScanState;
  networkState: NetworkAvailabilityState;
  selectedPaperVersion: string | null;
  compatibilityState: PaperCompatibilityState;
  prerequisitesState?: PrerequisitesState;
  onScanJava: () => void;
  onCheckNetwork: () => void;
  onRefreshSnapshot: () => void;
  onOpenJavaInstaller?: () => void;
  onClose: () => void;
}

export const SystemReadinessDialog: React.FC<SystemReadinessDialogProps> = ({
  bridgeState,
  readinessState,
  javaScanState,
  networkState,
  selectedPaperVersion,
  compatibilityState,
  prerequisitesState,
  onScanJava,
  onCheckNetwork,
  onRefreshSnapshot,
  onOpenJavaInstaller,
  onClose,
}) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="system-readiness-dialog-heading"
    >
      <div className="w-full max-w-[780px] max-h-[90vh] flex flex-col desktop-panel rounded-[4px] overflow-hidden">
        <div className="desktop-panel-header px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2
              id="system-readiness-dialog-heading"
              className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#E6E8EB]"
            >
              System Readiness Overview
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close system readiness dialog"
            className="w-7 h-7 rounded-[3px] flex items-center justify-center text-[#9AA3AD] hover:text-[#E6E8EB] hover:bg-[#22272D] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3 bg-[#101214]">
          <p className="text-[12px] text-[#9AA3AD] leading-relaxed">
            Java scanning and PaperMC API network checks only run when you
            explicitly click their action buttons.
          </p>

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
            onRefreshSnapshot={onRefreshSnapshot}
            onOpenJavaInstaller={onOpenJavaInstaller}
          />
        </div>

        <div className="px-4 py-2.5 bg-[#171A1E] border-t border-[#30363D] flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-[3px] text-[12px] font-medium bg-[#22272D] hover:bg-[#2B313A] text-[#E6E8EB] border border-[#30363D] transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
