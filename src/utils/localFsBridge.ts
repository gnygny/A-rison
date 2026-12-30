import type { DriveInfo, Track, VirtualFolderNode } from '../types/audio';
import { detectAudioFormat } from './audioLogic';

export const DEFAULT_ANDROID_DOWNLOAD_PATH = '/storage/emulated/0/Download';

export function isAndroidRuntime(
  userAgent?: string,
  hostname?: string,
  androidCoreFlag?: unknown
): boolean {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const host =
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  const core =
    androidCoreFlag ??
    (typeof window !== 'undefined'
      ? (window as unknown as { __AERISON_ANDROID_CORE__?: string }).__AERISON_ANDROID_CORE__
      : undefined);
  return /Android/i.test(ua) || host === 'appassets.androidplatform.net' || Boolean(core);
}

export function getAndroidDownloadPath(): string {
  if (typeof window !== 'undefined') {
    const injected = (
      window as unknown as { __AERISON_ANDROID_DOWNLOAD_PATH__?: string }
    ).__AERISON_ANDROID_DOWNLOAD_PATH__;
    if (typeof injected === 'string' && injected.trim().length > 0) {
      return injected.trim();
    }
  }
  return DEFAULT_ANDROID_DOWNLOAD_PATH;
}

export function buildAndroidDefaultDrives(
  downloadPath = getAndroidDownloadPath()
): DriveInfo[] {
  return [
    {
      id: 'drive-android-download',
      label: downloadPath,
      path: downloadPath,
      kind: 'virtual',
    },
  ];
}

export function buildAndroidDefaultFolders(
  downloadPath = getAndroidDownloadPath(),
  allTrackIds: string[] = ['trk-01', 'trk-02', 'trk-03', 'trk-04', 'trk-05', 'trk-06', 'trk-07', 'trk-08']
): VirtualFolderNode[] {
  const cleanRoot = downloadPath.replace(/\/+$/, '');
  return [
    {
      id: 'dir-android-download',
      name: 'Download',
      path: cleanRoot,
      driveId: 'drive-android-download',
      trackIds: allTrackIds,
    },
  ];
}

export function mapTrackPathsForAndroid(
  tracks: Track[],
  downloadPath = getAndroidDownloadPath()
): Track[] {
  const cleanRoot = downloadPath.replace(/\/+$/, '');
  return tracks.map((t) => {
    const fileName = t.filePath.split(/[\\/]/).filter(Boolean).pop() || `${t.id}.${t.format.toLowerCase()}`;
    return {
      ...t,
      driveId: 'drive-android-download',
      filePath: `${cleanRoot}/${fileName}`,
    };
  });
}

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

// IndexedDB store for lightweight FileSystemFileHandle references, track metadata, cover art,
// and an audio_blobs fallback strictly for Android WebView / mobile browsers lacking showDirectoryPicker.
const IDB_NAME = 'aerison_file_handles_v1';
const IDB_VERSION = 3;
const IDB_STORE = 'handles';
const IDB_COVERS_STORE = 'covers';
const IDB_LIBRARY_STORE = 'library';
const IDB_AUDIO_BLOBS_STORE = 'audio_blobs';
const IMPORTED_TRACKS_STORAGE_KEY = 'aerison_imported_tracks_v1';
const MAX_INLINE_LS_COVER_CHARS = 32_000;
export const MAX_MOBILE_PERSISTED_AUDIO_BYTES = 45 * 1024 * 1024;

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
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
        if (!db.objectStoreNames.contains(IDB_COVERS_STORE)) {
          db.createObjectStore(IDB_COVERS_STORE);
        }
        if (!db.objectStoreNames.contains(IDB_LIBRARY_STORE)) {
          db.createObjectStore(IDB_LIBRARY_STORE);
        }
        if (!db.objectStoreNames.contains(IDB_AUDIO_BLOBS_STORE)) {
          db.createObjectStore(IDB_AUDIO_BLOBS_STORE);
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
 * Persists an imported audio Blob in IndexedDB strictly on platforms lacking
 * FileSystemFileHandle (such as Android WebView / Android Chrome) so selected tracks
 * remain playable in Player and Playlists after closing & reopening the app.
 */
export async function saveLocalAudioBlob(trackId: string, blob: Blob): Promise<boolean> {
  if (!trackId || blob.size <= 0 || blob.size > MAX_MOBILE_PERSISTED_AUDIO_BYTES) {
    return false;
  }
  const db = await openHandleDb();
  if (!db || !db.objectStoreNames.contains(IDB_AUDIO_BLOBS_STORE)) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(IDB_AUDIO_BLOBS_STORE, 'readwrite');
      tx.objectStore(IDB_AUDIO_BLOBS_STORE).put(blob, trackId);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getLocalAudioBlob(trackId: string): Promise<Blob | null> {
  if (!trackId) return null;
  const db = await openHandleDb();
  if (!db || !db.objectStoreNames.contains(IDB_AUDIO_BLOBS_STORE)) return null;
  return new Promise<Blob | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_AUDIO_BLOBS_STORE, 'readonly');
      const req = tx.objectStore(IDB_AUDIO_BLOBS_STORE).get(trackId);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val instanceof Blob ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteLocalAudioBlob(trackId: string): Promise<void> {
  if (!trackId) return;
  const db = await openHandleDb();
  if (!db || !db.objectStoreNames.contains(IDB_AUDIO_BLOBS_STORE)) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_AUDIO_BLOBS_STORE, 'readwrite');
      tx.objectStore(IDB_AUDIO_BLOBS_STORE).delete(trackId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Persists track cover artwork and full track metadata into IndexedDB so embedded covers
 * and large libraries survive app close & reopen without hitting localStorage 5MB quota.
 */
export async function saveLibrarySnapshotToIdb(tracks: Track[]): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  const sanitized = tracks
    .filter((t) => t.isLocalImport)
    .map((t) => {
      const copy: Track = { ...t };
      if (copy.sourceUrl?.startsWith('blob:')) {
        delete copy.sourceUrl;
      }
      if (copy.coverUrl?.startsWith('blob:')) {
        delete copy.coverUrl;
      }
      return copy;
    });

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([IDB_LIBRARY_STORE, IDB_COVERS_STORE], 'readwrite');
      const libStore = tx.objectStore(IDB_LIBRARY_STORE);
      const coverStore = tx.objectStore(IDB_COVERS_STORE);
      libStore.put(sanitized, 'imported_tracks');

      // Store non-blob covers for every track (including edited/enriched tracks)
      for (const t of tracks) {
        if (t.coverUrl && !t.coverUrl.startsWith('blob:')) {
          coverStore.put(
            { coverUrl: t.coverUrl, coverSource: t.coverSource },
            t.id
          );
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteTrackCoversFromIdb(trackIds: string[]): Promise<void> {
  if (trackIds.length === 0) return;
  const db = await openHandleDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_COVERS_STORE, 'readwrite');
      const store = tx.objectStore(IDB_COVERS_STORE);
      for (const id of trackIds) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadLibrarySnapshotFromIdb(): Promise<{
  tracks: Track[];
  coversById: Record<string, { coverUrl: string; coverSource?: Track['coverSource'] }>;
}> {
  const db = await openHandleDb();
  if (!db) return { tracks: [], coversById: {} };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([IDB_LIBRARY_STORE, IDB_COVERS_STORE], 'readonly');
      const libReq = tx.objectStore(IDB_LIBRARY_STORE).get('imported_tracks');
      const coversById: Record<string, { coverUrl: string; coverSource?: Track['coverSource'] }> = {};
      const cursorReq = tx.objectStore(IDB_COVERS_STORE).openCursor();

      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          const val = cursor.value as { coverUrl?: string; coverSource?: Track['coverSource'] } | undefined;
          if (typeof cursor.key === 'string' && val?.coverUrl && !val.coverUrl.startsWith('blob:')) {
            coversById[cursor.key] = { coverUrl: val.coverUrl, coverSource: val.coverSource };
          }
          cursor.continue();
        }
      };

      tx.oncomplete = () => {
        const rawTracks = libReq.result;
        const tracks = Array.isArray(rawTracks)
          ? rawTracks.filter(
              (item): item is Track =>
                Boolean(item && typeof item.id === 'string' && typeof item.filePath === 'string')
            )
          : [];
        resolve({ tracks, coversById });
      };
      tx.onerror = () => resolve({ tracks: [], coversById: {} });
    } catch {
      resolve({ tracks: [], coversById: {} });
    }
  });
}

/**
 * Persists lightweight imported track references (metadata + nativePath / fileHandleKey + cover ref;
 * NEVER copies full audio bytes). Large embedded data-URI covers are stored in IndexedDB so
 * localStorage never overflows.
 */
export function saveImportedTrackRefs(tracks: Track[]): void {
  const localRefs = tracks
    .filter((t) => t.isLocalImport)
    .map((t) => {
      // Strip transient blob: URLs so we never persist broken object URLs or binary data
      const { sourceUrl: _omit, ...rest } = t;
      if (rest.coverUrl?.startsWith('blob:')) {
        delete rest.coverUrl;
      }
      if (rest.coverUrl && rest.coverUrl.startsWith('data:') && rest.coverUrl.length > MAX_INLINE_LS_COVER_CHARS) {
        // Full cover is stored in IndexedDB; keep localStorage compact
        delete rest.coverUrl;
      }
      return rest;
    });

  try {
    localStorage.setItem(IMPORTED_TRACKS_STORAGE_KEY, JSON.stringify(localRefs));
  } catch {
    // Retry without any inline data-URI covers if localStorage is tight
    try {
      const ultraCompact = localRefs.map((t) => {
        if (t.coverUrl?.startsWith('data:')) {
          const { coverUrl: _drop, ...slim } = t;
          return slim;
        }
        return t;
      });
      localStorage.setItem(IMPORTED_TRACKS_STORAGE_KEY, JSON.stringify(ultraCompact));
    } catch {
      // IndexedDB still stores the complete snapshot
    }
  }

  void saveLibrarySnapshotToIdb(tracks);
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

  // 3. Session-only browser blob URL check (blob: URLs only support GET, not HEAD)
  if (track.sourceUrl && track.sourceUrl.startsWith('blob:')) {
    try {
      const res = await fetch(track.sourceUrl, { method: 'GET' });
      void res.body?.cancel();
      if (res.ok) return true;
    } catch {
      // fall through to IndexedDB blob check
    }
  }

  // 4. Android / mobile browser IndexedDB persisted audio blob fallback
  const storedBlob = await getLocalAudioBlob(track.id);
  if (storedBlob && storedBlob.size > 0) {
    return true;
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
        const res = await fetch(track.sourceUrl, { method: 'GET' });
        void res.body?.cancel();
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
  // Fallback for Android WebView / mobile browsers lacking File System Access API
  const storedBlob = await getLocalAudioBlob(track.id);
  if (storedBlob && storedBlob.size > 0) {
    return URL.createObjectURL(storedBlob);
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
