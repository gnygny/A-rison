import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AutoDjConfig,
  CrossfadeCurve,
  DeckTelemetry,
  PlayerSortBy,
  RadioStation,
  Track,
  WindowSizeMode,
} from '../types/audio';
import { formatAudioQuality, formatDuration, sortAndFilterTracks } from '../utils/audioLogic';
import { SwFrame, SwKey, SwKnob, SwToggle } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';
import { SwipeToDeleteRow, TRASH_VANISH_DURATION_MS } from './SwipeDeleteItem';

interface PlayerStageViewProps {
  currentTrack: Track | null;
  currentRadio: RadioStation | null;
  nextTrack: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: boolean;
  autoGainEnabled: boolean;
  autoGainDb: number;
  lovedTrackIds: string[];
  autoDj: AutoDjConfig;
  deckTelemetry: DeckTelemetry;
  statusNote: string;
  windowSize: WindowSizeMode;
  getFrequencyData: (buf: Uint8Array<ArrayBuffer>) => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onToggleAutoGain: (enabled: boolean) => void;
  onToggleLoveTrack: (trackId: string) => void;
  onAutoDjChange: (next: AutoDjConfig) => void;
  onInstantBlendNext: () => void;
  onOpenFilesDialog: () => void;
  queueTracks: Track[];
  onPlayTrack: (track: Track) => void;
  onRemoveTracksFromPlayer: (trackIds: string[]) => void;
  swipeToDeleteEnabled?: boolean;
}

const CURVE_OPTIONS: { id: CrossfadeCurve; label: string }[] = [
  { id: 'equal-power', label: 'Equal Power' },
  { id: 'bass-swap', label: 'Bass Swap' },
  { id: 'filter-sweep', label: 'Filter Sweep' },
  { id: 'linear', label: 'Linear' },
];

const SORT_OPTIONS: { id: PlayerSortBy; label: string }[] = [
  { id: 'default', label: 'Queue' },
  { id: 'artist', label: 'Artist' },
  { id: 'album', label: 'Album' },
  { id: 'title', label: 'Tracks' },
];

export const PlayerStageView: React.FC<PlayerStageViewProps> = ({
  currentTrack,
  currentRadio,
  nextTrack,
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  shuffle,
  repeat,
  autoGainEnabled,
  autoGainDb,
  lovedTrackIds,
  autoDj,
  deckTelemetry,
  statusNote,
  windowSize,
  getFrequencyData,
  onTogglePlay,
  onStop,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onToggleRepeat,
  onToggleAutoGain,
  onToggleLoveTrack,
  onAutoDjChange,
  onInstantBlendNext,
  onOpenFilesDialog,
  queueTracks,
  onPlayTrack,
  onRemoveTracksFromPlayer,
  swipeToDeleteEnabled = false,
}) => {
  const [playerSearch, setPlayerSearch] = useState('');
  const [sortBy, setSortBy] = useState<PlayerSortBy>('default');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([]);
  const [deletingTrackIds, setDeletingTrackIds] = useState<string[]>([]);
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [draggingTrackIds, setDraggingTrackIds] = useState<string[]>([]);
  const [isTrashOver, setIsTrashOver] = useState(false);
  const stageScrollRef = useRef<HTMLDivElement | null>(null);
  const deleteTimersRef = useRef<number[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressRef = useRef({ currentTime, duration, isPlaying, isRadio: Boolean(currentRadio) });
  progressRef.current = { currentTime, duration, isPlaying, isRadio: Boolean(currentRadio) };

  useEffect(() => {
    return () => {
      deleteTimersRef.current.forEach((id) => window.clearTimeout(id));
      deleteTimersRef.current = [];
    };
  }, []);

  const visibleTracks = useMemo(
    () => sortAndFilterTracks(queueTracks, playerSearch, sortBy),
    [queueTracks, playerSearch, sortBy]
  );

  // Clean up any stale selected IDs when queue updates
  useEffect(() => {
    const valid = new Set(queueTracks.map((t) => t.id));
    setSelectedTrackIds((prev) => {
      const filtered = prev.filter((id) => valid.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
    if (queueTracks.length === 0) {
      setSelectionMode(false);
    }
  }, [queueTracks]);

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedTrackIds([]);
    setLastSelectedIdx(null);
  };

  const toggleTrackSelection = (trackId: string, idx: number, shiftKey: boolean) => {
    if (shiftKey && lastSelectedIdx !== null) {
      const start = Math.min(lastSelectedIdx, idx);
      const end = Math.max(lastSelectedIdx, idx);
      const rangeIds = visibleTracks.slice(start, end + 1).map((t) => t.id);
      setSelectedTrackIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
    } else {
      setSelectedTrackIds((prev) =>
        prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId]
      );
      setLastSelectedIdx(idx);
    }
  };

  const animateAndRemoveTracks = (ids: string[], exitSelAfter = false) => {
    const unique = Array.from(new Set(ids)).filter(
      (id) => Boolean(id) && !deletingTrackIds.includes(id)
    );
    if (unique.length === 0) return;

    const removeSet = new Set(unique);
    setDeletingTrackIds((prev) => Array.from(new Set([...prev, ...unique])));
    setSelectedTrackIds((prev) => prev.filter((id) => !removeSet.has(id)));
    if (exitSelAfter) {
      exitSelectionMode();
    }

    const timerId = window.setTimeout(() => {
      deleteTimersRef.current = deleteTimersRef.current.filter((t) => t !== timerId);
      const savedScrollTop = stageScrollRef.current?.scrollTop ?? null;
      onRemoveTracksFromPlayer(unique);
      setDeletingTrackIds((prev) => prev.filter((id) => !removeSet.has(id)));
      if (savedScrollTop !== null) {
        window.requestAnimationFrame(() => {
          if (stageScrollRef.current) {
            stageScrollRef.current.scrollTop = savedScrollTop;
          }
        });
      }
    }, TRASH_VANISH_DURATION_MS);
    deleteTimersRef.current.push(timerId);
  };

  const handleDeleteSelected = () => {
    if (selectedTrackIds.length === 0) return;
    animateAndRemoveTracks(selectedTrackIds, true);
  };

  const handleTrashButtonClick = () => {
    if (!selectionMode) {
      if (visibleTracks.length === 0) return;
      setSelectionMode(true);
      setSelectedTrackIds([]);
      setLastSelectedIdx(null);
      return;
    }
    if (selectedTrackIds.length > 0) {
      handleDeleteSelected();
    } else {
      exitSelectionMode();
    }
  };

  const handleDropOnTrash = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsTrashOver(false);
    let idsToRemove = draggingTrackIds;
    if (idsToRemove.length === 0) {
      try {
        const raw = e.dataTransfer.getData('application/x-aerison-track-ids');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) idsToRemove = parsed;
        }
      } catch {
        // ignore parse failure
      }
    }
    if (idsToRemove.length > 0) {
      animateAndRemoveTracks(idsToRemove, false);
    }
    setDraggingTrackIds([]);
  };

  const isCurrentLoved = Boolean(currentTrack && !currentRadio && lovedTrackIds.includes(currentTrack.id));

  // Real-time FFT spectrum & waveform display
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bins = new Uint8Array(new ArrayBuffer(128));
    let rafId = 0;
    let phase = 0;

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(120, Math.floor(rect.width));
      const h = Math.max(56, Math.floor(rect.height));

      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const cs = getComputedStyle(document.documentElement);
      const signalColor = cs.getPropertyValue('--signal').trim() || '#F26419';
      const signalRgb = cs.getPropertyValue('--signal-rgb').trim() || '242, 100, 25';
      const inkColor = cs.getPropertyValue('--ink').trim() || '#ECEAE4';
      const hairlineColor = cs.getPropertyValue('--hairline').trim() || '#2A313E';

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Subtle architectural grid lines inside spectrum well
      ctx.strokeStyle = 'rgba(128, 136, 152, 0.24)';
      ctx.lineWidth = 1;
      for (let row = 1; row <= 3; row++) {
        const y = Math.round((h / 4) * row) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      getFrequencyData(bins);
      const { currentTime: ct, duration: dur, isPlaying: playing, isRadio } = progressRef.current;
      const playheadRatio = isRadio ? 1 : dur > 0 ? Math.min(1, ct / dur) : 0;

      const barCount = Math.min(72, Math.max(36, Math.floor(w / 9)));
      const gap = 3;
      const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);

      if (playing) phase += 0.04;

      for (let i = 0; i < barCount; i++) {
        const binIdx = Math.floor((i / barCount) * 64);
        const liveVal = bins[binIdx] / 255;
        const contour =
          0.18 +
          0.28 * Math.abs(Math.sin(i * 0.34 + 1.1)) +
          0.16 * Math.abs(Math.cos(i * 0.72));
        const idlePulse = playing ? 0.06 * Math.sin(phase + i * 0.25) : 0;
        const energy = Math.min(
          0.96,
          Math.max(0.08, liveVal > 0.02 ? liveVal * 0.92 : contour * 0.6 + idlePulse)
        );

        const barH = Math.max(4, energy * (h - 14));
        const x = i * (barW + gap);
        const y = h - barH - 6;
        const barRatio = i / barCount;

        ctx.fillStyle =
          barRatio <= playheadRatio
            ? playing
              ? signalColor
              : `rgba(${signalRgb}, 0.62)`
            : hairlineColor;
        ctx.fillRect(x, y, barW, barH);

        if (playing && liveVal > 0.35) {
          ctx.fillStyle = inkColor;
          ctx.fillRect(x, Math.max(3, y - 3), barW, 1.5);
        }
      }

      // Playhead hairline
      if (!isRadio && dur > 0) {
        const px = Math.round(playheadRatio * w) + 0.5;
        ctx.strokeStyle = inkColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, h);
        ctx.stroke();
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [getFrequencyData]);

  const handleScrub = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (currentRadio || duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * duration);
  };

  const title = currentRadio ? currentRadio.name : currentTrack?.title ?? 'No Audio Loaded';
  const subtitle = currentRadio
    ? `${currentRadio.city}, ${currentRadio.countryName}`
    : currentTrack
      ? `${currentTrack.artist} · ${currentTrack.album}`
      : 'Drop FLAC, OGG, MP3, or WAV files anywhere';

  const trackQuality = currentTrack ? formatAudioQuality(currentTrack) : null;
  const formatLine = currentRadio
    ? `${currentRadio.protocol} · ${currentRadio.codec} · ${currentRadio.bitrate} kbps · ${currentRadio.genre}`
    : trackQuality && currentTrack
      ? `${trackQuality.detailed} · ${currentTrack.style}`
      : 'Ready for local audio or radio stream';

  const isCompact = windowSize === 'compact';

  return (
    <div ref={stageScrollRef} className="flex h-full flex-col gap-3 overflow-y-auto p-3 sm:p-5">
      {/* Primary Stage Deck */}
      <SwFrame
        label={currentRadio ? 'LIVE BROADCAST RECEIVER' : `MASTER DECK ${deckTelemetry.activeDeck}`}
        rightSlot={
          <div className="flex items-center gap-2.5 font-mono-tabular text-[11px] text-[var(--ink-muted)]">
            {currentTrack && !currentRadio && trackQuality && (
              <>
                <span data-testid="player-quality-kbps" className="text-[var(--signal)] font-medium">
                  {trackQuality.tier} · {currentTrack.bitrateKbps} kbps
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--ink)]">{currentTrack.bpm} BPM</span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="hidden sm:inline">KEY {currentTrack.musicalKey}</span>
              </>
            )}
            {currentRadio && (
              <span data-testid="player-quality-kbps" className="text-[var(--signal)] font-medium">
                {currentRadio.codec} · {currentRadio.bitrate} kbps · LIVE
              </span>
            )}
          </div>
        }
        className="p-3.5 sm:p-5"
      >
        <div
          className={`grid gap-5 ${
            isCompact ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-[200px_1fr]'
          } items-center`}
        >
          {/* Album Cover (Embedded from file or fetched online) */}
          <div className="relative aspect-square w-36 sm:w-44 lg:w-full max-w-[210px] mx-auto lg:mx-0 border border-[var(--hairline)] bg-[var(--well-bg)] overflow-hidden shrink-0 group">
            {currentTrack?.coverUrl && !currentRadio ? (
              <img
                src={currentTrack.coverUrl}
                alt={`${currentTrack.album} cover artwork`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-4 text-center">
                <KubaiIcons.Radio size={44} className="text-[var(--signal)]" />
                <span className="font-mono-tabular text-xs text-[var(--ink)]">
                  {currentRadio ? `${currentRadio.bitrate} KBPS` : 'AÉRISON DECK'}
                </span>
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {currentRadio ? currentRadio.protocol : 'FLAC · OGG · MP3 · WAV'}
                </span>
              </div>
            )}
          </div>

          {/* Track Meta, Waveform & Hardware Transport */}
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex items-start justify-between gap-3 min-w-0">
              <div className="min-w-0">
                <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--ink)] truncate">
                  {title}
                </h1>
                <p className="mt-1 text-sm text-[var(--ink-muted)] truncate">{subtitle}</p>
                <p className="mt-1.5 font-mono-tabular text-xs text-[var(--ink-muted)] truncate">
                  {currentRadio?.icyTitle ? `${currentRadio.icyTitle} · ${formatLine}` : formatLine}
                </p>
                {statusNote && (
                  <p className="mt-1 font-mono-tabular text-[11px] text-[var(--signal)] truncate">
                    {statusNote}
                  </p>
                )}
              </div>

              {/* Love Track -> Quantum-Resistant Encrypted Vault Toggle */}
              {currentTrack && !currentRadio && (
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <SwKey
                    size="icon"
                    active={isCurrentLoved}
                    led
                    data-testid="player-love-button"
                    aria-label={isCurrentLoved ? 'Remove track from Loved encrypted vault' : 'Love track and save to quantum-resistant encrypted vault'}
                    title={isCurrentLoved ? 'Loved (Saved in AES-256-GCM PQ Vault)' : 'Love track (Save to Quantum-Resistant Vault)'}
                    onClick={() => onToggleLoveTrack(currentTrack.id)}
                  >
                    {isCurrentLoved ? (
                      <KubaiIcons.HeartFilled size={18} />
                    ) : (
                      <KubaiIcons.Heart size={18} />
                    )}
                  </SwKey>
                  {isCurrentLoved && (
                    <span className="inline-flex items-center gap-1 font-mono-tabular text-[10px] text-[var(--signal)]">
                      <KubaiIcons.LockShield size={11} />
                      <span>PQ VAULT</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Interactive Spectrum & Waveform Well */}
            <div className="border border-[var(--hairline)] bg-[rgba(var(--well-rgb),var(--well-alpha))] p-2">
              <canvas
                ref={canvasRef}
                data-testid="spectrum-canvas"
                onPointerDown={handleScrub}
                aria-label="Audio waveform and playback scrubber"
                className={`block h-20 sm:h-24 w-full ${currentRadio ? 'cursor-default' : 'cursor-pointer'}`}
              />
              <div className="mt-1.5 flex items-center justify-between font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                <span>{currentRadio ? 'STREAMING' : formatDuration(currentTime)}</span>
                <span>
                  {currentRadio
                    ? `${currentRadio.codec} · ${currentRadio.bitrate} kbps`
                    : `${formatDuration(duration)} · ${currentTrack?.bitrateKbps ?? 0} kbps${
                        autoGainEnabled
                          ? ` · GAIN ${autoGainDb >= 0 ? `+${autoGainDb.toFixed(1)}` : autoGainDb.toFixed(1)} dB`
                          : ''
                      }`}
                </span>
              </div>
            </div>

            {/* ScriptWizards Instrument Kit Command Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <SwKey
                  size="icon"
                  active={shuffle}
                  led
                  aria-label="Toggle shuffle"
                  onClick={onToggleShuffle}
                >
                  <KubaiIcons.Shuffle size={18} />
                </SwKey>
                <SwKey size="icon" aria-label="Previous track" onClick={onPrev}>
                  <KubaiIcons.Prev size={18} />
                </SwKey>
                <SwKey
                  variant="primary"
                  size="lg"
                  aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
                  onClick={onTogglePlay}
                  className="min-w-[116px]"
                >
                  {isPlaying ? <KubaiIcons.Pause size={18} /> : <KubaiIcons.Play size={18} />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </SwKey>
                <SwKey size="icon" aria-label="Stop playback" onClick={onStop}>
                  <KubaiIcons.Stop size={17} />
                </SwKey>
                <SwKey size="icon" aria-label="Next track" onClick={onNext}>
                  <KubaiIcons.Next size={18} />
                </SwKey>
                <SwKey
                  size="icon"
                  active={repeat}
                  led
                  aria-label="Toggle repeat"
                  onClick={onToggleRepeat}
                >
                  <KubaiIcons.Repeat size={18} />
                </SwKey>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Auto-Gain Uniform Loudness Normalizer (-14 LUFS) */}
                <div className="flex items-center gap-1.5" data-testid="player-autogain-control">
                  <SwToggle
                    label="Auto-Gain"
                    checked={autoGainEnabled}
                    onChange={onToggleAutoGain}
                  />
                  {autoGainEnabled && (
                    <span
                      data-testid="autogain-readout"
                      className="hidden xl:inline font-mono-tabular text-[11px] text-[var(--signal)]"
                    >
                      {autoGainDb >= 0 ? `+${autoGainDb.toFixed(1)}` : autoGainDb.toFixed(1)} dB
                    </span>
                  )}
                </div>

                <SwKey
                  size="icon"
                  active={muted}
                  aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                  onClick={onToggleMute}
                >
                  {muted ? <KubaiIcons.VolumeMute size={18} /> : <KubaiIcons.Volume size={18} />}
                </SwKey>
                <SwKnob
                  label="Gain"
                  value={Math.round(volume * 100)}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  size={50}
                  onChange={(v) => onVolumeChange(v / 100)}
                />
                <SwKey
                  size="sm"
                  aria-label="Import local audio files"
                  onClick={onOpenFilesDialog}
                >
                  <KubaiIcons.Import size={16} />
                  <span className="hidden sm:inline">Load Audio</span>
                </SwKey>
              </div>
            </div>
          </div>
        </div>
      </SwFrame>

      {/* Automatic DJ Instant Transitions Module */}
      <SwFrame
        label="AUTOMATIC DJ · BEAT-AWARE TRANSITIONS"
        rightSlot={
          <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
            {deckTelemetry.isTransitioning
              ? `BLENDING ${Math.round(deckTelemetry.transitionProgress * 100)}% · PITCH ${(
                  deckTelemetry.pitchRatio * 100
                ).toFixed(1)}%`
              : nextTrack
                ? `CUE NEXT: ${nextTrack.title} (${nextTrack.bpm} BPM)`
                : 'QUEUE SINGLE TRACK'}
          </span>
        }
        className="p-3.5 sm:p-4"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <SwToggle
              label="Auto-DJ"
              checked={autoDj.enabled}
              onChange={(enabled) => onAutoDjChange({ ...autoDj, enabled })}
            />
            <SwToggle
              label="Beat Sync"
              checked={autoDj.beatSync}
              onChange={(beatSync) => onAutoDjChange({ ...autoDj, beatSync })}
            />

            {/* Transition Curve Segmented Buttons */}
            <div className="flex flex-wrap items-center gap-1 border border-[var(--hairline)] bg-[var(--well-bg)] p-1">
              {CURVE_OPTIONS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onAutoDjChange({ ...autoDj, curve: c.id })}
                  className={`min-h-[32px] px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    autoDj.curve === c.id
                      ? 'bg-[rgba(var(--signal-rgb),0.18)] text-[var(--signal)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <SwKnob
              label="Fade"
              value={autoDj.crossfadeSeconds}
              min={2}
              max={16}
              step={1}
              unit="s"
              size={48}
              onChange={(crossfadeSeconds) => onAutoDjChange({ ...autoDj, crossfadeSeconds })}
            />

            {/* Live Crossfader Deck Bridge */}
            <div className="flex min-w-[140px] flex-col gap-1.5">
              <div className="flex justify-between font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                <span className={deckTelemetry.activeDeck === 'A' ? 'text-[var(--signal)]' : ''}>
                  DECK A
                </span>
                <span>XFADE</span>
                <span className={deckTelemetry.activeDeck === 'B' ? 'text-[var(--signal)]' : ''}>
                  DECK B
                </span>
              </div>
              <div className="relative h-2.5 w-full border border-[var(--hairline)] bg-[var(--well-bg)]">
                <div
                  className="absolute top-0 bottom-0 w-3 bg-[var(--signal)] transition-all duration-150"
                  style={{
                    left: deckTelemetry.isTransitioning
                      ? `calc(${
                          (deckTelemetry.activeDeck === 'B'
                            ? deckTelemetry.transitionProgress
                            : 1 - deckTelemetry.transitionProgress) * 100
                        }% - 6px)`
                      : deckTelemetry.activeDeck === 'A'
                        ? '0%'
                        : 'calc(100% - 12px)',
                  }}
                />
              </div>
            </div>

            <SwKey
              variant="default"
              active={deckTelemetry.isTransitioning}
              led
              disabled={!nextTrack}
              aria-label="Instant DJ blend to next track"
              onClick={onInstantBlendNext}
            >
              <KubaiIcons.Crossfade size={17} />
              <span>Blend Next</span>
            </SwKey>
          </div>
        </div>
      </SwFrame>

      {/* Queue & Track Browser with Click-to-Play by default, Selection via Trash / Select All & Drag-to-Trash */}
      <SwFrame
        label={
          selectionMode
            ? 'TRACK BROWSER & QUEUE · SELECTION MODE · PLAYER ONLY'
            : 'TRACK BROWSER & QUEUE · CLICK TO PLAY · DRAG TO TRASH'
        }
        rightSlot={
          <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
            {selectionMode
              ? `${selectedTrackIds.length} SELECTED · `
              : ''}
            {visibleTracks.length} / {queueTracks.length} TRACKS
          </span>
        }
        className="p-3"
      >
        {/* Search, Sort, Select All & Trash Button / Drop Zone Controls */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex flex-1 min-w-[180px] max-w-sm items-center">
            <KubaiIcons.Search
              size={15}
              className="pointer-events-none absolute left-2.5 text-[var(--ink-muted)]"
            />
            <input
              type="search"
              data-testid="player-search-input"
              value={playerSearch}
              onChange={(e) => setPlayerSearch(e.target.value)}
              placeholder="Search tracks, artists, albums..."
              aria-label="Search tracks in player"
              className="w-full border border-[var(--hairline)] bg-[var(--well-bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Select All / Selection Mode Controls */}
            {visibleTracks.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="player-select-all-btn"
                  onClick={() => {
                    if (selectionMode && selectedTrackIds.length >= visibleTracks.length) {
                      setSelectedTrackIds([]);
                    } else {
                      setSelectionMode(true);
                      setSelectedTrackIds(visibleTracks.map((t) => t.id));
                    }
                  }}
                  className="border border-[var(--hairline)] bg-[var(--well-bg)] px-2 py-1 font-mono-tabular text-[11px] text-[var(--ink-muted)] hover:border-[var(--hairline-strong)] hover:text-[var(--ink)] cursor-pointer"
                >
                  {selectionMode && selectedTrackIds.length >= visibleTracks.length
                    ? 'Clear Sel'
                    : 'Select All'}
                </button>
                {selectionMode && (
                  <button
                    type="button"
                    data-testid="player-exit-selection-btn"
                    onClick={exitSelectionMode}
                    className="border border-[var(--hairline)] bg-[var(--well-bg)] px-2 py-1 font-mono-tabular text-[11px] text-[var(--ink-muted)] hover:border-[var(--hairline-strong)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    Done
                  </button>
                )}
              </div>
            )}

            {/* Trash Button & Drag-and-Drop Zone (opens selection on click, or deletes selected/dropped tracks from player only) */}
            <button
              type="button"
              data-testid="player-trash-zone"
              aria-pressed={selectionMode}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setIsTrashOver(true);
              }}
              onDragLeave={() => setIsTrashOver(false)}
              onDrop={handleDropOnTrash}
              onClick={handleTrashButtonClick}
              title={
                selectionMode
                  ? selectedTrackIds.length > 0
                    ? 'Remove selected track(s) from player only — audio files on any drive are never deleted'
                    : 'Click to exit selection mode, or drop tracks here to remove from player only'
                  : 'Open selection to remove tracks from player only, or drop track(s) here — drive files are never deleted'
              }
              className={`inline-flex items-center gap-1.5 border border-dashed px-2.5 py-1 font-mono-tabular text-[11px] transition-colors cursor-pointer ${
                isTrashOver
                  ? 'border-[#E15554] bg-[#E15554]/20 text-[#F18B8B]'
                  : selectionMode
                    ? 'border-[#E15554]/75 bg-[#E15554]/14 text-[#F18B8B]'
                    : 'border-[var(--hairline-strong)] bg-[var(--well-bg)] text-[var(--ink-muted)] hover:border-[#E15554]/60 hover:text-[#F18B8B]'
              }`}
            >
              <KubaiIcons.Trash size={13} />
              <span>
                {isTrashOver
                  ? `Drop ${Math.max(1, draggingTrackIds.length)} to remove`
                  : selectionMode
                    ? selectedTrackIds.length > 0
                      ? `Trash (${selectedTrackIds.length})`
                      : 'Select to Trash'
                    : 'Trash'}
              </span>
            </button>

            <div
              className="flex flex-wrap items-center gap-1 border border-[var(--hairline)] bg-[var(--well-bg)] p-1"
              role="group"
              aria-label="Sort player tracks"
            >
              <KubaiIcons.SortAlpha size={14} className="mx-1.5 text-[var(--ink-muted)]" />
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`player-sort-${opt.id}`}
                  onClick={() => setSortBy(opt.id)}
                  className={`min-h-[28px] px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    sortBy === opt.id
                      ? 'bg-[rgba(var(--signal-rgb),0.18)] text-[var(--signal)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {visibleTracks.length === 0 ? (
          <div className="flex items-center justify-center py-6 text-xs text-[var(--ink-muted)]">
            {playerSearch.trim()
              ? `No tracks matched "${playerSearch.trim()}".`
              : 'Queue is empty. Import a folder from File System Explorer or drop audio files.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {visibleTracks.map((trk, idx) => {
              const isActive = currentTrack?.id === trk.id && !currentRadio;
              const isDeleting = deletingTrackIds.includes(trk.id);
              const isSelected = selectionMode && selectedTrackIds.includes(trk.id);
              const isLoved = lovedTrackIds.includes(trk.id);
              const bpmDelta = currentTrack ? trk.bpm - currentTrack.bpm : 0;
              return (
                <SwipeToDeleteRow
                  key={`${trk.id}-${idx}`}
                  enabled={swipeToDeleteEnabled}
                  isDeleting={isDeleting}
                  deleteAriaLabel={`Remove ${trk.title} from player`}
                  testId="player-track-swipe-row"
                  beamTestId="player-delete-glow-beam"
                  onRequestDelete={() => animateAndRemoveTracks([trk.id], false)}
                >
                  <div
                    data-testid="player-track-card"
                    data-track-id={trk.id}
                    data-playing={isActive && isPlaying ? 'true' : 'false'}
                    data-deleting={isDeleting ? 'true' : 'false'}
                    draggable={!isDeleting && !swipeToDeleteEnabled}
                    onDragStart={(e) => {
                      if (isDeleting) return;
                      const ids = isSelected ? selectedTrackIds : [trk.id];
                      setDraggingTrackIds(ids);
                      e.dataTransfer.effectAllowed = 'move';
                      try {
                        e.dataTransfer.setData('application/x-aerison-track-ids', JSON.stringify(ids));
                      } catch {
                        // ignore dataTransfer restrictions
                      }
                    }}
                    onDragEnd={() => {
                      setDraggingTrackIds([]);
                      setIsTrashOver(false);
                    }}
                    onClick={(e) => {
                      if (isDeleting) return;
                      if ((e.target as HTMLElement | null)?.closest('button, input')) return;
                      if (selectionMode) {
                        toggleTrackSelection(trk.id, idx, e.shiftKey);
                      } else {
                        onPlayTrack(trk);
                      }
                    }}
                    className={`flex select-none items-center gap-2 border p-2 transition-colors touch-manipulation ${
                      isDeleting
                        ? 'border-[#E15554]/85 bg-[#E15554]/14'
                        : isSelected
                          ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.14)]'
                          : isActive
                            ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.1)]'
                            : 'border-[var(--hairline)] bg-[var(--well-bg)] hover:border-[var(--hairline-strong)]'
                    }`}
                  >
                    {selectionMode && (
                      <input
                        type="checkbox"
                        data-testid="player-track-checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isDeleting) return;
                          toggleTrackSelection(trk.id, idx, e.shiftKey);
                        }}
                        aria-label={`Select ${trk.title} for removal`}
                        className="h-3.5 w-3.5 shrink-0 accent-[var(--signal)] cursor-pointer"
                      />
                    )}
                    <button
                      type="button"
                      data-testid="player-track-play-btn"
                      aria-pressed={isActive && isPlaying}
                      title={
                        selectionMode
                          ? `Select ${trk.title}`
                          : isActive && isPlaying
                            ? `Stop ${trk.title}`
                            : `Play ${trk.title}`
                      }
                      onClick={(e) => {
                        if (isDeleting) return;
                        if (selectionMode) {
                          toggleTrackSelection(trk.id, idx, e.shiftKey);
                        } else {
                          onPlayTrack(trk);
                        }
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer touch-manipulation"
                    >
                      <div className="h-10 w-10 shrink-0 overflow-hidden border border-[var(--hairline)] bg-[var(--well-bg)]">
                        {trk.coverUrl ? (
                          <img
                            src={trk.coverUrl}
                            alt={trk.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[var(--ink-muted)]">
                            <KubaiIcons.Deck size={16} />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div
                          className={`truncate text-xs font-medium ${
                            isActive ? 'text-[var(--signal)]' : 'text-[var(--ink)]'
                          }`}
                        >
                          {trk.title}
                        </div>
                        <div className="truncate text-[11px] text-[var(--ink-muted)]">
                          {trk.artist} · {trk.album}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                          <span>
                            {trk.bpm} BPM{' '}
                            {!isActive && currentTrack
                              ? `(${bpmDelta >= 0 ? `+${bpmDelta}` : bpmDelta})`
                              : ''}
                          </span>
                          <span>
                            {trk.format} · {trk.bitrateKbps}k
                          </span>
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label={isLoved ? `Unlove ${trk.title}` : `Love ${trk.title}`}
                      title={isLoved ? 'Remove from Loved encrypted vault' : 'Love track'}
                      onClick={() => onToggleLoveTrack(trk.id)}
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center border transition-colors cursor-pointer ${
                        isLoved
                          ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.14)] text-[var(--signal)]'
                          : 'border-transparent text-[var(--ink-muted)] hover:border-[var(--hairline)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {isLoved ? <KubaiIcons.HeartFilled size={14} /> : <KubaiIcons.Heart size={14} />}
                    </button>
                  </div>
                </SwipeToDeleteRow>
              );
            })}
          </div>
        )}
      </SwFrame>
    </div>
  );
};
