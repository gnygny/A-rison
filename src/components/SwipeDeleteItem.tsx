import React, { useEffect, useRef, useState } from 'react';
import { KubaiIcons } from './KubaiIcons';

export const TRASH_VANISH_DURATION_MS = 840;
const REVEAL_ACTION_WIDTH = 82;
const FULL_SWIPE_MIN_PX = 132;
const REVEAL_SNAP_THRESHOLD = 34;
const SECOND_SWIPE_DELETE_THRESHOLD = 36;
const KEEP_SWIPE_RIGHT_THRESHOLD = 22;

interface TrashGlowBeamOverlayProps {
  testId?: string;
}

/**
 * Reusable luminous border glow-beam overlay matching the radio trash animation:
 * an outer crimson halo beam + bright inner core beam orbit around the exact card border
 * while the card transitions to transparent and disappears in place.
 */
export const TrashGlowBeamOverlay: React.FC<TrashGlowBeamOverlayProps> = ({
  testId = 'trash-delete-glow-beam',
}) => (
  <svg
    data-testid={testId}
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 z-30 h-full w-full overflow-visible"
  >
    <rect
      x="0"
      y="0"
      width="100%"
      height="100%"
      fill="none"
      stroke="#E15554"
      strokeWidth="3.5"
      strokeLinecap="round"
      pathLength={100}
      className="radio-beam-glow"
    />
    <rect
      x="0"
      y="0"
      width="100%"
      height="100%"
      fill="none"
      stroke="#FFD6D6"
      strokeWidth="1.6"
      strokeLinecap="round"
      pathLength={100}
      className="radio-beam-core"
    />
  </svg>
);

interface SwipeToDeleteRowProps {
  /** Whether Android/touch swipe-left-to-delete is active for this item. */
  enabled: boolean;
  /** True while the border glow-beam + transparent vanish animation is playing. */
  isDeleting: boolean;
  /** Accessible label for the revealed red trash button (e.g. "Delete My Playlist"). */
  deleteAriaLabel: string;
  /** Optional compact styling for pill/tab-sized items (such as playlist tabs). */
  compact?: boolean;
  /** Optional extra classes on the outer swipe container. */
  className?: string;
  /** Custom data-testid for the wrapper. */
  testId?: string;
  /** Custom data-testid for the glow beam overlay. */
  beamTestId?: string;
  /** Triggered when user clicks the revealed red Trash or swipes left to delete. */
  onRequestDelete: () => void;
  children: React.ReactNode;
}

/**
 * Android / touch swipe-left-to-delete row wrapper:
 * - Swipe left reveals a red trash strip on the right edge.
 * - Tapping the red trash button OR swiping left again (or one full swipe left) deletes the item
 *   while playing the border glow-beam + transparent vanish animation in place.
 * - Swiping right closes the red strip and keeps the item.
 */
export const SwipeToDeleteRow: React.FC<SwipeToDeleteRowProps> = ({
  enabled,
  isDeleting,
  deleteAriaLabel,
  compact = false,
  className = '',
  testId,
  beamTestId,
  onRequestDelete,
  children,
}) => {
  const revealWidth = compact ? 54 : REVEAL_ACTION_WIDTH;
  const [offsetX, setOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isRevealed, setIsRevealed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const suppressNextClickRef = useRef(false);

  const gestureRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    baseOffset: number;
    currentOffset: number;
    lock: 'none' | 'horizontal' | 'vertical';
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    baseOffset: 0,
    currentOffset: 0,
    lock: 'none',
    moved: false,
  });

  // Reset swipe offset cleanly when deletion animation starts or swipe is disabled
  useEffect(() => {
    if (isDeleting || !enabled) {
      setOffsetX(0);
      setIsRevealed(false);
      setIsDragging(false);
      gestureRef.current.active = false;
      gestureRef.current.currentOffset = 0;
    }
  }, [isDeleting, enabled]);

  const triggerDeleteWithAnimation = () => {
    setIsDragging(false);
    setIsRevealed(false);
    setOffsetX(0);
    gestureRef.current.currentOffset = 0;
    onRequestDelete();
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!enabled || isDeleting || e.touches.length !== 1) return;
    // Do not intercept touch if user tapped directly on the revealed trash button
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-testid="swipe-trash-action-btn"]')) return;

    const touch = e.touches[0];
    const base = isRevealed ? -revealWidth : 0;
    gestureRef.current = {
      active: true,
      startX: touch.clientX,
      startY: touch.clientY,
      baseOffset: base,
      currentOffset: base,
      lock: 'none',
      moved: false,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!enabled || isDeleting || !g.active || e.touches.length !== 1) return;

    const touch = e.touches[0];
    const dx = touch.clientX - g.startX;
    const dy = touch.clientY - g.startY;

    if (g.lock === 'none') {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        g.lock = 'vertical';
        g.active = false;
        return;
      }
      // Lock horizontal on leftward swipe, or rightward swipe when already revealed
      const movingLeft = dx < -8 && Math.abs(dx) > Math.abs(dy) * 1.1;
      const movingRightWhileOpen = isRevealed && dx > 8 && Math.abs(dx) > Math.abs(dy) * 1.1;
      if (movingLeft || movingRightWhileOpen) {
        g.lock = 'horizontal';
        g.moved = true;
        setIsDragging(true);
      } else {
        return;
      }
    }

    if (g.lock === 'horizontal') {
      // Prevent bubbling to outer Android left-edge nav swipe handler
      e.stopPropagation();
      const rowWidth = containerRef.current?.clientWidth || 320;
      const maxLeft = -Math.max(revealWidth + 76, Math.round(rowWidth * 0.65));
      const nextOffset = Math.max(maxLeft, Math.min(0, g.baseOffset + dx));
      g.currentOffset = nextOffset;
      setOffsetX(nextOffset);
    }
  };

  const finishGesture = () => {
    const g = gestureRef.current;
    if (!g.active) return;
    g.active = false;
    setIsDragging(false);

    if (g.lock !== 'horizontal') return;

    suppressNextClickRef.current = true;
    window.setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 260);

    const liveOffset = g.currentOffset;
    const rowWidth = containerRef.current?.clientWidth || 320;
    const revealThreshold = compact ? 24 : REVEAL_SNAP_THRESHOLD;
    const secondSwipeThreshold = compact ? 26 : SECOND_SWIPE_DELETE_THRESHOLD;
    const fullDeleteThreshold = compact
      ? Math.max(116, Math.round(rowWidth * 0.78))
      : Math.max(FULL_SWIPE_MIN_PX, Math.round(rowWidth * 0.42));

    const deltaFromBase = liveOffset - g.baseOffset;

    if (isRevealed) {
      // Moving right keeps the item
      if (deltaFromBase >= KEEP_SWIPE_RIGHT_THRESHOLD || liveOffset > -revealWidth * 0.55) {
        setIsRevealed(false);
        setOffsetX(0);
        g.currentOffset = 0;
        return;
      }
      // Moving left again deletes the item
      if (deltaFromBase <= -secondSwipeThreshold) {
        triggerDeleteWithAnimation();
        return;
      }
      // Otherwise stay cleanly snapped open showing red trash strip
      setIsRevealed(true);
      setOffsetX(-revealWidth);
      g.currentOffset = -revealWidth;
      return;
    }

    // Started closed:
    if (liveOffset <= -fullDeleteThreshold) {
      // Decisive left swipe deletes immediately with glow-beam animation
      triggerDeleteWithAnimation();
    } else if (liveOffset <= -revealThreshold) {
      // Reveal red portion at the right end with Trash button
      setIsRevealed(true);
      setOffsetX(-revealWidth);
      g.currentOffset = -revealWidth;
    } else {
      // Rightward or small movement -> keep item
      setIsRevealed(false);
      setOffsetX(0);
      g.currentOffset = 0;
    }
  };

  const cancelGesture = () => {
    const g = gestureRef.current;
    if (!g.active) return;
    g.active = false;
    g.lock = 'none';
    g.moved = false;
    setIsDragging(false);
    setOffsetX(isRevealed ? -revealWidth : 0);
    g.currentOffset = isRevealed ? -revealWidth : 0;
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressNextClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // If the red trash strip is revealed and user taps the main content (not trash), close and keep item
    if (isRevealed) {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-testid="swipe-trash-action-btn"]')) {
        e.preventDefault();
        e.stopPropagation();
        setIsRevealed(false);
        setOffsetX(0);
      }
    }
  };

  const showRedBackdrop = enabled && !isDeleting && (offsetX < -2 || isRevealed);

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      data-swipe-revealed={isRevealed ? 'true' : 'false'}
      data-deleting={isDeleting ? 'true' : 'false'}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={finishGesture}
      onTouchCancel={cancelGesture}
      onClickCapture={handleClickCapture}
      className={`relative ${isDeleting ? 'radio-trash-deleting pointer-events-none overflow-visible' : 'overflow-hidden'} ${className}`}
    >
      {/* Revealed red portion at the right end with Trash button */}
      {showRedBackdrop && (
        <div
          data-testid="swipe-trash-backdrop"
          className="absolute inset-y-0 right-0 z-0 flex items-stretch justify-end bg-[#C83539]"
          style={{ width: `${Math.max(revealWidth, Math.ceil(Math.abs(offsetX)) + 4)}px` }}
        >
          <button
            type="button"
            data-testid="swipe-trash-action-btn"
            aria-label={deleteAriaLabel}
            onClick={(e) => {
              e.stopPropagation();
              triggerDeleteWithAnimation();
            }}
            style={{ width: `${revealWidth}px` }}
            className="flex h-full shrink-0 flex-col items-center justify-center gap-0.5 bg-[#C83539] px-1.5 text-white hover:bg-[#E15554] active:bg-[#A8272B] cursor-pointer"
          >
            <KubaiIcons.Trash size={compact ? 14 : 16} />
            {!compact && (
              <span className="font-mono-tabular text-[10px] font-semibold uppercase tracking-wider">
                Trash
              </span>
            )}
          </button>
        </div>
      )}

      {/* Sliding foreground content */}
      <div
        className={`relative z-10 h-full w-full ${
          showRedBackdrop ? 'bg-[var(--panel-bg)]' : ''
        } ${isDragging ? '' : 'transition-transform duration-200 ease-out'}`}
        style={
          offsetX !== 0
            ? { transform: `translate3d(${offsetX}px, 0, 0)` }
            : undefined
        }
      >
        {children}
      </div>

      {/* Border glow-beam animation overlay during removal */}
      {isDeleting && <TrashGlowBeamOverlay testId={beamTestId} />}
    </div>
  );
};
