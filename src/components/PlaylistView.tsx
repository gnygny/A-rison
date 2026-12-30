import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Playlist, Track } from '../types/audio';
import { formatAudioQuality, formatDuration } from '../utils/audioLogic';
import { SwFrame, SwKey } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';
import { SwipeToDeleteRow, TRASH_VANISH_DURATION_MS } from './SwipeDeleteItem';

export const LOVED_PLAYLIST_ID = 'pl-loved-pq';

interface PlaylistViewProps {
  playlists: Playlist[];
  activePlaylistId: string;
  tracksById: Record<string, Track>;
  currentTrackId: string | null;
  isPlaying: boolean;
  isRadioActive: boolean;
  isScreenActive?: boolean;
  lovedTrackIds: string[];
  pqVaultUpdatedAt: string | null;
  onSelectPlaylist: (id: string) => void;
  onCreatePlaylist: (name: string) => string;
  onAddTracksToPlaylist: (playlistId: string, trackIds: string[]) => void;
  onRenamePlaylist: (id: string, name: string) => void;
  onDeletePlaylist: (id: string, restorePlaylistId?: string) => void;
  onReorderTracks: (playlistId: string, fromIdx: number, toIdx: number) => void;
  onSmartBpmRandomize: (playlistId: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onRemoveTracksFromPlaylist: (playlistId: string, trackIds: string[]) => void;
  onToggleLoveTrack: (trackId: string) => void;
  onExportPqVault: (passphrase?: string) => Promise<void>;
  onImportPqVault: (fileText: string, passphrase?: string) => Promise<string>;
  onPlayTrack: (track: Track) => void;
  swipeToDeleteEnabled?: boolean;
  isMobileNavMode?: boolean;
  mobileContextMenuOpen?: boolean;
  mobileMainMenuOpen?: boolean;
}

export const PlaylistView: React.FC<PlaylistViewProps> = ({
  playlists,
  activePlaylistId,
  tracksById,
  currentTrackId,
  isPlaying,
  isRadioActive,
  isScreenActive = true,
  lovedTrackIds,
  pqVaultUpdatedAt,
  onSelectPlaylist,
  onCreatePlaylist,
  onAddTracksToPlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onReorderTracks,
  onSmartBpmRandomize,
  onRemoveTrackFromPlaylist,
  onRemoveTracksFromPlaylist,
  onToggleLoveTrack,
  onExportPqVault,
  onImportPqVault,
  onPlayTrack,
  swipeToDeleteEnabled = false,
  isMobileNavMode = false,
  mobileContextMenuOpen = false,
  mobileMainMenuOpen = false,
}) => {
  const [displayMode, setDisplayMode] = useState<'list' | 'covers'>('list');
  const [modalMode, setModalMode] = useState<'create' | 'rename' | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [nameError, setNameError] = useState('');
  const [pendingNewPlaylist, setPendingNewPlaylist] = useState<{
    id: string;
    name: string;
    previousPlaylistId: string;
  } | null>(null);
  const [trackPickerOpen, setTrackPickerOpen] = useState(false);
  const [trackPickerSelectedIds, setTrackPickerSelectedIds] = useState<string[]>([]);
  const [trackPickerQuery, setTrackPickerQuery] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([]);
  const [deletingTrackIds, setDeletingTrackIds] = useState<string[]>([]);
  const [deletingPlaylistIds, setDeletingPlaylistIds] = useState<string[]>([]);
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [draggingTrackIds, setDraggingTrackIds] = useState<string[]>([]);
  const [isTrashOver, setIsTrashOver] = useState(false);
  const [bpmNotice, setBpmNotice] = useState('');
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultStatus, setVaultStatus] = useState('');
  const pqImportRef = useRef<HTMLInputElement | null>(null);
  const trackListScrollRef = useRef<HTMLDivElement | null>(null);
  const deleteTimersRef = useRef<number[]>([]);
  const pendingNewPlaylistRef = useRef<{
    id: string;
    name: string;
    previousPlaylistId: string;
  } | null>(null);
  pendingNewPlaylistRef.current = pendingNewPlaylist;
  const playlistsRef = useRef<Playlist[]>(playlists);
  playlistsRef.current = playlists;

  useEffect(() => {
    return () => {
      deleteTimersRef.current.forEach((id) => window.clearTimeout(id));
      deleteTimersRef.current = [];
    };
  }, []);

  const lovedPlaylist: Playlist = useMemo(
    () => ({
      id: LOVED_PLAYLIST_ID,
      name: 'Loved Tracks',
      description: 'Decrypted from quantum-resistant AES-256-GCM vault (.aerison-pq)',
      createdAt: pqVaultUpdatedAt?.slice(0, 10) ?? 'Encrypted',
      trackIds: lovedTrackIds,
    }),
    [lovedTrackIds, pqVaultUpdatedAt]
  );

  const allPlaylists = useMemo(() => [lovedPlaylist, ...playlists], [lovedPlaylist, playlists]);

  const activePlaylist = useMemo(
    () => allPlaylists.find((p) => p.id === activePlaylistId) ?? playlists[0] ?? lovedPlaylist,
    [allPlaylists, activePlaylistId, playlists, lovedPlaylist]
  );

  const isLovedActive = activePlaylist?.id === LOVED_PLAYLIST_ID;

  const tracks = useMemo(
    () =>
      (activePlaylist?.trackIds ?? [])
        .map((id) => tracksById[id])
        .filter(Boolean),
    [activePlaylist, tracksById]
  );

  // Prune stale selections when active playlist tracks change
  useEffect(() => {
    const valid = new Set(tracks.map((t) => t.id));
    setSelectedTrackIds((prev) => {
      const next = prev.filter((id) => valid.has(id));
      return next.length === prev.length ? prev : next;
    });
    if (tracks.length === 0) {
      setSelectionMode(false);
    }
  }, [tracks]);

  // If a pending newly created playlist receives tracks (via picker or drag-and-drop), mark it finalized
  useEffect(() => {
    if (!pendingNewPlaylist) return;
    const live = playlists.find((p) => p.id === pendingNewPlaylist.id);
    if (!live || live.trackIds.length > 0) {
      pendingNewPlaylistRef.current = null;
      setPendingNewPlaylist(null);
    }
  }, [playlists, pendingNewPlaylist]);

  const discardPendingEmptyPlaylistIfNeeded = (overrideRestoreId?: string) => {
    const pending = pendingNewPlaylistRef.current;
    if (!pending) return;
    const live = playlistsRef.current.find((p) => p.id === pending.id);
    pendingNewPlaylistRef.current = null;
    setPendingNewPlaylist(null);
    setTrackPickerOpen(false);
    setTrackPickerSelectedIds([]);
    setTrackPickerQuery('');
    if (live && live.trackIds.length === 0) {
      onDeletePlaylist(pending.id, overrideRestoreId ?? pending.previousPlaylistId);
    }
  };

  // Auto-remove empty newly created tracklist if user leaves the Playlists panel without adding tracks
  useEffect(() => {
    if (!isScreenActive && pendingNewPlaylistRef.current) {
      discardPendingEmptyPlaylistIfNeeded();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isScreenActive]);

  const allPlayerTracks = useMemo(() => Object.values(tracksById), [tracksById]);

  const activeTrackIdSet = useMemo(
    () => new Set(activePlaylist?.trackIds ?? []),
    [activePlaylist]
  );

  const filteredPickerTracks = useMemo(() => {
    const q = trackPickerQuery.trim().toLowerCase();
    if (!q) return allPlayerTracks;
    return allPlayerTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.style.toLowerCase().includes(q) ||
        t.format.toLowerCase().includes(q)
    );
  }, [allPlayerTracks, trackPickerQuery]);

  const selectablePickerTracks = useMemo(
    () => filteredPickerTracks.filter((t) => !activeTrackIdSet.has(t.id)),
    [filteredPickerTracks, activeTrackIdSet]
  );

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedTrackIds([]);
    setLastSelectedIdx(null);
  };

  const totalDuration = useMemo(
    () => tracks.reduce((sum, t) => sum + t.duration, 0),
    [tracks]
  );

  const avgBpm = useMemo(() => {
    if (tracks.length === 0) return 0;
    return Math.round(tracks.reduce((sum, t) => sum + t.bpm, 0) / tracks.length);
  }, [tracks]);

  const toggleSelectTrack = (trackId: string, idx: number, shiftKey: boolean, ctrlOrMeta: boolean) => {
    if (shiftKey && lastSelectedIdx !== null) {
      const start = Math.min(lastSelectedIdx, idx);
      const end = Math.max(lastSelectedIdx, idx);
      const rangeIds = tracks.slice(start, end + 1).map((t) => t.id);
      setSelectedTrackIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
      return;
    }
    if (ctrlOrMeta) {
      setSelectedTrackIds((prev) =>
        prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId]
      );
      setLastSelectedIdx(idx);
      return;
    }
    setSelectedTrackIds((prev) =>
      prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId]
    );
    setLastSelectedIdx(idx);
  };

  const handleToggleSelectAll = () => {
    if (selectedTrackIds.length >= tracks.length && tracks.length > 0) {
      setSelectedTrackIds([]);
    } else {
      setSelectedTrackIds(tracks.map((t) => t.id));
    }
  };

  const removeIdsFromActivePlaylist = (idsToRemove: string[], exitSelAfter = true) => {
    if (!activePlaylist || idsToRemove.length === 0) return;
    const unique = Array.from(new Set(idsToRemove)).filter(
      (id) => Boolean(id) && !deletingTrackIds.includes(id)
    );
    if (unique.length === 0) return;

    const targetPlaylistId = activePlaylist.id;
    const targetIsLoved = isLovedActive;
    const removeSet = new Set(unique);

    setDeletingTrackIds((prev) => Array.from(new Set([...prev, ...unique])));
    setSelectedTrackIds((prev) => prev.filter((id) => !removeSet.has(id)));
    if (exitSelAfter) {
      exitSelectionMode();
    }

    const timerId = window.setTimeout(() => {
      deleteTimersRef.current = deleteTimersRef.current.filter((t) => t !== timerId);
      const savedScrollTop = trackListScrollRef.current?.scrollTop ?? null;
      if (unique.length === 1 && !targetIsLoved) {
        onRemoveTrackFromPlaylist(targetPlaylistId, unique[0]);
      } else {
        onRemoveTracksFromPlaylist(targetPlaylistId, unique);
      }
      setDeletingTrackIds((prev) => prev.filter((id) => !removeSet.has(id)));
      if (savedScrollTop !== null) {
        window.requestAnimationFrame(() => {
          if (trackListScrollRef.current) {
            trackListScrollRef.current.scrollTop = savedScrollTop;
          }
        });
      }
    }, TRASH_VANISH_DURATION_MS);
    deleteTimersRef.current.push(timerId);
  };

  const animateAndDeletePlaylist = (playlistId: string) => {
    if (playlistId === LOVED_PLAYLIST_ID || playlists.length <= 1) return;
    if (deletingPlaylistIds.includes(playlistId)) return;
    setDeletingPlaylistIds((prev) => [...prev, playlistId]);
    const timerId = window.setTimeout(() => {
      deleteTimersRef.current = deleteTimersRef.current.filter((t) => t !== timerId);
      onDeletePlaylist(playlistId);
      setDeletingPlaylistIds((prev) => prev.filter((id) => id !== playlistId));
    }, TRASH_VANISH_DURATION_MS);
    deleteTimersRef.current.push(timerId);
  };

  const handleActivateTrashMode = () => {
    if (!selectionMode) {
      if (tracks.length > 0) {
        setSelectionMode(true);
        setSelectedTrackIds([]);
        setLastSelectedIdx(null);
        return;
      }
      if (!isLovedActive && playlists.length > 1 && activePlaylist) {
        animateAndDeletePlaylist(activePlaylist.id);
      }
      return;
    }
    if (selectedTrackIds.length > 0) {
      removeIdsFromActivePlaylist(selectedTrackIds, true);
    } else {
      exitSelectionMode();
    }
  };

  const openCreateModal = () => {
    if (pendingNewPlaylistRef.current) {
      discardPendingEmptyPlaylistIfNeeded();
    }
    setNameDraft('');
    setNameError('');
    setModalMode('create');
  };

  const openRenameModal = () => {
    if (!activePlaylist || isLovedActive) return;
    setNameDraft(activePlaylist.name);
    setNameError('');
    setModalMode('rename');
  };

  const openPlayerTrackPicker = () => {
    if (!activePlaylist || isLovedActive) return;
    exitSelectionMode();
    setTrackPickerSelectedIds([]);
    setTrackPickerQuery('');
    setTrackPickerOpen(true);
  };

  const handleTogglePickerTrack = (trackId: string) => {
    if (activeTrackIdSet.has(trackId)) return;
    setTrackPickerSelectedIds((prev) =>
      prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId]
    );
  };

  const handleTogglePickerSelectAll = () => {
    const selectableIds = selectablePickerTracks.map((t) => t.id);
    if (selectableIds.length === 0) return;
    const allPicked = selectableIds.every((id) => trackPickerSelectedIds.includes(id));
    if (allPicked) {
      const removeSet = new Set(selectableIds);
      setTrackPickerSelectedIds((prev) => prev.filter((id) => !removeSet.has(id)));
    } else {
      setTrackPickerSelectedIds((prev) => Array.from(new Set([...prev, ...selectableIds])));
    }
  };

  const handleConfirmAddPickedTracks = () => {
    if (!activePlaylist || isLovedActive || trackPickerSelectedIds.length === 0) return;
    onAddTracksToPlaylist(activePlaylist.id, trackPickerSelectedIds);
    pendingNewPlaylistRef.current = null;
    setPendingNewPlaylist(null);
    setTrackPickerOpen(false);
    setTrackPickerSelectedIds([]);
    setTrackPickerQuery('');
  };

  const handleCloseTrackPicker = () => {
    if (pendingNewPlaylistRef.current && pendingNewPlaylistRef.current.id === activePlaylist?.id) {
      discardPendingEmptyPlaylistIfNeeded();
      return;
    }
    setTrackPickerOpen(false);
    setTrackPickerSelectedIds([]);
    setTrackPickerQuery('');
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned) {
      setNameError('Enter a playlist title.');
      return;
    }
    if (modalMode === 'create') {
      const previousPlaylistId = activePlaylist?.id ?? playlists[0]?.id ?? '';
      const createdId = onCreatePlaylist(cleaned);
      const draft = { id: createdId, name: cleaned, previousPlaylistId };
      pendingNewPlaylistRef.current = draft;
      setPendingNewPlaylist(draft);
      setTrackPickerSelectedIds([]);
      setTrackPickerQuery('');
      setTrackPickerOpen(true);
      exitSelectionMode();
    } else if (modalMode === 'rename' && activePlaylist && !isLovedActive) {
      onRenamePlaylist(activePlaylist.id, cleaned);
    }
    setModalMode(null);
  };

  const handleSmartBpm = () => {
    if (!activePlaylist || tracks.length < 2) return;
    onSmartBpmRandomize(activePlaylist.id);
    setBpmNotice('Optimized sequence by BPM flow');
    window.setTimeout(() => setBpmNotice(''), 3000);
  };

  const handleDeleteAction = () => {
    handleActivateTrashMode();
  };

  const handleTrackDragStart = (e: React.DragEvent, trkId: string, idx: number) => {
    setDragIndex(idx);
    const payloadIds = selectedTrackIds.includes(trkId) ? selectedTrackIds : [trkId];
    setDraggingTrackIds(payloadIds);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('application/x-aerison-track-ids', JSON.stringify(payloadIds));
    } catch {
      // ignore dataTransfer restrictions
    }
  };

  const handleTrashDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsTrashOver(false);
    let ids = draggingTrackIds;
    if (ids.length === 0) {
      try {
        const raw = e.dataTransfer.getData('application/x-aerison-track-ids');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) ids = parsed;
        }
      } catch {
        // ignore parse failure
      }
    }
    if (ids.length > 0) {
      removeIdsFromActivePlaylist(ids);
    }
    setDragIndex(null);
    setDragOverIndex(null);
    setDraggingTrackIds([]);
  };

  const handleExportVaultClick = async () => {
    await onExportPqVault(vaultPassphrase.trim() || undefined);
    setVaultStatus('Exported AES-256-GCM .aerison-pq encrypted file');
    window.setTimeout(() => setVaultStatus(''), 4000);
  };

  const handleImportVaultFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const msg = await onImportPqVault(text, vaultPassphrase.trim() || undefined);
    setVaultStatus(msg);
    window.setTimeout(() => setVaultStatus(''), 4500);
    e.target.value = '';
  };

  const allSelected = tracks.length > 0 && selectedTrackIds.length === tracks.length;

  return (
    <div className="relative flex h-full min-h-0 flex-row gap-3 p-3 sm:p-5">
      <input
        ref={pqImportRef}
        type="file"
        accept=".aerison-pq,.sonor-pq,.json"
        onChange={handleImportVaultFile}
        className="hidden"
      />

      {/* Vertical Contextual Icon Menu (Hidden on Android until 1st left-swipe) */}
      <div
        data-testid="playlist-vertical-menu"
        data-menu-visible={!isMobileNavMode || mobileContextMenuOpen ? 'true' : 'false'}
        aria-hidden={isMobileNavMode && !mobileContextMenuOpen}
        className={
          isMobileNavMode
            ? `absolute inset-y-3 z-40 flex transition-all duration-200 ease-out ${
                mobileContextMenuOpen
                  ? mobileMainMenuOpen
                    ? 'left-[68px] translate-x-0 opacity-100'
                    : 'left-2 translate-x-0 opacity-100'
                  : 'left-2 -translate-x-[130%] opacity-0 pointer-events-none'
              }`
            : 'flex shrink-0'
        }
      >
        <SwFrame
          className={`flex w-[54px] shrink-0 flex-col items-center gap-1.5 py-2.5 px-1.5 ${
            isMobileNavMode ? 'bg-[var(--panel-bg)] shadow-[12px_0_32px_rgba(0,0,0,0.72)]' : ''
          }`}
        >
        <SwKey
          size="icon"
          active={displayMode === 'covers'}
          aria-label="Display playlist as album covers"
          title="Covers view"
          onClick={() => setDisplayMode('covers')}
        >
          <KubaiIcons.GridCovers size={18} />
        </SwKey>
        <SwKey
          size="icon"
          active={displayMode === 'list'}
          aria-label="Display playlist as detailed list"
          title="List view"
          onClick={() => setDisplayMode('list')}
        >
          <KubaiIcons.ListRows size={18} />
        </SwKey>

        <div className="my-1 h-px w-7 bg-[var(--hairline)]" />

        <SwKey
          size="icon"
          aria-label="Create new playlist"
          title="Create tracklist"
          onClick={openCreateModal}
        >
          <KubaiIcons.Plus size={19} />
        </SwKey>
        <SwKey
          size="icon"
          disabled={isLovedActive}
          aria-label="Modify or rename playlist"
          title={isLovedActive ? 'Loved Tracks playlist is linked to PQ vault' : 'Modify / Rename tracklist'}
          onClick={openRenameModal}
        >
          <KubaiIcons.Edit size={18} />
        </SwKey>
        <SwKey
          size="icon"
          variant="primary"
          aria-label="Smart BPM random tracklist mix"
          title="Randomize best tracklist by BPM analysis"
          onClick={handleSmartBpm}
        >
          <KubaiIcons.BpmPulse size={19} />
        </SwKey>

        <div className="my-1 h-px w-7 bg-[var(--hairline)]" />

        {/* Trash button ALSO accepts drag-and-drop (opens track selection on click; player/playlist-only delete, never touches disk) */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setIsTrashOver(true);
          }}
          onDragLeave={() => setIsTrashOver(false)}
          onDrop={handleTrashDrop}
          className={isTrashOver ? 'ring-2 ring-[#E15554]' : ''}
        >
          <SwKey
            size="icon"
            variant="danger"
            active={selectionMode}
            led={selectionMode}
            data-testid="playlist-sidebar-trash-btn"
            disabled={tracks.length === 0 && (isLovedActive || playlists.length <= 1)}
            aria-pressed={selectionMode}
            aria-label={
              selectionMode
                ? selectedTrackIds.length > 0
                  ? `Remove ${selectedTrackIds.length} selected track(s) from playlist`
                  : 'Exit playlist track selection'
                : tracks.length > 0
                  ? 'Open track selection to remove from playlist'
                  : 'Delete empty playlist'
            }
            title={
              selectionMode
                ? selectedTrackIds.length > 0
                  ? `Remove ${selectedTrackIds.length} selected track(s) from playlist (drive files untouched)`
                  : 'Click to exit selection mode'
                : tracks.length > 0
                  ? 'Select tracks to remove from playlist (or drop tracks here — drive files untouched)'
                  : 'Delete empty playlist'
            }
            onClick={handleDeleteAction}
          >
            <KubaiIcons.Trash size={18} />
          </SwKey>
        </div>
      </SwFrame>
      </div>

      {/* Main Playlist Area */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-hidden">
        {/* Playlist Selector Bar */}
        <SwFrame className="px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {allPlaylists.map((pl) => {
                const isLovedItem = pl.id === LOVED_PLAYLIST_ID;
                const canDeletePlaylist = !isLovedItem && playlists.length > 1;
                const isDeletingPlaylist = deletingPlaylistIds.includes(pl.id);
                return (
                  <SwipeToDeleteRow
                    key={pl.id}
                    compact
                    enabled={swipeToDeleteEnabled && canDeletePlaylist}
                    isDeleting={isDeletingPlaylist}
                    deleteAriaLabel={`Delete playlist ${pl.name}`}
                    testId="playlist-tab-swipe-row"
                    beamTestId="playlist-delete-glow-beam"
                    onRequestDelete={() => animateAndDeletePlaylist(pl.id)}
                  >
                    <SwKey
                      size="sm"
                      active={pl.id === activePlaylist?.id}
                      aria-pressed={pl.id === activePlaylist?.id}
                      led
                      data-testid={isLovedItem ? 'playlist-tab-loved' : 'playlist-tab-item'}
                      data-playlist-id={pl.id}
                      data-active={pl.id === activePlaylist?.id ? 'true' : 'false'}
                      data-deleting={isDeletingPlaylist ? 'true' : 'false'}
                      onClick={() => {
                        if (isDeletingPlaylist) return;
                        if (
                          pendingNewPlaylistRef.current &&
                          pendingNewPlaylistRef.current.id !== pl.id
                        ) {
                          discardPendingEmptyPlaylistIfNeeded(pl.id);
                        } else if (pl.id !== activePlaylist?.id) {
                          setTrackPickerOpen(false);
                          setTrackPickerSelectedIds([]);
                          setTrackPickerQuery('');
                        }
                        onSelectPlaylist(pl.id);
                        exitSelectionMode();
                      }}
                    >
                      {isLovedItem && (
                        <KubaiIcons.HeartFilled size={13} className="text-[var(--signal)]" />
                      )}
                      <span>{pl.name}</span>
                      <span className="font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                        {pl.trackIds.length}
                      </span>
                    </SwKey>
                  </SwipeToDeleteRow>
                );
              })}
            </div>
            <div className="flex items-center gap-2 font-mono-tabular text-xs text-[var(--ink-muted)]">
              <span>{tracks.length} tracks</span>
              <span aria-hidden="true">·</span>
              <span>{formatDuration(totalDuration)}</span>
              <span aria-hidden="true">·</span>
              <span>AVG {avgBpm} BPM</span>
              {bpmNotice && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--signal)]">{bpmNotice}</span>
                </>
              )}
            </div>
          </div>

          {/* Quantum-Resistant Encrypted Vault Controls when Loved Tracks Playlist is active */}
          {isLovedActive && (
            <div
              data-testid="pq-vault-bar"
              className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--hairline)] pt-2.5"
            >
              <div className="flex items-center gap-2 text-xs text-[var(--ink)]">
                <KubaiIcons.LockShield size={16} className="text-[var(--signal)] shrink-0" />
                <span className="font-mono-tabular text-[11px]">
                  QUANTUM-RESISTANT VAULT · LOVED TRACKS & RADIO · AES-256-GCM (128-BIT PQ)
                </span>
                {vaultStatus && (
                  <span className="font-mono-tabular text-[11px] text-[var(--signal)]">
                    · {vaultStatus}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="password"
                  value={vaultPassphrase}
                  onChange={(e) => setVaultPassphrase(e.target.value)}
                  placeholder="Optional passphrase for file..."
                  aria-label="Optional encryption passphrase for .aerison-pq file"
                  className="min-h-[32px] w-44 border border-[var(--hairline)] bg-[var(--well-bg)] px-2.5 text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
                />
                <SwKey
                  size="sm"
                  variant="primary"
                  onClick={handleExportVaultClick}
                  aria-label="Export quantum-resistant encrypted loved tracks file"
                >
                  <KubaiIcons.Import size={14} />
                  <span>Export .aerison-pq</span>
                </SwKey>
                <SwKey
                  size="sm"
                  onClick={() => pqImportRef.current?.click()}
                  aria-label="Import quantum-resistant encrypted loved tracks file"
                >
                  <KubaiIcons.Upload size={14} />
                  <span>Import .aerison-pq</span>
                </SwKey>
              </div>
            </div>
          )}

          {/* Inline Create / Rename Form */}
          {modalMode && (
            <form
              onSubmit={handleSaveModal}
              className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--hairline)] pt-3"
            >
              <label htmlFor="playlist-name-input" className="sr-only">
                Playlist Name
              </label>
              <input
                id="playlist-name-input"
                type="text"
                value={nameDraft}
                onChange={(e) => {
                  setNameDraft(e.target.value);
                  setNameError('');
                }}
                placeholder={modalMode === 'create' ? 'New tracklist title...' : 'Rename tracklist...'}
                autoFocus
                className="min-h-[38px] flex-1 min-w-[200px] border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 text-sm text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
              />
              <SwKey type="submit" size="sm" variant="primary">
                {modalMode === 'create' ? 'Create' : 'Save Name'}
              </SwKey>
              <SwKey size="sm" onClick={() => setModalMode(null)}>
                Cancel
              </SwKey>
              {nameError && <p className="w-full text-xs text-[#F18B8B]">{nameError}</p>}
            </form>
          )}
        </SwFrame>

        {/* Tracklist Surface (List, Cover Grid, or Player Track Picker Menu) */}
        <SwFrame
          label={
            trackPickerOpen && !isLovedActive
              ? `${activePlaylist?.name ?? 'NEW TRACKLIST'} · SELECT TRACKS FROM PLAYER`
              : selectionMode
                ? `${activePlaylist?.name ?? 'TRACKLIST'} · SELECTION MODE · PLAYLIST ONLY`
                : isLovedActive
                  ? 'LOVED TRACKS · DECRYPTED FROM QUANTUM-RESISTANT VAULT'
                  : `${activePlaylist?.name ?? 'TRACKLIST'} · CLICK TO PLAY · DRAG TO REORDER`
          }
          rightSlot={
            <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
              {trackPickerOpen && !isLovedActive
                ? `${trackPickerSelectedIds.length} SELECTED · ${allPlayerTracks.length} IN PLAYER`
                : selectionMode
                  ? `${selectedTrackIds.length} SELECTED`
                  : displayMode === 'covers'
                    ? 'COVER GALLERY'
                    : 'TABULAR LIST'}
            </span>
          }
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          {/* Player Track Picker Menu (shown automatically on new empty tracklist creation, or on demand) */}
          {trackPickerOpen && !isLovedActive ? (
            <div
              data-testid="playlist-player-track-picker"
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.72)] px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                  <div className="relative flex-1 min-w-[180px] max-w-sm">
                    <input
                      type="text"
                      data-testid="playlist-picker-search"
                      value={trackPickerQuery}
                      onChange={(e) => setTrackPickerQuery(e.target.value)}
                      placeholder="Filter player tracks by title, artist, album..."
                      aria-label="Filter tracks stored in player"
                      className="min-h-[34px] w-full border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-2.5 text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
                    />
                  </div>
                  <SwKey
                    size="sm"
                    data-testid="playlist-picker-select-all"
                    disabled={selectablePickerTracks.length === 0}
                    onClick={handleTogglePickerSelectAll}
                  >
                    {selectablePickerTracks.length > 0 &&
                    selectablePickerTracks.every((t) => trackPickerSelectedIds.includes(t.id))
                      ? 'Deselect All'
                      : 'Select All'}
                  </SwKey>
                  {trackPickerSelectedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTrackPickerSelectedIds([])}
                      className="font-mono-tabular text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      Clear ({trackPickerSelectedIds.length})
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <SwKey
                    size="sm"
                    variant="primary"
                    data-testid="playlist-picker-add-btn"
                    disabled={trackPickerSelectedIds.length === 0}
                    onClick={handleConfirmAddPickedTracks}
                  >
                    <KubaiIcons.Plus size={14} />
                    <span>
                      Add Selected
                      {trackPickerSelectedIds.length > 0
                        ? ` (${trackPickerSelectedIds.length})`
                        : ''}
                    </span>
                  </SwKey>
                  <SwKey
                    size="sm"
                    data-testid="playlist-picker-cancel-btn"
                    onClick={handleCloseTrackPicker}
                  >
                    {pendingNewPlaylist && pendingNewPlaylist.id === activePlaylist?.id
                      ? 'Leave'
                      : 'Cancel'}
                  </SwKey>
                </div>
              </div>

              {pendingNewPlaylist && pendingNewPlaylist.id === activePlaylist?.id && (
                <div className="border-b border-[var(--hairline)] bg-[rgba(var(--signal-rgb),0.08)] px-3 py-1.5 font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                  Select tracks already stored in the Player to populate{' '}
                  <span className="text-[var(--ink)] font-medium">"{activePlaylist.name}"</span>.
                  Leaving without adding any tracks automatically removes this empty playlist.
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-2.5 sm:p-3">
                {filteredPickerTracks.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-[var(--ink-muted)]">
                    <KubaiIcons.Playlist size={28} className="text-[var(--ink-muted)]" />
                    <p>
                      {allPlayerTracks.length === 0
                        ? 'No tracks are currently stored in the Player. Import audio files first.'
                        : `No player tracks match "${trackPickerQuery}".`}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {filteredPickerTracks.map((trk) => {
                      const alreadyAdded = activeTrackIdSet.has(trk.id);
                      const isPicked = trackPickerSelectedIds.includes(trk.id);
                      return (
                        <div
                          key={trk.id}
                          data-testid="playlist-picker-track-row"
                          data-track-id={trk.id}
                          data-selected={isPicked ? 'true' : 'false'}
                          onClick={() => handleTogglePickerTrack(trk.id)}
                          className={`flex items-center gap-3 border px-3 py-2 transition-colors select-none ${
                            alreadyAdded
                              ? 'border-[var(--hairline)] bg-[var(--well-bg)]/50 opacity-55 cursor-default'
                              : isPicked
                                ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.14)] cursor-pointer'
                                : 'border-[var(--hairline)] bg-[var(--well-bg)] hover:border-[var(--hairline-strong)] cursor-pointer'
                          }`}
                        >
                          <input
                            type="checkbox"
                            data-testid="playlist-picker-checkbox"
                            checked={alreadyAdded || isPicked}
                            disabled={alreadyAdded}
                            onChange={() => {}}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTogglePickerTrack(trk.id);
                            }}
                            aria-label={`Select ${trk.title} by ${trk.artist}`}
                            className="h-4 w-4 shrink-0 accent-[var(--signal)] cursor-pointer"
                          />
                          {trk.coverUrl ? (
                            <img
                              src={trk.coverUrl}
                              alt=""
                              className="h-9 w-9 shrink-0 border border-[var(--hairline)] object-cover"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center border border-[var(--hairline)] bg-[var(--panel-bg)] text-[var(--ink-muted)]">
                              <KubaiIcons.Playlist size={15} />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium text-[var(--ink)]">
                              {trk.title}
                            </div>
                            <div className="truncate text-xs text-[var(--ink-muted)]">
                              {trk.artist} · {trk.album}
                            </div>
                          </div>
                          <div className="hidden sm:flex items-center gap-2 font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                            <span>{trk.bpm} BPM</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatAudioQuality(trk).compact}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatDuration(trk.duration)}</span>
                          </div>
                          {alreadyAdded && (
                            <span className="border border-[var(--hairline)] px-1.5 py-0.5 font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                              IN LIST
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
          <>
          {/* Trash Activation & Drag-to-Trash Toolbar (Selection controls only appear when Trash is activated) */}
          {tracks.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.65)] px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                {selectionMode ? (
                  <>
                    <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-muted)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        data-testid="playlist-select-all"
                        checked={allSelected}
                        onChange={handleToggleSelectAll}
                        aria-label="Select all tracks in playlist"
                        className="h-3.5 w-3.5 accent-[var(--signal)] cursor-pointer"
                      />
                      <span>{allSelected ? 'Deselect All' : 'Select All'}</span>
                    </label>
                    <button
                      type="button"
                      data-testid="playlist-exit-selection-btn"
                      onClick={exitSelectionMode}
                      className="border border-[var(--hairline)] bg-[var(--well-bg)] px-2 py-0.5 font-mono-tabular text-[11px] text-[var(--ink-muted)] hover:border-[var(--hairline-strong)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      Done
                    </button>
                    {!isLovedActive && playlists.length > 1 && activePlaylist && (
                      <button
                        type="button"
                        data-testid="playlist-delete-current-btn"
                        onClick={() => {
                          animateAndDeletePlaylist(activePlaylist.id);
                          exitSelectionMode();
                        }}
                        className="font-mono-tabular text-[11px] text-[#F18B8B]/80 hover:text-[#F18B8B] cursor-pointer"
                      >
                        Delete Playlist
                      </button>
                    )}
                  </>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                      Tap track to play / stop · Press Trash to select
                    </span>
                    {!isLovedActive && (
                      <button
                        type="button"
                        data-testid="playlist-add-from-player-btn"
                        onClick={openPlayerTrackPicker}
                        className="inline-flex items-center gap-1 border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-2 py-0.5 font-mono-tabular text-[11px] text-[var(--ink)] hover:border-[var(--signal)] hover:text-[var(--signal)] cursor-pointer"
                      >
                        <KubaiIcons.Plus size={12} />
                        <span>Add from Player</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Trash Button & Drag-and-Drop Zone (activates selection on click; strictly removes from playlist only) */}
              <button
                type="button"
                data-testid="playlist-trash-zone"
                aria-pressed={selectionMode}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setIsTrashOver(true);
                }}
                onDragLeave={() => setIsTrashOver(false)}
                onDrop={handleTrashDrop}
                onClick={handleActivateTrashMode}
                title={
                  selectionMode
                    ? selectedTrackIds.length > 0
                      ? 'Remove selected track(s) from playlist only — files on your drive are never deleted'
                      : 'Click to exit selection mode, or drop tracks here'
                    : 'Press to select tracks for removal, or drop track(s) here — files on your drive are never deleted'
                }
                className={`inline-flex items-center gap-2 border border-dashed px-3 py-1 font-mono-tabular text-[11px] transition-colors cursor-pointer ${
                  isTrashOver
                    ? 'border-[#E15554] bg-[#E15554]/20 text-[#F18B8B]'
                    : selectionMode
                      ? 'border-[#E15554]/75 bg-[#E15554]/14 text-[#F18B8B]'
                      : 'border-[var(--hairline-strong)] bg-[var(--well-bg)] text-[var(--ink-muted)] hover:border-[#E15554]/60 hover:text-[#F18B8B]'
                }`}
              >
                <KubaiIcons.Trash size={14} />
                <span>
                  {isTrashOver
                    ? `Drop ${Math.max(1, draggingTrackIds.length)} track(s) to remove`
                    : selectionMode
                      ? selectedTrackIds.length > 0
                        ? `Trash (${selectedTrackIds.length})`
                        : 'Select to Trash'
                      : 'Trash · Playlist only'}
                </span>
              </button>
            </div>
          )}

          <div ref={trackListScrollRef} className="flex-1 overflow-y-auto p-2.5 sm:p-3">
            {tracks.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-[var(--ink-muted)]">
                {isLovedActive ? (
                  <>
                    <KubaiIcons.Heart size={30} className="text-[var(--signal)]" />
                    <p>
                      No loved tracks yet. Tap the Love heart in the Player to save tracks into your
                      quantum-resistant encrypted vault, or import an .aerison-pq file above.
                    </p>
                  </>
                ) : (
                  <>
                    <KubaiIcons.Playlist size={30} className="text-[var(--ink-muted)]" />
                    <p>This playlist has no tracks yet. Add tracks from the Player or drop audio files.</p>
                    <SwKey
                      size="sm"
                      variant="primary"
                      data-testid="playlist-empty-add-from-player-btn"
                      onClick={openPlayerTrackPicker}
                    >
                      <KubaiIcons.Plus size={14} />
                      <span>Select Tracks from Player</span>
                    </SwKey>
                  </>
                )}
              </div>
            ) : displayMode === 'covers' ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {tracks.map((trk, idx) => {
                  const isCurrent = trk.id === currentTrackId && !isRadioActive;
                  const isPlayingThis = isCurrent && isPlaying;
                  const isDeleting = deletingTrackIds.includes(trk.id);
                  const isSelected = selectionMode && selectedTrackIds.includes(trk.id);
                  const quality = formatAudioQuality(trk);
                  return (
                    <SwipeToDeleteRow
                      key={`${trk.id}-${idx}`}
                      enabled={swipeToDeleteEnabled}
                      isDeleting={isDeleting}
                      deleteAriaLabel={`Remove ${trk.title} from playlist`}
                      testId="playlist-cover-swipe-row"
                      beamTestId="playlist-track-delete-glow-beam"
                      onRequestDelete={() => removeIdsFromActivePlaylist([trk.id], false)}
                    >
                      <div
                        data-testid="playlist-cover-card"
                        data-track-id={trk.id}
                        data-deleting={isDeleting ? 'true' : 'false'}
                        draggable={!isDeleting && !swipeToDeleteEnabled}
                        onDragStart={(e) => {
                          if (isDeleting) return;
                          handleTrackDragStart(e, trk.id, idx);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverIndex(idx);
                        }}
                        onDrop={() => {
                          if (dragIndex !== null && activePlaylist) {
                            onReorderTracks(activePlaylist.id, dragIndex, idx);
                          }
                          setDragIndex(null);
                          setDragOverIndex(null);
                          setDraggingTrackIds([]);
                        }}
                        onDragEnd={() => {
                          setDragIndex(null);
                          setDragOverIndex(null);
                          setDraggingTrackIds([]);
                          setIsTrashOver(false);
                        }}
                        onClick={(e) => {
                          if (isDeleting) return;
                          if (selectionMode) {
                            toggleSelectTrack(trk.id, idx, e.shiftKey, e.ctrlKey || e.metaKey);
                          } else {
                            onPlayTrack(trk);
                          }
                        }}
                        className={`group relative flex select-none flex-col border transition-colors cursor-pointer ${
                          isDeleting
                            ? 'border-[#E15554]/85 bg-[#E15554]/14'
                            : dragOverIndex === idx
                              ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.14)]'
                              : isSelected || isPlayingThis || isCurrent
                                ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.08)]'
                                : 'border-[var(--hairline)] bg-[var(--well-bg)] hover:border-[var(--hairline-strong)]'
                        }`}
                      >
                        <div className="relative aspect-square w-full overflow-hidden bg-[var(--well-bg)]">
                          {trk.coverUrl ? (
                            <img
                              src={trk.coverUrl}
                              alt={`${trk.title} artwork`}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[var(--ink-muted)]">
                              <KubaiIcons.Deck size={36} />
                            </div>
                          )}
                          {selectionMode && (
                            <input
                              type="checkbox"
                              data-testid="playlist-track-checkbox"
                              checked={isSelected}
                              onChange={() => {}}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isDeleting) return;
                                toggleSelectTrack(trk.id, idx, e.shiftKey, e.ctrlKey || e.metaKey);
                              }}
                              aria-label={`Select ${trk.title}`}
                              className="absolute left-2 top-2 h-4 w-4 accent-[var(--signal)] cursor-pointer"
                            />
                          )}
                          <button
                            type="button"
                            aria-pressed={isPlayingThis}
                            aria-label={isPlayingThis ? `Stop ${trk.title}` : `Play ${trk.title}`}
                            title={isPlayingThis ? `Stop ${trk.title}` : `Play ${trk.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isDeleting) return;
                              onPlayTrack(trk);
                            }}
                            className="absolute right-2 bottom-2 flex h-10 w-10 items-center justify-center border border-[var(--signal)] bg-[var(--signal)] text-[var(--signal-ink)] opacity-95 hover:brightness-110 cursor-pointer touch-manipulation"
                          >
                            {isPlayingThis ? <KubaiIcons.Stop size={15} /> : <KubaiIcons.Play size={16} />}
                          </button>
                        </div>
                        <div className="flex flex-col gap-1 p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-medium text-[var(--ink)]">
                              {trk.title}
                            </span>
                            <span className="font-mono-tabular text-[11px] text-[var(--signal)] shrink-0">
                              {trk.bpm}
                            </span>
                          </div>
                          <div className="truncate text-xs text-[var(--ink-muted)]">{trk.artist}</div>
                          <div className="mt-0.5 flex items-center justify-between font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                            <span className="truncate">{trk.style}</span>
                            <span>{formatDuration(trk.duration)}</span>
                          </div>
                          <div className="font-mono-tabular text-[10px] text-[var(--ink-muted)] truncate">
                            {quality.tier} · {trk.bitrateKbps} kbps
                          </div>
                          <div className="mt-1 flex items-center justify-end gap-1 border-t border-[var(--hairline)] pt-1.5">
                            <button
                              type="button"
                              aria-label={`Move ${trk.title} earlier`}
                              disabled={idx === 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (activePlaylist) onReorderTracks(activePlaylist.id, idx, idx - 1);
                              }}
                              className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer"
                            >
                              <KubaiIcons.ChevronUp size={15} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${trk.title} later`}
                              disabled={idx === tracks.length - 1}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (activePlaylist) onReorderTracks(activePlaylist.id, idx, idx + 1);
                              }}
                              className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer"
                            >
                              <KubaiIcons.ChevronDown size={15} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </SwipeToDeleteRow>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col">
                {/* Tabular Column Header */}
                <div className="grid grid-cols-[36px_minmax(0,1fr)_78px] sm:grid-cols-[52px_minmax(0,1fr)_128px_54px_62px_96px] md:grid-cols-[52px_minmax(0,1fr)_110px_132px_54px_64px_96px] items-center border-b border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.7)] py-2.5 font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                  <div className="pl-2 text-center font-medium">#</div>
                  <div className="px-2 font-medium">Title / Artist</div>
                  <div className="hidden md:block px-2 font-medium">Style</div>
                  <div className="hidden sm:block px-2 font-medium">Quality / KBPS</div>
                  <div className="hidden sm:block px-2 text-right font-medium">BPM</div>
                  <div className="hidden sm:block px-2 text-right font-medium">Duration</div>
                  <div className="pr-2 text-right font-medium">Order</div>
                </div>

                {/* Swipe-enabled Tabular Tracklist Rows */}
                <div className="flex flex-col">
                  {tracks.map((trk, idx) => {
                    const isCurrent = trk.id === currentTrackId && !isRadioActive;
                    const isPlayingThis = isCurrent && isPlaying;
                    const isDeleting = deletingTrackIds.includes(trk.id);
                    const isSelected = selectionMode && selectedTrackIds.includes(trk.id);
                    const quality = formatAudioQuality(trk);
                    return (
                      <SwipeToDeleteRow
                        key={`${trk.id}-${idx}`}
                        enabled={swipeToDeleteEnabled}
                        isDeleting={isDeleting}
                        deleteAriaLabel={`Remove ${trk.title} from playlist`}
                        testId="playlist-track-swipe-row"
                        beamTestId="playlist-track-delete-glow-beam"
                        onRequestDelete={() => removeIdsFromActivePlaylist([trk.id], false)}
                      >
                        <div
                          data-testid="playlist-track-row"
                          data-track-id={trk.id}
                          data-playing={isPlayingThis ? 'true' : 'false'}
                          data-deleting={isDeleting ? 'true' : 'false'}
                          draggable={!isDeleting && !swipeToDeleteEnabled}
                          onDragStart={(e) => {
                            if (isDeleting) return;
                            handleTrackDragStart(e, trk.id, idx);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragOverIndex(idx);
                          }}
                          onDrop={() => {
                            if (dragIndex !== null && activePlaylist) {
                              onReorderTracks(activePlaylist.id, dragIndex, idx);
                            }
                            setDragIndex(null);
                            setDragOverIndex(null);
                            setDraggingTrackIds([]);
                          }}
                          onDragEnd={() => {
                            setDragIndex(null);
                            setDragOverIndex(null);
                            setDraggingTrackIds([]);
                            setIsTrashOver(false);
                          }}
                          onClick={(e) => {
                            if (isDeleting) return;
                            if (selectionMode) {
                              toggleSelectTrack(trk.id, idx, e.shiftKey, e.ctrlKey || e.metaKey);
                            } else {
                              onPlayTrack(trk);
                            }
                          }}
                          className={`grid grid-cols-[36px_minmax(0,1fr)_78px] sm:grid-cols-[52px_minmax(0,1fr)_128px_54px_62px_96px] md:grid-cols-[52px_minmax(0,1fr)_110px_132px_54px_64px_96px] items-center select-none border-b transition-colors cursor-pointer ${
                            isDeleting
                              ? 'border-[#E15554]/85 bg-[#E15554]/14'
                              : dragOverIndex === idx
                                ? 'border-[var(--hairline)] bg-[rgba(var(--signal-rgb),0.16)] border-t-2 border-t-[var(--signal)]'
                                : isSelected || isPlayingThis
                                  ? 'border-[var(--hairline)] bg-[rgba(var(--signal-rgb),0.09)]'
                                  : 'border-[var(--hairline)] bg-[var(--panel-bg)] hover:bg-[rgba(var(--panel-rgb),0.85)]'
                          }`}
                        >
                          <div className="py-2 pl-2 text-center font-mono-tabular text-xs text-[var(--ink-muted)] cursor-grab">
                            <div className="inline-flex items-center gap-1.5">
                              {selectionMode && (
                                <input
                                  type="checkbox"
                                  data-testid="playlist-track-checkbox"
                                  checked={isSelected}
                                  onChange={() => {}}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (isDeleting) return;
                                    toggleSelectTrack(trk.id, idx, e.shiftKey, e.ctrlKey || e.metaKey);
                                  }}
                                  aria-label={`Select ${trk.title}`}
                                  className="h-3.5 w-3.5 accent-[var(--signal)] cursor-pointer"
                                />
                              )}
                              <span className={isCurrent ? 'text-[var(--signal)] font-semibold' : ''}>
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                            </div>
                          </div>

                          <div className="min-w-0 py-2 px-2">
                            <button
                              type="button"
                              data-testid="playlist-track-play-btn"
                              aria-pressed={isPlayingThis}
                              title={
                                selectionMode
                                  ? `Select ${trk.title}`
                                  : isPlayingThis
                                    ? `Stop ${trk.title}`
                                    : `Play ${trk.title}`
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isDeleting) return;
                                if (selectionMode) {
                                  toggleSelectTrack(trk.id, idx, e.shiftKey, e.ctrlKey || e.metaKey);
                                } else {
                                  onPlayTrack(trk);
                                }
                              }}
                              className="flex w-full min-w-0 items-center gap-2.5 text-left cursor-pointer touch-manipulation"
                            >
                              <div className="h-9 w-9 shrink-0 overflow-hidden border border-[var(--hairline)] bg-[var(--well-bg)]">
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
                                  className={`truncate text-sm font-medium ${
                                    isCurrent ? 'text-[var(--signal)]' : 'text-[var(--ink)]'
                                  }`}
                                >
                                  {trk.title}
                                </div>
                                <div className="truncate text-xs text-[var(--ink-muted)]">
                                  {trk.artist}
                                  <span className="hidden sm:inline"> · {trk.album}</span>
                                  <span className="sm:hidden"> · {trk.bpm} BPM</span>
                                </div>
                              </div>
                            </button>
                          </div>

                          <div className="hidden md:block truncate py-2 px-2 text-xs text-[var(--ink-muted)]">
                            {trk.style}
                          </div>

                          <div
                            className="hidden sm:block py-2 px-2 font-mono-tabular text-xs"
                            title={quality.detailed}
                          >
                            <div className="text-[var(--ink)] truncate">{quality.compact}</div>
                            <div className="text-[10px] text-[var(--ink-muted)] truncate">
                              {quality.tier}
                            </div>
                          </div>

                          <div className="hidden sm:block py-2 px-2 text-right font-mono-tabular text-xs text-[var(--ink)]">
                            {trk.bpm}
                          </div>

                          <div className="hidden sm:block py-2 px-2 text-right font-mono-tabular text-xs text-[var(--ink-muted)]">
                            {formatDuration(trk.duration)}
                          </div>

                          <div className="py-2 pr-2 text-right">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                aria-label={
                                  lovedTrackIds.includes(trk.id)
                                    ? `Remove ${trk.title} from Loved`
                                    : `Love ${trk.title}`
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleLoveTrack(trk.id);
                                }}
                                className={`inline-flex h-8 w-8 items-center justify-center cursor-pointer ${
                                  lovedTrackIds.includes(trk.id)
                                    ? 'text-[var(--signal)]'
                                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                {lovedTrackIds.includes(trk.id) ? (
                                  <KubaiIcons.HeartFilled size={14} />
                                ) : (
                                  <KubaiIcons.Heart size={14} />
                                )}
                              </button>
                              <button
                                type="button"
                                aria-label={`Move ${trk.title} up`}
                                disabled={idx === 0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (activePlaylist) {
                                    onReorderTracks(activePlaylist.id, idx, idx - 1);
                                  }
                                }}
                                className="inline-flex h-8 w-8 items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer"
                              >
                                <KubaiIcons.ChevronUp size={15} />
                              </button>
                              <button
                                type="button"
                                aria-label={`Move ${trk.title} down`}
                                disabled={idx === tracks.length - 1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (activePlaylist) {
                                    onReorderTracks(activePlaylist.id, idx, idx + 1);
                                  }
                                }}
                                className="inline-flex h-8 w-8 items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-30 cursor-pointer"
                              >
                                <KubaiIcons.ChevronDown size={15} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </SwipeToDeleteRow>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          </>
          )}
        </SwFrame>
      </div>
    </div>
  );
};
