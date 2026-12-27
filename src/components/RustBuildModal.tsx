import React, { useEffect, useState } from 'react';
import {
  GITHUB_ACTIONS_URL,
  isSafeGitHubUrl,
  type InstalledVersionState,
  type UpdateCheckResult,
  type UpgradeProgressState,
} from '../utils/githubUpdater';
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

const DancingHedgehogGraphic: React.FC = () => (
  <div
    data-testid="dancing-hedgehog-animation"
    className="relative mx-auto flex h-44 w-56 items-center justify-center select-none"
    aria-label="Animated dancing hedgehog listening to music"
  >
    <svg
      viewBox="0 0 220 176"
      className="h-full w-full overflow-visible"
      role="img"
      aria-label="Dancing hedgehog"
    >
      {/* Subtle floor bounce shadow */}
      <ellipse
        cx="110"
        cy="160"
        rx="44"
        ry="8"
        fill="rgba(0,0,0,0.55)"
        className="hedgehog-shadow"
      />

      {/* Floating musical notes */}
      <g className="hedgehog-note-1" fill="var(--signal)">
        <path d="M40 52v-18l12-3v15.5a4 4 0 1 1-2.4-3.6V34.6l-7.2 1.8V52a4 4 0 1 1-2.4-3.6z" />
      </g>
      <g className="hedgehog-note-2" fill="var(--signal)">
        <path d="M172 44v-16l10-2.5v13.5a3.6 3.6 0 1 1-2.2-3.2v-7.5l-5.6 1.4V44a3.6 3.6 0 1 1-2.2-3.2z" />
      </g>

      {/* Main bouncing/swaying hedgehog body */}
      <g className="hedgehog-body-dance">
        {/* Back spiky quills crown */}
        <g className="hedgehog-quills">
          <path
            d="M52 104 L41 88 L56 84 L48 64 L68 68 L68 46 L86 58 L95 36 L110 52 L125 36 L134 58 L152 46 L152 68 L172 64 L164 84 L179 88 L168 104 L176 122 L158 128 L158 140 L62 140 L62 128 L44 122 Z"
            fill="#4A3528"
            stroke="#2D1E16"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Inner quill highlights */}
          <path
            d="M64 82 L58 68 L74 72 L78 55 L92 64 L103 48 L110 60 L117 48 L128 64 L142 55 L146 72 L162 68 L156 82"
            fill="none"
            stroke="#7A5B47"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Studio headphones band & signal-orange earcups */}
        <path
          d="M68 82 C68 50, 152 50, 152 82"
          fill="none"
          stroke="#252A34"
          strokeWidth="6.5"
          strokeLinecap="round"
        />
        <path
          d="M72 80 C72 54, 148 54, 148 80"
          fill="none"
          stroke="#596274"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <rect
          x="59"
          y="76"
          width="13"
          height="22"
          rx="5"
          fill="var(--signal)"
          stroke="#1A1D24"
          strokeWidth="2"
        />
        <rect
          x="148"
          y="76"
          width="13"
          height="22"
          rx="5"
          fill="var(--signal)"
          stroke="#1A1D24"
          strokeWidth="2"
        />

        {/* Little round ears peeking beside headphones */}
        <circle cx="77" cy="74" r="8" fill="#D9B89C" stroke="#4A3528" strokeWidth="2" />
        <circle cx="77" cy="74" r="4" fill="#F0B7A4" />
        <circle cx="143" cy="74" r="8" fill="#D9B89C" stroke="#4A3528" strokeWidth="2" />
        <circle cx="143" cy="74" r="4" fill="#F0B7A4" />

        {/* Rounded warm cream belly & face */}
        <ellipse
          cx="110"
          cy="108"
          rx="41"
          ry="37"
          fill="#E8CFB8"
          stroke="#4A3528"
          strokeWidth="2.2"
        />
        <ellipse cx="110" cy="120" rx="28" ry="22" fill="#F4E3D2" />

        {/* Expressive eyes with periodic blink */}
        <g className="hedgehog-eye">
          <circle cx="94" cy="95" r="4.8" fill="#181A20" />
          <circle cx="92.6" cy="93.3" r="1.6" fill="#FFFFFF" />
        </g>
        <g className="hedgehog-eye">
          <circle cx="126" cy="95" r="4.8" fill="#181A20" />
          <circle cx="124.6" cy="93.3" r="1.6" fill="#FFFFFF" />
        </g>

        {/* Warm rosy cheeks */}
        <ellipse cx="83" cy="103" rx="5.5" ry="3.2" fill="#E88B84" opacity="0.65" />
        <ellipse cx="137" cy="103" rx="5.5" ry="3.2" fill="#E88B84" opacity="0.65" />

        {/* Cute pointed snout & shiny nose + happy smile */}
        <path
          d="M103 102 Q110 97 117 102 Q114 111 110 112 Q106 111 103 102 Z"
          fill="#D6B192"
        />
        <ellipse cx="110" cy="103" rx="4.5" ry="3.4" fill="#231915" />
        <ellipse cx="108.8" cy="102" rx="1.4" ry="0.9" fill="#FFFFFF" opacity="0.8" />
        <path
          d="M104 112 Q110 118 116 112"
          fill="none"
          stroke="#4A3528"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {/* Dancing front paws pumping alternately */}
        <g className="hedgehog-paw-l">
          <ellipse
            cx="69"
            cy="115"
            rx="10"
            ry="6.5"
            fill="#D8B394"
            stroke="#4A3528"
            strokeWidth="2"
          />
        </g>
        <g className="hedgehog-paw-r">
          <ellipse
            cx="151"
            cy="115"
            rx="10"
            ry="6.5"
            fill="#D8B394"
            stroke="#4A3528"
            strokeWidth="2"
          />
        </g>

        {/* Tapping dancing feet */}
        <g className="hedgehog-foot-l">
          <ellipse
            cx="91"
            cy="146"
            rx="11"
            ry="6.5"
            fill="#C99F7C"
            stroke="#4A3528"
            strokeWidth="2"
          />
        </g>
        <g className="hedgehog-foot-r">
          <ellipse
            cx="129"
            cy="146"
            rx="11"
            ry="6.5"
            fill="#C99F7C"
            stroke="#4A3528"
            strokeWidth="2"
          />
        </g>
      </g>
    </svg>
  </div>
);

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
  const safeActionsUrl = isSafeGitHubUrl(updateResult?.actionsUrl)
    ? updateResult!.actionsUrl
    : GITHUB_ACTIONS_URL;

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
          <DancingHedgehogGraphic />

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

            <a
              href={safeActionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="github-actions-repo-link"
              className="font-mono-tabular text-[10px] text-[var(--ink-muted)] hover:text-[var(--signal)] hover:underline"
            >
              github.com/gnygny/A-rison/actions
            </a>
          </div>
        </div>
      </SwFrame>
    </div>
  );
};
