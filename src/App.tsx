import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyzeDroppedAudioFile, SonorAudioEngine } from './audio/AudioEngine';
import { EqualizerView } from './components/EqualizerView';
import { FileExplorerView } from './components/FileExplorerView';
import { SwKey, SwKnob } from './components/InstrumentKit';
import { KubaiIcons } from './components/KubaiIcons';
import { PlayerStageView } from './components/PlayerStageView';
import { LOVED_PLAYLIST_ID, PlaylistView } from './components/PlaylistView';
import { RadioView } from './components/RadioView';
import { RustBuildModal } from './components/RustBuildModal';
import { SettingsView } from './components/SettingsView';
import {
  ALL_INITIAL_STATIONS,
  COUNTRY_COORDS,
  DEFAULT_EQ_BANDS,
  EQ_PRESETS,
  INITIAL_DRIVES,
  INITIAL_FOLDERS,
  INITIAL_HAM_STATIONS,
  INITIAL_PLAYLISTS,
  INITIAL_TRACKS,
} from './data/seedData';
import { getThemeById } from './data/themes';
import type {
  AppearanceSettings,
  AutoDjConfig,
  DeckTelemetry,
  DriveInfo,
  DspEffectsConfig,
  EqBand,
  EqPreset,
  FeatureScreen,
  Playlist,
  RadioStation,
  Track,
  VirtualFolderNode,
  WindowSizeMode,
} from './types/audio';
import {
  buildSmartBpmPlaylist,
  computeAutoGainDb,
  deduplicateStations,
  filterImportableAudioFiles,
  formatDuration,
  isDuplicateStation,
  removeTracksFromPlayerState,
  reorderList,
  sanitizeUniqueStations,
} from './utils/audioLogic';
import {
  buildCoverCacheKey,
  fetchCoverArtOnline,
  NEUTRAL_COVER_DATA_URI,
  resolveTrackMetadataAndCover,
  setCachedCover,
} from './utils/coverArt';
import {
  buildLightweightTrackRef,
  deleteFileHandleRef,
  fetchNativeDrives,
  loadImportedTrackRefs,
  resolveTrackSourceForPlayback,
  saveImportedTrackRefs,
  verifyTrackAccessibility,
  type PickedDirectoryFile,
} from './utils/localFsBridge';
import {
  decryptLovedTracksVault,
  encryptLovedTracksVault,
  getOrCreateDeviceVaultKey,
  loadEncryptedVaultFromStorage,
  saveEncryptedVaultToStorage,
  validateVaultEnvelope,
} from './utils/pqCrypto';
import { fetchRadioBrowserStations, reportRadioBrowserClick } from './utils/radioBrowser';

const SCREENS: {
  id: FeatureScreen;
  label: string;
  icon: React.FC<{ size?: number; className?: string }>;
}[] = [
  { id: 'player', label: 'Player & Auto-DJ', icon: KubaiIcons.Deck },
  { id: 'explorer', label: 'File System Explorer', icon: KubaiIcons.Folder },
  { id: 'playlists', label: 'Playlists & BPM Mix', icon: KubaiIcons.Playlist },
  { id: 'equalizer', label: 'Equalizer & DSP FX', icon: KubaiIcons.Equalizer },
  { id: 'radio', label: 'Internet Radio & Globe', icon: KubaiIcons.Radio },
  { id: 'settings', label: 'Settings & 40 Themes', icon: KubaiIcons.Settings },
];

const STORAGE_KEYS = {
  playlists: 'sonor_playlists_v1',
  stations: 'sonor_stations_v1',
  appearance: 'sonor_appearance_v1',
  dspFx: 'sonor_dsp_fx_v1',
  autoGain: 'sonor_autogain_v1',
};

const DEFAULT_APPEARANCE: AppearanceSettings = {
  themeId: 'obsidian-amber',
  floatingWindow: false,
  transparentPlayer: false,
  chassisOpacity: 82,
  backdropBlurPx: 14,
  backgroundType: 'none',
  backgroundUrl: '',
  backgroundDim: 35,
};

const DEFAULT_DSP_EFFECTS: DspEffectsConfig = {
  chorusEnabled: false,
  chorusDepth: 45,
  echoEnabled: false,
  echoMix: 30,
  echoTimeMs: 260,
  flangerEnabled: false,
  flangerDepth: 40,
  dolbyAtmosEnabled: false,
  dolbyAtmosDepth: 65,
};

function loadStoredArray<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function loadStoredObject<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? { ...fallback, ...parsed } : fallback;
  } catch {
    return fallback;
  }
}

function hexToRgbTriplet(hex: string): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return '19, 22, 28';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

function blendHairlineStrong(hex: string, isLight?: boolean): string {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return '#4B5364';
  const delta = isLight ? -36 : 36;
  const r = Math.max(0, Math.min(255, parseInt(clean.slice(0, 2), 16) + delta));
  const g = Math.max(0, Math.min(255, parseInt(clean.slice(2, 4), 16) + delta));
  const b = Math.max(0, Math.min(255, parseInt(clean.slice(4, 6), 16) + delta));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`;
}

export default function App() {
  // Core library & lightweight reference-only persistence for imported local tracks
  const [tracksById, setTracksById] = useState<Record<string, Track>>(() => {
    const base = Object.fromEntries(INITIAL_TRACKS.map((t) => [t.id, t]));
    const savedRefs = loadImportedTrackRefs();
    for (const ref of savedRefs) {
      base[ref.id] = ref;
    }
    return base;
  });
  const [drives, setDrives] = useState<DriveInfo[]>(INITIAL_DRIVES);
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    loadStoredArray(STORAGE_KEYS.playlists, INITIAL_PLAYLISTS)
  );
  const [activePlaylistId, setActivePlaylistId] = useState<string>(
    () =>
      loadStoredArray(STORAGE_KEYS.playlists, INITIAL_PLAYLISTS)[0]?.id ?? INITIAL_PLAYLISTS[0].id
  );
  const [folders, setFolders] = useState<VirtualFolderNode[]>(() => {
    const savedRefs = loadImportedTrackRefs();
    if (savedRefs.length === 0) return INITIAL_FOLDERS;
    const grouped = new Map<string, { label: string; path: string; driveId: string; ids: string[] }>();
    for (const ref of savedRefs) {
      const key = ref.album || 'Imported Music';
      const entry = grouped.get(key) ?? {
        label: key,
        path: ref.filePath.replace(/[^/\\]+$/, '').replace(/[\\/]+$/, '') || `/${key}`,
        driveId: ref.driveId || 'drive-c',
        ids: [],
      };
      entry.ids.push(ref.id);
      grouped.set(key, entry);
    }
    const restoredNodes: VirtualFolderNode[] = Array.from(grouped.values()).map((g, idx) => ({
      id: `dir-restored-${idx}-${g.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: g.label,
      path: g.path,
      driveId: g.driveId,
      trackIds: g.ids,
      isRealImport: true,
    }));
    return [...INITIAL_FOLDERS, ...restoredNodes];
  });
  const [stations, setStations] = useState<RadioStation[]>(() => {
    const stored = sanitizeUniqueStations(
      loadStoredArray(STORAGE_KEYS.stations, ALL_INITIAL_STATIONS)
    );
    // Merge all pre-loaded Broadcast + HAM stations cleanly without duplicates
    const merged = deduplicateStations(ALL_INITIAL_STATIONS, stored);
    return sanitizeUniqueStations([...stored, ...merged.added]);
  });

  // Quantum-Resistant Encrypted Vault for Loved Tracks & Radio Stations (AES-256-GCM + PBKDF2-HMAC-SHA-512)
  const [lovedTrackIds, setLovedTrackIds] = useState<string[]>([]);
  const [pqVaultUpdatedAt, setPqVaultUpdatedAt] = useState<string | null>(null);
  const [pqHydrated, setPqHydrated] = useState(false);
  const radioBrowserBootedRef = useRef(false);
  const stationsRef = useRef(stations);
  stationsRef.current = stations;
  const tracksByIdRef = useRef(tracksById);
  tracksByIdRef.current = tracksById;

  // Appearance, 40 Color Themes, Transparent Player, Floating Window & Background Media
  const [appearance, setAppearance] = useState<AppearanceSettings>(() =>
    loadStoredObject(STORAGE_KEYS.appearance, DEFAULT_APPEARANCE)
  );

  // Navigation & 4 borderless window size modes
  const [activeScreen, setActiveScreen] = useState<FeatureScreen>('player');
  const [windowSize, setWindowSize] = useState<WindowSizeMode>('fullscreen');
  const [rustModalOpen, setRustModalOpen] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [isFetchingCover, setIsFetchingCover] = useState(false);
  const [isImportingFiles, setIsImportingFiles] = useState(false);

  // Android / mobile swipe-from-left primary menu state (hides primary nav until left-edge touch swipe)
  const [isMobileNavMode, setIsMobileNavMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const isAndroidUa = /Android/i.test(navigator.userAgent);
    return window.innerWidth < 768 || (isAndroidUa && window.innerWidth < 1024);
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const touchSwipeRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    mode: 'open' | 'close' | null;
  }>({ active: false, startX: 0, startY: 0, mode: null });

  useEffect(() => {
    const updateMobileMode = () => {
      const isAndroidUa = /Android/i.test(navigator.userAgent);
      const mobile = window.innerWidth < 768 || (isAndroidUa && window.innerWidth < 1024);
      setIsMobileNavMode(mobile);
      if (!mobile) setMobileNavOpen(false);
    };
    window.addEventListener('resize', updateMobileMode);
    return () => window.removeEventListener('resize', updateMobileMode);
  }, []);

  // Playback state
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(INITIAL_TRACKS[0].id);
  const [activeRadioId, setActiveRadioId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(INITIAL_TRACKS[0].duration);
  const [volume, setVolume] = useState(0.78);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [autoGainEnabled, setAutoGainEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.autoGain) === 'true';
    } catch {
      return false;
    }
  });
  const [statusNote, setStatusNote] = useState('');

  // Auto-DJ state
  const [autoDj, setAutoDj] = useState<AutoDjConfig>({
    enabled: true,
    beatSync: true,
    crossfadeSeconds: 6,
    curve: 'bass-swap',
    autoTriggerRemainingSec: 7,
  });
  const [deckTelemetry, setDeckTelemetry] = useState<DeckTelemetry>({
    activeDeck: 'A',
    isTransitioning: false,
    transitionProgress: 0,
    pitchRatio: 1,
    incomingTrackId: null,
  });

  // Equalizer & Optional Modulation / Spatial DSP state
  const [eqBands, setEqBands] = useState<EqBand[]>(DEFAULT_EQ_BANDS);
  const [activePresetId, setActivePresetId] = useState<string>('flat');
  const [preamp, setPreamp] = useState(0);
  const [qFactor, setQFactor] = useState(1.4);
  const [stereoWidth, setStereoWidth] = useState(100);
  const [subHarmonic, setSubHarmonic] = useState(0);
  const [limiterDb, setLimiterDb] = useState(-1);
  const [eqBypass, setEqBypass] = useState(false);
  const [dspEffects, setDspEffects] = useState<DspEffectsConfig>(() =>
    loadStoredObject(STORAGE_KEYS.dspFx, DEFAULT_DSP_EFFECTS)
  );

  const quickFileInputRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<SonorAudioEngine | null>(null);
  const autoTriggeredForRef = useRef<string | null>(null);

  const activeTheme = useMemo(() => getThemeById(appearance.themeId), [appearance.themeId]);

  // Apply active theme + Transparent Player CSS variables globally to :root
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--chassis-bg', activeTheme.chassisBg);
    root.style.setProperty('--chassis-rgb', hexToRgbTriplet(activeTheme.chassisBg));
    root.style.setProperty('--panel-bg', activeTheme.panelBg);
    root.style.setProperty('--panel-rgb', hexToRgbTriplet(activeTheme.panelBg));
    root.style.setProperty('--well-bg', activeTheme.wellBg);
    root.style.setProperty('--well-rgb', hexToRgbTriplet(activeTheme.wellBg));
    root.style.setProperty('--hairline', activeTheme.hairline);
    root.style.setProperty(
      '--hairline-strong',
      blendHairlineStrong(activeTheme.hairline, activeTheme.isLight)
    );
    root.style.setProperty('--signal', activeTheme.signal);
    root.style.setProperty('--signal-rgb', hexToRgbTriplet(activeTheme.signal));
    root.style.setProperty('--signal-ink', activeTheme.signalInk);
    root.style.setProperty('--ink', activeTheme.ink);
    root.style.setProperty('--ink-muted', activeTheme.inkMuted);

    if (appearance.transparentPlayer) {
      const panelAlpha = Math.max(0.3, Math.min(1, appearance.chassisOpacity / 100));
      const chassisAlpha = Math.max(0.24, panelAlpha - 0.1);
      const wellAlpha = Math.min(0.92, panelAlpha + 0.04);
      root.style.setProperty('--panel-alpha', panelAlpha.toFixed(2));
      root.style.setProperty('--chassis-alpha', chassisAlpha.toFixed(2));
      root.style.setProperty('--well-alpha', wellAlpha.toFixed(2));
    } else {
      root.style.setProperty('--panel-alpha', '1');
      root.style.setProperty('--chassis-alpha', '1');
      root.style.setProperty('--well-alpha', '1');
    }
  }, [activeTheme, appearance.transparentPlayer, appearance.chassisOpacity]);

  // Persist playlists, appearance & DSP FX (radio stations are encrypted in the .sonor-pq vault)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.playlists, JSON.stringify(playlists));
    } catch {
      // ignore storage quota
    }
  }, [playlists]);

  useEffect(() => {
    try {
      // Never persist transient blob: URLs across reloads
      const safeToStore = appearance.backgroundUrl.startsWith('blob:')
        ? { ...appearance, backgroundType: 'none', backgroundUrl: '' }
        : appearance;
      localStorage.setItem(STORAGE_KEYS.appearance, JSON.stringify(safeToStore));
    } catch {
      // ignore storage quota
    }
  }, [appearance]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.dspFx, JSON.stringify(dspEffects));
    } catch {
      // ignore storage quota
    }
  }, [dspEffects]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.autoGain, autoGainEnabled ? 'true' : 'false');
    } catch {
      // ignore storage quota
    }
  }, [autoGainEnabled]);

  // Hydrate Loved Tracks & Radio Stations from the quantum-resistant encrypted vault on startup
  useEffect(() => {
    let active = true;
    const hydratePqVault = async () => {
      const env = loadEncryptedVaultFromStorage();
      if (!env) {
        if (active) setPqHydrated(true);
        return;
      }
      try {
        const key = getOrCreateDeviceVaultKey();
        const payload = await decryptLovedTracksVault(env, key);
        if (!active) return;
        setLovedTrackIds(payload.lovedTrackIds);
        setPqVaultUpdatedAt(payload.updatedAt);
        if (payload.tracks.length > 0) {
          setTracksById((prev) => {
            const next = { ...prev };
            payload.tracks.forEach((t) => {
              if (!next[t.id]) next[t.id] = t;
            });
            return next;
          });
        }
        if (Array.isArray(payload.radioStations) && payload.radioStations.length > 0) {
          const restored = sanitizeUniqueStations(payload.radioStations);
          const mergedAll = deduplicateStations(ALL_INITIAL_STATIONS, restored);
          const mergedHam = deduplicateStations(INITIAL_HAM_STATIONS, [...restored, ...mergedAll.added]);
          setStations(sanitizeUniqueStations([...restored, ...mergedAll.added, ...mergedHam.added]));
        }
      } catch {
        // Ignore if device key rotated or vault corrupted
      } finally {
        if (active) setPqHydrated(true);
      }
    };
    void hydratePqVault();
    return () => {
      active = false;
    };
  }, []);

  // Auto-import live global radio stations from api.radio-browser.info on player startup (strictly deduplicated)
  useEffect(() => {
    if (!pqHydrated || radioBrowserBootedRef.current) return;
    radioBrowserBootedRef.current = true;
    let active = true;
    const importFromRadioBrowser = async () => {
      try {
        const result = await fetchRadioBrowserStations(60);
        if (!active || result.stations.length === 0) return;
        const previewDedup = deduplicateStations(result.stations, stationsRef.current);
        if (previewDedup.added.length > 0) {
          setStations((prev) => {
            const dedup = deduplicateStations(result.stations, prev);
            if (dedup.added.length === 0) return prev;
            return sanitizeUniqueStations([...prev, ...dedup.added]);
          });
          setStatusNote(
            `Radio-Browser (${result.mirror}): imported ${previewDedup.added.length} station(s)${
              previewDedup.skippedCount > 0
                ? ` · ${previewDedup.skippedCount} duplicate(s) skipped`
                : ''
            }`
          );
        }
      } catch {
        // Offline or mirror unavailable: retain seeded + encrypted vault catalog cleanly
      }
    };
    void importFromRadioBrowser();
    return () => {
      active = false;
    };
  }, [pqHydrated]);

  // Automatically re-encrypt and save Loved Tracks + Radio Stations into the PQ vault
  useEffect(() => {
    if (!pqHydrated) return;
    let active = true;
    const persistVault = async () => {
      try {
        const key = getOrCreateDeviceVaultKey();
        const lovedTracks = lovedTrackIds.map((id) => tracksById[id]).filter(Boolean);
        const envelope = await encryptLovedTracksVault(lovedTrackIds, lovedTracks, key, stations);
        if (!active) return;
        saveEncryptedVaultToStorage(envelope);
        setPqVaultUpdatedAt(envelope.updatedAt);
        // Remove legacy plaintext radio stations key once safely encrypted at rest
        try {
          localStorage.removeItem(STORAGE_KEYS.stations);
        } catch {
          // ignore storage access errors
        }
      } catch {
        // ignore encryption storage failure
      }
    };
    void persistVault();
    return () => {
      active = false;
    };
  }, [lovedTrackIds, tracksById, stations, pqHydrated]);

  const activePlaylist = useMemo(() => {
    if (activePlaylistId === LOVED_PLAYLIST_ID) {
      return {
        id: LOVED_PLAYLIST_ID,
        name: 'Loved Tracks',
        description: 'Decrypted from quantum-resistant encrypted vault',
        createdAt: pqVaultUpdatedAt?.slice(0, 10) ?? 'Encrypted',
        trackIds: lovedTrackIds,
      };
    }
    return playlists.find((p) => p.id === activePlaylistId) ?? playlists[0];
  }, [playlists, activePlaylistId, lovedTrackIds, pqVaultUpdatedAt]);

  const currentTrack = currentTrackId ? tracksById[currentTrackId] ?? null : null;
  const currentRadio = activeRadioId ? stations.find((s) => s.id === activeRadioId) ?? null : null;
  const autoGainDb = useMemo(
    () => (autoGainEnabled ? computeAutoGainDb(currentTrack?.loudnessLufs, -14) : 0),
    [autoGainEnabled, currentTrack?.loudnessLufs]
  );

  const nextTrack = useMemo(() => {
    if (!activePlaylist || activePlaylist.trackIds.length === 0) return null;
    const list = activePlaylist.trackIds;
    const idx = currentTrackId ? list.indexOf(currentTrackId) : -1;
    if (shuffle && list.length > 1) {
      const candidates = list.filter((id) => id !== currentTrackId);
      const nextId = candidates[Math.floor(idx + 1) % candidates.length];
      return tracksById[nextId] ?? null;
    }
    const nextIdx = idx >= 0 ? (idx + 1) % list.length : 0;
    return tracksById[list[nextIdx]] ?? null;
  }, [activePlaylist, currentTrackId, shuffle, tracksById]);

  const nextTrackRef = useRef(nextTrack);
  nextTrackRef.current = nextTrack;
  const autoDjRef = useRef(autoDj);
  autoDjRef.current = autoDj;
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;

  // Persist lightweight imported local track references (never copies full audio file bytes)
  useEffect(() => {
    saveImportedTrackRefs(Object.values(tracksById));
  }, [tracksById]);

  // Probe real OS drives when running inside the native Rust desktop shell
  useEffect(() => {
    let active = true;
    const loadDrives = async () => {
      const native = await fetchNativeDrives();
      if (!active || !native || native.length === 0) return;
      setDrives([...native, ...INITIAL_DRIVES]);
    };
    void loadDrives();
    return () => {
      active = false;
    };
  }, []);

  // Remove tracks strictly from the player & playlists (NEVER deletes any audio files on any drive)
  const handleRemoveTracksFromPlayer = useCallback(
    (trackIds: string[], customNote?: string) => {
      if (trackIds.length === 0) return;
      const removeSet = new Set(trackIds);

      // Release stored browser handle references cleanly (never touches the underlying disk file)
      for (const id of trackIds) {
        const trk = tracksByIdRef.current[id];
        if (trk?.fileHandleKey) {
          void deleteFileHandleRef(trk.fileHandleKey);
        }
        if (trk?.sourceUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(trk.sourceUrl);
        }
      }

      const result = removeTracksFromPlayerState(
        tracksByIdRef.current,
        playlists,
        lovedTrackIds,
        trackIds
      );
      setTracksById(result.tracksById);
      setPlaylists(result.playlists);
      setLovedTrackIds(result.lovedTrackIds);

      // Remove references from imported folder nodes too (never touches disk)
      setFolders((prev) => {
        const cleanTree = (nodes: VirtualFolderNode[]): VirtualFolderNode[] =>
          nodes
            .map((node) => ({
              ...node,
              trackIds: node.trackIds.filter((id) => !removeSet.has(id)),
              children: node.children ? cleanTree(node.children) : undefined,
            }))
            .filter(
              (node) => !node.isRealImport || node.trackIds.length > 0 || (node.children?.length ?? 0) > 0
            );
        return cleanTree(prev);
      });

      if (currentTrackId && removeSet.has(currentTrackId)) {
        engineRef.current?.stop();
        setIsPlaying(false);
        setCurrentTime(0);
        const remainingIds = (activePlaylist?.trackIds ?? []).filter((id) => !removeSet.has(id));
        setCurrentTrackId(remainingIds[0] ?? Object.keys(result.tracksById)[0] ?? null);
      }

      setStatusNote(
        customNote ?? `Removed ${trackIds.length} track(s) from player (drive files untouched)`
      );
    },
    [activePlaylist?.trackIds, currentTrackId, lovedTrackIds, playlists]
  );

  // Check accessibility of all imported local tracks and automatically remove any that are no longer accessible
  const verifyAndPruneInaccessibleTracks = useCallback(async (): Promise<{ removedCount: number }> => {
    const locals = Object.values(tracksByIdRef.current).filter((t) => t.isLocalImport);
    if (locals.length === 0) return { removedCount: 0 };

    const missingIds: string[] = [];
    for (const trk of locals) {
      const ok = await verifyTrackAccessibility(trk);
      if (!ok) missingIds.push(trk.id);
    }

    if (missingIds.length > 0) {
      handleRemoveTracksFromPlayer(
        missingIds,
        `Removed ${missingIds.length} inaccessible local file(s) from player`
      );
    }
    return { removedCount: missingIds.length };
  }, [handleRemoveTracksFromPlayer]);

  // Verify imported track references on startup (auto-remove files no longer accessible on disk)
  const initialAccessibilityCheckedRef = useRef(false);
  useEffect(() => {
    if (!pqHydrated || initialAccessibilityCheckedRef.current) return;
    initialAccessibilityCheckedRef.current = true;
    void verifyAndPruneInaccessibleTracks();
  }, [pqHydrated, verifyAndPruneInaccessibleTracks]);

  const playTrackNow = useCallback(
    async (track: Track) => {
      let playableTrack = track;
      if (track.isLocalImport) {
        const resolvedUrl = await resolveTrackSourceForPlayback(track);
        if (!resolvedUrl) {
          handleRemoveTracksFromPlayer(
            [track.id],
            `Removed "${track.title}" — file is no longer accessible on drive`
          );
          return;
        }
        if (resolvedUrl !== track.sourceUrl) {
          playableTrack = { ...track, sourceUrl: resolvedUrl };
          setTracksById((prev) => ({ ...prev, [track.id]: playableTrack }));
        }
      }

      setActiveRadioId(null);
      setCurrentTrackId(playableTrack.id);
      setDuration(playableTrack.duration);
      setCurrentTime(0);
      setIsPlaying(true);
      setStatusNote('');
      autoTriggeredForRef.current = null;
      await engineRef.current?.playTrack(playableTrack, 0);
    },
    [handleRemoveTracksFromPlayer]
  );

  const triggerAutoDjBlend = useCallback(async (target: Track) => {
    if (!engineRef.current) return;
    setActiveRadioId(null);
    setCurrentTrackId(target.id);
    setDuration(target.duration);
    setCurrentTime(0);
    setIsPlaying(true);
    setStatusNote(`Auto-DJ beat-matched blend → ${target.title} (${target.bpm} BPM)`);
    autoTriggeredForRef.current = null;
    setDeckTelemetry((prev) => ({
      ...prev,
      activeDeck: prev.activeDeck === 'A' ? 'B' : 'A',
      isTransitioning: true,
      transitionProgress: 0,
      incomingTrackId: target.id,
    }));
    await engineRef.current.transitionToTrack(target, autoDjRef.current);
  }, []);

  // Initialize singleton Web Audio Engine
  useEffect(() => {
    const engine = new SonorAudioEngine({
      onTimeUpdate: (ct, dur) => {
        setCurrentTime(ct);
        if (dur > 0) setDuration(dur);

        // Automatic beat-aware DJ crossfade near end of track
        const cur = currentTrackRef.current;
        const nxt = nextTrackRef.current;
        const cfg = autoDjRef.current;
        if (
          cfg.enabled &&
          !repeatRef.current &&
          cur &&
          nxt &&
          nxt.id !== cur.id &&
          dur > cfg.crossfadeSeconds + 4 &&
          dur - ct <= cfg.crossfadeSeconds &&
          autoTriggeredForRef.current !== cur.id
        ) {
          autoTriggeredForRef.current = cur.id;
          void triggerAutoDjBlend(nxt);
        }
      },
      onTrackEnded: () => {
        const cur = currentTrackRef.current;
        if (repeatRef.current && cur) {
          void playTrackNow(cur);
          return;
        }
        const nxt = nextTrackRef.current;
        if (nxt) {
          void playTrackNow(nxt);
        } else {
          setIsPlaying(false);
        }
      },
      onTransitionUpdate: (progress, isTransitioning, pitchRatio) => {
        setDeckTelemetry((prev) => ({
          ...prev,
          transitionProgress: progress,
          isTransitioning,
          pitchRatio,
        }));
      },
      onStatusMessage: (msg) => setStatusNote(msg),
    });

    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [playTrackNow, triggerAutoDjBlend]);

  // Sync EQ & Optional DSP Effects (Chorus, Echo, Flanger, Dolby Atmos) with engine
  useEffect(() => {
    engineRef.current?.applyEq(eqBands, preamp, subHarmonic, limiterDb, eqBypass);
  }, [eqBands, preamp, subHarmonic, limiterDb, eqBypass]);

  useEffect(() => {
    engineRef.current?.applyEffects(dspEffects, eqBypass);
  }, [dspEffects, eqBypass]);

  // Sync volume/mute & Auto-Gain (-14 LUFS loudness normalization)
  useEffect(() => {
    engineRef.current?.setVolume(volume);
    engineRef.current?.setMuted(muted);
  }, [volume, muted]);

  useEffect(() => {
    engineRef.current?.setAutoGain(autoGainEnabled, currentTrack?.loudnessLufs);
  }, [autoGainEnabled, currentTrack?.loudnessLufs]);

  const getFrequencyData = useCallback((buf: Uint8Array<ArrayBuffer>) => {
    engineRef.current?.getFrequencyData(buf);
  }, []);

  const handleTogglePlay = async () => {
    if (isPlaying) {
      engineRef.current?.pause();
      setIsPlaying(false);
      return;
    }
    if (currentRadio) {
      setIsPlaying(true);
      await engineRef.current?.playRadioStation(currentRadio);
      return;
    }
    if (currentTrack) {
      setIsPlaying(true);
      if (currentTime > 0 && currentTime < duration) {
        await engineRef.current?.resume();
      } else {
        await engineRef.current?.playTrack(currentTrack, 0);
      }
    }
  };

  const handleStop = () => {
    engineRef.current?.stop();
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const handleNext = () => {
    if (!nextTrack) return;
    if (autoDj.enabled && isPlaying && !currentRadio) {
      void triggerAutoDjBlend(nextTrack);
    } else {
      void playTrackNow(nextTrack);
    }
  };

  const handlePrev = () => {
    if (!activePlaylist || activePlaylist.trackIds.length === 0) return;
    const list = activePlaylist.trackIds;
    const idx = currentTrackId ? list.indexOf(currentTrackId) : 0;
    const prevIdx = (idx - 1 + list.length) % list.length;
    const target = tracksById[list[prevIdx]];
    if (target) void playTrackNow(target);
  };

  const handlePlayRadio = async (station: RadioStation) => {
    if (activeRadioId === station.id && isPlaying) {
      engineRef.current?.stop();
      setIsPlaying(false);
      setStatusNote(`Stopped ${station.name}`);
      return;
    }
    setActiveRadioId(station.id);
    setIsPlaying(true);
    setStatusNote(`Tuning ${station.name} (${station.protocol} · ${station.bitrate} kbps)...`);
    reportRadioBrowserClick(station.id);
    await engineRef.current?.playRadioStation(station);
  };

  const handleFetchCoverOnline = useCallback(async (track: Track) => {
    setIsFetchingCover(true);
    setStatusNote(`Searching online cover art for "${track.title}"...`);
    const foundUrl = await fetchCoverArtOnline(track.title, track.artist, track.album);
    setIsFetchingCover(false);
    if (foundUrl) {
      const cacheKey = buildCoverCacheKey(track.title, track.artist, track.album);
      if (cacheKey) setCachedCover(cacheKey, foundUrl, 'internet');
      setTracksById((prev) => ({
        ...prev,
        [track.id]: { ...prev[track.id], coverUrl: foundUrl, coverSource: 'internet' },
      }));
      setStatusNote(`Updated & cached cover art from internet for "${track.title}"`);
    } else {
      setTracksById((prev) => {
        const existing = prev[track.id];
        if (!existing || (existing.coverUrl && existing.coverSource !== 'neutral')) return prev;
        return {
          ...prev,
          [track.id]: { ...existing, coverUrl: NEUTRAL_COVER_DATA_URI, coverSource: 'neutral' },
        };
      });
      setStatusNote(`No online artwork found for "${track.title}" — using neutral cover`);
    }
  }, []);

  // Lightweight reference-only track import (used by native Rust drive scanning)
  const handleImportTrackReferences = useCallback(
    (refs: Track[], folderLabel: string, folderPath: string, driveId?: string) => {
      if (refs.length === 0) return;
      setTracksById((prev) => {
        const next = { ...prev };
        for (const t of refs) {
          next[t.id] = { ...prev[t.id], ...t };
        }
        return next;
      });

      const newIds = refs.map((t) => t.id);
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === activePlaylistId
            ? { ...pl, trackIds: Array.from(new Set([...pl.trackIds, ...newIds])) }
            : pl
        )
      );

      setFolders((prev) => {
        const existingIdx = prev.findIndex((f) => f.path === folderPath && f.isRealImport);
        if (existingIdx >= 0) {
          return prev.map((f, idx) =>
            idx === existingIdx
              ? { ...f, trackIds: Array.from(new Set([...f.trackIds, ...newIds])) }
              : f
          );
        }
        const mountNode: VirtualFolderNode = {
          id: `dir-imp-${Date.now()}`,
          name: folderLabel,
          path: folderPath,
          driveId: driveId ?? 'drive-c',
          trackIds: newIds,
          isRealImport: true,
        };
        return [...prev, mountNode];
      });

      setStatusNote(
        `Indexed ${refs.length} audio ref(s) from "${folderLabel}" (lightweight reference · drive files untouched)`
      );
    },
    [activePlaylistId]
  );

  // Drag-and-drop & File System Folder Import:
  // - Strictly imports ONLY FLAC, OGG, MP3, WAV
  // - Respects includeSubfolders option
  // - Uses lightweight references (never copies full audio file bytes into storage)
  // - Keeps existing analyzeDroppedAudioFile & embedded cover extraction capabilities intact
  const handleImportRealFiles = useCallback(
    async (
      fileList: FileList | File[],
      folderLabel = 'Dropped Music',
      options?: { includeSubfolders?: boolean; driveId?: string; pickedHandles?: PickedDirectoryFile[] }
    ): Promise<{ addedCount: number; skippedNonAudio: number }> => {
      setIsImportingFiles(true);
      try {
        const includeSubfolders = options?.includeSubfolders ?? true;
        const handleByRelPath = new Map<string, string>();
        if (options?.pickedHandles) {
          for (const item of options.pickedHandles) {
            if (item.handleKey) handleByRelPath.set(item.relativePath, item.handleKey);
          }
        }

        const rawFiles = Array.from(fileList);
        const candidates = rawFiles.map((file, i) => {
          const pickedRel = options?.pickedHandles?.[i]?.relativePath;
          const relPath =
            pickedRel ||
            (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
            `${folderLabel}/${file.name}`;
          return { file, name: file.name, relativePath: relPath };
        });

        const valid = filterImportableAudioFiles(candidates, includeSubfolders);
        const skippedNonAudio = rawFiles.length - valid.length;

        if (valid.length === 0) {
          setStatusNote('Supported formats: FLAC, OGG, MP3, WAV (check Include sub-folders option)');
          return { addedCount: 0, skippedNonAudio };
        }

        const newTracks: Track[] = [];
        for (const item of valid) {
          const { file, relativePath } = item;
          const objectUrl = URL.createObjectURL(file);
          const handleKey = handleByRelPath.get(relativePath);
          const normalizedPath = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;

          // Keep lightweight metadata reference (only run deep waveform analysis on small single-file drops <= 12MB)
          const quickAnalysis =
            valid.length <= 3 && file.size <= 12 * 1024 * 1024
              ? await analyzeDroppedAudioFile(file)
              : null;

          const baseRef = buildLightweightTrackRef({
            fileName: file.name,
            filePath: normalizedPath,
            fileSizeBytes: file.size,
            folderLabel,
            driveId: options?.driveId ?? 'drive-c',
            fileHandleKey: handleKey,
            sourceUrl: objectUrl,
          });
          if (!baseRef) continue;

          // Extract embedded cover, analyze ID3/FLAC/OGG/WAV metadata, check/save cache,
          // search internet if absent, or fall back to neutral cover picture
          const resolvedMedia = await resolveTrackMetadataAndCover(
            file,
            baseRef.title,
            folderLabel
          );

          const duration = quickAnalysis?.duration ?? baseRef.duration;
          const computedKbps =
            duration > 1 && file.size > 0
              ? Math.max(64, Math.round((file.size * 8) / (duration * 1000)))
              : baseRef.bitrateKbps;

          newTracks.push({
            ...baseRef,
            title: resolvedMedia.metadata.title || baseRef.title,
            artist: resolvedMedia.metadata.artist || baseRef.artist,
            album: resolvedMedia.metadata.album || baseRef.album,
            style: resolvedMedia.metadata.style || baseRef.style,
            duration,
            bpm: resolvedMedia.metadata.bpm ?? quickAnalysis?.bpm ?? baseRef.bpm,
            bitrateKbps: computedKbps,
            loudnessLufs: quickAnalysis?.loudnessLufs ?? baseRef.loudnessLufs,
            coverUrl: resolvedMedia.coverUrl,
            coverSource: resolvedMedia.coverSource,
          });
        }

        if (newTracks.length === 0) {
          return { addedCount: 0, skippedNonAudio };
        }

        handleImportTrackReferences(
          newTracks,
          folderLabel,
          `/${folderLabel}`,
          options?.driveId ?? 'drive-c'
        );

        const coverHint =
          newTracks[0].coverSource === 'embedded'
            ? ' · file cover cached'
            : newTracks[0].coverSource === 'cached'
              ? ' · cached cover applied'
              : newTracks[0].coverSource === 'internet'
                ? ' · internet cover cached'
                : ' · neutral cover';
        setStatusNote(
          `Indexed ${newTracks.length} audio file(s) (${newTracks[0].format} · ${newTracks[0].bitrateKbps} kbps${coverHint})`
        );
        return { addedCount: newTracks.length, skippedNonAudio };
      } finally {
        setIsImportingFiles(false);
      }
    },
    [handleImportTrackReferences]
  );

  const handleGlobalDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFiles(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await handleImportRealFiles(e.dataTransfer.files, 'Dropped Files', { includeSubfolders: true });
    }
  };

  // Playlist operations
  const handleCreatePlaylist = (name: string) => {
    const created: Playlist = {
      id: `pl-${Date.now()}`,
      name,
      description: 'Custom curated tracklist',
      createdAt: new Date().toISOString().slice(0, 10),
      trackIds: currentTrackId ? [currentTrackId] : [],
    };
    setPlaylists((prev) => [...prev, created]);
    setActivePlaylistId(created.id);
  };

  const handleRenamePlaylist = (id: string, name: string) => {
    setPlaylists((prev) => prev.map((p) => (p.id === id ? { ...p, name } : p)));
  };

  const handleDeletePlaylist = (id: string) => {
    setPlaylists((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (next.length > 0 && activePlaylistId === id) {
        setActivePlaylistId(next[0].id);
      }
      return next;
    });
  };

  const handleReorderTracks = (playlistId: string, fromIdx: number, toIdx: number) => {
    if (playlistId === LOVED_PLAYLIST_ID) {
      setLovedTrackIds((prev) => reorderList(prev, fromIdx, toIdx));
      return;
    }
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? { ...pl, trackIds: reorderList(pl.trackIds, fromIdx, toIdx) }
          : pl
      )
    );
  };

  const handleSmartBpmRandomize = (playlistId: string) => {
    if (playlistId === LOVED_PLAYLIST_ID) {
      const resolved = lovedTrackIds.map((id) => tracksById[id]).filter(Boolean);
      const optimized = buildSmartBpmPlaylist(resolved);
      setLovedTrackIds(optimized.map((t) => t.id));
      return;
    }
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const resolved = pl.trackIds.map((id) => tracksById[id]).filter(Boolean);
        const optimized = buildSmartBpmPlaylist(resolved);
        return { ...pl, trackIds: optimized.map((t) => t.id) };
      })
    );
  };

  // Love track -> toggle and auto-encrypt into post-quantum AES-256-GCM vault
  const handleToggleLoveTrack = useCallback(
    (trackId: string) => {
      setLovedTrackIds((prev) => {
        const exists = prev.includes(trackId);
        const next = exists ? prev.filter((id) => id !== trackId) : [trackId, ...prev];
        const title = tracksById[trackId]?.title ?? 'Track';
        setStatusNote(
          exists
            ? `Removed "${title}" from Loved PQ encrypted vault`
            : `Saved "${title}" to quantum-resistant encrypted vault (AES-256-GCM)`
        );
        return next;
      });
    },
    [tracksById]
  );

  // Export unified encrypted .sonor-pq file (Loved Tracks + Broadcast & HAM Radio Stations)
  const handleExportPqVault = useCallback(
    async (passphrase?: string) => {
      const secret = passphrase && passphrase.length > 0 ? passphrase : getOrCreateDeviceVaultKey();
      const lovedTracks = lovedTrackIds.map((id) => tracksById[id]).filter(Boolean);
      const envelope = await encryptLovedTracksVault(lovedTrackIds, lovedTracks, secret, stations);
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'aerison-vault.aerison-pq';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusNote(
        `Exported ${lovedTrackIds.length} loved track(s) & ${stations.length} radio station(s) to aerison-vault.aerison-pq`
      );
    },
    [lovedTrackIds, tracksById, stations]
  );

  // Import & decrypt unified .aerison-pq / .sonor-pq file (Loved Tracks + Broadcast & HAM Radio Stations)
  const handleImportPqVault = useCallback(async (fileText: string, passphrase?: string): Promise<string> => {
    try {
      const parsed = JSON.parse(fileText);
      if (!validateVaultEnvelope(parsed)) {
        return 'Invalid .aerison-pq encrypted file format.';
      }
      const secret = passphrase && passphrase.length > 0 ? passphrase : getOrCreateDeviceVaultKey();
      const payload = await decryptLovedTracksVault(parsed, secret);
      if (payload.tracks.length > 0) {
        setTracksById((prev) => {
          const next = { ...prev };
          payload.tracks.forEach((t) => {
            if (!next[t.id]) next[t.id] = t;
          });
          return next;
        });
      }
      setLovedTrackIds(payload.lovedTrackIds);
      setPqVaultUpdatedAt(payload.updatedAt);

      let restoredStationCount = 0;
      let newlyAddedStations = 0;
      if (Array.isArray(payload.radioStations) && payload.radioStations.length > 0) {
        restoredStationCount = payload.radioStations.length;
        setStations((prev) => {
          const res = deduplicateStations(payload.radioStations!, prev);
          newlyAddedStations = res.added.length;
          return sanitizeUniqueStations([...res.added, ...prev]);
        });
      }

      const summary =
        restoredStationCount > 0
          ? `Decrypted ${payload.lovedTrackIds.length} track(s) & ${restoredStationCount} radio station(s) (${newlyAddedStations} new)`
          : `Decrypted ${payload.lovedTrackIds.length} loved track(s) cleanly`;
      setStatusNote(summary);
      return summary;
    } catch {
      return 'Decryption failed — check passphrase or file integrity.';
    }
  }, []);

  const handleImportTrackIdsToPlaylist = (ids: string[]) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== activePlaylistId) return pl;
        const merged = Array.from(new Set([...pl.trackIds, ...ids]));
        return { ...pl, trackIds: merged };
      })
    );
  };

  // EQ operations
  const handleApplyEqPreset = (preset: EqPreset) => {
    setActivePresetId(preset.id);
    setPreamp(preset.preamp);
    setStereoWidth(preset.stereoWidth);
    setSubHarmonic(preset.subHarmonic);
    setLimiterDb(preset.limiterDb);
    setEqBands((prev) => prev.map((b, idx) => ({ ...b, gain: preset.gains[idx] ?? 0 })));
    setEqBypass(false);
  };

  const handleUpdateBandGain = (bandId: string, gain: number) => {
    setActivePresetId('custom');
    setEqBands((prev) => prev.map((b) => (b.id === bandId ? { ...b, gain } : b)));
  };

  const handleQFactorChange = (q: number) => {
    setQFactor(q);
    setEqBands((prev) => prev.map((b) => ({ ...b, q })));
  };

  // Live Radio-Browser API (api.radio-browser.info) + OpenStations catalog sync (strictly deduplicated)
  const handleSyncOpenStations = async (): Promise<string> => {
    try {
      const rb = await fetchRadioBrowserStations(80);
      if (rb.stations.length > 0) {
        const preview = deduplicateStations(rb.stations, stationsRef.current);
        if (preview.added.length > 0) {
          setStations((prev) => {
            const res = deduplicateStations(rb.stations, prev);
            if (res.added.length === 0) return prev;
            return sanitizeUniqueStations([...prev, ...res.added]);
          });
        }
        return `Radio-Browser (${rb.mirror}): +${preview.added.length} new · ${preview.skippedCount} duplicate(s) skipped`;
      }
    } catch {
      // Fall through to OpenStations JSON mirror if Radio-Browser is unreachable
    }

    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 4500);
      const res = await fetch('https://niftyopen.github.io/OpenStations/stations.json', {
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      if (!res.ok) throw new Error('HTTP error');
      const data = (await res.json()) as Array<{
        id?: string;
        name?: string;
        streamURL?: string;
        genre?: string;
        country?: string;
        language?: string;
        bitrate?: number;
        codec?: string;
        homepage?: string;
      }>;

      if (!Array.isArray(data) || data.length === 0) {
        return `Catalog synchronized (${stations.length} stations ready)`;
      }

      const imported: RadioStation[] = data
        .filter((d) => d.name && d.streamURL)
        .slice(0, 60)
        .map((d, i) => {
          const iso = (d.country || 'US').toUpperCase();
          const geo = COUNTRY_COORDS[iso] ?? {
            name: iso,
            lat: 20 + (i % 30),
            lng: -40 + ((i * 11) % 140),
          };
          return {
            id: d.id || `os-${i}-${Date.now()}`,
            name: d.name!,
            streamURL: d.streamURL!,
            protocol: d.streamURL!.includes('ice') ? 'Icecast 2' : 'Shoutcast v2',
            genre: d.genre || 'Eclectic',
            country: iso,
            countryName: geo.name,
            city: geo.name,
            language: (d.language || 'en').toLowerCase(),
            languageName: (d.language || 'en').toUpperCase(),
            bitrate: Number(d.bitrate) || 128,
            codec: (d.codec || 'MP3').toUpperCase(),
            homepage: d.homepage || '',
            lat: geo.lat + ((i % 5) - 2) * 0.45,
            lng: geo.lng + ((i % 7) - 3) * 0.45,
          };
        });

      let addedCount = 0;
      let skippedCount = 0;
      setStations((prev) => {
        const res = deduplicateStations(
          imported.map((s) => ({ ...s, category: 'broadcast' as const })),
          prev
        );
        addedCount = res.added.length;
        skippedCount = res.skippedCount;
        return sanitizeUniqueStations([...prev, ...res.added]);
      });
      return `OpenStations: +${addedCount} new · ${skippedCount} duplicate(s) skipped`;
    } catch {
      return `Using bundled + encrypted radio catalog (${stations.length} stations)`;
    }
  };

  // Native Rust desktop shell detection & IPC bridge (tao + wry)
  const isNativeDesktop =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { ipc?: { postMessage?: (msg: string) => void } }).ipc
      ?.postMessage === 'function';

  const postNativeIpc = useCallback((msg: string) => {
    const ipc = (window as unknown as { ipc?: { postMessage?: (m: string) => void } }).ipc;
    ipc?.postMessage?.(msg);
  }, []);

  const isFirstSizeSyncRef = useRef(true);
  useEffect(() => {
    if (!isNativeDesktop) return;
    if (isFirstSizeSyncRef.current) {
      isFirstSizeSyncRef.current = false;
      return;
    }
    postNativeIpc(`size:${windowSize}`);
  }, [isNativeDesktop, postNativeIpc, windowSize]);

  // 4 Borderless Resizable Window Chassis Classes + Floating Window elevation
  const chassisClass =
    isNativeDesktop || isMobileNavMode
      ? 'h-[100dvh] w-screen max-w-none max-h-none'
      : {
          fullscreen: appearance.floatingWindow
            ? 'h-[calc(100dvh-32px)] w-[calc(100vw-32px)] shadow-[0_32px_96px_rgba(0,0,0,0.65)]'
            : 'h-[100dvh] w-screen max-w-none max-h-none',
          studio: 'h-[min(86vh,780px)] w-[min(94vw,1220px)] shadow-[0_32px_90px_rgba(0,0,0,0.65)]',
          compact: 'h-[min(84vh,590px)] w-[min(94vw,760px)] shadow-[0_28px_72px_rgba(0,0,0,0.65)]',
          widget: 'h-[178px] w-[min(94vw,430px)] shadow-[0_24px_64px_rgba(0,0,0,0.68)]',
        }[windowSize];

  const handleWorkspaceTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isMobileNavMode || e.touches.length !== 1) return;
    const touch = e.touches[0];
    if (!mobileNavOpen) {
      const target = e.target as HTMLElement | null;
      const isInteractiveCanvas = Boolean(target?.closest('canvas'));
      // Allow swiping right from the left edge (or across the second left bar on double-menu screens)
      const edgeZonePx = isInteractiveCanvas ? 28 : 72;
      if (touch.clientX <= edgeZonePx) {
        touchSwipeRef.current = {
          active: true,
          startX: touch.clientX,
          startY: touch.clientY,
          mode: 'open',
        };
      }
    } else {
      touchSwipeRef.current = {
        active: true,
        startX: touch.clientX,
        startY: touch.clientY,
        mode: 'close',
      };
    }
  };

  const handleWorkspaceTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const state = touchSwipeRef.current;
    if (!isMobileNavMode || !state.active || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    // Cancel swipe detection if user is scrolling vertically
    if (Math.abs(dy) > 28 && Math.abs(dy) > Math.abs(dx)) {
      state.active = false;
      return;
    }
    if (state.mode === 'open' && dx >= 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      setMobileNavOpen(true);
      state.active = false;
    } else if (state.mode === 'close' && dx <= -40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      setMobileNavOpen(false);
      state.active = false;
    }
  };

  const handleWorkspaceTouchEnd = () => {
    touchSwipeRef.current.active = false;
  };

  const activeScreenIndex = Math.max(0, SCREENS.findIndex((s) => s.id === activeScreen));

  return (
    <div
      data-window-size={windowSize}
      data-theme-id={appearance.themeId}
      data-transparent={appearance.transparentPlayer ? 'true' : 'false'}
      data-floating={appearance.floatingWindow ? 'true' : 'false'}
      data-mobile-nav={isMobileNavMode ? (mobileNavOpen ? 'open' : 'hidden') : 'desktop'}
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes('Files')) setIsDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFiles(false);
      }}
      onDrop={handleGlobalDrop}
      className="relative flex h-[100dvh] w-screen items-center justify-center overflow-hidden bg-[var(--well-bg)]"
    >
      {/* Optional Full-Bleed Background Image or Video Layer */}
      {appearance.backgroundType === 'image' && appearance.backgroundUrl && (
        <img
          src={appearance.backgroundUrl}
          alt=""
          aria-hidden="true"
          data-testid="bg-media-image"
          className="pointer-events-none fixed inset-0 z-0 h-full w-full object-cover"
        />
      )}
      {appearance.backgroundType === 'video' && appearance.backgroundUrl && (
        <video
          src={appearance.backgroundUrl}
          autoPlay
          loop
          muted
          playsInline
          aria-hidden="true"
          data-testid="bg-media-video"
          className="pointer-events-none fixed inset-0 z-0 h-full w-full object-cover"
        />
      )}
      {appearance.backgroundType !== 'none' && appearance.backgroundUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 bg-black"
          style={{ opacity: appearance.backgroundDim / 100 }}
        />
      )}

      {/* Hidden quick file picker */}
      <input
        ref={quickFileInputRef}
        type="file"
        multiple
        accept=".flac,.ogg,.oga,.mp3,.wav"
        onChange={async (e) => {
          if (e.target.files && e.target.files.length > 0) {
            await handleImportRealFiles(e.target.files, 'Imported Audio', { includeSubfolders: true });
            e.target.value = '';
          }
        }}
        className="hidden"
      />

      {/* Global Drag & Drop Overlay */}
      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/85">
          <div className="border-2 border-dashed border-[var(--signal)] bg-[var(--panel-bg)] px-10 py-8 text-center">
            <KubaiIcons.Import size={36} className="mx-auto text-[var(--signal)]" />
            <p className="mt-3 font-display text-lg font-semibold text-[var(--ink)]">
              Drop Audio Files into Aérison
            </p>
            <p className="mt-1 font-mono-tabular text-xs text-[var(--ink-muted)]">
              FLAC · OGG Vorbis · MP3 · WAV — Cover Art Extraction & BPM Analysis
            </p>
          </div>
        </div>
      )}

      {/* Borderless Resizable Player Application Shell */}
      <div
        data-testid="player-shell"
        style={
          appearance.transparentPlayer
            ? {
                backdropFilter: `blur(${appearance.backdropBlurPx}px)`,
                WebkitBackdropFilter: `blur(${appearance.backdropBlurPx}px)`,
              }
            : undefined
        }
        className={`relative z-10 flex flex-col overflow-hidden bg-[rgba(var(--chassis-rgb),var(--chassis-alpha))] transition-all duration-300 ease-out ${
          appearance.floatingWindow ? 'ring-1 ring-[var(--hairline-strong)]' : ''
        } ${chassisClass}`}
      >
        {windowSize === 'widget' ? (
          /* SIZE 4: Borderless Micro Widget Mode */
          <div
            onMouseDown={(e) => {
              if (!isNativeDesktop) return;
              if ((e.target as HTMLElement).closest('button,input,select,a')) return;
              if (e.button === 0) postNativeIpc('window:drag');
            }}
            className="flex h-full flex-col justify-between bg-[rgba(var(--panel-rgb),var(--panel-alpha))] p-3.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="h-14 w-14 shrink-0 overflow-hidden bg-[var(--well-bg)]">
                  {currentTrack?.coverUrl && !currentRadio ? (
                    <img
                      src={currentTrack.coverUrl}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[var(--signal)]">
                      <KubaiIcons.Radio size={26} />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate font-display text-base font-semibold text-[var(--ink)]">
                    {currentRadio ? currentRadio.name : currentTrack?.title ?? 'Aérison'}
                  </div>
                  <div className="truncate text-xs text-[var(--ink-muted)]">
                    {currentRadio
                      ? `${currentRadio.city} · ${currentRadio.protocol}`
                      : currentTrack
                        ? `${currentTrack.artist} · ${currentTrack.bpm} BPM`
                        : 'Ready'}
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-[11px] text-[var(--signal)]">
                    {currentRadio
                      ? `${currentRadio.codec} · ${currentRadio.bitrate} kbps`
                      : `${formatDuration(currentTime)} / ${formatDuration(duration)} · ${
                          currentTrack?.bitrateKbps ?? 0
                        } kbps`}
                  </div>
                </div>
              </div>

              {/* 4 Window Size Switcher inside Widget */}
              <div className="flex items-center gap-1 shrink-0">
                <SwKey
                  size="icon"
                  aria-label="Switch to Full Screen size"
                  title="Full Screen"
                  onClick={() => setWindowSize('fullscreen')}
                  className="h-8 w-8"
                >
                  <KubaiIcons.SizeFull size={15} />
                </SwKey>
                <SwKey
                  size="icon"
                  aria-label="Switch to Studio size"
                  title="Studio Deck"
                  onClick={() => setWindowSize('studio')}
                  className="h-8 w-8"
                >
                  <KubaiIcons.SizeStudio size={15} />
                </SwKey>
                <SwKey
                  size="icon"
                  aria-label="Switch to Compact size"
                  title="Compact Rack"
                  onClick={() => setWindowSize('compact')}
                  className="h-8 w-8"
                >
                  <KubaiIcons.SizeCompact size={15} />
                </SwKey>
                {isNativeDesktop && (
                  <SwKey
                    size="icon"
                    aria-label="Close application"
                    title="Close"
                    onClick={() => postNativeIpc('window:close')}
                    className="h-8 w-8"
                  >
                    <KubaiIcons.Close size={14} />
                  </SwKey>
                )}
              </div>
            </div>

            {/* Widget Progress Hairline */}
            <div className="h-1 w-full bg-[var(--hairline)]">
              <div
                className="h-full bg-[var(--signal)] transition-all duration-150"
                style={{
                  width: currentRadio
                    ? '100%'
                    : `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%`,
                }}
              />
            </div>

            {/* Widget Transport Row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <SwKey
                  size="icon"
                  aria-label="Previous track"
                  onClick={handlePrev}
                  className="h-9 w-9"
                >
                  <KubaiIcons.Prev size={16} />
                </SwKey>
                <SwKey
                  variant="primary"
                  size="icon"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  onClick={handleTogglePlay}
                  className="h-9 w-11"
                >
                  {isPlaying ? <KubaiIcons.Pause size={16} /> : <KubaiIcons.Play size={16} />}
                </SwKey>
                <SwKey size="icon" aria-label="Next track" onClick={handleNext} className="h-9 w-9">
                  <KubaiIcons.Next size={16} />
                </SwKey>
                <SwKey
                  size="icon"
                  active={autoDj.enabled}
                  aria-label="Instant Auto-DJ blend"
                  title="Blend Next"
                  onClick={() => nextTrack && triggerAutoDjBlend(nextTrack)}
                  className="h-9 w-9"
                >
                  <KubaiIcons.Crossfade size={15} />
                </SwKey>
              </div>
              <div className="flex items-center gap-2">
                <SwKey
                  size="icon"
                  active={muted}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  onClick={() => setMuted((m) => !m)}
                  className="h-9 w-9"
                >
                  {muted ? <KubaiIcons.VolumeMute size={15} /> : <KubaiIcons.Volume size={15} />}
                </SwKey>
                <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)] w-8 text-right">
                  {Math.round(volume * 100)}%
                </span>
              </div>
            </div>
          </div>
        ) : (
          /* SIZES 1, 2, 3: Full Screen, Studio Deck, Compact Rack */
          <>
            {/* Minimal Borderless Top Command Bar */}
            <header
              onMouseDown={(e) => {
                if (!isNativeDesktop) return;
                if ((e.target as HTMLElement).closest('button,input,select,a')) return;
                if (e.button === 0) postNativeIpc('window:drag');
              }}
              className={`flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[var(--hairline)] bg-[rgba(var(--panel-rgb),var(--panel-alpha))] px-3.5 ${
                isNativeDesktop ? 'select-none' : ''
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-display text-base font-bold tracking-[0.08em] text-[var(--ink)] whitespace-nowrap shrink-0">
                  Aérison
                </span>
                <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)] truncate">
                  {SCREENS[activeScreenIndex]?.label}
                </span>
              </div>

              {/* Android/Mobile swipe-menu indicator vs Desktop 4-Window-Size Switcher */}
              {isMobileNavMode ? (
                <button
                  type="button"
                  data-testid="mobile-swipe-hint-btn"
                  aria-label={mobileNavOpen ? 'Close navigation menu' : 'Swipe from left or tap to open menu'}
                  onClick={() => setMobileNavOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 border border-[var(--hairline)] bg-[var(--well-bg)] px-2 py-1 font-mono-tabular text-[10px] text-[var(--ink-muted)] active:border-[var(--signal)] active:text-[var(--signal)] cursor-pointer"
                >
                  <span>{mobileNavOpen ? '← Hide Menu' : 'Swipe → Menu'}</span>
                </button>
              ) : (
                <div className="flex items-center gap-1" role="group" aria-label="Player window size">
                  {(
                    [
                      { id: 'fullscreen', label: 'Full Screen', Icon: KubaiIcons.SizeFull },
                      { id: 'studio', label: 'Studio Deck', Icon: KubaiIcons.SizeStudio },
                      { id: 'compact', label: 'Compact Rack', Icon: KubaiIcons.SizeCompact },
                      { id: 'widget', label: 'Micro Widget', Icon: KubaiIcons.SizeWidget },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      aria-label={`Resize window to ${label}`}
                      title={label}
                      onClick={() => setWindowSize(id)}
                      className={`inline-flex h-8 w-8 items-center justify-center border transition-colors cursor-pointer ${
                        windowSize === id
                          ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.14)] text-[var(--signal)]'
                          : 'border-transparent text-[var(--ink-muted)] hover:border-[var(--hairline)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <Icon size={16} />
                    </button>
                  ))}
                  {isNativeDesktop && (
                    <>
                      <div className="mx-1 h-4 w-px bg-[var(--hairline)]" />
                      <button
                        type="button"
                        aria-label="Minimize window"
                        title="Minimize"
                        onClick={() => postNativeIpc('window:minimize')}
                        className="inline-flex h-8 w-8 items-center justify-center border border-transparent text-[var(--ink-muted)] hover:border-[var(--hairline)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        <KubaiIcons.Minus size={15} />
                      </button>
                      <button
                        type="button"
                        aria-label="Close application"
                        title="Close"
                        onClick={() => postNativeIpc('window:close')}
                        className="inline-flex h-8 w-8 items-center justify-center border border-transparent text-[var(--ink-muted)] hover:border-[#E15554] hover:text-[#F18B8B] cursor-pointer"
                      >
                        <KubaiIcons.Close size={15} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </header>

            {/* Primary Workspace: Left Vertical Icons Menu (Swipe-Drawer on Android/Mobile) + Sliding Single-Screen Stage */}
            <div
              data-testid="workspace-container"
              onTouchStart={handleWorkspaceTouchStart}
              onTouchMove={handleWorkspaceTouchMove}
              onTouchEnd={handleWorkspaceTouchEnd}
              onTouchCancel={handleWorkspaceTouchEnd}
              className="relative flex min-h-0 flex-1 overflow-hidden"
            >
              {/* Subtle left-edge swipe indicator on Android/mobile when primary menu is hidden */}
              {isMobileNavMode && !mobileNavOpen && (
                <div
                  data-testid="mobile-left-swipe-edge"
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-0 z-30 h-16 w-1 -translate-y-1/2 rounded-r bg-[var(--signal)]/55"
                />
              )}

              {/* Backdrop when Android/mobile swipe drawer is open */}
              {isMobileNavMode && mobileNavOpen && (
                <div
                  data-testid="mobile-nav-backdrop"
                  aria-hidden="true"
                  onClick={() => setMobileNavOpen(false)}
                  className="absolute inset-0 z-30 bg-black/55 transition-opacity"
                />
              )}

              {/* Vertical Icons Navigation Rail (Hidden off-canvas on Android/Mobile until left-swipe; double-menu screens show only their second bar) */}
              <nav
                data-testid="primary-nav-rail"
                aria-label="Primary features"
                aria-hidden={isMobileNavMode && !mobileNavOpen}
                className={
                  isMobileNavMode
                    ? `absolute inset-y-0 left-0 z-40 flex w-[64px] shrink-0 flex-col items-center justify-between border-r border-[var(--hairline-strong)] bg-[var(--panel-bg)] py-3 shadow-[14px_0_36px_rgba(0,0,0,0.7)] transition-transform duration-200 ease-out ${
                        mobileNavOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none'
                      }`
                    : 'flex w-[56px] sm:w-[62px] shrink-0 flex-col items-center justify-between border-r border-[var(--hairline)] bg-[rgba(var(--panel-rgb),var(--panel-alpha))] py-3'
                }
              >
                <div className="flex flex-col items-center gap-2">
                  {SCREENS.map(({ id, label, icon: Icon }) => {
                    const isActive = activeScreen === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        tabIndex={isMobileNavMode && !mobileNavOpen ? -1 : 0}
                        aria-label={label}
                        aria-current={isActive ? 'page' : undefined}
                        title={label}
                        onClick={() => {
                          setActiveScreen(id);
                          if (isMobileNavMode) setMobileNavOpen(false);
                        }}
                        className={`relative flex h-11 w-11 items-center justify-center border transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--signal)] ${
                          isActive
                            ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.14)] text-[var(--signal)]'
                            : 'border-transparent bg-transparent text-[var(--ink-muted)] hover:border-[var(--hairline)] hover:bg-[rgba(var(--well-rgb),0.45)] hover:text-[var(--ink)]'
                        }`}
                      >
                        <Icon size={20} />
                      </button>
                    );
                  })}
                </div>

                {/* Native Rust GPUI Build Info Button */}
                <button
                  type="button"
                  tabIndex={isMobileNavMode && !mobileNavOpen ? -1 : 0}
                  aria-label="Native Rust GPUI build targets"
                  title="Native Rust GPUI & GitHub Actions Build"
                  onClick={() => {
                    setRustModalOpen(true);
                    if (isMobileNavMode) setMobileNavOpen(false);
                  }}
                  className="flex h-11 w-11 items-center justify-center border border-transparent text-[var(--ink-muted)] hover:border-[var(--hairline)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                >
                  <KubaiIcons.PackageRust size={19} />
                </button>
              </nav>

              {/* Unique Single-Screen Sliding Viewport */}
              <main className="relative min-w-0 flex-1 overflow-x-clip overflow-y-hidden bg-transparent">
                <div
                  data-testid="sliding-stage"
                  data-active-screen={activeScreen}
                  className="slide-stage-track flex h-full w-full"
                  style={{
                    transform: `translate3d(-${activeScreenIndex * 100}%, 0, 0)`,
                  }}
                >
                  {/* Screen 1: Player & Automatic DJ */}
                  <div
                    className={`h-full w-full shrink-0 overflow-hidden ${
                      activeScreen !== 'player' ? 'pointer-events-none' : ''
                    }`}
                    aria-hidden={activeScreen !== 'player'}
                    inert={activeScreen !== 'player'}
                  >
                    <PlayerStageView
                      currentTrack={currentTrack}
                      currentRadio={currentRadio}
                      nextTrack={nextTrack}
                      isPlaying={isPlaying}
                      currentTime={currentTime}
                      duration={duration}
                      volume={volume}
                      muted={muted}
                      shuffle={shuffle}
                      repeat={repeat}
                      autoGainEnabled={autoGainEnabled}
                      autoGainDb={autoGainDb}
                      lovedTrackIds={lovedTrackIds}
                      autoDj={autoDj}
                      deckTelemetry={deckTelemetry}
                      statusNote={statusNote}
                      windowSize={windowSize}
                      isFetchingCover={isFetchingCover}
                      getFrequencyData={getFrequencyData}
                      onTogglePlay={handleTogglePlay}
                      onStop={handleStop}
                      onPrev={handlePrev}
                      onNext={handleNext}
                      onSeek={(sec) => engineRef.current?.seek(sec)}
                      onVolumeChange={setVolume}
                      onToggleMute={() => setMuted((m) => !m)}
                      onToggleShuffle={() => setShuffle((s) => !s)}
                      onToggleRepeat={() => setRepeat((r) => !r)}
                      onToggleAutoGain={setAutoGainEnabled}
                      onToggleLoveTrack={handleToggleLoveTrack}
                      onAutoDjChange={setAutoDj}
                      onInstantBlendNext={() => nextTrack && triggerAutoDjBlend(nextTrack)}
                      onOpenFilesDialog={() => quickFileInputRef.current?.click()}
                      onFetchCoverOnline={(trk) => void handleFetchCoverOnline(trk)}
                      queueTracks={(activePlaylist?.trackIds ?? [])
                        .map((id) => tracksById[id])
                        .filter(Boolean)}
                      onPlayTrack={(trk) => void playTrackNow(trk)}
                      onRemoveTracksFromPlayer={(ids) => handleRemoveTracksFromPlayer(ids)}
                    />
                  </div>

                  {/* Screen 2: File System Explorer */}
                  <div
                    className={`h-full w-full shrink-0 overflow-hidden ${
                      activeScreen !== 'explorer' ? 'pointer-events-none' : ''
                    }`}
                    aria-hidden={activeScreen !== 'explorer'}
                    inert={activeScreen !== 'explorer'}
                  >
                    <FileExplorerView
                      drives={drives}
                      folders={folders}
                      tracksById={tracksById}
                      activePlaylistName={activePlaylist?.name ?? 'Active Playlist'}
                      isImporting={isImportingFiles}
                      onImportRealFiles={handleImportRealFiles}
                      onImportTrackReferences={handleImportTrackReferences}
                      onImportTrackIdsToPlaylist={handleImportTrackIdsToPlaylist}
                      onRefreshLibrary={verifyAndPruneInaccessibleTracks}
                      onPlayTrack={(trk) => {
                        void playTrackNow(trk);
                        setActiveScreen('player');
                      }}
                    />
                  </div>

                  {/* Screen 3: Playlist Manager + Encrypted Loved Tracks Playlist */}
                  <div
                    className={`h-full w-full shrink-0 overflow-hidden ${
                      activeScreen !== 'playlists' ? 'pointer-events-none' : ''
                    }`}
                    aria-hidden={activeScreen !== 'playlists'}
                    inert={activeScreen !== 'playlists'}
                  >
                    <PlaylistView
                      playlists={playlists}
                      activePlaylistId={activePlaylist?.id ?? ''}
                      tracksById={tracksById}
                      currentTrackId={currentTrackId}
                      lovedTrackIds={lovedTrackIds}
                      pqVaultUpdatedAt={pqVaultUpdatedAt}
                      onSelectPlaylist={setActivePlaylistId}
                      onCreatePlaylist={handleCreatePlaylist}
                      onRenamePlaylist={handleRenamePlaylist}
                      onDeletePlaylist={handleDeletePlaylist}
                      onReorderTracks={handleReorderTracks}
                      onSmartBpmRandomize={handleSmartBpmRandomize}
                      onRemoveTrackFromPlaylist={(plId, trkId) => {
                        if (plId === LOVED_PLAYLIST_ID) {
                          setLovedTrackIds((prev) => prev.filter((id) => id !== trkId));
                        } else {
                          setPlaylists((prev) =>
                            prev.map((pl) =>
                              pl.id === plId
                                ? { ...pl, trackIds: pl.trackIds.filter((id) => id !== trkId) }
                                : pl
                            )
                          );
                        }
                        setStatusNote('Removed 1 track from playlist (drive files untouched)');
                      }}
                      onRemoveTracksFromPlaylist={(plId, trkIds) => {
                        const removeSet = new Set(trkIds);
                        if (plId === LOVED_PLAYLIST_ID) {
                          setLovedTrackIds((prev) => prev.filter((id) => !removeSet.has(id)));
                        } else {
                          setPlaylists((prev) =>
                            prev.map((pl) =>
                              pl.id === plId
                                ? { ...pl, trackIds: pl.trackIds.filter((id) => !removeSet.has(id)) }
                                : pl
                            )
                          );
                        }
                        setStatusNote(
                          `Removed ${trkIds.length} track(s) from playlist (drive files untouched)`
                        );
                      }}
                      onToggleLoveTrack={handleToggleLoveTrack}
                      onExportPqVault={handleExportPqVault}
                      onImportPqVault={handleImportPqVault}
                      onPlayTrack={(trk) => {
                        void playTrackNow(trk);
                        setActiveScreen('player');
                      }}
                    />
                  </div>

                  {/* Screen 4: Complex Equalizer + Chorus / Echo / Flanger / Dolby Atmos */}
                  <div
                    className={`h-full w-full shrink-0 overflow-hidden ${
                      activeScreen !== 'equalizer' ? 'pointer-events-none' : ''
                    }`}
                    aria-hidden={activeScreen !== 'equalizer'}
                    inert={activeScreen !== 'equalizer'}
                  >
                    <EqualizerView
                      bands={eqBands}
                      presets={EQ_PRESETS}
                      activePresetId={activePresetId}
                      preamp={preamp}
                      stereoWidth={stereoWidth}
                      subHarmonic={subHarmonic}
                      limiterDb={limiterDb}
                      qFactor={qFactor}
                      bypass={eqBypass}
                      dspEffects={dspEffects}
                      getFrequencyData={getFrequencyData}
                      onUpdateBandGain={handleUpdateBandGain}
                      onApplyPreset={handleApplyEqPreset}
                      onResetFlat={() => handleApplyEqPreset(EQ_PRESETS[0])}
                      onPreampChange={setPreamp}
                      onStereoWidthChange={setStereoWidth}
                      onSubHarmonicChange={setSubHarmonic}
                      onLimiterChange={setLimiterDb}
                      onQFactorChange={handleQFactorChange}
                      onToggleBypass={setEqBypass}
                      onDspEffectsChange={setDspEffects}
                    />
                  </div>

                  {/* Screen 5: Internet Radio, HAM Radio & Shaded-Relief Globe / Flat Map */}
                  <div
                    className={`h-full w-full shrink-0 overflow-hidden ${
                      activeScreen !== 'radio' ? 'pointer-events-none' : ''
                    }`}
                    aria-hidden={activeScreen !== 'radio'}
                    inert={activeScreen !== 'radio'}
                  >
                    <RadioView
                      stations={stations}
                      activeStationId={activeRadioId}
                      isPlaying={isPlaying}
                      onPlayStation={handlePlayRadio}
                      onAddStation={(st) => {
                        if (isDuplicateStation(st, stations)) return false;
                        setStations((prev) => sanitizeUniqueStations([st, ...prev]));
                        return true;
                      }}
                      onBulkAddStations={(bulk) => {
                        const res = deduplicateStations(bulk, stations);
                        if (res.added.length > 0) {
                          setStations((prev) => sanitizeUniqueStations([...res.added, ...prev]));
                        }
                        return { added: res.added.length, skipped: res.skippedCount };
                      }}
                      onUpdateStation={(st) =>
                        setStations((prev) => prev.map((item) => (item.id === st.id ? st : item)))
                      }
                      onDeleteStation={(id) => {
                        if (activeRadioId === id) {
                          handleStop();
                          setActiveRadioId(null);
                        }
                        setStations((prev) => prev.filter((item) => item.id !== id));
                      }}
                      onSyncOpenStations={handleSyncOpenStations}
                      pqVaultUpdatedAt={pqVaultUpdatedAt}
                      onExportPqVault={handleExportPqVault}
                      onImportPqVault={handleImportPqVault}
                    />
                  </div>

                  {/* Screen 6: Settings (Floating Window, Transparent Player, BG Media, 40 Themes) */}
                  <div
                    className={`h-full w-full shrink-0 overflow-hidden ${
                      activeScreen !== 'settings' ? 'pointer-events-none' : ''
                    }`}
                    aria-hidden={activeScreen !== 'settings'}
                    inert={activeScreen !== 'settings'}
                  >
                    <SettingsView
                      appearance={appearance}
                      windowSize={windowSize}
                      onChangeAppearance={setAppearance}
                      onChangeWindowSize={setWindowSize}
                      onResetDefaults={() => {
                        setAppearance(DEFAULT_APPEARANCE);
                        setWindowSize('fullscreen');
                      }}
                    />
                  </div>
                </div>
              </main>
            </div>

            {/* Persistent Compact Mini-Transport Footer when on secondary screens */}
            {activeScreen !== 'player' && (
              <footer className="flex h-14 shrink-0 items-center justify-between gap-3 border-t border-[var(--hairline)] bg-[rgba(var(--panel-rgb),var(--panel-alpha))] px-3.5">
                <button
                  type="button"
                  onClick={() => setActiveScreen('player')}
                  className="flex min-w-0 items-center gap-2.5 text-left cursor-pointer"
                >
                  <div className="h-9 w-9 shrink-0 overflow-hidden border border-[var(--hairline)] bg-[var(--well-bg)]">
                    {currentTrack?.coverUrl && !currentRadio ? (
                      <img
                        src={currentTrack.coverUrl}
                        alt={currentTrack.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[var(--signal)]">
                        <KubaiIcons.Radio size={15} />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[var(--ink)]">
                      {currentRadio ? currentRadio.name : currentTrack?.title ?? 'Idle'}
                    </div>
                    <div className="truncate font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                      {currentRadio
                        ? `${currentRadio.protocol} · ${currentRadio.bitrate} kbps`
                        : `${formatDuration(currentTime)} / ${formatDuration(duration)} · ${
                            currentTrack?.format ?? ''
                          } ${currentTrack?.bitrateKbps ?? 0} kbps · ${currentTrack?.bpm ?? 0} BPM`}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <SwKey
                    size="icon"
                    aria-label="Previous"
                    onClick={handlePrev}
                    className="h-9 w-9"
                  >
                    <KubaiIcons.Prev size={15} />
                  </SwKey>
                  <SwKey
                    variant="primary"
                    size="icon"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    onClick={handleTogglePlay}
                    className="h-9 w-10"
                  >
                    {isPlaying ? <KubaiIcons.Pause size={15} /> : <KubaiIcons.Play size={15} />}
                  </SwKey>
                  <SwKey size="icon" aria-label="Next" onClick={handleNext} className="h-9 w-9">
                    <KubaiIcons.Next size={15} />
                  </SwKey>
                  <div className="hidden md:flex items-center gap-2 pl-2">
                    <SwKnob
                      label="Master volume"
                      value={Math.round(volume * 100)}
                      min={0}
                      max={100}
                      step={2}
                      unit="%"
                      size={36}
                      hideLabel
                      onChange={(v) => setVolume(v / 100)}
                    />
                    <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)] w-8 text-right">
                      {Math.round(volume * 100)}%
                    </span>
                  </div>
                </div>
              </footer>
            )}
          </>
        )}
      </div>

      <RustBuildModal open={rustModalOpen} onClose={() => setRustModalOpen(false)} />
    </div>
  );
}
