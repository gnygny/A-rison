/**
 * Binary Embedded Cover Art Extractor (MP3 ID3v2 APIC, FLAC METADATA_BLOCK_PICTURE,
 * OGG Vorbis METADATA_BLOCK_PICTURE, WAV ID3 chunk) + Internet Cover Art Lookup fallback.
 */

export interface ExtractedPicture {
  mime: string;
  bytes: Uint8Array;
}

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

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  let out = '';
  for (let i = 0; i < len && start + i < bytes.length; i++) {
    out += String.fromCharCode(bytes[start + i]);
  }
  return out;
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

/**
 * Fetches high-resolution album cover art from the internet (iTunes Search API -> Cover Art Archive)
 * whenever a music file has no embedded cover art.
 */
export async function fetchCoverArtOnline(
  title: string,
  artist?: string
): Promise<string | null> {
  const cleanTitle = title.replace(/\([^)]*\)|\[[^\]]*\]/g, '').trim();
  const cleanArtist =
    artist && !['Local Import', 'Dropped Files', 'Imported Audio', 'Dropped Music'].includes(artist)
      ? artist.trim()
      : '';
  const query = [cleanArtist, cleanTitle].filter(Boolean).join(' ').trim();
  if (!query) return null;

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 4500);
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      query
    )}&media=music&entity=song&limit=1`;
    const res = await fetch(url, { signal: controller.signal });
    window.clearTimeout(timer);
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
    // Offline or blocked network — fall through gracefully
  }

  return null;
}

/**
 * High-level resolver: grabs embedded cover from audio File first, then searches the internet if absent.
 */
export async function resolveTrackCover(
  file: File,
  title: string,
  artist?: string
): Promise<{ url?: string; source?: 'embedded' | 'internet' }> {
  try {
    // Read up to first 2MB where ID3/FLAC/OGG cover blocks live
    const slice = file.slice(0, Math.min(file.size, 2 * 1024 * 1024));
    const buf = new Uint8Array(await slice.arrayBuffer());
    const embedded = extractEmbeddedCoverBytes(buf);
    if (embedded && embedded.bytes.length > 100) {
      const copy = new Uint8Array(embedded.bytes.length);
      copy.set(embedded.bytes);
      const blob = new Blob([copy.buffer], { type: embedded.mime });
      return { url: URL.createObjectURL(blob), source: 'embedded' };
    }
  } catch {
    // ignore read error
  }

  const online = await fetchCoverArtOnline(title, artist);
  if (online) {
    return { url: online, source: 'internet' };
  }
  return {};
}
