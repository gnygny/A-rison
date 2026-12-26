import React, { useRef, useState } from 'react';

/**
 * ScriptWizards Instrument Kit (#frame) HTML hardware control primitives:
 * - SwFrame: Precision architectural instrument chassis frame with corner registration ticks
 * - SwKey: Tactile mechanical hardware key/pad with LED bar & press travel
 * - SwKnob: Rotary machined encoder (pointer drag, touch drag, wheel & keyboard accessible)
 * - SwFader: Calibrated vertical hardware fader with recessed track & dB scale
 * - SwToggle: Mechanical hardware rocker toggle
 *
 * All controls bind strictly to CSS custom properties so all 40 color themes
 * and Transparent Player glass opacity render with crisp contrast.
 */

interface SwFrameProps {
  children: React.ReactNode;
  label?: string;
  rightSlot?: React.ReactNode;
  className?: string;
  recessed?: boolean;
}

export const SwFrame: React.FC<SwFrameProps> = ({
  children,
  label,
  rightSlot,
  className = '',
  recessed = false,
}) => {
  return (
    <section
      className={`relative border border-[var(--hairline)] ${
        recessed
          ? 'bg-[rgba(var(--well-rgb),var(--well-alpha))]'
          : 'bg-[rgba(var(--panel-rgb),var(--panel-alpha))]'
      } ${className}`}
    >
      {/* Precision machined corner registration brackets (#frame signature) */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-px -left-px h-2 w-2 border-t border-l border-[var(--hairline-strong)]"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-px -right-px h-2 w-2 border-t border-r border-[var(--hairline-strong)]"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-px -left-px h-2 w-2 border-b border-l border-[var(--hairline-strong)]"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-px -right-px h-2 w-2 border-b border-r border-[var(--hairline-strong)]"
      />

      {(label || rightSlot) && (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--hairline)] px-3.5 py-2 min-w-0">
          {label ? (
            <span className="font-mono-tabular text-[11px] font-medium tracking-[0.12em] text-[var(--ink-muted)] uppercase truncate min-w-0">
              {label}
            </span>
          ) : (
            <span />
          )}
          {rightSlot && <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>}
        </div>
      )}
      {children}
    </section>
  );
};

interface SwKeyProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  variant?: 'default' | 'primary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  led?: boolean;
}

export const SwKey: React.FC<SwKeyProps> = ({
  children,
  active = false,
  variant = 'default',
  size = 'md',
  led = false,
  className = '',
  type = 'button',
  ...rest
}) => {
  const sizeClasses = {
    sm: 'min-h-[36px] px-2.5 text-xs gap-1.5',
    md: 'min-h-[40px] px-3.5 text-xs gap-2',
    lg: 'min-h-[46px] px-5 text-sm gap-2',
    icon: 'h-[42px] w-[42px] p-0 justify-center',
  }[size];

  const variantClasses = {
    default: active
      ? 'bg-[rgba(var(--signal-rgb),0.14)] text-[var(--ink)] border-[var(--signal)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
      : 'bg-[rgba(var(--panel-rgb),0.92)] text-[var(--ink)] border-[var(--hairline)] hover:border-[var(--hairline-strong)] hover:bg-[rgba(var(--signal-rgb),0.08)]',
    primary:
      'bg-[var(--signal)] text-[var(--signal-ink)] border-[var(--signal)] hover:brightness-110 font-semibold',
    danger:
      'bg-[#2A1519]/90 text-[#F48A92] border-[#6A2D35] hover:bg-[#3A1B20] hover:border-[#9B424D]',
    ghost: active
      ? 'bg-[rgba(var(--signal-rgb),0.14)] text-[var(--signal)] border-[var(--hairline)]'
      : 'bg-transparent text-[var(--ink-muted)] border-transparent hover:bg-[rgba(var(--panel-rgb),0.65)] hover:text-[var(--ink)]',
  }[variant];

  return (
    <button
      type={type}
      className={`relative inline-flex items-center justify-center border font-medium whitespace-nowrap shrink-0 transition-all duration-150 select-none active:translate-y-[1px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--signal)] disabled:opacity-40 disabled:pointer-events-none cursor-pointer ${sizeClasses} ${variantClasses} ${className}`}
      {...rest}
    >
      {led && (
        <span
          aria-hidden="true"
          className={`absolute top-1 right-1 h-1 w-2.5 transition-colors ${
            active ? 'bg-[var(--signal)]' : 'bg-[var(--hairline)]'
          }`}
        />
      )}
      {children}
    </button>
  );
};

interface SwKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  size?: number;
  hideLabel?: boolean;
  disabled?: boolean;
  onChange: (value: number) => void;
  formatValue?: (value: number) => string;
}

export const SwKnob: React.FC<SwKnobProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  size = 54,
  hideLabel = false,
  disabled = false,
  onChange,
  formatValue,
}) => {
  const dragStartRef = useRef<{ y: number; val: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const clamped = Math.max(min, Math.min(max, value));
  const norm = (clamped - min) / Math.max(0.0001, max - min);
  const angleDeg = -135 + norm * 270;

  const commit = (raw: number) => {
    if (disabled) return;
    const stepped = Math.round(raw / step) * step;
    const bounded = Math.max(min, Math.min(max, Number(stepped.toFixed(3))));
    onChange(bounded);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { y: e.clientY, val: clamped };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragStartRef.current || disabled) return;
    const dy = dragStartRef.current.y - e.clientY;
    const range = max - min;
    commit(dragStartRef.current.val + (dy / 110) * range);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStartRef.current) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      dragStartRef.current = null;
      setDragging(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      commit(clamped + step);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      commit(clamped - step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      commit(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      commit(max);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLButtonElement>) => {
    if (disabled) return;
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    commit(clamped + dir * step);
  };

  const display = formatValue ? formatValue(clamped) : `${clamped}${unit}`;
  const r = size / 2 - 4;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const arcLen = circumference * 0.75;
  const activeLen = arcLen * norm;

  return (
    <div className={`flex flex-col items-center gap-1.5 select-none ${disabled ? 'opacity-45' : ''}`}>
      <button
        type="button"
        role="slider"
        disabled={disabled}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={clamped}
        aria-valuetext={display}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        onWheel={handleWheel}
        onDoubleClick={() => commit(min < 0 && max > 0 ? 0 : (min + max) / 2)}
        className={`relative flex items-center justify-center rounded-full touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--signal)] ${
          disabled ? 'cursor-not-allowed' : 'cursor-ns-resize'
        } ${dragging ? 'scale-[1.03]' : ''} transition-transform`}
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          {/* Recessed track arc */}
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="var(--hairline)"
            strokeWidth="2.5"
            strokeDasharray={`${arcLen} ${circumference}`}
            strokeLinecap="butt"
            transform={`rotate(135 ${cx} ${cy})`}
          />
          {/* Active signal arc */}
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="var(--signal)"
            strokeWidth="2.5"
            strokeDasharray={`${activeLen} ${circumference}`}
            strokeLinecap="butt"
            transform={`rotate(135 ${cx} ${cy})`}
          />
          {/* Machined encoder cap */}
          <circle
            cx={cx}
            cy={cy}
            r={r - 5}
            fill="var(--panel-bg)"
            stroke={dragging ? 'var(--signal)' : 'var(--hairline-strong)'}
            strokeWidth="1.2"
          />
          {/* Position indicator notch */}
          <g transform={`rotate(${angleDeg} ${cx} ${cy})`}>
            <line
              x1={cx}
              y1={cy - 4}
              x2={cx}
              y2={cy - (r - 7)}
              stroke="var(--ink)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </button>
      {!hideLabel && (
        <div className="flex flex-col items-center leading-tight">
          <span className="font-mono-tabular text-[11px] font-medium text-[var(--ink)]">{display}</span>
          <span className="text-[10px] tracking-[0.06em] text-[var(--ink-muted)] uppercase">
            {label}
          </span>
        </div>
      )}
    </div>
  );
};

interface SwFaderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  height?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}

export const SwFader: React.FC<SwFaderProps> = ({
  label,
  value,
  min,
  max,
  step = 0.5,
  height = 176,
  onChange,
  disabled = false,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const clamped = Math.max(min, Math.min(max, value));
  const norm = (clamped - min) / Math.max(0.0001, max - min);

  const updateFromClientY = (clientY: number) => {
    if (!trackRef.current || disabled) return;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const raw = min + ratio * (max - min);
    const stepped = Math.round(raw / step) * step;
    onChange(Math.max(min, Math.min(max, Number(stepped.toFixed(2)))));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    updateFromClientY(e.clientY);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(Math.min(max, Number((clamped + step).toFixed(2))));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(Math.max(min, Number((clamped - step).toFixed(2))));
    } else if (e.key === '0' || e.key === 'Home') {
      e.preventDefault();
      onChange(0);
    }
  };

  const zeroNorm = (0 - min) / (max - min);
  const fillBottom = Math.min(norm, zeroNorm) * 100;
  const fillHeight = Math.abs(norm - zeroNorm) * 100;

  return (
    <div className="flex flex-col items-center gap-2 select-none">
      <span className="font-mono-tabular text-[11px] text-[var(--ink)]">
        {clamped > 0 ? `+${clamped.toFixed(1)}` : clamped.toFixed(1)}
      </span>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={`${label} Hz equalizer gain`}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={clamped}
        aria-valuetext={`${clamped} dB`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onKeyDown={handleKeyDown}
        onDoubleClick={() => !disabled && onChange(0)}
        className={`relative flex w-9 justify-center touch-none cursor-ns-resize focus-visible:outline-2 focus-visible:outline-[var(--signal)] ${
          disabled ? 'opacity-40 cursor-not-allowed' : ''
        }`}
        style={{ height }}
      >
        {/* Calibrated dB tick marks */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-2 left-0 right-0 flex flex-col justify-between"
        >
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="flex items-center justify-between px-0.5">
              <span
                className={`h-px ${
                  idx === 2 ? 'w-2 bg-[var(--ink-muted)]' : 'w-1 bg-[var(--hairline)]'
                }`}
              />
              <span
                className={`h-px ${
                  idx === 2 ? 'w-2 bg-[var(--ink-muted)]' : 'w-1 bg-[var(--hairline)]'
                }`}
              />
            </div>
          ))}
        </div>

        {/* Recessed fader slot */}
        <div className="relative my-1 w-1.5 h-[calc(100%-8px)] bg-[var(--well-bg)] border border-[var(--hairline)]">
          <div
            className="absolute left-0 right-0 bg-[var(--signal)]"
            style={{
              bottom: `${fillBottom}%`,
              height: `${Math.max(1.5, fillHeight)}%`,
            }}
          />
        </div>

        {/* Machined fader thumb cap */}
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-6 h-3.5 bg-[var(--panel-bg)] border border-[var(--hairline-strong)] shadow-[0_2px_6px_rgba(0,0,0,0.45)] flex items-center justify-center"
          style={{ bottom: `calc(${norm * 100}% - 7px)` }}
        >
          <span className="w-3.5 h-[1.5px] bg-[var(--signal)]" />
        </div>
      </div>
      <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">{label}</span>
    </div>
  );
};

interface SwToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export const SwToggle: React.FC<SwToggleProps> = ({ label, checked, onChange }) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2.5 min-h-[40px] px-2.5 border border-[var(--hairline)] bg-[rgba(var(--panel-rgb),0.9)] hover:border-[var(--hairline-strong)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--signal)]"
    >
      <span
        className={`relative inline-flex h-4 w-8 items-center border transition-colors ${
          checked
            ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.22)]'
            : 'border-[var(--hairline-strong)] bg-[var(--well-bg)]'
        }`}
      >
        <span
          className={`inline-block h-2.5 w-3 transition-transform duration-150 ${
            checked ? 'translate-x-4 bg-[var(--signal)]' : 'translate-x-0.5 bg-[var(--ink-muted)]'
          }`}
        />
      </span>
      <span className="text-xs font-medium text-[var(--ink)] whitespace-nowrap">{label}</span>
    </button>
  );
};
