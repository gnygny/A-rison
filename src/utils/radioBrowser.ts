import { COUNTRY_COORDS } from '../data/seedData';
import type { RadioCategory, RadioProtocol, RadioStation } from '../types/audio';
import { sanitizeUniqueStations } from './audioLogic';

export interface RadioBrowserRawStation {
  changeuuid?: string;
  stationuuid?: string;
  name?: string;
  url?: string;
  url_resolved?: string;
  homepage?: string;
  favicon?: string;
  tags?: string;
  country?: string;
  countrycode?: string;
  iso_3166_2?: string;
  state?: string;
  language?: string;
  languagecodes?: string;
  votes?: number;
  clickcount?: number;
  clicktrend?: number;
  codec?: string;
  bitrate?: number;
  hls?: number;
  lastcheckok?: number;
  geo_lat?: number | null;
  geo_long?: number | null;
}

export type RadioBrowserOrder = 'clickcount' | 'votes' | 'bitrate' | 'clicktrend';

export interface RadioBrowserSearchParams {
  name?: string;
  countrycode?: string;
  tag?: string;
  codec?: string;
  bitrateMin?: number;
  order?: RadioBrowserOrder;
  limit?: number;
  httpsOnly?: boolean;
  hasGeoInfo?: boolean;
  defaultCategory?: RadioCategory;
}

export interface RadioBrowserFetchResult {
  stations: RadioStation[];
  mirror: string;
  totalFetched: number;
  serverStationsTotal?: number;
}

// Prioritize fi1.api.radio-browser.info (Hetzner Helsinki, Redis-cached v0.8.23) + active mirror pool
const DEFAULT_MIRRORS = [
  'https://fi1.api.radio-browser.info',
  'https://de1.api.radio-browser.info',
  'https://de2.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
  'https://at1.api.radio-browser.info',
];

let pinnedMirror: string | null = null;

const CLEAN_COUNTRY_NAMES: Record<string, string> = {
  'the united states of america': 'United States',
  'united states of america': 'United States',
  'the united kingdom of great britain and northern ireland': 'United Kingdom',
  'the russian federation': 'Russia',
  'russian federation': 'Russia',
  'the netherlands': 'Netherlands',
  'republic of korea': 'South Korea',
  'islamic republic of iran': 'Iran',
  'bolivarian republic of venezuela': 'Venezuela',
};

function isValidHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function toTitleCase(input: string): string {
  return input
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function cleanCountryName(raw: string | undefined, fallback: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  const alias = CLEAN_COUNTRY_NAMES[trimmed.toLowerCase()];
  return alias ?? trimmed;
}

/**
 * Picks the clearest musical/genre tag from comma-separated Radio-Browser tags,
 * skipping bare numeric decades ("1980", "2000s") and generic technical tags ("hd", "mp3", "radio").
 */
export function pickPrimaryRadioBrowserGenre(tagsRaw: string | undefined): string {
  if (!tagsRaw) return 'Eclectic';
  const tags = tagsRaw
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && t.length <= 28 && !/^https?:\/\//i.test(t));

  if (tags.length === 0) return 'Eclectic';

  const preferred = tags.find(
    (t) =>
      !/^\d{2,4}s?$/i.test(t) &&
      !/^(hd|hq|mp3|aac|flac|ogg|stream|radio|music|live|fm|am|online|web|local|local radio)$/i.test(
        t
      )
  );

  return toTitleCase(preferred ?? tags[0]);
}

function normalizeCodec(rawCodec: string | undefined, streamURL: string): string {
  const upper = (rawCodec ?? '').trim().toUpperCase();
  if (upper.includes('FLAC')) return 'FLAC';
  if (upper.includes('OGG') || upper.includes('VORBIS')) return 'OGG';
  if (upper.includes('OPUS')) return 'OPUS';
  if (upper.includes('AAC') || upper.includes('MP4')) return 'AAC';
  if (upper.includes('MP3') || upper.includes('MPEG')) return 'MP3';
  if (upper.includes('WAV')) return 'WAV';
  const lower = streamURL.toLowerCase();
  if (lower.includes('.flac') || lower.includes('/flac')) return 'FLAC';
  if (lower.includes('.ogg') || lower.includes('/ogg')) return 'OGG';
  if (lower.includes('.aac') || lower.includes('/aac')) return 'AAC';
  return 'MP3';
}

function inferProtocol(streamURL: string): RadioProtocol {
  const lower = streamURL.toLowerCase();
  if (lower.includes('shoutcast') || lower.includes(';stream') || lower.includes('/;')) {
    return 'Shoutcast v2';
  }
  if (lower.includes('icecast') || lower.includes('ice.') || lower.includes('infomaniak')) {
    return 'Icecast 2';
  }
  return 'HTTP Audio';
}

function isHamRadioRecord(raw: RadioBrowserRawStation, defaultCategory: RadioCategory): boolean {
  if (defaultCategory === 'ham') return true;
  const tags = (raw.tags ?? '').toLowerCase();
  const name = (raw.name ?? '').toLowerCase();
  return (
    /\b(ham|ham radio|amateur radio|websdr|kiwisdr|2m repeater|70cm repeater|hf repeater|cw beacon)\b/.test(
      tags
    ) || /\b(ham radio|amateur radio|websdr|kiwisdr|repeater)\b/.test(name)
  );
}

/**
 * Maps raw api.radio-browser.info JSON station records into normalized, validated,
 * duplicate-free Aérison RadioStation entries.
 */
export function mapRadioBrowserRecords(
  records: RadioBrowserRawStation[],
  defaultCategory: RadioCategory = 'broadcast'
): RadioStation[] {
  if (!Array.isArray(records) || records.length === 0) return [];

  const mapped: RadioStation[] = [];

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (!r || typeof r !== 'object') continue;

    // Skip offline or HLS-only streams (native HTML5 audio plays MP3/AAC/OGG/FLAC directly)
    if (r.lastcheckok === 0) continue;
    if (r.hls === 1) continue;

    const candidateUrl = isValidHttpUrl(r.url_resolved)
      ? r.url_resolved.trim()
      : isValidHttpUrl(r.url)
        ? r.url.trim()
        : '';
    if (!candidateUrl) continue;

    const cleanName = (r.name ?? '').replace(/\s+/g, ' ').trim();
    if (!cleanName || cleanName.length < 2) continue;

    const rawIso = (r.countrycode ?? '').trim().toUpperCase().slice(0, 2);
    const iso = rawIso === 'UK' ? 'GB' : rawIso || 'US';
    const fallbackGeo = COUNTRY_COORDS[iso] ?? {
      name: cleanCountryName(r.country, iso),
      lat: 20,
      lng: 0,
    };

    const rawLat = typeof r.geo_lat === 'number' && Number.isFinite(r.geo_lat) ? r.geo_lat : null;
    const rawLng = typeof r.geo_long === 'number' && Number.isFinite(r.geo_long) ? r.geo_long : null;
    const hasRealGeo =
      rawLat !== null &&
      rawLng !== null &&
      rawLat >= -90 &&
      rawLat <= 90 &&
      rawLng >= -180 &&
      rawLng <= 180 &&
      !(Math.abs(rawLat) < 0.01 && Math.abs(rawLng) < 0.01);

    const lat = hasRealGeo ? rawLat : fallbackGeo.lat + ((i % 7) - 3) * 0.35;
    const lng = hasRealGeo ? rawLng : fallbackGeo.lng + ((i % 9) - 4) * 0.35;

    const countryName = cleanCountryName(r.country, fallbackGeo.name);
    const city = (r.state ?? '').trim() || countryName;

    const langCode =
      (r.languagecodes ?? '')
        .split(',')[0]
        ?.trim()
        .toLowerCase()
        .slice(0, 5) || 'en';
    const langLabelRaw = (r.language ?? '').split(',')[0]?.trim();
    const languageName = langLabelRaw ? toTitleCase(langLabelRaw) : langCode.toUpperCase();

    const bitrateNum = Number(r.bitrate);
    const bitrate =
      Number.isFinite(bitrateNum) && bitrateNum >= 16 && bitrateNum <= 4096
        ? Math.round(bitrateNum)
        : 128;

    const codec = normalizeCodec(r.codec, candidateUrl);
    const uuid = (r.stationuuid ?? '').trim();
    const id = uuid ? `rb-${uuid}` : `rb-station-${i}-${Date.now()}`;
    const homepage = isValidHttpUrl(r.homepage) ? r.homepage.trim() : '';

    mapped.push({
      id,
      name: cleanName.slice(0, 96),
      streamURL: candidateUrl,
      protocol: inferProtocol(candidateUrl),
      category: isHamRadioRecord(r, defaultCategory) ? 'ham' : 'broadcast',
      genre: pickPrimaryRadioBrowserGenre(r.tags),
      country: iso,
      countryName,
      city: city.slice(0, 48),
      language: langCode,
      languageName,
      bitrate,
      codec,
      homepage,
      lat,
      lng,
    });
  }

  return sanitizeUniqueStations(mapped);
}

/**
 * Balances automatic startup station imports across countries so no single country dominates
 * the 3D Globe and Flat Map while keeping all unique HAM stations intact.
 */
export function balanceStationsByCountry(
  stations: RadioStation[],
  maxBroadcastPerCountry = 5
): RadioStation[] {
  const counts = new Map<string, number>();
  const balanced: RadioStation[] = [];
  for (const st of stations) {
    if (st.category === 'ham') {
      balanced.push(st);
      continue;
    }
    const iso = (st.country || 'XX').toUpperCase();
    const cur = counts.get(iso) ?? 0;
    if (cur < maxBroadcastPerCountry) {
      counts.set(iso, cur + 1);
      balanced.push(st);
    }
  }
  return balanced;
}

/**
 * Builds the official /json/stations/search query string supported by fi1.api.radio-browser.info (v0.8.23).
 */
export function buildRadioBrowserSearchQuery(params: RadioBrowserSearchParams): string {
  const qs = new URLSearchParams();
  const limit = Math.max(5, Math.min(100, Math.round(params.limit ?? 40)));
  qs.set('limit', String(limit));
  qs.set('order', params.order ?? 'clickcount');
  qs.set('reverse', 'true');
  qs.set('hidebroken', 'true');

  if (params.httpsOnly !== false) qs.set('is_https', 'true');
  if (params.hasGeoInfo) qs.set('has_geo_info', 'true');
  if (params.name?.trim()) qs.set('name', params.name.trim());
  if (params.countrycode?.trim()) {
    qs.set('countrycode', params.countrycode.trim().toUpperCase().slice(0, 2));
  }
  if (params.tag?.trim()) qs.set('tag', params.tag.trim().toLowerCase());
  if (params.codec?.trim()) qs.set('codec', params.codec.trim().toUpperCase());
  if (typeof params.bitrateMin === 'number' && params.bitrateMin > 0) {
    qs.set('bitrateMin', String(Math.round(params.bitrateMin)));
  }

  return `/json/stations/search?${qs.toString()}`;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

async function resolveActiveMirrors(): Promise<string[]> {
  const mirrors = pinnedMirror
    ? [pinnedMirror, ...DEFAULT_MIRRORS.filter((m) => m !== pinnedMirror)]
    : [...DEFAULT_MIRRORS];

  if (!pinnedMirror) {
    try {
      const servers = await fetchJsonWithTimeout<Array<{ name?: string }>>(
        `${DEFAULT_MIRRORS[0]}/json/servers`,
        3000
      );
      if (Array.isArray(servers) && servers.length > 0) {
        const discovered = Array.from(
          new Set(
            servers
              .map((s) => (s.name ?? '').trim())
              .filter((name) => /^[a-z0-9.-]+\.api\.radio-browser\.info$/i.test(name))
              .map((name) => `https://${name}`)
          )
        );
        for (const m of discovered) {
          if (!mirrors.includes(m)) mirrors.push(m);
        }
      }
    } catch {
      // Keep fi1/de1 default mirror pool
    }
  }
  return mirrors;
}

/**
 * Interactive search against fi1.api.radio-browser.info (v0.8.23) supporting name, countrycode,
 * tag/genre, codec, bitrateMin, and sort order with automatic mirror failover.
 */
export async function searchRadioBrowserStations(
  params: RadioBrowserSearchParams
): Promise<RadioBrowserFetchResult> {
  const mirrors = await resolveActiveMirrors();
  const query = buildRadioBrowserSearchQuery(params);
  let lastError: unknown = null;

  for (const baseUrl of mirrors) {
    try {
      const raw = await fetchJsonWithTimeout<RadioBrowserRawStation[]>(`${baseUrl}${query}`, 5500);
      if (!Array.isArray(raw)) continue;
      pinnedMirror = baseUrl;
      const stations = mapRadioBrowserRecords(raw, params.defaultCategory ?? 'broadcast');
      return {
        stations,
        mirror: baseUrl.replace(/^https:\/\//, ''),
        totalFetched: raw.length,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to reach fi1.api.radio-browser.info mirrors.');
}

/**
 * Multi-strategy startup & sync importer using fi1.api.radio-browser.info:
 * Combines Top Clicked global HTTPS geo streams, High-Bitrate audiophile streams (256+ kbps / FLAC),
 * Top Voted favorites, and live HAM/Amateur radio streams, balanced cleanly across countries.
 */
export async function fetchRadioBrowserStations(limit = 60): Promise<RadioBrowserFetchResult> {
  const mirrors = await resolveActiveMirrors();
  const safeLimit = Math.max(24, Math.min(120, Math.round(limit)));
  const clickLimit = Math.round(safeLimit * 0.55);
  const hiFiLimit = Math.round(safeLimit * 0.35);
  const voteLimit = Math.round(safeLimit * 0.35);

  let lastError: unknown = null;

  for (const baseUrl of mirrors) {
    try {
      const [clicksRes, hiFiRes, votesRes, hamRes] = await Promise.allSettled([
        fetchJsonWithTimeout<RadioBrowserRawStation[]>(
          `${baseUrl}${buildRadioBrowserSearchQuery({
            order: 'clickcount',
            limit: clickLimit,
            httpsOnly: true,
            hasGeoInfo: true,
          })}`,
          5500
        ),
        fetchJsonWithTimeout<RadioBrowserRawStation[]>(
          `${baseUrl}${buildRadioBrowserSearchQuery({
            order: 'bitrate',
            bitrateMin: 256,
            limit: hiFiLimit,
            httpsOnly: true,
            hasGeoInfo: true,
          })}`,
          5500
        ),
        fetchJsonWithTimeout<RadioBrowserRawStation[]>(
          `${baseUrl}${buildRadioBrowserSearchQuery({
            order: 'votes',
            limit: voteLimit,
            httpsOnly: true,
            hasGeoInfo: true,
          })}`,
          5500
        ),
        fetchJsonWithTimeout<RadioBrowserRawStation[]>(
          `${baseUrl}${buildRadioBrowserSearchQuery({
            tag: 'ham',
            order: 'votes',
            limit: 12,
            httpsOnly: false,
            hasGeoInfo: false,
          })}`,
          4500
        ),
      ]);

      const broadcastRaw: RadioBrowserRawStation[] = [];
      if (clicksRes.status === 'fulfilled' && Array.isArray(clicksRes.value)) {
        broadcastRaw.push(...clicksRes.value);
      }
      if (hiFiRes.status === 'fulfilled' && Array.isArray(hiFiRes.value)) {
        broadcastRaw.push(...hiFiRes.value);
      }
      if (votesRes.status === 'fulfilled' && Array.isArray(votesRes.value)) {
        broadcastRaw.push(...votesRes.value);
      }
      const hamRaw =
        hamRes.status === 'fulfilled' && Array.isArray(hamRes.value) ? hamRes.value : [];

      if (broadcastRaw.length === 0 && hamRaw.length === 0) {
        continue;
      }

      pinnedMirror = baseUrl;
      const mappedBroadcast = balanceStationsByCountry(
        mapRadioBrowserRecords(broadcastRaw, 'broadcast'),
        5
      );
      const mappedHam = mapRadioBrowserRecords(hamRaw, 'ham');
      const combined = sanitizeUniqueStations([...mappedBroadcast, ...mappedHam]).slice(
        0,
        safeLimit + 12
      );

      if (combined.length > 0) {
        return {
          stations: combined,
          mirror: baseUrl.replace(/^https:\/\//, ''),
          totalFetched: broadcastRaw.length + hamRaw.length,
        };
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Unable to reach fi1.api.radio-browser.info mirrors.');
}

/**
 * Official Radio-Browser click registration (/json/url/:stationuuid) per fi1.api.radio-browser.info docs.
 * Fire-and-forget; never blocks playback.
 */
export function reportRadioBrowserClick(stationId: string): void {
  if (!stationId.startsWith('rb-')) return;
  const uuid = stationId.slice(3).trim();
  if (!/^[0-9a-f-]{20,}$/i.test(uuid)) return;
  const base = pinnedMirror ?? DEFAULT_MIRRORS[0];
  void fetch(`${base}/json/url/${encodeURIComponent(uuid)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  }).catch(() => {
    // Non-critical analytics ping
  });
}
