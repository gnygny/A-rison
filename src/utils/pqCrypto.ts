import type { PqVaultEnvelope, PqVaultPayload, RadioProtocol, RadioStation, Track } from '../types/audio';

const DEVICE_KEY_STORAGE = 'sonor_pq_device_key_v1';
const VAULT_STORAGE = 'sonor_pq_loved_vault_v1';
const KDF_ITERATIONS = 210_000;
const AAD_LABEL = 'SONOR-PQ-VAULT-V1::AES-256-GCM';

const VALID_PROTOCOLS = new Set<RadioProtocol>([
  'Icecast 2',
  'Shoutcast v2',
  'Shoutcast v1',
  'HTTP Audio',
]);

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeRadioStation(raw: unknown): RadioStation | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (
    typeof s.id !== 'string' ||
    !s.id.trim() ||
    typeof s.name !== 'string' ||
    !s.name.trim() ||
    typeof s.streamURL !== 'string' ||
    !isSafeHttpUrl(s.streamURL.trim())
  ) {
    return null;
  }

  const protocol: RadioProtocol =
    typeof s.protocol === 'string' && VALID_PROTOCOLS.has(s.protocol as RadioProtocol)
      ? (s.protocol as RadioProtocol)
      : 'Icecast 2';
  const category = s.category === 'ham' ? 'ham' : 'broadcast';
  const homepage =
    typeof s.homepage === 'string' && s.homepage.trim() && isSafeHttpUrl(s.homepage.trim())
      ? s.homepage.trim()
      : '';
  const lat = typeof s.lat === 'number' && Number.isFinite(s.lat) ? Math.max(-90, Math.min(90, s.lat)) : 0;
  const lng = typeof s.lng === 'number' && Number.isFinite(s.lng) ? Math.max(-180, Math.min(180, s.lng)) : 0;
  const bitrate =
    typeof s.bitrate === 'number' && Number.isFinite(s.bitrate) && s.bitrate >= 8 && s.bitrate <= 10000
      ? Math.round(s.bitrate)
      : 128;

  return {
    id: s.id.trim(),
    name: s.name.trim(),
    streamURL: s.streamURL.trim(),
    protocol,
    category,
    ...(typeof s.callsign === 'string' && s.callsign.trim()
      ? { callsign: s.callsign.trim().toUpperCase() }
      : {}),
    ...(typeof s.frequencyMhz === 'string' && s.frequencyMhz.trim()
      ? { frequencyMhz: s.frequencyMhz.trim() }
      : {}),
    ...(typeof s.modulation === 'string' && s.modulation.trim()
      ? { modulation: s.modulation.trim().toUpperCase() }
      : {}),
    genre: typeof s.genre === 'string' && s.genre.trim() ? s.genre.trim() : 'Eclectic',
    country: typeof s.country === 'string' && s.country.trim() ? s.country.trim().toUpperCase() : 'US',
    countryName:
      typeof s.countryName === 'string' && s.countryName.trim() ? s.countryName.trim() : 'United States',
    language: typeof s.language === 'string' && s.language.trim() ? s.language.trim().toLowerCase() : 'en',
    languageName:
      typeof s.languageName === 'string' && s.languageName.trim() ? s.languageName.trim() : 'English',
    bitrate,
    codec: typeof s.codec === 'string' && s.codec.trim() ? s.codec.trim().toUpperCase() : 'MP3',
    homepage,
    lat,
    lng,
    city: typeof s.city === 'string' && s.city.trim() ? s.city.trim() : 'Broadcast',
    ...(typeof s.icyTitle === 'string' && s.icyTitle.trim() ? { icyTitle: s.icyTitle.trim() } : {}),
    ...(s.isCustom === true ? { isCustom: true } : {}),
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Generates or retrieves a cryptographically random 256-bit per-device key
 * so loved tracks and radio stations are automatically encrypted at rest without hardcoded secrets.
 */
export function getOrCreateDeviceVaultKey(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY_STORAGE);
    if (existing && existing.length >= 32) return existing;
    const raw = new Uint8Array(32);
    globalThis.crypto.getRandomValues(raw);
    const key = bytesToBase64(raw);
    localStorage.setItem(DEVICE_KEY_STORAGE, key);
    return key;
  } catch {
    const raw = new Uint8Array(32);
    globalThis.crypto.getRandomValues(raw);
    return bytesToBase64(raw);
  }
}

async function deriveAes256Key(secret: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-512',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts loved tracks and radio stations (Broadcast + HAM) into a post-quantum-resistant
 * AES-256-GCM envelope. Per NIST CNSA 2.0 / Grover's bound, 256-bit AES keys provide >= 128 bits
 * of quantum resistance paired with PBKDF2-HMAC-SHA-512 (210k rounds) and GCM authentication.
 */
export async function encryptLovedTracksVault(
  lovedTrackIds: string[],
  lovedTracks: Track[],
  secret: string,
  radioStations?: RadioStation[]
): Promise<PqVaultEnvelope> {
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const now = new Date().toISOString();
  const sanitizedTracks: Array<Omit<Track, 'sourceUrl'>> = lovedTracks.map((t) => {
    const { sourceUrl: _omit, ...rest } = t;
    return rest;
  });

  const sanitizedStations = Array.isArray(radioStations)
    ? radioStations
        .map((st) => sanitizeRadioStation(st))
        .filter((st): st is RadioStation => st !== null)
    : undefined;

  const payload: PqVaultPayload = {
    version: 1,
    updatedAt: now,
    lovedTrackIds: Array.from(new Set(lovedTrackIds)),
    tracks: sanitizedTracks,
    ...(sanitizedStations ? { radioStations: sanitizedStations } : {}),
  };

  const enc = new TextEncoder();
  const plaintext = enc.encode(JSON.stringify(payload));
  const key = await deriveAes256Key(secret, salt, KDF_ITERATIONS);

  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: enc.encode(AAD_LABEL),
      tagLength: 128,
    },
    key,
    plaintext
  );

  return {
    format: 'SONOR-PQ-VAULT-V1',
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-HMAC-SHA-512',
    iterations: KDF_ITERATIONS,
    quantumSecurityBits: 128,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuf)),
    updatedAt: now,
    trackCount: payload.lovedTrackIds.length,
    stationCount: sanitizedStations?.length ?? 0,
  };
}

export function validateVaultEnvelope(raw: unknown): raw is PqVaultEnvelope {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  return (
    obj.format === 'SONOR-PQ-VAULT-V1' &&
    obj.cipher === 'AES-256-GCM' &&
    obj.kdf === 'PBKDF2-HMAC-SHA-512' &&
    typeof obj.iterations === 'number' &&
    obj.iterations >= 10_000 &&
    obj.iterations <= 2_000_000 &&
    typeof obj.saltB64 === 'string' &&
    obj.saltB64.length >= 16 &&
    typeof obj.ivB64 === 'string' &&
    obj.ivB64.length >= 12 &&
    typeof obj.ciphertextB64 === 'string' &&
    obj.ciphertextB64.length >= 16
  );
}

/**
 * Decrypts and authenticates a SONOR-PQ-VAULT-V1 envelope.
 * Rejects tampered ciphertexts or wrong passphrases via GCM tag verification,
 * and strictly validates any decrypted radio stations.
 */
export async function decryptLovedTracksVault(
  envelope: PqVaultEnvelope,
  secret: string
): Promise<PqVaultPayload> {
  if (!validateVaultEnvelope(envelope)) {
    throw new Error('Invalid or unsupported .sonor-pq vault envelope.');
  }

  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const ciphertext = base64ToBytes(envelope.ciphertextB64);
  const enc = new TextEncoder();

  const key = await deriveAes256Key(secret, salt, envelope.iterations);

  const plainBuf = await globalThis.crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: enc.encode(AAD_LABEL),
      tagLength: 128,
    },
    key,
    toArrayBuffer(ciphertext)
  );

  const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as PqVaultPayload;
  if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.lovedTrackIds)) {
    throw new Error('Decrypted vault payload is malformed.');
  }

  const radioStations = Array.isArray(parsed.radioStations)
    ? parsed.radioStations
        .map((st) => sanitizeRadioStation(st))
        .filter((st): st is RadioStation => st !== null)
    : undefined;

  return {
    version: 1,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : envelope.updatedAt,
    lovedTrackIds: parsed.lovedTrackIds.filter((id): id is string => typeof id === 'string'),
    tracks: Array.isArray(parsed.tracks) ? parsed.tracks : [],
    ...(radioStations !== undefined ? { radioStations } : {}),
  };
}

export function saveEncryptedVaultToStorage(envelope: PqVaultEnvelope): void {
  try {
    localStorage.setItem(VAULT_STORAGE, JSON.stringify(envelope));
  } catch {
    // ignore storage quota errors
  }
}

export function loadEncryptedVaultFromStorage(): PqVaultEnvelope | null {
  try {
    const raw = localStorage.getItem(VAULT_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return validateVaultEnvelope(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
