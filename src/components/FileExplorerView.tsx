import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DriveInfo, Track, VirtualFolderNode } from '../types/audio';
import { collectFolderTrackIds, formatDuration } from '../utils/audioLogic';
import {
  buildLightweightTrackRef,
  listNativeDirectory,
  pickBrowserDirectoryHandles,
  type NativeDirEntry,
  type PickedDirectoryFile,
} from '../utils/localFsBridge';
import { SwFrame, SwKey, SwToggle } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';

interface FileExplorerViewProps {
  drives: DriveInfo[];
  folders: VirtualFolderNode[];
  tracksById: Record<string, Track>;
  activePlaylistName: string;
  isImporting: boolean;
  isAndroidApp?: boolean;
  isMobileNavMode?: boolean;
  mobileContextMenuOpen?: boolean;
  mobileMainMenuOpen?: boolean;
  onImportRealFiles: (
    files: FileList | File[],
    folderLabel?: string,
    options?: { includeSubfolders?: boolean; driveId?: string; pickedHandles?: PickedDirectoryFile[] }
  ) => Promise<{ addedCount: number; skippedNonAudio: number }>;
  onImportTrackReferences: (tracks: Track[], folderLabel: string, folderPath: string, driveId?: string) => void;
  onImportTrackIdsToPlaylist: (trackIds: string[]) => void;
  onRefreshLibrary: () => Promise<{ removedCount: number }>;
  onPlayTrack: (track: Track) => void;
}

function flattenFolders(nodes: VirtualFolderNode[]): VirtualFolderNode[] {
  const out: VirtualFolderNode[] = [];
  for (const n of nodes) {
    out.push(n);
    if (n.children) out.push(...flattenFolders(n.children));
  }
  return out;
}

export const FileExplorerView: React.FC<FileExplorerViewProps> = ({
  drives,
  folders,
  tracksById,
  activePlaylistName,
  isImporting,
  isAndroidApp = false,
  isMobileNavMode = false,
  mobileContextMenuOpen = false,
  mobileMainMenuOpen = false,
  onImportRealFiles,
  onImportTrackReferences,
  onImportTrackIdsToPlaylist,
  onRefreshLibrary,
  onPlayTrack,
}) => {
  const dirInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialFolderId = useMemo(() => {
    const flat = flattenFolders(folders);
    return flat.find((f) => f.id === 'dir-flac')?.id ?? flat[0]?.id ?? 'dir-flac';
  }, [folders]);

  const [activeDriveId, setActiveDriveId] = useState<string>(() => drives[0]?.id ?? 'drive-c');
  const [includeSubfolders, setIncludeSubfolders] = useState<boolean>(true);
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>(() => [initialFolderId]);
  const [focusedFolderId, setFocusedFolderId] = useState<string>(() => initialFolderId);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [importFeedback, setImportFeedback] = useState<string>('');
  const [localBusyLabel, setLocalBusyLabel] = useState<string>('');

  // Native desktop directory state (when running in Rust desktop shell with /api/fs/*)
  const [nativeCurrentPath, setNativeCurrentPath] = useState<string>('');
  const [nativeSubDirs, setNativeSubDirs] = useState<NativeDirEntry[]>([]);
  const [nativePreviewTracks, setNativePreviewTracks] = useState<Track[]>([]);
  const [selectedNativePaths, setSelectedNativePaths] = useState<string[]>([]);

  const activeDrive = useMemo(
    () => drives.find((d) => d.id === activeDriveId) ?? drives[0] ?? null,
    [drives, activeDriveId]
  );
  const isNativeDrive = activeDrive?.kind === 'native';

  // Ensure activeDriveId stays valid if native drives hydrate after mount
  useEffect(() => {
    if (drives.length > 0 && !drives.some((d) => d.id === activeDriveId)) {
      setActiveDriveId(drives[0].id);
    }
  }, [drives, activeDriveId]);

  // Filter virtual/mounted folder tree by selected drive
  const driveFolders = useMemo(() => {
    if (isNativeDrive) return [];
    return folders.filter((f) => !f.driveId || f.driveId === activeDrive?.id);
  }, [folders, activeDrive?.id, isNativeDrive]);

  const allDriveFolders = useMemo(() => flattenFolders(driveFolders), [driveFolders]);
  const allFoldersGlobal = useMemo(() => flattenFolders(folders), [folders]);

  // When switching virtual drives, focus the first folder in that drive
  useEffect(() => {
    if (isNativeDrive || driveFolders.length === 0) return;
    if (!allDriveFolders.some((f) => f.id === focusedFolderId)) {
      const firstLeaf = allDriveFolders.find((f) => f.trackIds.length > 0) ?? driveFolders[0];
      if (firstLeaf) {
        setFocusedFolderId(firstLeaf.id);
        setSelectedFolderIds([firstLeaf.id]);
      }
    }
  }, [activeDriveId, isNativeDrive, driveFolders, allDriveFolders, focusedFolderId]);

  // Load real OS directory listing when browsing a native Rust drive
  const loadNativePath = async (dirPath: string, recursive: boolean, label = 'Scanning drive...') => {
    setLocalBusyLabel(label);
    try {
      const res = await listNativeDirectory(dirPath, recursive);
      if (!res) {
        setNativeSubDirs([]);
        setNativePreviewTracks([]);
        return;
      }
      setNativeCurrentPath(res.path);
      setNativeSubDirs(res.dirs);
      const folderName = res.path.split(/[\\/]/).filter(Boolean).pop() || res.path;
      const refs = res.files
        .map((f) =>
          buildLightweightTrackRef({
            fileName: f.name,
            filePath: f.path,
            fileSizeBytes: f.size,
            folderLabel: folderName,
            driveId: activeDrive?.id,
            nativePath: f.path,
          })
        )
        .filter((t): t is Track => t !== null);
      setNativePreviewTracks(refs);
    } finally {
      setLocalBusyLabel('');
    }
  };

  useEffect(() => {
    if (isNativeDrive && activeDrive) {
      setSelectedNativePaths([activeDrive.path]);
      void loadNativePath(activeDrive.path, includeSubfolders, 'Scanning drive...');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNativeDrive, activeDrive?.id, includeSubfolders]);

  const toggleFolderSelect = (id: string) => {
    setSelectedFolderIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setFocusedFolderId(id);
  };

  const toggleNativeDirSelect = (path: string) => {
    setSelectedNativePaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]
    );
  };

  const selectedTrackIds = useMemo(() => {
    if (isNativeDrive) return [];
    return collectFolderTrackIds(driveFolders, selectedFolderIds, includeSubfolders).filter(
      (id) => Boolean(tracksById[id])
    );
  }, [driveFolders, selectedFolderIds, includeSubfolders, isNativeDrive, tracksById]);

  const allLibraryTracks = useMemo(() => {
    const ids = new Set<string>();
    allFoldersGlobal.forEach((f) => f.trackIds.forEach((id) => ids.add(id)));
    return Array.from(ids)
      .map((id) => tracksById[id])
      .filter(Boolean);
  }, [allFoldersGlobal, tracksById]);

  const focusedTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (isNativeDrive) {
      if (!q) return nativePreviewTracks;
      return nativePreviewTracks.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.format.toLowerCase().includes(q) ||
          t.filePath.toLowerCase().includes(q)
      );
    }

    if (q) {
      return allLibraryTracks.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q) ||
          t.format.toLowerCase().includes(q) ||
          t.style.toLowerCase().includes(q) ||
          t.filePath.toLowerCase().includes(q)
      );
    }

    const target = allDriveFolders.find((f) => f.id === focusedFolderId);
    if (!target) return [];
    const ids = new Set<string>();
    const gather = (n: VirtualFolderNode, depth: number) => {
      n.trackIds.forEach((id) => ids.add(id));
      if (includeSubfolders || depth < 0) {
        n.children?.forEach((ch) => gather(ch, depth + 1));
      }
    };
    gather(target, 0);
    return Array.from(ids)
      .map((id) => tracksById[id])
      .filter(Boolean);
  }, [
    isNativeDrive,
    nativePreviewTracks,
    allDriveFolders,
    allLibraryTracks,
    focusedFolderId,
    includeSubfolders,
    searchQuery,
    tracksById,
  ]);

  const handleSelectAllFolders = () => {
    if (isNativeDrive) {
      if (selectedNativePaths.length >= nativeSubDirs.length && nativeSubDirs.length > 0) {
        setSelectedNativePaths([]);
      } else {
        setSelectedNativePaths(nativeSubDirs.map((d) => d.path));
      }
      return;
    }
    const selectableIds = allDriveFolders.map((f) => f.id);
    if (selectedFolderIds.length >= selectableIds.length && selectableIds.length > 0) {
      setSelectedFolderIds([]);
    } else {
      setSelectedFolderIds(selectableIds);
    }
  };

  const showTempFeedback = (msg: string) => {
    setImportFeedback(msg);
    window.setTimeout(() => setImportFeedback(''), 4200);
  };

  const handleImportSelected = async () => {
    if (isNativeDrive) {
      const targets =
        selectedNativePaths.length > 0
          ? selectedNativePaths
          : nativeCurrentPath
            ? [nativeCurrentPath]
            : [];
      if (targets.length === 0) return;
      setLocalBusyLabel(
        includeSubfolders ? 'Importing folders + sub-folders...' : 'Importing folder...'
      );
      try {
        let totalAdded = 0;
        for (const dirPath of targets) {
          const listing = await listNativeDirectory(dirPath, includeSubfolders);
          if (!listing || listing.files.length === 0) continue;
          const folderName = dirPath.split(/[\\/]/).filter(Boolean).pop() || dirPath;
          const refs = listing.files
            .map((f) =>
              buildLightweightTrackRef({
                fileName: f.name,
                filePath: f.path,
                fileSizeBytes: f.size,
                folderLabel: folderName,
                driveId: activeDrive?.id,
                nativePath: f.path,
              })
            )
            .filter((t): t is Track => t !== null);
          if (refs.length > 0) {
            onImportTrackReferences(refs, folderName, dirPath, activeDrive?.id);
            totalAdded += refs.length;
          }
        }
        showTempFeedback(
          totalAdded > 0
            ? `Indexed ${totalAdded} audio ref(s) into "${activePlaylistName}"`
            : 'No FLAC, OGG, MP3, or WAV files found in selected folder(s)'
        );
      } finally {
        setLocalBusyLabel('');
      }
      return;
    }

    if (selectedTrackIds.length === 0) return;
    setLocalBusyLabel('Importing tracks...');
    await new Promise((r) => window.setTimeout(r, 180));
    onImportTrackIdsToPlaylist(selectedTrackIds);
    setLocalBusyLabel('');
    showTempFeedback(
      `Imported ${selectedTrackIds.length} track(s)${includeSubfolders ? ' (incl. sub-folders)' : ''} into "${activePlaylistName}"`
    );
  };

  const handleImportSearchMatches = () => {
    if (focusedTracks.length === 0) return;
    if (isNativeDrive) {
      onImportTrackReferences(
        focusedTracks,
        activeDrive?.label ?? 'Native Drive',
        nativeCurrentPath || activeDrive?.path || '/',
        activeDrive?.id
      );
    } else {
      onImportTrackIdsToPlaylist(focusedTracks.map((t) => t.id));
    }
    showTempFeedback(`Imported ${focusedTracks.length} matching track(s) into "${activePlaylistName}"`);
  };

  // Mount & scan a real OS folder (uses File System Access API for lightweight handle persistence when supported, falls back to webkitdirectory)
  const handleBrowseRealFolder = async () => {
    const hasModernPicker =
      typeof window !== 'undefined' &&
      typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

    if (hasModernPicker) {
      setLocalBusyLabel(
        includeSubfolders ? 'Scanning folder + sub-folders...' : 'Scanning folder...'
      );
      try {
        const picked = await pickBrowserDirectoryHandles(includeSubfolders);
        if (picked && picked.files.length > 0) {
          const res = await onImportRealFiles(
            picked.files.map((p) => p.file),
            picked.folderName,
            {
              includeSubfolders,
              driveId: activeDrive?.id,
              pickedHandles: picked.files,
            }
          );
          showTempFeedback(
            `Indexed ${res.addedCount} audio ref(s) from "${picked.folderName}" (FLAC/OGG/MP3/WAV only)`
          );
        } else if (picked) {
          showTempFeedback(`No FLAC, OGG, MP3, or WAV files found in "${picked.folderName}"`);
        }
      } catch (err) {
        // User cancelled or security policy blocked picker (e.g. iframe): fallback to input picker
        const name = err instanceof Error ? err.name : '';
        if (name !== 'AbortError') {
          dirInputRef.current?.click();
        }
      } finally {
        setLocalBusyLabel('');
      }
      return;
    }

    dirInputRef.current?.click();
  };

  const handleFolderInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const rootName = firstRel.split('/')[0] || 'Local Folder';
    setLocalBusyLabel(
      includeSubfolders ? `Importing "${rootName}" + sub-folders...` : `Importing "${rootName}"...`
    );
    try {
      const res = await onImportRealFiles(files, rootName, {
        includeSubfolders,
        driveId: activeDrive?.id,
      });
      showTempFeedback(
        res.addedCount > 0
          ? `Indexed ${res.addedCount} track(s) from "${rootName}"${
              res.skippedNonAudio > 0 ? ` · ${res.skippedNonAudio} non-audio skipped` : ''
            }`
          : 'No FLAC, OGG, MP3, or WAV files found (check Sub-folders option)'
      );
    } finally {
      setLocalBusyLabel('');
      e.target.value = '';
    }
  };

  const handleFilesInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setLocalBusyLabel('Indexing audio files...');
    try {
      const res = await onImportRealFiles(files, 'Imported Files', {
        includeSubfolders: true,
        driveId: activeDrive?.id,
      });
      showTempFeedback(
        res.addedCount > 0
          ? `Indexed ${res.addedCount} audio file(s)${
              res.skippedNonAudio > 0 ? ` · ${res.skippedNonAudio} unsupported skipped` : ''
            }`
          : 'Only FLAC, OGG, MP3, and WAV files are supported'
      );
    } finally {
      setLocalBusyLabel('');
      e.target.value = '';
    }
  };

  const handleRefreshDirectory = async () => {
    setLocalBusyLabel('Refreshing & checking files...');
    try {
      const { removedCount } = await onRefreshLibrary();
      if (isNativeDrive && (nativeCurrentPath || activeDrive?.path)) {
        await loadNativePath(
          nativeCurrentPath || activeDrive!.path,
          includeSubfolders,
          'Refreshing drive...'
        );
      } else {
        await new Promise((r) => window.setTimeout(r, 220));
      }
      showTempFeedback(
        removedCount > 0
          ? `Refreshed · removed ${removedCount} inaccessible file(s)`
          : 'Directory contents refreshed · all files accessible'
      );
    } finally {
      setLocalBusyLabel('');
    }
  };

  const handleNativeGoUp = () => {
    if (!nativeCurrentPath || !activeDrive) return;
    const normalized = nativeCurrentPath.replace(/[\\/]+$/, '');
    const sep = normalized.includes('\\') ? '\\' : '/';
    const idx = normalized.lastIndexOf(sep);
    if (idx <= 0) {
      void loadNativePath(activeDrive.path, includeSubfolders, 'Loading drive root...');
      return;
    }
    const parent = normalized.slice(0, idx) + (sep === '\\' && idx === 2 ? '\\' : '');
    void loadNativePath(parent || '/', includeSubfolders, 'Loading parent folder...');
  };

  const renderNode = (node: VirtualFolderNode, depth = 0) => {
    const isChecked = selectedFolderIds.includes(node.id);
    const isFocused = !searchQuery.trim() && focusedFolderId === node.id;
    const directCount = node.trackIds.filter((id) => Boolean(tracksById[id])).length;

    return (
      <div key={node.id}>
        <div
          className={`flex items-center justify-between gap-2 border-b border-[var(--hairline)] px-3 py-2.5 transition-colors ${
            isFocused
              ? 'bg-[rgba(var(--signal-rgb),0.12)]'
              : 'hover:bg-[rgba(var(--well-rgb),0.5)]'
          }`}
          style={{ paddingLeft: `${12 + depth * 18}px` }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <input
              type="checkbox"
              checked={isChecked}
              onChange={() => toggleFolderSelect(node.id)}
              aria-label={`Select folder ${node.name}`}
              className="h-4 w-4 accent-[var(--signal)] cursor-pointer"
            />
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFocusedFolderId(node.id);
              }}
              className="flex min-w-0 items-center gap-2 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--signal)]"
            >
              <KubaiIcons.FolderOpen
                size={17}
                className={
                  isFocused
                    ? 'text-[var(--signal)] shrink-0'
                    : 'text-[var(--ink-muted)] shrink-0'
                }
              />
              <span className="truncate text-sm font-medium text-[var(--ink)]">{node.name}</span>
            </button>
          </div>
          <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)] shrink-0">
            {directCount > 0 ? `${directCount} files` : `${node.children?.length ?? 0} dirs`}
          </span>
        </div>
        {node.children?.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  const isSearching = searchQuery.trim().length > 0;
  const isBusy = isImporting || localBusyLabel.length > 0;
  const busyText = localBusyLabel || (isImporting ? 'Importing audio...' : '');

  return (
    <div className="relative flex h-full min-h-0 flex-row gap-3 p-3 sm:p-5">
      {/* Hidden native inputs for OS folder & file import (strictly FLAC, OGG, MP3, WAV) */}
      <input
        ref={dirInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        accept=".flac,.ogg,.oga,.mp3,.wav"
        onChange={handleFolderInputChange}
        className="hidden"
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".flac,.ogg,.oga,.mp3,.wav"
        onChange={handleFilesInputChange}
        className="hidden"
      />

      {/* Contextual Vertical Icon Command Menu (Hidden on Android until 1st left-swipe) */}
      <div
        data-testid="explorer-vertical-menu"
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
          aria-label="Browse local folder to import"
          title="Mount & import local folder"
          onClick={() => void handleBrowseRealFolder()}
        >
          <KubaiIcons.FolderOpen size={19} />
        </SwKey>
        <SwKey
          size="icon"
          aria-label="Import individual audio files"
          title="Import FLAC / OGG / MP3 / WAV files"
          onClick={() => fileInputRef.current?.click()}
        >
          <KubaiIcons.FileAudio size={19} />
        </SwKey>
        <SwKey
          size="icon"
          active={includeSubfolders}
          led
          aria-label="Toggle include sub-folders"
          title={includeSubfolders ? 'Sub-folders: ON (Recursive)' : 'Sub-folders: OFF (Current folder only)'}
          onClick={() => setIncludeSubfolders((v) => !v)}
        >
          <KubaiIcons.SubFolder size={19} />
        </SwKey>
        <SwKey
          size="icon"
          active={isNativeDrive ? selectedNativePaths.length > 0 : selectedFolderIds.length > 0}
          aria-label="Toggle select all folders"
          title="Select all folders"
          onClick={handleSelectAllFolders}
        >
          <KubaiIcons.Check size={19} />
        </SwKey>
        <SwKey
          size="icon"
          disabled={isBusy}
          aria-label="Refresh directory contents and check accessible files"
          title="Refresh list & prune missing files"
          onClick={() => void handleRefreshDirectory()}
        >
          <KubaiIcons.Refresh size={18} className={isBusy ? 'animate-spin' : ''} />
        </SwKey>
        <div className="my-1 h-px w-7 bg-[var(--hairline)]" />
        <SwKey
          size="icon"
          variant="primary"
          disabled={isBusy || (!isNativeDrive && selectedTrackIds.length === 0)}
          aria-label={`Import selected folder tracks into ${activePlaylistName}`}
          title="Import selected folder(s) to player"
          onClick={() => void handleImportSelected()}
        >
          <KubaiIcons.Import size={19} />
        </SwKey>
      </SwFrame>
      </div>

      {/* Main Split Explorer Surface */}
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[310px_1fr] overflow-hidden">
        {/* Drives (Desktop) or Default Download Folder Path (Android) + Directory Tree */}
        <SwFrame
          label={isAndroidApp ? 'DOWNLOAD FOLDER & DIRECTORIES' : 'DRIVES & DIRECTORIES'}
          rightSlot={
            <span className="font-mono-tabular text-[11px] text-[var(--signal)]">
              {isNativeDrive ? `${selectedNativePaths.length} SEL` : `${selectedFolderIds.length} SEL`}
            </span>
          }
          className="flex min-h-0 flex-col overflow-hidden"
        >
          {/* Drives / Android Download Path Strip */}
          <div
            data-testid="explorer-drives-bar"
            className="border-b border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.72)] p-2.5"
          >
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-mono-tabular text-[10px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
                {isAndroidApp ? 'DEFAULT DOWNLOAD PATH' : `DRIVES (${drives.length})`}
              </span>
              <button
                type="button"
                onClick={() => void handleBrowseRealFolder()}
                className="font-mono-tabular text-[10px] text-[var(--signal)] hover:underline cursor-pointer"
              >
                {isAndroidApp ? '+ Browse Folder' : '+ Mount OS Folder'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {drives.map((drv) => {
                const isActive = drv.id === activeDrive?.id;
                return (
                  <button
                    key={drv.id}
                    type="button"
                    data-testid={`explorer-drive-${drv.id}`}
                    onClick={() => {
                      setSearchQuery('');
                      setActiveDriveId(drv.id);
                    }}
                    className={`inline-flex items-center gap-1.5 border px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      isAndroidApp ? 'w-full justify-start font-mono-tabular text-[11px]' : ''
                    } ${
                      isActive
                        ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.16)] text-[var(--signal)]'
                        : 'border-[var(--hairline)] bg-[var(--well-bg)] text-[var(--ink-muted)] hover:border-[var(--hairline-strong)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {isAndroidApp ? (
                      <KubaiIcons.FolderOpen size={14} className="shrink-0" />
                    ) : (
                      <KubaiIcons.HardDrive size={14} className="shrink-0" />
                    )}
                    <span className={isAndroidApp ? 'truncate' : 'truncate max-w-[140px]'}>
                      {drv.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sub-folders Option Bar */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[rgba(var(--panel-rgb),0.55)] px-3 py-2">
            <div data-testid="explorer-subfolders-toggle">
              <SwToggle
                label="Include sub-folders"
                checked={includeSubfolders}
                onChange={setIncludeSubfolders}
              />
            </div>
            <span className="font-mono-tabular text-[10px] text-[var(--ink-muted)]">
              FLAC·OGG·MP3·WAV
            </span>
          </div>

          {/* Folder Tree */}
          <div className="flex-1 overflow-y-auto">
            {isNativeDrive ? (
              <div>
                <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.45)] px-3 py-2">
                  <span className="truncate font-mono-tabular text-[11px] text-[var(--ink)]">
                    {nativeCurrentPath || activeDrive?.path}
                  </span>
                  <button
                    type="button"
                    onClick={handleNativeGoUp}
                    className="shrink-0 font-mono-tabular text-[10px] text-[var(--signal)] hover:underline cursor-pointer"
                  >
                    Up ..
                  </button>
                </div>
                {nativeSubDirs.length === 0 ? (
                  <div className="px-3 py-5 text-xs text-[var(--ink-muted)]">
                    No sub-folders in this directory.
                  </div>
                ) : (
                  nativeSubDirs.map((dir) => {
                    const checked = selectedNativePaths.includes(dir.path);
                    return (
                      <div
                        key={dir.path}
                        className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] px-3 py-2.5 hover:bg-[rgba(var(--well-rgb),0.5)]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleNativeDirSelect(dir.path)}
                            aria-label={`Select folder ${dir.name}`}
                            className="h-4 w-4 accent-[var(--signal)] cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => void loadNativePath(dir.path, includeSubfolders, `Opening ${dir.name}...`)}
                            className="flex min-w-0 items-center gap-2 text-left cursor-pointer"
                          >
                            <KubaiIcons.FolderOpen size={16} className="text-[var(--ink-muted)] shrink-0" />
                            <span className="truncate text-sm font-medium text-[var(--ink)]">
                              {dir.name}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              driveFolders.map((node) => renderNode(node, 0))
            )}
          </div>

          <div className="border-t border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.7)] px-3 py-2.5 flex items-center justify-between gap-2">
            <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)] truncate">
              {isNativeDrive
                ? `${nativePreviewTracks.length} audio ref(s) in view`
                : `${selectedTrackIds.length} audio ref(s) ready`}
            </span>
            <SwKey
              size="sm"
              variant="primary"
              data-testid="explorer-import-folder-btn"
              disabled={isBusy || (!isNativeDrive && selectedTrackIds.length === 0)}
              onClick={() => void handleImportSelected()}
            >
              Import Folder
            </SwKey>
          </div>
        </SwFrame>

        {/* Directory Contents + Spinner + Refresh + Real-Time File System Search */}
        <SwFrame
          label={
            isSearching
              ? `SEARCH RESULTS · "${searchQuery.trim()}"`
              : 'DIRECTORY CONTENTS · FLAC / OGG / MP3 / WAV'
          }
          rightSlot={
            <div className="flex items-center gap-2.5 min-w-0">
              {isBusy && (
                <span
                  data-testid="explorer-import-spinner"
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] text-[var(--signal)] shrink-0"
                >
                  <KubaiIcons.Spinner size={14} className="animate-spin" />
                  <span className="truncate max-w-[180px]">{busyText}</span>
                </span>
              )}
              {!isBusy && importFeedback && (
                <span className="font-mono-tabular text-[11px] text-[var(--signal)] truncate max-w-[360px]">
                  {importFeedback}
                </span>
              )}
              {!isBusy && !importFeedback && (
                <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)] whitespace-nowrap">
                  {focusedTracks.length} {isSearching ? 'MATCHES' : 'ITEMS'}
                </span>
              )}
              <button
                type="button"
                data-testid="explorer-refresh-btn"
                disabled={isBusy}
                onClick={() => void handleRefreshDirectory()}
                aria-label="Refresh directory contents"
                title="Refresh list & remove inaccessible files"
                className="inline-flex items-center gap-1 border border-[var(--hairline)] bg-[var(--well-bg)] px-2 py-0.5 font-mono-tabular text-[10px] text-[var(--ink)] hover:border-[var(--signal)] hover:text-[var(--signal)] disabled:opacity-50 cursor-pointer shrink-0"
              >
                <KubaiIcons.Refresh size={12} className={isBusy ? 'animate-spin' : ''} />
                <span>Refresh</span>
              </button>
            </div>
          }
          className="flex min-h-0 flex-col overflow-hidden"
        >
          {/* File System Search Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.65)] px-3 py-2">
            <div className="relative flex flex-1 min-w-[180px] items-center">
              <KubaiIcons.Search
                size={15}
                className="pointer-events-none absolute left-2.5 text-[var(--ink-muted)]"
              />
              <input
                type="search"
                data-testid="explorer-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search folders & files by title, artist, album, format (FLAC, OGG, MP3, WAV)..."
                aria-label="Search files and folders"
                className="w-full border border-[var(--hairline)] bg-[var(--well-bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
              />
            </div>
            {isSearching && (
              <div className="flex items-center gap-1.5">
                <SwKey
                  size="sm"
                  variant="primary"
                  disabled={focusedTracks.length === 0}
                  onClick={handleImportSearchMatches}
                >
                  <KubaiIcons.Import size={14} />
                  <span>Import Matches ({focusedTracks.length})</span>
                </SwKey>
                <SwKey size="sm" onClick={() => setSearchQuery('')}>
                  Clear
                </SwKey>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto">
            {focusedTracks.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                {isSearching ? (
                  <KubaiIcons.Search size={30} className="text-[var(--ink-muted)]" />
                ) : (
                  <KubaiIcons.Folder size={32} className="text-[var(--ink-muted)]" />
                )}
                <p className="text-sm text-[var(--ink-muted)]">
                  {isSearching
                    ? `No FLAC, OGG, MP3, or WAV files matched "${searchQuery.trim()}".`
                    : 'No direct audio files in this folder. Enable "Include sub-folders" or mount a local directory.'}
                </p>
                {isSearching ? (
                  <SwKey size="sm" onClick={() => setSearchQuery('')}>
                    Reset Search
                  </SwKey>
                ) : (
                  <SwKey size="sm" onClick={() => void handleBrowseRealFolder()}>
                    <KubaiIcons.FolderOpen size={16} />
                    <span>Browse Local Folder</span>
                  </SwKey>
                )}
              </div>
            ) : (
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.7)] font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                    <th className="py-2.5 pl-3.5 pr-2 font-medium">File / Title</th>
                    <th className="hidden sm:table-cell py-2.5 px-2 font-medium">Quality / KBPS</th>
                    <th className="hidden md:table-cell py-2.5 px-2 font-medium">Style</th>
                    <th className="py-2.5 px-2 text-right font-medium">BPM</th>
                    <th className="py-2.5 pl-2 pr-3.5 text-right font-medium">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {focusedTracks.map((rawTrk) => {
                    const trk = tracksById[rawTrk.id] ? { ...rawTrk, ...tracksById[rawTrk.id] } : rawTrk;
                    return (
                      <tr
                        key={trk.id}
                        data-testid="explorer-file-row"
                        data-track-id={trk.id}
                        onClick={() => onPlayTrack(trk)}
                        className="border-b border-[var(--hairline)] hover:bg-[rgba(var(--panel-rgb),0.6)] transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 pl-3.5 pr-2">
                          <button
                            type="button"
                            data-testid="explorer-file-play-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayTrack(trk);
                            }}
                            className="flex w-full items-center gap-2.5 text-left cursor-pointer"
                          >
                            <div className="relative h-8 w-8 shrink-0 overflow-hidden border border-[var(--hairline)] bg-[var(--well-bg)]">
                              {trk.coverUrl ? (
                                <img
                                  src={trk.coverUrl}
                                  alt={trk.title}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-[var(--signal)]">
                                  <KubaiIcons.Play size={13} />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-[var(--ink)] truncate">
                                {trk.title}
                              </div>
                              <div className="text-xs text-[var(--ink-muted)] truncate">
                                {trk.artist} · {trk.filePath}
                              </div>
                            </div>
                          </button>
                        </td>
                        <td className="hidden sm:table-cell py-2.5 px-2 font-mono-tabular text-xs text-[var(--ink)] whitespace-nowrap">
                          {trk.format} · {trk.bitrateKbps} kbps
                        </td>
                        <td className="hidden md:table-cell py-2.5 px-2 text-xs text-[var(--ink-muted)]">
                          {trk.style}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono-tabular text-xs text-[var(--ink)]">
                          {trk.bpm}
                        </td>
                        <td className="py-2.5 pl-2 pr-3.5 text-right font-mono-tabular text-xs text-[var(--ink-muted)]">
                          {formatDuration(trk.duration)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </SwFrame>
      </div>
    </div>
  );
};
