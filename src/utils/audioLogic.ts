import type { EqBand, PlayerSortBy, RadioCategory, RadioGroupMode, RadioStation, Track } from '../types/audio';

/**
 * Formats seconds as MM:SS or H:MM:SS using clean tabular digits.
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

/**
 * Computes Auto-Gain compensation (dB) to normalize tracks to a consistent loudness target (-14 LUFS).
 * Clamped to [-12 dB, +12 dB] to protect headroom and avoid digital clipping.
 */
export function computeAutoGainDb(trackLufs?: number, targetLufs = -14): number {
  const measured = Number.isFinite(trackLufs) ? (trackLufs as number) : -14;
  const delta = targetLufs - measured;
  return Number(Math.max(-12, Math.min(12, delta)).toFixed(2));
}

/**
 * Filters tracks by search query (title, artist, album, style, format, path) and sorts by
 * default queue order, artist, album, or track title.
 */
export function sortAndFilterTracks(
  tracks: Track[],
  query: string,
  sortBy: PlayerSortBy
): Track[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? tracks.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q) ||
          t.style.toLowerCase().includes(q) ||
          t.format.toLowerCase().includes(q) ||
          t.filePath.toLowerCase().includes(q)
      )
    : [...tracks];

  if (sortBy === 'default') return filtered;

  return filtered.sort((a, b) => {
    if (sortBy === 'artist') {
      return a.artist.localeCompare(b.artist) || a.album.localeCompare(b.album) || a.title.localeCompare(b.title);
    }
    if (sortBy === 'album') {
      return a.album.localeCompare(b.album) || a.title.localeCompare(b.title);
    }
    return a.title.localeCompare(b.title) || a.artist.localeCompare(b.artist);
  });
}

/**
 * Normalizes a radio stream URL for reliable duplicate detection.
 */
export function normalizeStreamUrl(url: string): string {
  const trimmed = url.trim().toLowerCase();
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '');
    const port =
      (parsed.protocol === 'http:' && parsed.port === '80') ||
      (parsed.protocol === 'https:' && parsed.port === '443')
        ? ''
        : parsed.port
          ? `:${parsed.port}`
          : '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.protocol}//${host}${port}${pathname}${parsed.search}`;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}

export function isDuplicateStation(
  candidate: Pick<RadioStation, 'streamURL' | 'name' | 'country' | 'category'> & { id?: string },
  existing: RadioStation[]
): boolean {
  const candId = candidate.id?.trim().toLowerCase() ?? '';
  const candUrl = normalizeStreamUrl(candidate.streamURL);
  const candHostPath = candUrl.replace(/^https?:\/\//, '');
  const candName = candidate.name.trim().toLowerCase();
  const candCountry = candidate.country.trim().toUpperCase();
  const candCat = candidate.category ?? 'broadcast';

  return existing.some((st) => {
    if (candId && st.id.trim().toLowerCase() === candId) return true;
    const stUrl = normalizeStreamUrl(st.streamURL);
    if (stUrl === candUrl || stUrl.replace(/^https?:\/\//, '') === candHostPath) return true;
    const sameName = st.name.trim().toLowerCase() === candName;
    const sameCountry = st.country.trim().toUpperCase() === candCountry;
    const sameCat = (st.category ?? 'broadcast') === candCat;
    return sameName && sameCountry && sameCat;
  });
}

/**
 * Deduplicates incoming radio stations against an existing catalog and within the incoming batch itself.
 * Prevents duplicate React keys (same id), duplicate stream URLs, and duplicate name/country entries.
 */
export function deduplicateStations(
  incoming: RadioStation[],
  existing: RadioStation[]
): { added: RadioStation[]; skippedCount: number } {
  const accepted: RadioStation[] = [];
  const combined = [...existing];
  let skippedCount = 0;

  for (const st of incoming) {
    if (isDuplicateStation(st, combined)) {
      skippedCount += 1;
    } else {
      accepted.push(st);
      combined.push(st);
    }
  }

  return { added: accepted, skippedCount };
}

/**
 * Sanitizes an existing/persisted station catalog so every station has a unique non-empty ID
 * and no duplicate IDs, stream URLs, or name+country+category pairs remain.
 */
export function sanitizeUniqueStations(list: RadioStation[]): RadioStation[] {
  const seenIds = new Set<string>();
  const clean: RadioStation[] = [];

  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw.streamURL !== 'string' || !raw.streamURL.trim()) continue;
    const baseId = (raw.id ?? '').trim() || `st-recovered-${i}-${Date.now()}`;
    const idKey = baseId.toLowerCase();
    if (seenIds.has(idKey)) continue;
    if (isDuplicateStation({ ...raw, id: baseId }, clean)) continue;
    seenIds.add(idKey);
    clean.push(baseId === raw.id ? raw : { ...raw, id: baseId });
  }

  return clean;
}

/**
 * Analyzes BPM compatibility between two tracks, accounting for half-time / double-time harmony.
 */
export function bpmDistance(bpmA: number, bpmB: number): number {
  const direct = Math.abs(bpmA - bpmB);
  const half = Math.abs(bpmA - bpmB * 0.5);
  const dbl = Math.abs(bpmA - bpmB * 2);
  return Math.min(direct, half, dbl);
}

/**
 * Smart BPM Randomizer:
 * Starts from a chosen seed (or randomized energy anchor) and constructs an optimal
 * continuous DJ set ordering minimizing sudden tempo shocks while maintaining natural flow.
 */
export function buildSmartBpmPlaylist(tracks: Track[], seedIndex?: number): Track[] {
  if (tracks.length <= 2) return [...tracks];

  const remaining = [...tracks];
  const startIdx =
    seedIndex !== undefined && seedIndex >= 0 && seedIndex < remaining.length
      ? seedIndex
      : Math.floor(Math.random() * remaining.length);

  const ordered: Track[] = [remaining.splice(startIdx, 1)[0]];

  while (remaining.length > 0) {
    const current = ordered[ordered.length - 1];
    let bestIdx = 0;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i];
      const tempoDelta = bpmDistance(current.bpm, candidate.bpm);
      // Slight preference for gentle upward energy arc (+0 to +6 BPM)
      const signedDelta = candidate.bpm - current.bpm;
      const energyBonus = signedDelta >= 0 && signedDelta <= 6 ? -1.5 : 0;
      // Same style bonus for smoother transitions
      const styleBonus = candidate.style === current.style ? -1.0 : 0;
      const score = tempoDelta + energyBonus + styleBonus;

      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }

  return ordered;
}

/**
 * Computes playback rate ratio for Auto-DJ beat-sync, clamped to realistic +/- 8% DJ pitch range.
 */
export function computeBeatSyncRatio(currentBpm: number, nextBpm: number): number {
  if (currentBpm <= 0 || nextBpm <= 0) return 1;
  let target = nextBpm;
  // Handle half/double-time sync
  if (Math.abs(currentBpm - nextBpm * 2) < Math.abs(currentBpm - nextBpm)) {
    target = nextBpm * 2;
  } else if (Math.abs(currentBpm - nextBpm * 0.5) < Math.abs(currentBpm - nextBpm)) {
    target = nextBpm * 0.5;
  }
  const ratio = currentBpm / target;
  return Math.max(0.92, Math.min(1.08, Number(ratio.toFixed(4))));
}

/**
 * Reorders an array immutably from sourceIndex to targetIndex (drag-and-drop track ordering).
 */
export function reorderList<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Computes summed dB response curve at a given frequency (Hz) across 10 parametric EQ bands + preamp.
 */
export function computeEqCurveDb(
  freqHz: number,
  bands: EqBand[],
  preampDb: number,
  bypass: boolean
): number {
  if (bypass) return 0;
  let totalDb = preampDb;
  const logF = Math.log2(Math.max(20, freqHz));

  for (const band of bands) {
    if (Math.abs(band.gain) < 0.001) continue;
    const logCenter = Math.log2(band.frequency);
    const octaves = logF - logCenter;

    if (band.type === 'lowshelf') {
      const transition = 1 / (1 + Math.exp(octaves * 2.4));
      totalDb += band.gain * transition;
    } else if (band.type === 'highshelf') {
      const transition = 1 / (1 + Math.exp(-octaves * 2.4));
      totalDb += band.gain * transition;
    } else {
      const bandwidth = Math.max(0.35, 1.45 / Math.max(0.4, band.q));
      const bell = Math.exp(-(octaves * octaves) / (2 * bandwidth * bandwidth));
      totalDb += band.gain * bell;
    }
  }

  return Math.max(-18, Math.min(18, totalDb));
}

/**
 * Orthographic 3D Spherical projection for the interactive Radio Globe.
 * Rotates (lat, lng) by view (rotLng, rotLat) and returns screen coordinates + visibility.
 */
export interface GlobeProjection {
  x: number;
  y: number;
  z: number; // > 0 means front hemisphere
  visible: boolean;
}

export function projectLatLngToGlobe(
  latDeg: number,
  lngDeg: number,
  rotLngDeg: number,
  rotLatDeg: number,
  radius: number,
  centerX: number,
  centerY: number
): GlobeProjection {
  const deg2rad = Math.PI / 180;
  const lat = latDeg * deg2rad;
  const lng = (lngDeg - rotLngDeg) * deg2rad;
  const tilt = rotLatDeg * deg2rad;

  // Cartesian unit sphere
  const cosLat = Math.cos(lat);
  const x0 = cosLat * Math.sin(lng);
  const y0 = Math.sin(lat);
  const z0 = cosLat * Math.cos(lng);

  // Tilt around X axis (latitude rotation)
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const y1 = y0 * cosT - z0 * sinT;
  const z1 = y0 * sinT + z0 * cosT;

  return {
    x: centerX + x0 * radius,
    y: centerY - y1 * radius,
    z: z1,
    visible: z1 > -0.04,
  };
}

/**
 * 2D Flat Map projection with pan, zoom, and full arbitrary rotation (degrees).
 */
export function projectLatLngToFlatMap(
  latDeg: number,
  lngDeg: number,
  width: number,
  height: number,
  panX: number,
  panY: number,
  zoom: number,
  rotationDeg: number
): { x: number; y: number } {
  // Base equirectangular coordinates centered at (0, 0)
  const baseX = (lngDeg / 180) * (width * 0.44);
  const baseY = -(latDeg / 90) * (height * 0.42);

  const rad = (rotationDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  const rx = (baseX * cosR - baseY * sinR) * zoom;
  const ry = (baseX * sinR + baseY * cosR) * zoom;

  return {
    x: width / 2 + panX + rx,
    y: height / 2 + panY + ry,
  };
}

/**
 * Groups radio stations by Country, Style/Genre, or Language (matching OpenStations taxonomy).
 */
export interface StationGroup {
  key: string;
  label: string;
  stations: RadioStation[];
}

export function groupStationsBy(stations: RadioStation[], mode: RadioGroupMode): StationGroup[] {
  const map = new Map<string, StationGroup>();

  for (const s of stations) {
    const key =
      mode === 'country' ? s.country : mode === 'style' ? s.genre : s.language;
    const label =
      mode === 'country'
        ? `${s.countryName} (${s.country})`
        : mode === 'style'
          ? s.genre
          : `${s.languageName} (${s.language})`;

    if (!map.has(key)) {
      map.set(key, { key, label, stations: [] });
    }
    map.get(key)!.stations.push(s);
  }

  return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
}

export interface StationFormInput {
  name: string;
  streamURL: string;
  country: string;
  countryName: string;
  city: string;
  genre: string;
  language: string;
  languageName: string;
  bitrate: number;
  codec: string;
  lat: number;
  lng: number;
  homepage: string;
  category?: RadioCategory;
  callsign?: string;
  frequencyMhz?: string;
  modulation?: string;
}

export function validateStationInput(input: StationFormInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.name.trim()) errors.name = 'Station name is required.';
  if (!input.streamURL.trim()) {
    errors.streamURL = 'Stream URL is required.';
  } else {
    try {
      const parsed = new URL(input.streamURL.trim());
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        errors.streamURL = 'Stream URL must use http:// or https://.';
      }
    } catch {
      errors.streamURL = 'Enter a valid Shoutcast, Icecast, or WebSDR stream URL.';
    }
  }
  if (!input.genre.trim()) errors.genre = 'Band or style is required.';
  if (!input.country.trim()) errors.country = 'Country code is required.';
  if (!Number.isFinite(input.lat) || input.lat < -90 || input.lat > 90) {
    errors.lat = 'Latitude must be between -90 and 90.';
  }
  if (!Number.isFinite(input.lng) || input.lng < -180 || input.lng > 180) {
    errors.lng = 'Longitude must be between -180 and 180.';
  }
  if (!Number.isFinite(input.bitrate) || input.bitrate < 8 || input.bitrate > 4096) {
    errors.bitrate = 'Bitrate must be between 8 and 4096 kbps.';
  }
  return errors;
}

/**
 * Estimates audio format from filename extension for drag-and-drop & directory import.
 * Strictly accepts FLAC, OGG (.ogg / .oga), MP3, and WAV files.
 */
export function detectAudioFormat(fileName: string): Track['format'] | null {
  const ext = fileName.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'flac':
      return 'FLAC';
    case 'ogg':
    case 'oga':
      return 'OGG';
    case 'mp3':
      return 'MP3';
    case 'wav':
      return 'WAV';
    default:
      return null;
  }
}

/**
 * Strictly validates that a filename is one of the 4 supported local audio formats:
 * FLAC, OGG (.ogg/.oga), MP3, or WAV.
 */
export function isStrictSupportedAudioFile(fileName: string): boolean {
  return detectAudioFormat(fileName) !== null;
}

/**
 * Filters a list of candidate files to strictly FLAC, OGG, MP3, and WAV,
 * and enforces the `includeSubfolders` toggle based on relative path depth.
 * Example:
 * - "Music/track.flac" -> depth 1 inside selected root "Music" (included always)
 * - "Music/SubDir/track.flac" -> nested sub-folder (included ONLY when includeSubfolders === true)
 */
export function filterImportableAudioFiles<
  T extends { name: string; webkitRelativePath?: string; relativePath?: string },
>(files: T[], includeSubfolders: boolean): T[] {
  return files.filter((file) => {
    if (!isStrictSupportedAudioFile(file.name)) return false;
    if (includeSubfolders) return true;
    const rel = (file.relativePath ?? file.webkitRelativePath ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel) return true;
    const segments = rel.split('/').filter(Boolean);
    // "RootFolder/song.mp3" has 2 segments -> direct child of selected folder.
    // "RootFolder/SubFolder/song.mp3" has >=3 segments -> inside a sub-folder.
    return segments.length <= 2;
  });
}

/**
 * Collects track IDs from selected explorer folder nodes, respecting the `includeSubfolders` option.
 */
export function collectFolderTrackIds(
  folders: Array<{ id: string; trackIds: string[]; children?: Array<{ id: string; trackIds: string[]; children?: unknown[] }> }>,
  selectedFolderIds: string[],
  includeSubfolders: boolean
): string[] {
  const selectedSet = new Set(selectedFolderIds);
  const out = new Set<string>();

  const visit = (
    node: { id: string; trackIds: string[]; children?: unknown[] },
    ancestorSelected: boolean
  ) => {
    const selfSelected = selectedSet.has(node.id);
    const active = selfSelected || (includeSubfolders && ancestorSelected);
    if (active) {
      node.trackIds.forEach((tid) => out.add(tid));
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        visit(child as { id: string; trackIds: string[]; children?: unknown[] }, active);
      }
    }
  };

  for (const root of folders) {
    visit(root, false);
  }
  return Array.from(out);
}

/**
 * Removes track IDs strictly from player memory (tracks map, playlists, loved tracks, folders).
 * NEVER touches or deletes audio files on any physical or virtual drive.
 */
export function removeTracksFromPlayerState<
  P extends { id: string; trackIds: string[] },
>(
  tracksById: Record<string, Track>,
  playlists: P[],
  lovedTrackIds: string[],
  trackIdsToRemove: string[]
): {
  tracksById: Record<string, Track>;
  playlists: P[];
  lovedTrackIds: string[];
  removedCount: number;
} {
  const removeSet = new Set(trackIdsToRemove);
  if (removeSet.size === 0) {
    return { tracksById, playlists, lovedTrackIds, removedCount: 0 };
  }

  let removedCount = 0;
  const nextTracks: Record<string, Track> = {};
  for (const [id, trk] of Object.entries(tracksById)) {
    if (removeSet.has(id)) {
      removedCount += 1;
    } else {
      nextTracks[id] = trk;
    }
  }

  const nextPlaylists = playlists.map((pl) => ({
    ...pl,
    trackIds: pl.trackIds.filter((id) => !removeSet.has(id)),
  }));

  const nextLoved = lovedTrackIds.filter((id) => !removeSet.has(id));

  return {
    tracksById: nextTracks,
    playlists: nextPlaylists,
    lovedTrackIds: nextLoved,
    removedCount,
  };
}

/**
 * Returns clean audiophile quality tier + exact KBPS string for playlists and player HUD.
 */
export function formatAudioQuality(track: Pick<Track, 'format' | 'bitrateKbps' | 'bitDepth' | 'sampleRateHz'>): {
  tier: string;
  compact: string;
  detailed: string;
} {
  const isLossless = track.format === 'FLAC' || track.format === 'WAV';
  const isHiRes = isLossless && ((track.bitDepth ?? 16) >= 24 || track.sampleRateHz > 48000);
  const tier = isHiRes
    ? 'Hi-Res Lossless'
    : isLossless
      ? 'Lossless'
      : track.bitrateKbps >= 320
        ? 'High Quality'
        : 'Standard';
  const khz = (track.sampleRateHz / 1000).toFixed(1);
  const bitStr = track.bitDepth ? ` ${track.bitDepth}-bit` : '';
  return {
    tier,
    compact: `${track.format} · ${track.bitrateKbps} kbps`,
    detailed: `${tier} · ${track.format}${bitStr} / ${khz} kHz · ${track.bitrateKbps} kbps`,
  };
}

const DEFAULT_COUNTRY_COORDS: Record<string, { name: string; lat: number; lng: number }> = {
  US: { name: 'United States', lat: 39.8, lng: -98.5 },
  FR: { name: 'France', lat: 46.6, lng: 2.2 },
  GB: { name: 'United Kingdom', lat: 54.0, lng: -2.0 },
  UK: { name: 'United Kingdom', lat: 54.0, lng: -2.0 },
  DE: { name: 'Germany', lat: 51.2, lng: 10.4 },
  CH: { name: 'Switzerland', lat: 46.8, lng: 8.2 },
  LU: { name: 'Luxembourg', lat: 49.61, lng: 6.13 },
  BE: { name: 'Belgium', lat: 50.85, lng: 4.35 },
  AT: { name: 'Austria', lat: 47.5, lng: 14.55 },
  JP: { name: 'Japan', lat: 36.2, lng: 138.2 },
  ES: { name: 'Spain', lat: 40.4, lng: -3.7 },
  IT: { name: 'Italy', lat: 42.8, lng: 12.6 },
  NL: { name: 'Netherlands', lat: 52.1, lng: 5.3 },
  SE: { name: 'Sweden', lat: 60.1, lng: 18.6 },
  NO: { name: 'Norway', lat: 60.5, lng: 8.5 },
  FI: { name: 'Finland', lat: 61.9, lng: 25.7 },
  DK: { name: 'Denmark', lat: 56.2, lng: 9.5 },
  IS: { name: 'Iceland', lat: 64.9, lng: -19.0 },
  IE: { name: 'Ireland', lat: 53.4, lng: -8.2 },
  PT: { name: 'Portugal', lat: 39.4, lng: -8.2 },
  PL: { name: 'Poland', lat: 51.9, lng: 19.1 },
  GR: { name: 'Greece', lat: 39.1, lng: 21.8 },
  BR: { name: 'Brazil', lat: -14.2, lng: -51.9 },
  AR: { name: 'Argentina', lat: -38.4, lng: -63.6 },
  MX: { name: 'Mexico', lat: 23.6, lng: -102.5 },
  AU: { name: 'Australia', lat: -25.3, lng: 133.8 },
  NZ: { name: 'New Zealand', lat: -40.9, lng: 174.9 },
  CA: { name: 'Canada', lat: 56.1, lng: -106.3 },
  KR: { name: 'South Korea', lat: 35.9, lng: 127.8 },
  ZA: { name: 'South Africa', lat: -30.6, lng: 22.9 },
  MA: { name: 'Morocco', lat: 31.8, lng: -7.1 },
  IN: { name: 'India', lat: 20.6, lng: 78.9 },
  CN: { name: 'China', lat: 35.8, lng: 104.2 },
};

const COUNTRY_NAME_TO_ISO: Record<string, string> = Object.fromEntries(
  Object.entries(DEFAULT_COUNTRY_COORDS).map(([iso, meta]) => [meta.name.toLowerCase(), iso === 'UK' ? 'GB' : iso])
);

export interface StationImportAnalysis {
  detectedStructure: string;
  totalRecords: number;
  validCount: number;
  skippedInvalidCount: number;
  detectedFields: string[];
  broadcastCount: number;
  hamCount: number;
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function pickFirstValue(obj: Record<string, unknown>, keys: string[]): unknown {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    lowerMap.set(k.toLowerCase().replace(/[\s_-]+/g, ''), v);
  }
  for (const key of keys) {
    const norm = key.toLowerCase().replace(/[\s_-]+/g, '');
    const val = lowerMap.get(norm);
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return undefined;
}

function extractStreamUrlDeep(raw: Record<string, unknown>): string {
  const direct = pickFirstValue(raw, [
    'streamURL',
    'streamUrl',
    'stream_url',
    'url_resolved',
    'urlResolved',
    'listen_url',
    'listenUrl',
    'audio_url',
    'audioUrl',
    'stream',
    'mount',
    'src',
    'url',
    'href',
    'link',
    'pls',
    'm3u',
  ]);

  if (isHttpUrl(direct)) return direct.trim();

  if (direct && typeof direct === 'object') {
    const nested = direct as Record<string, unknown>;
    const inner = pickFirstValue(nested, ['url', 'href', 'src', 'stream', 'high', 'mp3', 'aac', 'flac', 'ogg']);
    if (isHttpUrl(inner)) return inner.trim();
  }

  // Handle arrays of stream objects or URLs (e.g. streams: [{ url: ... }], urls: [...])
  const streamArrays = [raw.streams, raw.urls, raw.mounts, raw.endpoints, raw.sources];
  for (const candidate of streamArrays) {
    if (!Array.isArray(candidate)) continue;
    for (const entry of candidate) {
      if (isHttpUrl(entry)) return entry.trim();
      if (entry && typeof entry === 'object') {
        const inner = pickFirstValue(entry as Record<string, unknown>, ['url', 'streamURL', 'stream_url', 'src', 'href']);
        if (isHttpUrl(inner)) return inner.trim();
      }
    }
  }

  // Fallback scan: find any HTTP(S) URL that does not look like an image or homepage
  for (const [k, v] of Object.entries(raw)) {
    const kl = k.toLowerCase();
    if (kl.includes('home') || kl.includes('web') || kl.includes('icon') || kl.includes('logo') || kl.includes('favicon') || kl.includes('image')) {
      continue;
    }
    if (isHttpUrl(v)) return v.trim();
  }

  return '';
}

function extractCoordsDeep(raw: Record<string, unknown>): { lat?: number; lng?: number } {
  const latVal = pickFirstValue(raw, ['lat', 'latitude', 'geo_lat', 'geoLat', 'y']);
  const lngVal = pickFirstValue(raw, ['lng', 'lon', 'long', 'longitude', 'geo_long', 'geoLong', 'geo_lng', 'x']);
  if (latVal !== undefined && lngVal !== undefined) {
    const lat = Number(latVal);
    const lng = Number(lngVal);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }

  // GeoJSON geometry { type: 'Point', coordinates: [lng, lat] }
  const geom = raw.geometry as Record<string, unknown> | undefined;
  if (geom && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
    const lng = Number(geom.coordinates[0]);
    const lat = Number(geom.coordinates[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }

  // Nested coordinates / geo / location object
  for (const key of ['geo', 'coords', 'coordinates', 'location', 'position']) {
    const sub = raw[key];
    if (Array.isArray(sub) && sub.length >= 2) {
      const a = Number(sub[0]);
      const b = Number(sub[1]);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        // Heuristic: GeoJSON uses [lng, lat], but if |a| <= 90 and |b| > 90 assume [lat, lng]
        return Math.abs(a) <= 90 && Math.abs(b) > 90 ? { lat: a, lng: b } : { lat: b, lng: a };
      }
    } else if (sub && typeof sub === 'object') {
      const subObj = sub as Record<string, unknown>;
      const sLat = Number(pickFirstValue(subObj, ['lat', 'latitude']));
      const sLng = Number(pickFirstValue(subObj, ['lng', 'lon', 'long', 'longitude']));
      if (Number.isFinite(sLat) && Number.isFinite(sLng)) return { lat: sLat, lng: sLng };
    }
  }
  return {};
}

function inferCodec(rawCodec: string, streamURL: string): string {
  const c = rawCodec.trim().toUpperCase();
  if (c) {
    if (c.includes('FLAC')) return 'FLAC';
    if (c.includes('OPUS')) return 'OPUS';
    if (c.includes('OGG') || c.includes('VORBIS')) return 'OGG';
    if (c.includes('AAC') || c.includes('MP4') || c.includes('M4A')) return 'AAC';
    if (c.includes('MP3') || c.includes('MPEG')) return 'MP3';
    if (c.includes('WAV')) return 'WAV';
    return c.slice(0, 8);
  }
  const lower = streamURL.toLowerCase();
  if (lower.includes('.flac') || lower.includes('/flac')) return 'FLAC';
  if (lower.includes('.opus') || lower.includes('/opus')) return 'OPUS';
  if (lower.includes('.ogg') || lower.includes('/ogg')) return 'OGG';
  if (lower.includes('.aac') || lower.includes('/aac') || lower.includes('.m4a')) return 'AAC';
  return 'MP3';
}

function parseBitrateValue(rawVal: unknown, fallback: number): number {
  if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal >= 8) {
    return Math.min(4096, Math.round(rawVal));
  }
  if (typeof rawVal === 'string') {
    const match = rawVal.match(/(\d+(?:\.\d+)?)/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n >= 8) return Math.min(4096, Math.round(n));
    }
  }
  return fallback;
}

function resolveCountry(raw: Record<string, unknown>): { iso: string; name: string; lat: number; lng: number } {
  const codeCandidate = String(
    pickFirstValue(raw, ['countryCode', 'country_code', 'countrycode', 'iso', 'cc']) ?? ''
  ).trim();
  const countryField = String(pickFirstValue(raw, ['country', 'countryName', 'country_name', 'nation']) ?? '').trim();

  let iso = '';
  if (codeCandidate.length === 2 || codeCandidate.length === 3) {
    iso = codeCandidate.toUpperCase().slice(0, 2);
  } else if (countryField.length === 2) {
    iso = countryField.toUpperCase();
  } else if (countryField) {
    iso = COUNTRY_NAME_TO_ISO[countryField.toLowerCase()] ?? countryField.toUpperCase().slice(0, 2);
  }
  if (iso === 'UK') iso = 'GB';
  if (!iso) iso = 'US';

  const geo = DEFAULT_COUNTRY_COORDS[iso] ?? { name: countryField || iso, lat: 20, lng: 0 };
  const name =
    countryField && countryField.length > 2
      ? countryField
      : String(pickFirstValue(raw, ['countryName', 'country_name']) ?? geo.name).trim() || geo.name;

  return { iso, name, lat: geo.lat, lng: geo.lng };
}

function normalizeImportedStation(
  rawInput: Record<string, unknown>,
  idx: number,
  defaultCategory: RadioCategory = 'broadcast'
): RadioStation | null {
  // Flatten GeoJSON Feature { properties, geometry } seamlessly
  const raw: Record<string, unknown> =
    rawInput.properties && typeof rawInput.properties === 'object'
      ? { ...(rawInput.properties as Record<string, unknown>), geometry: rawInput.geometry, id: rawInput.id ?? (rawInput.properties as Record<string, unknown>).id }
      : rawInput;

  const streamURL = extractStreamUrlDeep(raw);
  if (!streamURL) return null;

  const callsign = String(
    pickFirstValue(raw, ['callsign', 'call_sign', 'call', 'repeaterCallsign']) ?? ''
  )
    .trim()
    .toUpperCase();
  const frequencyMhz = String(
    pickFirstValue(raw, ['frequencyMhz', 'frequency_mhz', 'frequency', 'freq', 'rxFreq', 'outputFreq']) ?? ''
  ).trim();
  const modulation = String(
    pickFirstValue(raw, ['modulation', 'mode', 'mod', 'emission']) ?? ''
  )
    .trim()
    .toUpperCase();

  const rawName = String(
    pickFirstValue(raw, ['name', 'title', 'station', 'stationName', 'station_name', 'channel', 'label', 'repeater', 'displayName']) ??
      callsign ??
      ''
  ).trim();

  // Derive readable fallback name from stream URL hostname if omitted in minimal custom JSON
  let name = rawName;
  if (!name) {
    try {
      const u = new URL(streamURL);
      const seg = u.pathname.split('/').filter(Boolean).pop();
      name = seg ? seg.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') : u.hostname;
    } catch {
      return null;
    }
  }
  if (!name) return null;

  const countryInfo = resolveCountry(raw);
  const coords = extractCoordsDeep(raw);
  const lat = coords.lat !== undefined ? coords.lat : countryInfo.lat;
  const lng = coords.lng !== undefined ? coords.lng : countryInfo.lng;

  const protocolRaw = String(pickFirstValue(raw, ['protocol', 'serverType', 'server_type', 'streamType']) ?? '').trim();
  const protocolLower = protocolRaw.toLowerCase();
  const urlLower = streamURL.toLowerCase();
  const protocol: RadioStation['protocol'] =
    protocolRaw === 'Shoutcast v2' || protocolLower.includes('shoutcast v2') || protocolLower.includes('sc2')
      ? 'Shoutcast v2'
      : protocolRaw === 'Shoutcast v1' || protocolLower.includes('shoutcast v1') || protocolLower.includes('sc1')
        ? 'Shoutcast v1'
        : protocolRaw === 'HTTP Audio' || protocolLower === 'http' || urlLower.includes('websdr')
          ? 'HTTP Audio'
          : protocolLower.includes('shout') || urlLower.includes('shout') || urlLower.includes(';stream')
            ? 'Shoutcast v2'
            : 'Icecast 2';

  const rawCat = String(pickFirstValue(raw, ['category', 'type', 'radioType', 'service']) ?? '')
    .trim()
    .toLowerCase();
  const category: RadioCategory =
    rawCat === 'ham' ||
    rawCat.includes('amateur') ||
    rawCat.includes('repeater') ||
    rawCat.includes('websdr') ||
    Boolean(callsign && frequencyMhz)
      ? 'ham'
      : rawCat === 'broadcast' || rawCat === 'radio' || rawCat === 'fm' || rawCat === 'music'
        ? 'broadcast'
        : defaultCategory;

  const rawGenre = pickFirstValue(raw, ['genre', 'style', 'tags', 'band', 'musicStyle', 'categories']);
  let genre = '';
  if (Array.isArray(rawGenre)) {
    genre = rawGenre.map((g) => String(g).trim()).filter(Boolean).slice(0, 2).join(' / ');
  } else if (typeof rawGenre === 'string') {
    genre = rawGenre
      .split(/[,;|]/)
      .map((g) => g.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(' / ');
  }
  if (!genre) genre = category === 'ham' ? 'Amateur HF/VHF' : 'Eclectic';

  const rawLang = pickFirstValue(raw, ['language', 'languagecodes', 'lang', 'locale']);
  const langStr = Array.isArray(rawLang)
    ? String(rawLang[0] ?? 'en')
    : String(rawLang ?? 'en').split(/[,;|]/)[0];
  const langCode = langStr.trim().toLowerCase().slice(0, 5) || 'en';
  const langName = String(pickFirstValue(raw, ['languageName', 'language_name']) ?? langStr).trim() || langCode.toUpperCase();

  const rawCity = pickFirstValue(raw, ['city', 'state', 'place', 'qth', 'region', 'town']);
  const city =
    typeof rawCity === 'string' && rawCity.trim()
      ? rawCity.trim()
      : typeof raw.location === 'string' && raw.location.trim()
        ? raw.location.trim()
        : countryInfo.name;

  const rawCodec = String(pickFirstValue(raw, ['codec', 'format', 'mime', 'contentType', 'audioFormat']) ?? '');
  const codec = inferCodec(rawCodec, streamURL);
  const bitrate = parseBitrateValue(
    pickFirstValue(raw, ['bitrate', 'kbps', 'bit_rate', 'bitrateKbps', 'quality']),
    category === 'ham' ? 64 : 128
  );

  const homepageRaw = String(pickFirstValue(raw, ['homepage', 'website', 'site', 'web']) ?? '').trim();
  const homepage = isHttpUrl(homepageRaw) ? homepageRaw : '';

  const rawId = pickFirstValue(raw, ['id', 'stationuuid', 'uuid', 'slug']);

  return {
    id: rawId ? String(rawId).trim() : `imp-${category}-${Date.now()}-${idx}`,
    name,
    streamURL,
    protocol,
    category,
    ...(callsign ? { callsign } : {}),
    ...(frequencyMhz ? { frequencyMhz } : {}),
    ...(modulation ? { modulation } : {}),
    genre,
    country: countryInfo.iso,
    countryName: countryInfo.name,
    city,
    language: langCode,
    languageName: langName.length <= 2 ? langName.toUpperCase() : langName,
    bitrate,
    codec,
    homepage,
    lat: Math.max(-90, Math.min(90, lat)),
    lng: Math.max(-180, Math.min(180, lng)),
    isCustom: true,
  };
}

/**
 * Recursively discovers station candidate arrays inside any custom JSON structure
 * (OpenStations, Radio-Browser, GeoJSON FeatureCollections, nested API responses, keyed maps, or NDJSON).
 */
function discoverJsonStationRecords(
  root: unknown
): { records: Record<string, unknown>[]; structure: string } {
  if (Array.isArray(root)) {
    const objs = root.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x)));
    return { records: objs, structure: 'JSON Array' };
  }

  if (!root || typeof root !== 'object') {
    return { records: [], structure: 'Unknown' };
  }

  const obj = root as Record<string, unknown>;

  // GeoJSON FeatureCollection
  if (obj.type === 'FeatureCollection' && Array.isArray(obj.features)) {
    const feats = obj.features.filter(
      (f): f is Record<string, unknown> => Boolean(f && typeof f === 'object')
    );
    return { records: feats, structure: 'GeoJSON FeatureCollection' };
  }

  // Known wrapper keys first
  const preferredKeys = [
    'stations',
    'radios',
    'channels',
    'streams',
    'repeaters',
    'items',
    'results',
    'data',
    'list',
    'entries',
    'records',
  ];

  // Recursive breadth-first search up to depth 4 for the best object array containing URLs
  let bestArray: Record<string, unknown>[] = [];
  let bestPath = '';

  const visit = (node: unknown, path: string, depth: number) => {
    if (depth > 4 || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      const objs = node.filter(
        (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
      );
      if (objs.length > 0) {
        const sampleHasUrl = objs.slice(0, 5).some((item) => Boolean(extractStreamUrlDeep(item)));
        if (sampleHasUrl && objs.length > bestArray.length) {
          bestArray = objs;
          bestPath = path || 'root[]';
        }
      }
      return;
    }

    const rec = node as Record<string, unknown>;
    const keys = Object.keys(rec);
    const orderedKeys = [
      ...preferredKeys.filter((k) => k in rec),
      ...keys.filter((k) => !preferredKeys.includes(k)),
    ];
    for (const k of orderedKeys) {
      visit(rec[k], path ? `${path}.${k}` : k, depth + 1);
    }
  };

  visit(obj, '', 0);
  if (bestArray.length > 0) {
    return { records: bestArray, structure: `Nested JSON (.${bestPath})` };
  }

  // Check if root is a keyed map of stations: { "fip": { url: ..., name: ... }, ... }
  const values = Object.entries(obj)
    .filter(([, v]) => Boolean(v && typeof v === 'object' && !Array.isArray(v)))
    .map(([k, v]) => ({ id: k, ...(v as Record<string, unknown>) }));
  const mapMatches = values.filter((v) => Boolean(extractStreamUrlDeep(v)));
  if (mapMatches.length > 0) {
    return { records: mapMatches, structure: 'Keyed JSON Object Map' };
  }

  // Single station object
  if (extractStreamUrlDeep(obj)) {
    return { records: [obj], structure: 'Single JSON Object' };
  }

  return { records: [], structure: 'Unrecognized JSON' };
}

/**
 * Analyzes and parses any custom radio JSON (arrays, nested wrappers, GeoJSON, keyed maps, or NDJSON).
 */
export function parseStationsJson(
  text: string,
  defaultCategory: RadioCategory = 'broadcast'
): { stations: RadioStation[]; analysis?: StationImportAnalysis; error?: string } {
  const cleanText = text.replace(/^\uFEFF/, '').trim();
  if (!cleanText) {
    return { stations: [], error: 'Provide JSON content or import a .json file.' };
  }

  let records: Record<string, unknown>[] = [];
  let structure = 'JSON Array';

  try {
    const parsed = JSON.parse(cleanText);
    const discovered = discoverJsonStationRecords(parsed);
    records = discovered.records;
    structure = discovered.structure;
  } catch {
    // Fallback: try NDJSON / JSON Lines (one JSON object per line)
    const lines = cleanText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const ndRecords: Record<string, unknown>[] = [];
    for (const line of lines) {
      try {
        const obj = JSON.parse(line);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          ndRecords.push(obj as Record<string, unknown>);
        }
      } catch {
        // ignore non-JSON line
      }
    }
    if (ndRecords.length > 0) {
      records = ndRecords;
      structure = 'NDJSON (JSON Lines)';
    } else {
      return {
        stations: [],
        error: 'Invalid JSON syntax. Upload or paste a JSON array, GeoJSON, nested object, or NDJSON file.',
      };
    }
  }

  const detectedFieldSet = new Set<string>();
  records.slice(0, 12).forEach((rec) => {
    const target =
      rec.properties && typeof rec.properties === 'object'
        ? (rec.properties as Record<string, unknown>)
        : rec;
    Object.keys(target).forEach((k) => detectedFieldSet.add(k));
  });

  const stations = records
    .map((item, idx) => normalizeImportedStation(item, idx, defaultCategory))
    .filter((s): s is RadioStation => s !== null);

  const analysis: StationImportAnalysis = {
    detectedStructure: structure,
    totalRecords: records.length,
    validCount: stations.length,
    skippedInvalidCount: Math.max(0, records.length - stations.length),
    detectedFields: Array.from(detectedFieldSet).slice(0, 10),
    broadcastCount: stations.filter((s) => (s.category ?? 'broadcast') === 'broadcast').length,
    hamCount: stations.filter((s) => s.category === 'ham').length,
  };

  if (stations.length === 0) {
    return {
      stations: [],
      analysis,
      error: `Analyzed ${records.length} record(s) in ${structure}, but found no valid http/https stream URLs.`,
    };
  }
  return { stations, analysis };
}

function detectCsvDelimiter(headerLine: string): ',' | ';' | '\t' {
  const counts: Record<',' | ';' | '\t', number> = {
    ',': (headerLine.match(/,/g) ?? []).length,
    ';': (headerLine.match(/;/g) ?? []).length,
    '\t': (headerLine.match(/\t/g) ?? []).length,
  };
  if (counts['\t'] > counts[','] && counts['\t'] >= counts[';']) return '\t';
  if (counts[';'] > counts[',']) return ';';
  return ',';
}

/**
 * Analyzes and parses CSV/TSV radio station files with auto-delimiter detection (comma, semicolon, tab),
 * quoted-field support, rich header alias mapping, and live analysis metadata.
 */
export function parseStationsCsv(
  text: string,
  defaultCategory: RadioCategory = 'broadcast'
): { stations: RadioStation[]; analysis?: StationImportAnalysis; error?: string } {
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !l.startsWith('#'));

  if (lines.length < 2) {
    return { stations: [], error: 'CSV requires a header row and at least one station row.' };
  }

  const delimiter = detectCsvDelimiter(lines[0]);
  const delimiterLabel = delimiter === ';' ? 'semicolon' : delimiter === '\t' ? 'tab' : 'comma';

  const splitDelimitedLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const rawHeaders = splitDelimitedLine(lines[0]);
  const headers = rawHeaders.map((h) => h.trim());
  const stations: RadioStation[] = [];
  const totalDataRows = lines.length - 1;

  for (let rowIdx = 1; rowIdx < lines.length; rowIdx++) {
    const values = splitDelimitedLine(lines[rowIdx]);
    const record: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) record[h] = values[i] ?? '';
    });
    const st = normalizeImportedStation(record, rowIdx, defaultCategory);
    if (st) stations.push(st);
  }

  const analysis: StationImportAnalysis = {
    detectedStructure: `CSV (${delimiterLabel}-delimited)`,
    totalRecords: totalDataRows,
    validCount: stations.length,
    skippedInvalidCount: Math.max(0, totalDataRows - stations.length),
    detectedFields: headers.filter(Boolean).slice(0, 10),
    broadcastCount: stations.filter((s) => (s.category ?? 'broadcast') === 'broadcast').length,
    hamCount: stations.filter((s) => s.category === 'ham').length,
  };

  if (stations.length === 0) {
    return {
      stations: [],
      analysis,
      error: 'No valid rows found. Include columns for station name and http/https stream URL.',
    };
  }
  return { stations, analysis };
}

function parseExtInfLine(rawLine: string): {
  title: string;
  attrs: Record<string, string>;
} {
  const payload = rawLine.replace(/^#EXTINF:\s*/i, '');
  let inQuotes = false;
  let commaIdx = -1;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      commaIdx = i;
      break;
    }
  }
  const headerPart = commaIdx >= 0 ? payload.slice(0, commaIdx) : payload;
  const title = commaIdx >= 0 ? payload.slice(commaIdx + 1).trim() : '';
  const attrs: Record<string, string> = {};

  const attrRegex = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s,]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(headerPart)) !== null) {
    const key = match[1].toLowerCase();
    const val = (match[2] ?? match[3] ?? match[4] ?? '').trim();
    if (val) attrs[key] = val;
  }

  return { title, attrs };
}

/**
 * Analyzes and parses M3U / M3U8 internet radio playlists (both Extended #EXTM3U with
 * #EXTINF attributes / #EXTGRP tags and plain-URL M3U lists) into normalized RadioStation records.
 */
export function parseStationsM3u(
  text: string,
  defaultCategory: RadioCategory = 'broadcast'
): { stations: RadioStation[]; analysis?: StationImportAnalysis; error?: string } {
  const cleanText = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const rawLines = cleanText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) {
    return { stations: [], error: 'Provide M3U/M3U8 playlist content or choose an .m3u / .m3u8 file.' };
  }

  const hasExtM3u = rawLines.some((l) => /^#EXTM3U/i.test(l) || /^#EXTINF:/i.test(l));
  const detectedFields = new Set<string>(['streamURL']);
  const stations: RadioStation[] = [];

  let pendingTitle = '';
  let pendingAttrs: Record<string, string> = {};
  let pendingGroup = '';
  let totalEntries = 0;
  let skippedInvalidCount = 0;

  for (const line of rawLines) {
    if (/^#EXTINF:/i.test(line)) {
      const parsed = parseExtInfLine(line);
      pendingTitle = parsed.title;
      pendingAttrs = parsed.attrs;
      if (parsed.title) detectedFields.add('title');
      Object.keys(parsed.attrs).forEach((k) => detectedFields.add(k));
      continue;
    }

    if (/^#EXTGRP:/i.test(line)) {
      pendingGroup = line.replace(/^#EXTGRP:\s*/i, '').trim();
      if (pendingGroup) detectedFields.add('group');
      continue;
    }

    if (line.startsWith('#')) {
      // Ignore #EXTM3U, #EXTVLCOPT, #EXT-X-*, and plain comments
      continue;
    }

    totalEntries += 1;

    if (!isHttpUrl(line)) {
      skippedInvalidCount += 1;
      pendingTitle = '';
      pendingAttrs = {};
      pendingGroup = '';
      continue;
    }

    const displayName = pendingTitle || pendingAttrs['tvg-name'] || pendingAttrs.name || '';
    const groupTitle = pendingAttrs['group-title'] || pendingGroup || pendingAttrs.genre || '';
    const countryAttr =
      pendingAttrs['tvg-country'] ||
      pendingAttrs.country ||
      pendingAttrs.countrycode ||
      pendingAttrs['country-code'] ||
      '';
    const langAttr =
      pendingAttrs['tvg-language'] ||
      pendingAttrs.language ||
      pendingAttrs.lang ||
      '';

    // Extract optional bitrate / frequency hints from title when not explicitly provided as attributes
    const titleBitrateMatch = displayName.match(/\b(\d{2,4})\s*(?:kbps|kbit|k)\b/i);
    const titleFreqMatch = displayName.match(/\b(\d{1,4}\.\d{1,4}\s*(?:MHz|kHz))\b/i);
    const titleCodecMatch = displayName.match(/\b(FLAC|OPUS|OGG|AAC|MP3|WAV)\b/i);

    const hamHint =
      /\b(ham|amateur|repeater|websdr|vhf|uhf|hf band|dmr)\b/i.test(`${groupTitle} ${displayName}`) ||
      Boolean(pendingAttrs.callsign || pendingAttrs.freq || pendingAttrs.frequency);

    const record: Record<string, unknown> = {
      id: pendingAttrs['tvg-id'] || pendingAttrs.id || undefined,
      name: displayName,
      streamURL: line,
      genre: groupTitle || undefined,
      country: countryAttr || undefined,
      city: pendingAttrs.city || pendingAttrs.qth || pendingAttrs.location || undefined,
      language: langAttr || undefined,
      bitrate: pendingAttrs.bitrate || pendingAttrs.kbps || (titleBitrateMatch ? titleBitrateMatch[1] : undefined),
      codec: pendingAttrs.codec || pendingAttrs.format || (titleCodecMatch ? titleCodecMatch[1] : undefined),
      homepage: pendingAttrs.homepage || pendingAttrs.website || pendingAttrs['tvg-url'] || undefined,
      lat: pendingAttrs.lat || pendingAttrs.latitude || undefined,
      lng: pendingAttrs.lng || pendingAttrs.lon || pendingAttrs.longitude || undefined,
      callsign: pendingAttrs.callsign || pendingAttrs['call-sign'] || undefined,
      frequencyMhz: pendingAttrs.freq || pendingAttrs.frequency || (hamHint && titleFreqMatch ? titleFreqMatch[1] : undefined),
      modulation: pendingAttrs.mode || pendingAttrs.modulation || undefined,
      category:
        pendingAttrs.category ||
        (hamHint ? 'ham' : defaultCategory),
    };

    const st = normalizeImportedStation(record, totalEntries - 1, defaultCategory);
    if (st) {
      stations.push(st);
    } else {
      skippedInvalidCount += 1;
    }

    pendingTitle = '';
    pendingAttrs = {};
    pendingGroup = '';
  }

  const analysis: StationImportAnalysis = {
    detectedStructure: hasExtM3u ? 'Extended M3U (#EXTM3U)' : 'Plain M3U URL List',
    totalRecords: totalEntries,
    validCount: stations.length,
    skippedInvalidCount,
    detectedFields: Array.from(detectedFields).slice(0, 10),
    broadcastCount: stations.filter((s) => (s.category ?? 'broadcast') === 'broadcast').length,
    hamCount: stations.filter((s) => s.category === 'ham').length,
  };

  if (stations.length === 0) {
    return {
      stations: [],
      analysis,
      error: 'No valid http/https radio stream URLs found in M3U playlist.',
    };
  }

  return { stations, analysis };
}


