import React, { useMemo, useRef, useState } from 'react';
import type { Playlist, Track } from '../types/audio';
import { formatAudioQuality, formatDuration } from '../utils/audioLogic';
import { SwFrame, SwKey } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';

export const LOVED_PLAYLIST_ID = 'pl-loved-pq';

interface PlaylistViewProps {
  playlists: Playlist[];
  activePlaylistId: string;
  tracksById: Record<string, Track>;
  currentTrackId: string | null;
  lovedTrackIds: string[];
  pqVaultUpdatedAt: string | null;
  onSelectPlaylist: (id: string) => void;
  onCreatePlaylist: (name: string) => void;
  onRenamePlaylist: (id: string, name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onReorderTracks: (playlistId: string, fromIdx: number, toIdx: number) => void;
  onSmartBpmRandomize: (playlistId: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  onToggleLoveTrack: (trackId: string) => void;
  onExportPqVault: (passphrase?: string) => Promise<void>;
  onImportPqVault: (fileText: string, passphrase?: string) => Promise<string>;
  onPlayTrack: (track: Track) => void;
}

export const PlaylistView: React.FC<PlaylistViewProps> = ({
  playlists,
  activePlaylistId,
  tracksById,
  currentTrackId,
  lovedTrackIds,
  pqVaultUpdatedAt,
  onSelectPlaylist,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onReorderTracks,
  onSmartBpmRandomize,
  onRemoveTrackFromPlaylist,
  onToggleLoveTrack,
  onExportPqVault,
  onImportPqVault,
  onPlayTrack,
}) => {
  const [displayMode, setDisplayMode] = useState<'list' | 'covers'>('list');
  const [modalMode, setModalMode] = useState<'create' | 'rename' | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [nameError, setNameError] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [bpmNotice, setBpmNotice] = useState('');
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultStatus, setVaultStatus] = useState('');
  const pqImportRef = useRef<HTMLInputElement | null>(null);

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

  const totalDuration = useMemo(
    () => tracks.reduce((sum, t) => sum + t.duration, 0),
    [tracks]
  );

  const avgBpm = useMemo(() => {
    if (tracks.length === 0) return 0;
    return Math.round(tracks.reduce((sum, t) => sum + t.bpm, 0) / tracks.length);
  }, [tracks]);

  const openCreateModal = () => {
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

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned) {
      setNameError('Enter a playlist title.');
      return;
    }
    if (modalMode === 'create') {
      onCreatePlaylist(cleaned);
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
    if (!activePlaylist) return;
    if (selectedTrackId && activePlaylist.trackIds.includes(selectedTrackId)) {
      if (isLovedActive) {
        onToggleLoveTrack(selectedTrackId);
      } else {
        onRemoveTrackFromPlaylist(activePlaylist.id, selectedTrackId);
      }
      setSelectedTrackId(null);
      return;
    }
    if (!isLovedActive && playlists.length > 1) {
      onDeletePlaylist(activePlaylist.id);
    }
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

  return (
    <div className="flex h-full min-h-0 flex-row gap-3 p-3 sm:p-5">
      <input
        ref={pqImportRef}
        type="file"
        accept=".aerison-pq,.sonor-pq,.json"
        onChange={handleImportVaultFile}
        className="hidden"
      />

      {/* Vertical Contextual Icon Menu */}
      <SwFrame className="flex w-[54px] shrink-0 flex-col items-center gap-1.5 py-2.5 px-1.5">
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

        <SwKey
          size="icon"
          variant="danger"
          disabled={!selectedTrackId && (isLovedActive || playlists.length <= 1)}
          aria-label={
            selectedTrackId ? 'Delete selected track from playlist' : 'Delete active playlist'
          }
          title={selectedTrackId ? 'Delete selected track' : 'Delete playlist'}
          onClick={handleDeleteAction}
        >
          <KubaiIcons.Trash size={18} />
        </SwKey>
      </SwFrame>

      {/* Main Playlist Area */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-hidden">
        {/* Playlist Selector Bar */}
        <SwFrame className="px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {allPlaylists.map((pl) => {
                const isLovedItem = pl.id === LOVED_PLAYLIST_ID;
                return (
                  <SwKey
                    key={pl.id}
                    size="sm"
                    active={pl.id === activePlaylist?.id}
                    led
                    data-testid={isLovedItem ? 'playlist-tab-loved' : undefined}
                    onClick={() => {
                      onSelectPlaylist(pl.id);
                      setSelectedTrackId(null);
                    }}
                  >
                    {isLovedItem && <KubaiIcons.HeartFilled size={13} className="text-[var(--signal)]" />}
                    <span>{pl.name}</span>
                    <span className="font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                      {pl.trackIds.length}
                    </span>
                  </SwKey>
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

        {/* Tracklist Surface (List or Cover Grid) */}
        <SwFrame
          label={
            isLovedActive
              ? 'LOVED TRACKS · DECRYPTED FROM QUANTUM-RESISTANT VAULT'
              : `${activePlaylist?.name ?? 'TRACKLIST'} · DRAG TO REORDER`
          }
          rightSlot={
            <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
              {displayMode === 'covers' ? 'COVER GALLERY' : 'TABULAR LIST'}
            </span>
          }
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto p-2.5 sm:p-3">
            {tracks.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-[var(--ink-muted)]">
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
                    <p>This playlist has no tracks yet. Drop audio files anywhere or import folders.</p>
                  </>
                )}
              </div>
            ) : displayMode === 'covers' ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {tracks.map((trk, idx) => {
                  const isCurrent = trk.id === currentTrackId;
                  const isSelected = trk.id === selectedTrackId;
                  const quality = formatAudioQuality(trk);
                  return (
                    <div
                      key={`${trk.id}-${idx}`}
                      draggable
                      onDragStart={() => setDragIndex(idx)}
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
                      }}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      onClick={() => setSelectedTrackId(trk.id)}
                      className={`group relative flex flex-col border transition-colors ${
                        dragOverIndex === idx
                          ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.14)]'
                          : isSelected || isCurrent
                            ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.08)]'
                            : 'border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.55)] hover:border-[var(--hairline-strong)]'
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
                        <button
                          type="button"
                          aria-label={`Play ${trk.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayTrack(trk);
                          }}
                          className="absolute right-2 bottom-2 flex h-10 w-10 items-center justify-center border border-[var(--signal)] bg-[var(--signal)] text-[var(--signal-ink)] opacity-95 hover:brightness-110 cursor-pointer"
                        >
                          <KubaiIcons.Play size={16} />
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
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.7)] font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                      <th className="w-10 py-2.5 pl-2 text-center font-medium">#</th>
                      <th className="py-2.5 px-2 font-medium">Title / Artist</th>
                      <th className="hidden md:table-cell py-2.5 px-2 font-medium">Style</th>
                      <th className="py-2.5 px-2 text-right font-medium">BPM</th>
                      <th className="hidden sm:table-cell py-2.5 px-2 font-medium">Quality / KBPS</th>
                      <th className="py-2.5 px-2 text-right font-medium">Duration</th>
                      <th className="w-24 py-2.5 pr-2 text-right font-medium">Order</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tracks.map((trk, idx) => {
                      const isCurrent = trk.id === currentTrackId;
                      const isSelected = trk.id === selectedTrackId;
                      const quality = formatAudioQuality(trk);
                      return (
                        <tr
                          key={`${trk.id}-${idx}`}
                          draggable
                          onDragStart={() => setDragIndex(idx)}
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
                          }}
                          onDragEnd={() => {
                            setDragIndex(null);
                            setDragOverIndex(null);
                          }}
                          onClick={() => setSelectedTrackId(trk.id)}
                          className={`border-b border-[var(--hairline)] transition-colors ${
                            dragOverIndex === idx
                              ? 'bg-[rgba(var(--signal-rgb),0.16)] border-t-2 border-t-[var(--signal)]'
                              : isSelected
                                ? 'bg-[rgba(var(--signal-rgb),0.09)]'
                                : 'hover:bg-[rgba(var(--panel-rgb),0.6)]'
                          }`}
                        >
                          <td className="py-2 pl-2 text-center font-mono-tabular text-xs text-[var(--ink-muted)] cursor-grab">
                            <span className={isCurrent ? 'text-[var(--signal)] font-semibold' : ''}>
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                          </td>
                          <td className="py-2 px-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onPlayTrack(trk);
                              }}
                              className="flex items-center gap-2.5 text-left cursor-pointer"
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
                              <div className="min-w-0">
                                <div
                                  className={`truncate text-sm font-medium ${
                                    isCurrent ? 'text-[var(--signal)]' : 'text-[var(--ink)]'
                                  }`}
                                >
                                  {trk.title}
                                </div>
                                <div className="truncate text-xs text-[var(--ink-muted)]">
                                  {trk.artist} · {trk.album}
                                </div>
                              </div>
                            </button>
                          </td>
                          <td className="hidden md:table-cell py-2 px-2 text-xs text-[var(--ink-muted)]">
                            {trk.style}
                          </td>
                          <td className="py-2 px-2 text-right font-mono-tabular text-xs text-[var(--ink)]">
                            {trk.bpm}
                          </td>
                          <td
                            className="hidden sm:table-cell py-2 px-2 font-mono-tabular text-xs"
                            title={quality.detailed}
                          >
                            <div className="text-[var(--ink)] whitespace-nowrap">
                              {quality.compact}
                            </div>
                            <div className="text-[10px] text-[var(--ink-muted)] whitespace-nowrap">
                              {quality.tier}
                            </div>
                          </td>
                          <td className="py-2 px-2 text-right font-mono-tabular text-xs text-[var(--ink-muted)]">
                            {formatDuration(trk.duration)}
                          </td>
                          <td className="py-2 pr-2 text-right">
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
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </SwFrame>
      </div>
    </div>
  );
};
