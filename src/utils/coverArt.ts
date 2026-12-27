/**
 * Binary Embedded Cover Art Extractor (MP3 ID3v2 APIC, FLAC METADATA_BLOCK_PICTURE,
 * OGG Vorbis METADATA_BLOCK_PICTURE, WAV ID3 chunk), Audio Metadata Analyzer
 * (ID3v2, FLAC/OGG Vorbis comments, WAV RIFF INFO), Persistent Cover Art Cache,
 * Internet Cover Art Lookup (iTunes + MusicBrainz/CoverArtArchive), and Neutral Fallback Picture.
 */

export interface ExtractedPicture {
  mime: string;
  bytes: Uint8Array;
}

export interface AnalyzedAudioMetadata {
  title?: string;
  artist?: string;
  album?: string;
  style?: string;
  bpm?: number;
}

export interface CachedCoverEntry {
  url: string;
  source: 'embedded' | 'internet';
  cachedAt: number;
}

export interface ResolvedTrackMedia {
  metadata: AnalyzedAudioMetadata;
  coverUrl: string;
  coverSource: 'embedded' | 'internet' | 'cached' | 'neutral';
}

const COVER_CACHE_STORAGE_KEY = 'aerison_cover_cache_v1';
const MAX_COVER_CACHE_ENTRIES = 60;
const MAX_LOCALSTORAGE_DATA_URI_CHARS = 240_000;

/**
 * Neutral minimalist studio cover art shown whenever neither embedded cover art
 * nor an online lookup produces an image.
 */
const NEUTRAL_COVER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1E232B"/>
      <stop offset="100%" stop-color="#111419"/>
    </linearGradient>
    <radialGradient id="disc" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#272D38"/>
      <stop offset="68%" stop-color="#171B22"/>
      <stop offset="100%" stop-color="#0F1217"/>
    </radialGradient>
  </defs>
  <rect width="400" height="400" fill="url(#bg)"/>
  <rect x="20" y="20" width="360" height="360" fill="none" stroke="#2D3440" stroke-width="1.5"/>
  <circle cx="200" cy="200" r="128" fill="url(#disc)" stroke="#384150" stroke-width="1.5"/>
  <circle cx="200" cy="200" r="106" fill="none" stroke="#2C3340" stroke-width="1"/>
  <circle cx="200" cy="200" r="84" fill="none" stroke="#282E3A" stroke-width="1"/>
  <circle cx="200" cy="200" r="62" fill="none" stroke="#2D3440" stroke-width="1"/>
  <circle cx="200" cy="200" r="36" fill="#202630" stroke="#455063" stroke-width="1.5"/>
  <circle cx="200" cy="200" r="8" fill="#111419" stroke="#6B778C" stroke-width="1.5"/>
  <line x1="200" y1="36" x2="200" y2="54" stroke="#455063" stroke-width="1.5"/>
  <line x1="200" y1="346" x2="200" y2="364" stroke="#455063" stroke-width="1.5"/>
  <line x1="36" y1="200" x2="54" y2="200" stroke="#455063" stroke-width="1.5"/>
  <line x1="346" y1="200" x2="364" y2="200" stroke="#455063" stroke-width="1.5"/>
</svg>`;

export const NEUTRAL_COVER_DATA_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  NEUTRAL_COVER_SVG
)}`;

const memoryCoverCache = new Map<string, CachedCoverEntry>();
let storageHydrated = false;

function readSynchsafe32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  for (let i = 0; i < len && start + i < bytes.length; i++) {
    out += String.fromCharCode(bytes[start + i]);
  }
  return out;
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  if (bytes.length === 0) return '';
  try {
    if (encoding === 0) {
      // ISO-8859-1
      let s = '';
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] === 0) break;
        s += String.fromCharCode(bytes[i]);
      }
      return s.trim();
    }
    if (encoding === 1 && bytes.length >= 2) {
      const isBE = bytes[0] === 0xfe && bytes[1] === 0xff;
      const isLE = bytes[0] === 0xff && bytes[1] === 0xfe;
      const body = isBE || isLE ? bytes.subarray(2) : bytes;
      const decoder = new TextDecoder(isBE ? 'utf-16be' : 'utf-16le');
      return decoder.decode(body).replace(/\u0000+$/g, '').trim();
    }
    if (encoding === 2) {
      return new TextDecoder('utf-16be').decode(bytes).replace(/\u0000+$/g, '').trim();
    }
    return new TextDecoder('utf-8').decode(bytes).replace(/\u0000+$/g, '').trim();
  } catch {
    return readAscii(bytes, 0, bytes.length).replace(/\u0000+$/g, '').trim();
  }
}

function parseFilenameMetadata(fileName?: string): AnalyzedAudioMetadata {
  if (!fileName) return {};
  const stem = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/^\d{1,3}[\s._-]+/, '')
    .trim();
  if (!stem) return {};
  const dashParts = stem.split(/\s+[-–—]\s+/);
  if (dashParts.length >= 2) {
    const artist = dashParts[0].replace(/_/g, ' ').trim();
    const title = dashParts.slice(1).join(' - ').replace(/_/g, ' ').trim();
    if (artist && title) {
      return { artist, title };
    }
  }
  return { title: stem.replace(/_/g, ' ').trim() };
}

function extractId3v2Metadata(bytes: Uint8Array): AnalyzedAudioMetadata {
  const meta: AnalyzedAudioMetadata = {};
  if (bytes.length < 20 || readAscii(bytes, 0, 3) !== 'ID3') return meta;
  const version = bytes[3];
  if (version < 3 || version > 4) return meta;

  const tagSize = readSynchsafe32(bytes, 6);
  const limit = Math.min(bytes.length, 10 + tagSize);
  let pos = 10;

  while (pos + 10 < limit) {
    const frameId = readAscii(bytes, pos, 4);
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize =
      version === 4 ? readSynchsafe32(bytes, pos + 4) : readUint32BE(bytes, pos + 4);
    if (frameSize <= 0 || pos + 10 + frameSize > limit) break;

    if (
      frameId === 'TIT2' ||
      frameId === 'TPE1' ||
      frameId === 'TALB' ||
      frameId === 'TCON' ||
      frameId === 'TBPM'
    ) {
      const encoding = bytes[pos + 10];
      const text = decodeId3Text(bytes.subarray(pos + 11, pos + 10 + frameSize), encoding);
      if (text) {
        if (frameId === 'TIT2' && !meta.title) meta.title = text;
        if (frameId === 'TPE1' && !meta.artist) meta.artist = text;
        if (frameId === 'TALB' && !meta.album) meta.album = text;
        if (frameId === 'TCON' && !meta.style) meta.style = text.replace(/^\(\d+\)/, '').trim();
        if (frameId === 'TBPM' && !meta.bpm) {
          const parsedBpm = Math.round(Number(text));
          if (Number.isFinite(parsedBpm) && parsedBpm >= 40 && parsedBpm <= 240) {
            meta.bpm = parsedBpm;
          }
        }
      }
    }

    pos += 10 + frameSize;
  }

  return meta;
}

function parseVorbisCommentBlock(block: Uint8Array): AnalyzedAudioMetadata {
  const meta: AnalyzedAudioMetadata = {};
  if (block.length < 8) return meta;
  let pos = 0;
  const vendorLen = readUint32LE(block, pos);
  pos += 4 + vendorLen;
  if (pos + 4 > block.length) return meta;

  const commentCount = Math.min(256, readUint32LE(block, pos));
  pos += 4;
  const utf8 = new TextDecoder('utf-8');

  for (let i = 0; i < commentCount; i++) {
    if (pos + 4 > block.length) break;
    const len = readUint32LE(block, pos);
    pos += 4;
    if (len <= 0 || pos + len > block.length) break;
    const entry = utf8.decode(block.subarray(pos, pos + len));
    pos += len;

    const eqIdx = entry.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = entry.slice(0, eqIdx).trim().toUpperCase();
    const val = entry.slice(eqIdx + 1).trim();
    if (!val) continue;

    if (key === 'TITLE' && !meta.title) meta.title = val;
    if ((key === 'ARTIST' || key === 'ALBUMARTIST') && !meta.artist) meta.artist = val;
    if (key === 'ALBUM' && !meta.album) meta.album = val;
    if (key === 'GENRE' && !meta.style) meta.style = val;
    if (key === 'BPM' && !meta.bpm) {
      const parsedBpm = Math.round(Number(val));
      if (Number.isFinite(parsedBpm) && parsedBpm >= 40 && parsedBpm <= 240) {
        meta.bpm = parsedBpm;
      }
    }
  }

  return meta;
}

function extractFlacMetadata(bytes: Uint8Array): AnalyzedAudioMetadata {
  if (bytes.length < 12 || readAscii(bytes, 0, 4) !== 'fLaC') return {};
  let pos = 4;

  while (pos + 4 < bytes.length) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    pos += 4;

    if (pos + blockLen > bytes.length) break;
    if (blockType === 4) {
      return parseVorbisCommentBlock(bytes.subarray(pos, pos + blockLen));
    }
    pos += blockLen;
    if (isLast) break;
  }

  return {};
}

function extractWavRiffMetadata(bytes: Uint8Array): AnalyzedAudioMetadata {
  const meta: AnalyzedAudioMetadata = {};
  if (bytes.length < 24 || readAscii(bytes, 0, 4) !== 'RIFF') return meta;
  const limit = Math.min(bytes.length, 512 * 1024);

  for (let i = 12; i < limit - 12; i++) {
    if (
      bytes[i] === 0x49 && // I
      bytes[i + 1] === 0x4e && // N
      bytes[i + 2] === 0x46 && // F
      bytes[i + 3] === 0x4f // O
    ) {
      let pos = i + 4;
      while (pos + 8 < limit) {
        const subId = readAscii(bytes, pos, 4);
        if (!/^[A-Z0-9 ]{4}$/.test(subId)) break;
        const size = readUint32LE(bytes, pos + 4);
        pos += 8;
        if (size <= 0 || size > 4096 || pos + size > limit) break;
        const val = new TextDecoder('utf-8')
          .decode(bytes.subarray(pos, pos + size))
          .replace(/\u0000+$/g, '')
          .trim();
        if (val) {
          if (subId === 'INAM' && !meta.title) meta.title = val;
          if (subId === 'IART' && !meta.artist) meta.artist = val;
          if (subId === 'IPRD' && !meta.album) meta.album = val;
          if (subId === 'IGNR' && !meta.style) meta.style = val;
        }
        pos += size + (size % 2);
      }
      break;
    }
  }
  return meta;
}

/**
 * Analyzes audio metadata tags from MP3 (ID3v2), FLAC (Vorbis Comment block 4),
 * OGG Vorbis (`\x03vorbis`), and WAV (RIFF INFO / embedded ID3), falling back
 * to clean filename parsing when embedded tags are absent.
 */
export function analyzeAudioMetadata(
  bytes: Uint8Array,
  fileName?: string
): AnalyzedAudioMetadata {
  let parsed: AnalyzedAudioMetadata = {};

  if (bytes.length >= 12) {
    if (readAscii(bytes, 0, 4) === 'fLaC') {
      parsed = extractFlacMetadata(bytes);
    } else if (readAscii(bytes, 0, 3) === 'ID3') {
      parsed = extractId3v2Metadata(bytes);
    } else if (readAscii(bytes, 0, 4) === 'RIFF') {
      parsed = extractWavRiffMetadata(bytes);
      if (!parsed.title && !parsed.artist) {
        const limit = Math.min(bytes.length, 512 * 1024);
        for (let i = 12; i < limit - 20; i++) {
          if (bytes[i] === 0x49 && bytes[i + 1] === 0x44 && bytes[i + 2] === 0x33) {
            const id3 = extractId3v2Metadata(bytes.subarray(i, limit));
            if (id3.title || id3.artist) {
              parsed = { ...parsed, ...id3 };
              break;
            }
          }
        }
      }
    } else if (readAscii(bytes, 0, 4) === 'OggS') {
      // Locate Vorbis comment packet header: 0x03 + "vorbis"
      const limit = Math.min(bytes.length, 256 * 1024);
      for (let i = 0; i < limit - 16; i++) {
        if (bytes[i] === 0x03 && readAscii(bytes, i + 1, 6) === 'vorbis') {
          parsed = parseVorbisCommentBlock(bytes.subarray(i + 7, limit));
          break;
        }
      }
    }
  }

  const fromName = parseFilenameMetadata(fileName);
  return {
    title: parsed.title || fromName.title,
    artist: parsed.artist || fromName.artist,
    album: parsed.album,
    style: parsed.style,
    bpm: parsed.bpm,
  };
}

/**
 * Extracts APIC embedded cover art from an ID3v2.3 or ID3v2.4 header.
 */
export function extractId3v2Cover(bytes: Uint8Array): ExtractedPicture | null {
  if (bytes.length < 20 || readAscii(bytes, 0, 3) !== 'ID3') return null;
  const version = bytes[3];
  if (version < 3 || version > 4) return null;

  const tagSize = readSynchsafe32(bytes, 6);
  const limit = Math.min(bytes.length, 10 + tagSize);
  let pos = 10;

  while (pos + 10 < limit) {
    const frameId = readAscii(bytes, pos, 4);
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize =
      version === 4 ? readSynchsafe32(bytes, pos + 4) : readUint32BE(bytes, pos + 4);
    if (frameSize <= 0 || pos + 10 + frameSize > limit) break;

    if (frameId === 'APIC') {
      const dataStart = pos + 10;
      const dataEnd = dataStart + frameSize;
      const encoding = bytes[dataStart];
      let cursor = dataStart + 1;

      // Null-terminated MIME string
      let mimeEnd = cursor;
      while (mimeEnd < dataEnd && bytes[mimeEnd] !== 0) mimeEnd++;
      const mime = readAscii(bytes, cursor, mimeEnd - cursor) || 'image/jpeg';
      cursor = mimeEnd + 1;

      // Picture type byte
      cursor += 1;

      // Skip description (null terminated; 2-byte null for UTF-16 encodings 1 or 2)
      if (encoding === 1 || encoding === 2) {
        while (cursor + 1 < dataEnd && !(bytes[cursor] === 0 && bytes[cursor + 1] === 0)) {
          cursor += 2;
        }
        cursor += 2;
      } else {
        while (cursor < dataEnd && bytes[cursor] !== 0) cursor++;
        cursor += 1;
      }

      if (cursor < dataEnd) {
        return {
          mime: mime.includes('/') ? mime : 'image/jpeg',
          bytes: bytes.slice(cursor, dataEnd),
        };
      }
    }

    pos += 10 + frameSize;
  }
  return null;
}

/**
 * Parses a FLAC METADATA_BLOCK_PICTURE payload (used in both FLAC block 6 and OGG Vorbis tags).
 */
export function parseFlacPictureBlock(block: Uint8Array): ExtractedPicture | null {
  if (block.length < 32) return null;
  let pos = 4; // skip picture type (u32)
  const mimeLen = readUint32BE(block, pos);
  pos += 4;
  if (pos + mimeLen > block.length) return null;
  const mime = readAscii(block, pos, mimeLen) || 'image/jpeg';
  pos += mimeLen;

  const descLen = readUint32BE(block, pos);
  pos += 4 + descLen;
  pos += 16; // width, height, depth, indexed colors

  if (pos + 4 > block.length) return null;
  const dataLen = readUint32BE(block, pos);
  pos += 4;
  if (dataLen <= 0 || pos + dataLen > block.length) return null;

  return { mime, bytes: block.slice(pos, pos + dataLen) };
}

/**
 * Extracts embedded cover artwork from a native FLAC file (`fLaC` metadata block type 6).
 */
export function extractFlacCover(bytes: Uint8Array): ExtractedPicture | null {
  if (bytes.length < 12 || readAscii(bytes, 0, 4) !== 'fLaC') return null;
  let pos = 4;

  while (pos + 4 < bytes.length) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    pos += 4;

    if (pos + blockLen > bytes.length) break;
    if (blockType === 6) {
      return parseFlacPictureBlock(bytes.slice(pos, pos + blockLen));
    }
    pos += blockLen;
    if (isLast) break;
  }
  return null;
}

/**
 * Extracts embedded cover art from OGG Vorbis (`METADATA_BLOCK_PICTURE=base64...`)
 * or WAV RIFF (`id3 ` / `ID3 ` chunk) or MP3 / FLAC.
 */
export function extractEmbeddedCoverBytes(bytes: Uint8Array): ExtractedPicture | null {
  const fromFlac = extractFlacCover(bytes);
  if (fromFlac) return fromFlac;

  const fromId3 = extractId3v2Cover(bytes);
  if (fromId3) return fromId3;

  // Scan first 512KB for embedded ID3 (WAV RIFF) or OGG METADATA_BLOCK_PICTURE
  const scanLimit = Math.min(bytes.length, 512 * 1024);
  for (let i = 0; i < scanLimit - 24; i++) {
    // WAV embedded ID3 tag
    if (bytes[i] === 0x49 && bytes[i + 1] === 0x44 && bytes[i + 2] === 0x33) {
      const pic = extractId3v2Cover(bytes.subarray(i, scanLimit));
      if (pic) return pic;
    }
    // OGG Vorbis METADATA_BLOCK_PICTURE=
    if (
      bytes[i] === 0x4d && // M
      bytes[i + 1] === 0x45 && // E
      bytes[i + 2] === 0x54 && // T
      readAscii(bytes, i, 23) === 'METADATA_BLOCK_PICTURE='
    ) {
      const b64Start = i + 23;
      let b64End = b64Start;
      while (b64End < scanLimit) {
        const c = bytes[b64End];
        const valid =
          (c >= 65 && c <= 90) ||
          (c >= 97 && c <= 122) ||
          (c >= 48 && c <= 57) ||
          c === 43 ||
          c === 47 ||
          c === 61;
        if (!valid) break;
        b64End++;
      }
      if (b64End - b64Start > 48) {
        try {
          const b64 = readAscii(bytes, b64Start, b64End - b64Start);
          const binaryStr = atob(b64);
          const decoded = new Uint8Array(binaryStr.length);
          for (let j = 0; j < binaryStr.length; j++) {
            decoded[j] = binaryStr.charCodeAt(j);
          }
          const pic = parseFlacPictureBlock(decoded);
          if (pic) return pic;
        } catch {
          // ignore malformed base64
        }
      }
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Persistent Cover Art Cache (in-memory Map + localStorage with LRU eviction)
// ---------------------------------------------------------------------------

const GENERIC_LABELS = new Set([
  'local import',
  'dropped files',
  'imported audio',
  'dropped music',
  'unknown artist',
  'unknown album',
  'imported music',
]);

function normalizeKeyPart(val?: string): string {
  if (!val) return '';
  const cleaned = val
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return GENERIC_LABELS.has(cleaned) ? '' : cleaned;
}

export function buildCoverCacheKey(
  title?: string,
  artist?: string,
  album?: string
): string {
  const normArtist = normalizeKeyPart(artist);
  const normAlbum = normalizeKeyPart(album);
  const normTitle = normalizeKeyPart(title);

  if (normArtist && normAlbum) return `album::${normArtist}::${normAlbum}`;
  if (normArtist && normTitle) return `track::${normArtist}::${normTitle}`;
  if (normAlbum) return `album::${normAlbum}`;
  if (normTitle) return `track::${normTitle}`;
  return '';
}

function hydrateCoverCacheFromStorage(): void {
  if (storageHydrated) return;
  storageHydrated = true;
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(COVER_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedCoverEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.url === 'string' && v.url.length > 0 && !v.url.startsWith('blob:')) {
        memoryCoverCache.set(k, v);
      }
    }
  } catch {
    // ignore storage read issues
  }
}

function persistCoverCacheToStorage(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const persistable = Array.from(memoryCoverCache.entries())
      .filter(
        ([, entry]) =>
          !entry.url.startsWith('blob:') && entry.url.length <= MAX_LOCALSTORAGE_DATA_URI_CHARS
      )
      .sort((a, b) => b[1].cachedAt - a[1].cachedAt)
      .slice(0, MAX_COVER_CACHE_ENTRIES);

    const obj: Record<string, CachedCoverEntry> = {};
    for (const [k, v] of persistable) {
      obj[k] = v;
    }
    localStorage.setItem(COVER_CACHE_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // If quota exceeded, trim oldest half and retry once
    try {
      const trimmed = Array.from(memoryCoverCache.entries())
        .filter(([, entry]) => entry.url.startsWith('http'))
        .sort((a, b) => b[1].cachedAt - a[1].cachedAt)
        .slice(0, 30);
      const obj: Record<string, CachedCoverEntry> = {};
      for (const [k, v] of trimmed) obj[k] = v;
      localStorage.setItem(COVER_CACHE_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // ignore storage quota
    }
  }
}

export function getCachedCover(key: string): CachedCoverEntry | null {
  if (!key) return null;
  hydrateCoverCacheFromStorage();
  const hit = memoryCoverCache.get(key);
  if (!hit) return null;
  hit.cachedAt = Date.now();
  return hit;
}

export function setCachedCover(
  key: string,
  url: string,
  source: 'embedded' | 'internet'
): void {
  if (!key || !url || url === NEUTRAL_COVER_DATA_URI) return;
  hydrateCoverCacheFromStorage();
  memoryCoverCache.set(key, { url, source, cachedAt: Date.now() });
  if (memoryCoverCache.size > MAX_COVER_CACHE_ENTRIES * 2) {
    const oldest = Array.from(memoryCoverCache.entries()).sort(
      (a, b) => a[1].cachedAt - b[1].cachedAt
    );
    for (const [k] of oldest.slice(0, memoryCoverCache.size - MAX_COVER_CACHE_ENTRIES)) {
      memoryCoverCache.delete(k);
    }
  }
  persistCoverCacheToStorage();
}

export function clearCoverCache(): void {
  memoryCoverCache.clear();
  storageHydrated = true;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(COVER_CACHE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

function bytesToDataUri(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

async function encodeCoverForCache(pic: ExtractedPicture): Promise<string> {
  // Small embedded artwork can be persisted directly as a data URI
  if (pic.bytes.length <= 140 * 1024) {
    return bytesToDataUri(pic.bytes, pic.mime);
  }

  // Larger artwork: downscale to a crisp 320x320 JPEG thumbnail in browser so cache stays compact
  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    const copy = new Uint8Array(pic.bytes.length);
    copy.set(pic.bytes);
    const blobUrl = URL.createObjectURL(new Blob([copy.buffer], { type: pic.mime }));
    try {
      const scaled = await new Promise<string | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            const size = 320;
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(null);
              return;
            }
            const scale = Math.max(size / img.width, size / img.height);
            const dw = img.width * scale;
            const dh = img.height * scale;
            ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
            resolve(canvas.toDataURL('image/jpeg', 0.84));
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = blobUrl;
      });
      if (scaled) {
        URL.revokeObjectURL(blobUrl);
        return scaled;
      }
      return blobUrl;
    } catch {
      return blobUrl;
    }
  }

  return bytesToDataUri(pic.bytes, pic.mime);
}

/**
 * Fetches high-resolution album cover art from the internet (iTunes Search API -> MusicBrainz Cover Art Archive)
 * whenever a music file has no embedded cover art.
 */
export async function fetchCoverArtOnline(
  title: string,
  artist?: string,
  album?: string
): Promise<string | null> {
  const cleanTitle = title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim();
  const cleanArtist = normalizeKeyPart(artist) ? artist!.trim() : '';
  const cleanAlbum = normalizeKeyPart(album) ? album!.trim() : '';

  const query = [cleanArtist, cleanAlbum || cleanTitle].filter(Boolean).join(' ').trim();
  if (!query) return null;

  // 1. iTunes Search API (fast, CORS-friendly, high-res 600x600 artwork)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const entity = cleanAlbum && cleanArtist ? 'album' : 'song';
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      query
    )}&media=music&entity=${entity}&limit=1`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        results?: Array<{ artworkUrl100?: string }>;
      };
      const art = json.results?.[0]?.artworkUrl100;
      if (art) {
        return art.replace('100x100bb', '600x600bb');
      }
    }
  } catch {
    // Offline or blocked network — fall through cleanly
  }

  // 2. Fallback: MusicBrainz release search -> Cover Art Archive
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const mbQuery = cleanArtist
      ? `release:"${cleanAlbum || cleanTitle}" AND artist:"${cleanArtist}"`
      : `release:"${cleanAlbum || cleanTitle}"`;
    const mbUrl = `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(
      mbQuery
    )}&fmt=json&limit=1`;
    const res = await fetch(mbUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as { releases?: Array<{ id?: string }> };
      const mbid = data.releases?.[0]?.id;
      if (mbid) {
        const caaController = new AbortController();
        const caaTimer = setTimeout(() => caaController.abort(), 3500);
        const caaRes = await fetch(`https://coverartarchive.org/release/${mbid}`, {
          signal: caaController.signal,
        });
        clearTimeout(caaTimer);
        if (caaRes.ok) {
          const caaJson = (await caaRes.json()) as {
            images?: Array<{ front?: boolean; image?: string; thumbnails?: { large?: string } }>;
          };
          const front = caaJson.images?.find((img) => img.front) ?? caaJson.images?.[0];
          const url = front?.thumbnails?.large || front?.image;
          if (url) return url.replace(/^http:\/\//i, 'https://');
        }
      }
    }
  } catch {
    // Offline or blocked network — fall through cleanly
  }

  return null;
}

/**
 * Complete ingestion pipeline operating on raw header bytes (works for browser File slices,
 * FileSystemFileHandle files, and native Rust /api/fs/stream Range byte chunks).
 */
export async function resolveTrackMetadataAndCoverFromBytes(
  bytes: Uint8Array | null,
  fileName: string,
  fallbackTitle: string,
  fallbackArtist?: string,
  options?: { allowOnlineSearch?: boolean; onlineLookupFn?: typeof fetchCoverArtOnline }
): Promise<ResolvedTrackMedia> {
  const allowOnline = options?.allowOnlineSearch ?? true;
  const lookupOnline = options?.onlineLookupFn ?? fetchCoverArtOnline;

  let metadata: AnalyzedAudioMetadata = parseFilenameMetadata(fileName);
  let embedded: ExtractedPicture | null = null;

  if (bytes && bytes.length > 0) {
    try {
      metadata = analyzeAudioMetadata(bytes, fileName);
      embedded = extractEmbeddedCoverBytes(bytes);
    } catch {
      // ignore binary parse error
    }
  }

  const effectiveTitle = metadata.title || fallbackTitle;
  const effectiveArtist = metadata.artist || fallbackArtist;
  const effectiveAlbum = metadata.album;

  const primaryKey = buildCoverCacheKey(effectiveTitle, effectiveArtist, effectiveAlbum);
  const trackKey = buildCoverCacheKey(effectiveTitle, effectiveArtist);

  // 1. Embedded cover inside the audio file -> cache & return
  if (embedded && embedded.bytes.length > 64) {
    const cachedUrl = await encodeCoverForCache(embedded);
    if (primaryKey) setCachedCover(primaryKey, cachedUrl, 'embedded');
    if (trackKey && trackKey !== primaryKey) setCachedCover(trackKey, cachedUrl, 'embedded');
    return { metadata, coverUrl: cachedUrl, coverSource: 'embedded' };
  }

  // 2. Cover cache hit (e.g. another track from the same album or previous import)
  const cached = getCachedCover(primaryKey) ?? getCachedCover(trackKey);
  if (cached) {
    return { metadata, coverUrl: cached.url, coverSource: 'cached' };
  }

  // 3. Internet cover search using analyzed metadata -> cache & return
  if (allowOnline) {
    const online = await lookupOnline(effectiveTitle, effectiveArtist, effectiveAlbum);
    if (online) {
      if (primaryKey) setCachedCover(primaryKey, online, 'internet');
      if (trackKey && trackKey !== primaryKey) setCachedCover(trackKey, online, 'internet');
      return { metadata, coverUrl: online, coverSource: 'internet' };
    }
  }

  // 4. Neutral fallback picture when no embedded or online cover is available
  return {
    metadata,
    coverUrl: NEUTRAL_COVER_DATA_URI,
    coverSource: 'neutral',
  };
}

/**
 * Fetches up to the first 2MB of a stream/blob URL (using HTTP Range when supported)
 * and extracts embedded metadata & cover art.
 */
export async function resolveTrackMetadataAndCoverFromUrl(
  url: string,
  fileName: string,
  fallbackTitle: string,
  fallbackArtist?: string,
  options?: { allowOnlineSearch?: boolean; onlineLookupFn?: typeof fetchCoverArtOnline }
): Promise<ResolvedTrackMedia> {
  let headerBytes: Uint8Array | null = null;
  try {
    const res = await fetch(url, {
      headers: url.startsWith('blob:') ? undefined : { Range: 'bytes=0-2097151' },
      cache: 'no-store',
    });
    if (res.ok || res.status === 206) {
      const buf = await res.arrayBuffer();
      headerBytes = new Uint8Array(buf.slice(0, 2 * 1024 * 1024));
    }
  } catch {
    // ignore fetch error; still fall back to filename + cache + online/neutral
  }
  return resolveTrackMetadataAndCoverFromBytes(
    headerBytes,
    fileName,
    fallbackTitle,
    fallbackArtist,
    options
  );
}

/**
 * Complete ingestion pipeline for newly added tracks:
 * 1. Analyses embedded metadata (ID3v2, FLAC/OGG Vorbis comments, WAV RIFF INFO, filename).
 * 2. Grabs embedded cover art from the file and caches it.
 * 3. Checks the cover cache before making network requests.
 * 4. Searches the internet when no embedded/cached cover is available and caches the result.
 * 5. Falls back to the neutral minimalist picture (`NEUTRAL_COVER_DATA_URI`) if no cover is found.
 */
export async function resolveTrackMetadataAndCover(
  file: File,
  fallbackTitle: string,
  fallbackArtist?: string,
  options?: { allowOnlineSearch?: boolean; onlineLookupFn?: typeof fetchCoverArtOnline }
): Promise<ResolvedTrackMedia> {
  let buf: Uint8Array | null = null;
  try {
    // Read up to first 2MB where ID3/FLAC/OGG metadata and cover blocks live
    const slice = file.slice(0, Math.min(file.size, 2 * 1024 * 1024));
    buf = new Uint8Array(await slice.arrayBuffer());
  } catch {
    // ignore read error
  }
  return resolveTrackMetadataAndCoverFromBytes(
    buf,
    file.name,
    fallbackTitle,
    fallbackArtist,
    options
  );
}

/**
 * Backwards-compatible cover resolver wrapper.
 */
export async function resolveTrackCover(
  file: File,
  title: string,
  artist?: string
): Promise<{ url: string; source: 'embedded' | 'internet' | 'cached' | 'neutral' }> {
  const res = await resolveTrackMetadataAndCover(file, title, artist);
  return { url: res.coverUrl, source: res.coverSource };
}
