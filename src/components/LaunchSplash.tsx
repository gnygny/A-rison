import React from 'react';
import { DancingHedgehog } from './DancingHedgehog';

export type LaunchStage = 'loading' | 'revealing' | 'done';

interface LaunchSplashProps {
  stage: LaunchStage;
}

export const LaunchSplash: React.FC<LaunchSplashProps> = ({ stage }) => {
  if (stage === 'done') return null;

  const isRevealing = stage === 'revealing';

  return (
    <div
      data-testid="launch-splash"
      data-stage={stage}
      role="status"
      aria-live="polite"
      aria-label="Loading Aérison"
      className={`fixed inset-0 z-[70] flex items-center justify-center bg-transparent transition-all duration-600 ease-out ${
        isRevealing
          ? 'pointer-events-none opacity-0 scale-[1.03]'
          : 'opacity-100 scale-100'
      }`}
    >
      <div
        data-testid="launch-splash-content"
        className="launch-emblem-enter flex flex-col items-center justify-center text-center select-none"
      >
        {/* Spinning luminous glow circle orbiting around the dancing hedgehog */}
        <div
          data-testid="launch-glow-ring"
          className="relative flex h-60 w-60 sm:h-64 sm:w-64 items-center justify-center"
        >
          {/* Soft radial ambient halo (purely feathered, transparent outer edge) */}
          <div
            aria-hidden="true"
            className="launch-halo-breathe pointer-events-none absolute inset-4 rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(var(--signal-rgb), 0.16) 0%, rgba(var(--signal-rgb), 0.05) 48%, transparent 72%)',
            }}
          />

          {/* Primary & secondary spinning SVG luminous glow rings */}
          <svg
            aria-hidden="true"
            viewBox="0 0 256 256"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            <defs>
              <linearGradient id="aerison-glow-arc" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="var(--signal)" stopOpacity="0" />
                <stop offset="55%" stopColor="var(--signal)" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#FFF1D6" stopOpacity="1" />
              </linearGradient>
              <linearGradient id="aerison-glow-arc-inner" x1="100%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="var(--signal)" stopOpacity="0" />
                <stop offset="65%" stopColor="var(--signal)" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#FFD7A3" stopOpacity="0.9" />
              </linearGradient>
            </defs>

            {/* Hairline orbital guide circle */}
            <circle
              cx="128"
              cy="128"
              r="112"
              fill="none"
              stroke="rgba(var(--signal-rgb), 0.18)"
              strokeWidth="1.5"
            />

            {/* Primary spinning glow arc + luminous comet head */}
            <g className="launch-glow-ring-cw">
              <circle
                cx="128"
                cy="128"
                r="112"
                fill="none"
                stroke="url(#aerison-glow-arc)"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray="195 515"
                transform="rotate(-100 128 128)"
                className="launch-glow-stroke-primary"
              />
              <circle
                cx="240"
                cy="128"
                r="4.2"
                fill="#FFF5E4"
                className="launch-glow-spark"
              />
            </g>

            {/* Secondary counter-spinning subtle inner luminous arc */}
            <g className="launch-glow-ring-ccw">
              <circle
                cx="128"
                cy="128"
                r="101"
                fill="none"
                stroke="url(#aerison-glow-arc-inner)"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeDasharray="105 535"
                className="launch-glow-stroke-secondary"
              />
            </g>
          </svg>

          {/* Animated dancing hedgehog centered inside the spinning glow ring */}
          <DancingHedgehog
            testId="launch-dancing-hedgehog"
            className="relative z-10 h-40 w-48 sm:h-44 sm:w-52"
          />
        </div>

        {/* Software name centered directly underneath */}
        <h1
          data-testid="launch-brand-name"
          className="mt-5 font-display text-3xl sm:text-4xl font-bold tracking-[0.16em] text-[var(--ink)]"
          style={{
            textShadow: '0 0 26px rgba(var(--signal-rgb), 0.28)',
          }}
        >
          Aérison
        </h1>
      </div>
    </div>
  );
};
