import type { DriveInfo, Track } from '../types/audio';
import { detectAudioFormat } from './audioLogic';

export interface NativeDirEntry {
  name: string;
  path: string;
}

export interface NativeFileEntry {
  name: string;
  path: string;
  size: number;
  format: 'FLAC' | 'OGG' | 'MP3' | 'WAV';
}

export interface NativeListResponse {
  path: string;
  dirs: NativeDirEntry[];
  files: NativeFileEntry[];
}

export interface PickedDirectoryFile {
  file: File;
  relativePath: string;
  handleKey?: string;
}

// IndexedDB store for lightweight FileSystemFileHandle references (NEVER stores audio file bytes!)
const IDB_NAME = 'aerison_file_handles_v1';
const IDB_STORE = 'handles';
const IMPORTED_TRACKS_STORAGE_KEY = 'aerison_imported_tracks_v1';

interface FileSystemHandleLike {
  kind: 'file' | 'directory';
  name: string;
  queryPermission?: (opts?: { mode?: 'read' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts?: { mode?: 'read' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

interface FileSystemFileHandleLike extends FileSystemHandleLike {
  kind: 'file';
  getFile: () => Promise<File>;
}

interface FileSystemDirectoryHandleLike extends FileSystemHandleLike {
  kind: 'directory';
  entries: () => AsyncIterableIterator<[string, FileSystemFileHandleLike | FileSystemDirectoryHandleLike]>;
}

function openHandleDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveFileHandleRef(key: string, handle: unknown): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(handle, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getFileHandleRef(key: string): Promise<FileSystemFileHandleLike | null> {
  const db = await openHandleDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as FileSystemFileHandleLike | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteFileHandleRef(key: string): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Persists lightweight imported track references (metadata + nativePath / fileHandleKey only; NEVER full audio bytes).
 */
export function saveImportedTrackRefs(tracks: Track[]): void {
  try {
    const localRefs = tracks
      .filter((t) => t.isLocalImport)
      .map((t) => {
        // Strip transient blob: URLs so we never persist broken object URLs or binary data
        const { sourceUrl: _omit, ...rest } = t;
        return rest;
      });
    localStorage.setItem(IMPORTED_TRACKS_STORAGE_KEY, JSON.stringify(localRefs));
  } catch {
    // ignore storage quota errors
  }
}

export function loadImportedTrackRefs(): Track[] {
  try {
    const raw = localStorage.getItem(IMPORTED_TRACKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is Track =>
        Boolean(item && typeof item.id === 'string' && typeof item.filePath === 'string')
    );
  } catch {
    return [];
  }
}

/**
 * Fetches real OS drives from the native Rust desktop loopback server (/api/fs/drives).
 * Returns null in standard web browsers where the loopback FS server is not present.
 */
export async function fetchNativeDrives(): Promise<DriveInfo[] | null> {
  try {
    const res = await fetch('/api/fs/drives', { cache: 'no-store' });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return null;
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) return null;
    return data as DriveInfo[];
  } catch {
    return null;
  }
}

export async function listNativeDirectory(
  dirPath: string,
  recursive: boolean
): Promise<NativeListResponse | null> {
  try {
    const url = `/api/fs/list?path=${encodeURIComponent(dirPath)}&recursive=${recursive ? 'true' : 'false'}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return null;
    return (await res.json()) as NativeListResponse;
  } catch {
    return null;
  }
}

export function buildNativeStreamUrl(nativePath: string): string {
  return `/api/fs/stream?path=${encodeURIComponent(nativePath)}`;
}

/**
 * Estimates lightweight track metadata (bitrate, duration, sample rate) from file size & extension
 * WITHOUT reading or copying the full audio file into RAM.
 */
export function buildLightweightTrackRef(params: {
  fileName: string;
  filePath: string;
  fileSizeBytes: number;
  folderLabel: string;
  driveId?: string;
  nativePath?: string;
  fileHandleKey?: string;
  sourceUrl?: string;
  coverUrl?: string;
  coverSource?: Track['coverSource'];
}): Track | null {
  const format = detectAudioFormat(params.fileName);
  if (!format) return null;

  const cleanTitle = params.fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || params.fileName;
  const defaultBitrate =
    format === 'WAV' ? 1411 : format === 'FLAC' ? 1024 : format === 'OGG' ? 320 : 256;
  const estDuration =
    params.fileSizeBytes > 0
      ? Math.max(15, Math.min(7200, Math.round((params.fileSizeBytes * 8) / (defaultBitrate * 1000))))
      : 210;

  // Deterministic lightweight ID derived from normalized path to avoid duplicate imports of the same file
  const pathKey = (params.nativePath ?? params.filePath).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(-48);
  let hash = 2166136261;
  const fullKey = params.nativePath ?? params.filePath;
  for (let i = 0; i < fullKey.length; i++) {
    hash ^= fullKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const stableId = `loc-${(hash >>> 0).toString(36)}-${pathKey}`;

  return {
    id: stableId,
    title: cleanTitle,
    artist: params.folderLabel,
    album: params.folderLabel,
    duration: estDuration,
    style: 'Local Audio',
    bpm: 120,
    musicalKey: '8A',
    format,
    bitrateKbps: defaultBitrate,
    sampleRateHz: format === 'FLAC' || format === 'WAV' ? 48000 : 44100,
    bitDepth: format === 'FLAC' || format === 'WAV' ? 24 : undefined,
    loudnessLufs: -14,
    coverUrl: params.coverUrl,
    coverSource: params.coverSource,
    sourceUrl: params.nativePath ? buildNativeStreamUrl(params.nativePath) : params.sourceUrl,
    filePath: params.filePath,
    nativePath: params.nativePath,
    fileHandleKey: params.fileHandleKey,
    driveId: params.driveId,
    fileSizeBytes: params.fileSizeBytes,
    isLocalImport: true,
  };
}

/**
 * Checks whether an imported local track is still accessible on its source drive.
 * Built-in demo tracks always return true.
 * Returns false if the file was moved, deleted, or its handle/stream is no longer accessible.
 */
export async function verifyTrackAccessibility(track: Track): Promise<boolean> {
  if (!track.isLocalImport) return true;

  // 1. Native desktop path check via Rust loopback server
  if (track.nativePath) {
    try {
      const res = await fetch(`/api/fs/exists?path=${encodeURIComponent(track.nativePath)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { exists?: boolean };
      return Boolean(data.exists);
    } catch {
      return false;
    }
  }

  // 2. Browser IndexedDB FileSystemFileHandle reference check
  if (track.fileHandleKey) {
    const handle = await getFileHandleRef(track.fileHandleKey);
    if (!handle) return false;
    try {
      if (typeof handle.queryPermission === 'function') {
        const perm = await handle.queryPermission({ mode: 'read' });
        if (perm === 'denied') return false;
        if (perm === 'prompt') {
          // Handle exists in IndexedDB and awaits user click to re-grant read; keep until verified missing
          return true;
        }
      }
      await handle.getFile();
      return true;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotFoundError' || name === 'TypeMismatchError' || name === 'SecurityError') {
        return false;
      }
      return false;
    }
  }

  // 3. Session-only browser blob URL check (revoked/missing after page reload -> no longer accessible)
  if (track.sourceUrl && track.sourceUrl.startsWith('blob:')) {
    try {
      const res = await fetch(track.sourceUrl, { method: 'HEAD' });
      return res.ok;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Lazily resolves a playable URL for a reference-only track right when playback starts
 * (never pre-loads or copies full audio files during folder import!).
 */
export async function resolveTrackSourceForPlayback(track: Track): Promise<string | null> {
  if (track.nativePath) {
    const ok = await verifyTrackAccessibility(track);
    return ok ? buildNativeStreamUrl(track.nativePath) : null;
  }
  if (track.sourceUrl) {
    if (track.sourceUrl.startsWith('blob:')) {
      try {
        const res = await fetch(track.sourceUrl, { method: 'HEAD' });
        if (res.ok) return track.sourceUrl;
      } catch {
        // fall through to fileHandleKey recovery
      }
    } else {
      return track.sourceUrl;
    }
  }
  if (track.fileHandleKey) {
    const handle = await getFileHandleRef(track.fileHandleKey);
    if (!handle) return null;
    try {
      if (typeof handle.queryPermission === 'function') {
        let perm = await handle.queryPermission({ mode: 'read' });
        if (perm === 'prompt' && typeof handle.requestPermission === 'function') {
          perm = await handle.requestPermission({ mode: 'read' });
        }
        if (perm !== 'granted') return null;
      }
      const file = await handle.getFile();
      return URL.createObjectURL(file);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Picks a real local directory via the browser File System Access API (when supported),
 * storing ONLY lightweight FileSystemFileHandle references in IndexedDB (never full file bytes)
 * and strictly respecting the `includeSubfolders` toggle & FLAC/OGG/MP3/WAV filter.
 */
export async function pickBrowserDirectoryHandles(
  includeSubfolders: boolean
): Promise<{ folderName: string; files: PickedDirectoryFile[] } | null> {
  const picker = (
    window as unknown as { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandleLike> }
  ).showDirectoryPicker;
  if (typeof picker !== 'function') return null;

  const dirHandle = await picker();
  const folderName = dirHandle.name || 'Local Folder';
  const collected: PickedDirectoryFile[] = [];

  const scanDir = async (handle: FileSystemDirectoryHandleLike, prefix: string, depth: number) => {
    for await (const [name, entry] of handle.entries()) {
      if (name.startsWith('.')) continue;
      if (entry.kind === 'directory') {
        if (includeSubfolders && depth < 8) {
          await scanDir(entry, `${prefix}/${name}`, depth + 1);
        }
      } else if (entry.kind === 'file') {
        if (detectAudioFormat(name) === null) continue;
        try {
          const file = await entry.getFile();
          const relativePath = `${prefix}/${name}`;
          const handleKey = `fh:${relativePath}:${file.size}`;
          await saveFileHandleRef(handleKey, entry);
          collected.push({ file, relativePath, handleKey });
        } catch {
          // Skip unreadable entry
        }
      }
    }
  };

  await scanDir(dirHandle, folderName, 0);
  return { folderName, files: collected };
}
