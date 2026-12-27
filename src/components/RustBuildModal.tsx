import React, { useEffect, useState } from 'react';
import type {
  InstalledVersionState,
  UpdateCheckResult,
  UpgradeProgressState,
} from '../utils/githubUpdater';
import { DancingHedgehog } from './DancingHedgehog';
import { SwFrame, SwKey } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';

interface RustBuildModalProps {
  open: boolean;
  onClose: () => void;
  installedVersion: InstalledVersionState;
  updateResult: UpdateCheckResult | null;
  isCheckingUpdate: boolean;
  isUpgrading: boolean;
  upgradeProgress: UpgradeProgressState | null;
  upgradeNotice: string;
  onCheckForUpdates: () => Promise<UpdateCheckResult>;
  onPerformUpgrade: (target?: UpdateCheckResult) => Promise<void>;
}


export const RustBuildModal: React.FC<RustBuildModalProps> = ({
  open,
  onClose,
  installedVersion,
  updateResult,
  isCheckingUpdate,
  isUpgrading,
  upgradeProgress,
  upgradeNotice,
  onCheckForUpdates,
  onPerformUpgrade,
}) => {
  const [hasTriggeredModalCheck, setHasTriggeredModalCheck] = useState(false);

  // Automatically check GitHub depot for the latest version when the window opens
  useEffect(() => {
    if (!open) {
      setHasTriggeredModalCheck(false);
      return;
    }
    if (!hasTriggeredModalCheck && !isCheckingUpdate && !isUpgrading) {
      setHasTriggeredModalCheck(true);
      void onCheckForUpdates();
    }
  }, [open, hasTriggeredModalCheck, isCheckingUpdate, isUpgrading, onCheckForUpdates]);

  if (!open) return null;

  const hasNewerVersion = Boolean(updateResult?.updateAvailable);

  const handleUpdateButtonClick = async () => {
    if (isUpgrading || isCheckingUpdate) return;
    if (hasNewerVersion && updateResult) {
      await onPerformUpgrade(updateResult);
      return;
    }
    const fresh = await onCheckForUpdates();
    if (fresh.updateAvailable) {
      await onPerformUpgrade(fresh);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Aérison Open-Source Software & Auto-Update"
      data-testid="about-update-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUpgrading) onClose();
      }}
    >
      <SwFrame
        label="NATIVE RUST GPUI · MULTI-PLATFORM GITHUB BUILD"
        rightSlot={
          <button
            type="button"
            aria-label="Close window"
            disabled={isUpgrading}
            onClick={onClose}
            className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer"
          >
            <KubaiIcons.Close size={18} />
          </button>
        }
        className="w-full max-w-[492px] bg-[var(--panel-bg)]"
      >
        <div className="flex flex-col items-center px-6 py-7 text-center">
          {/* Animated Dancing Hedgehog */}
          <DancingHedgehog />

          {/* Centered Software Name */}
          <h2
            data-testid="about-software-name"
            className="mt-3 font-display text-3xl font-bold tracking-tight text-[var(--ink)]"
          >
            Aérison
          </h2>

          {/* Centered OPEN-SOURCE Line Directly Under Software Name */}
          <p
            data-testid="about-opensource-label"
            className="mt-1 font-mono-tabular text-xs font-semibold tracking-[0.26em] text-[var(--signal)] uppercase"
          >
            OPEN-SOURCE
          </p>

          {/* Centered Website Link Directly Under OPEN-SOURCE */}
          <a
            href="https://www.simspirit.com"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="about-website-link"
            className="mt-1.5 font-mono-tabular text-xs text-[var(--ink-muted)] hover:text-[var(--signal)] hover:underline transition-colors"
          >
            https://www.simspirit.com
          </a>

          {/* Smallest Slow Glowing-to-Normal yomusic.top Link */}
          <a
            href="https://yomusic.top"
            target="_blank"
            rel="noopener noreferrer"
            data-testid="about-yomusic-link"
            className="yomusic-slow-glow mt-1 font-mono-tabular text-[10px] tracking-[0.14em] hover:underline"
          >
            yomusic.top
          </a>

          {/* Current Version & Automatic GitHub Update Status */}
          <div className="mt-3 flex flex-col items-center gap-1">
            <span
              data-testid="about-version-text"
              className="font-mono-tabular text-[11px] text-[var(--ink-muted)]"
            >
              v{installedVersion.version}
              {installedVersion.runNumber ? ` · build #${installedVersion.runNumber}` : ''}
            </span>

            {isCheckingUpdate && (
              <div
                data-testid="update-checking-status"
                className="inline-flex items-center gap-1.5 font-mono-tabular text-xs text-[var(--ink-muted)]"
              >
                <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-[var(--signal)] border-t-transparent" />
                <span>Checking GitHub for updates...</span>
              </div>
            )}

            {!isCheckingUpdate && hasNewerVersion && updateResult && !isUpgrading && (
              <div
                data-testid="update-available-banner"
                className="mt-1 border border-[var(--signal)]/50 bg-[rgba(var(--signal-rgb),0.1)] px-3 py-2 text-xs text-[var(--ink)]"
              >
                <div className="font-medium text-[var(--signal)]">
                  New version available: {updateResult.latestVersion}
                </div>
                {updateResult.releaseTitle && (
                  <div className="mt-0.5 text-[11px] text-[var(--ink-muted)] truncate max-w-[300px]">
                    {updateResult.releaseTitle}
                  </div>
                )}
              </div>
            )}

            {!isCheckingUpdate &&
              !hasNewerVersion &&
              updateResult?.status === 'up-to-date' &&
              !upgradeNotice && (
                <span
                  data-testid="update-uptodate-status"
                  className="font-mono-tabular text-[11px] text-[#59C9A5]"
                >
                  Up to date with latest GitHub build
                </span>
              )}

            {!isCheckingUpdate && updateResult?.status === 'error' && updateResult.errorMessage && (
              <span
                data-testid="update-error-status"
                className="font-mono-tabular text-[11px] text-[var(--ink-muted)]"
              >
                {updateResult.errorMessage}
              </span>
            )}
          </div>

          {/* Transparent Upgrade Progress Bar */}
          {isUpgrading && upgradeProgress && (
            <div data-testid="upgrade-progress-panel" className="mt-4 w-full max-w-[280px] space-y-1.5">
              <div className="h-1.5 w-full overflow-hidden bg-[var(--well-bg)] border border-[var(--hairline)]">
                <div
                  className="h-full bg-[var(--signal)] transition-all duration-300 ease-out"
                  style={{ width: `${upgradeProgress.percent}%` }}
                />
              </div>
              <div className="flex items-center justify-between font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                <span className="truncate">{upgradeProgress.stage}</span>
                <span>{upgradeProgress.percent}%</span>
              </div>
            </div>
          )}

          {!isUpgrading && upgradeNotice && (
            <p
              data-testid="upgrade-complete-notice"
              className="mt-3 font-mono-tabular text-xs text-[#59C9A5]"
            >
              {upgradeNotice}
            </p>
          )}

          {/* Centered Update / Upgrade Button */}
          <div className="mt-5 flex flex-col items-center gap-2.5">
            <SwKey
              variant="primary"
              size="md"
              data-testid="about-update-btn"
              disabled={isCheckingUpdate || isUpgrading}
              onClick={() => void handleUpdateButtonClick()}
              className="min-w-[168px]"
            >
              <KubaiIcons.Refresh
                size={15}
                className={isCheckingUpdate || isUpgrading ? 'animate-spin' : ''}
              />
              <span>
                {isUpgrading
                  ? 'Upgrading...'
                  : isCheckingUpdate
                    ? 'Checking...'
                    : hasNewerVersion
                      ? `Upgrade to ${updateResult?.latestVersion}`
                      : 'Update'}
              </span>
            </SwKey>
          </div>
        </div>
      </SwFrame>
    </div>
  );
};
