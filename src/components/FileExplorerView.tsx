import React, { useMemo, useRef, useState } from 'react';
import type { Track, VirtualFolderNode } from '../types/audio';
import { formatDuration } from '../utils/audioLogic';
import { SwFrame, SwKey } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';

interface FileExplorerViewProps {
  folders: VirtualFolderNode[];
  tracksById: Record<string, Track>;
  activePlaylistName: string;
  onImportRealFiles: (files: FileList, folderLabel?: string) => Promise<void>;
  onImportTrackIdsToPlaylist: (trackIds: string[]) => void;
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
  folders,
  tracksById,
  activePlaylistName,
  onImportRealFiles,
  onImportTrackIdsToPlaylist,
  onPlayTrack,
}) => {
  const dirInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const allFolders = useMemo(() => flattenFolders(folders), [folders]);

  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>(['dir-flac']);
  const [focusedFolderId, setFocusedFolderId] = useState<string>('dir-flac');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [importFeedback, setImportFeedback] = useState<string>('');

  const toggleFolderSelect = (id: string) => {
    setSelectedFolderIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setFocusedFolderId(id);
  };

  const selectedTrackIds = useMemo(() => {
    const idSet = new Set<string>();
    const collect = (node: VirtualFolderNode, ancestorSelected: boolean) => {
      const isSel = ancestorSelected || selectedFolderIds.includes(node.id);
      if (isSel) {
        node.trackIds.forEach((tid) => idSet.add(tid));
      }
      node.children?.forEach((ch) => collect(ch, isSel));
    };
    folders.forEach((f) => collect(f, false));
    return Array.from(idSet);
  }, [folders, selectedFolderIds]);

  const allFolderTracks = useMemo(() => {
    const ids = new Set<string>();
    allFolders.forEach((f) => f.trackIds.forEach((id) => ids.add(id)));
    return Array.from(ids)
      .map((id) => tracksById[id])
      .filter(Boolean);
  }, [allFolders, tracksById]);

  const focusedTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      return allFolderTracks.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q) ||
          t.format.toLowerCase().includes(q) ||
          t.style.toLowerCase().includes(q) ||
          t.filePath.toLowerCase().includes(q)
      );
    }

    const target = allFolders.find((f) => f.id === focusedFolderId);
    if (!target) return [];
    const ids = new Set<string>();
    const gather = (n: VirtualFolderNode) => {
      n.trackIds.forEach((id) => ids.add(id));
      n.children?.forEach(gather);
    };
    gather(target);
    return Array.from(ids)
      .map((id) => tracksById[id])
      .filter(Boolean);
  }, [allFolders, allFolderTracks, focusedFolderId, searchQuery, tracksById]);

  const handleSelectAllFolders = () => {
    const leafIds = allFolders.filter((f) => f.trackIds.length > 0).map((f) => f.id);
    if (selectedFolderIds.length >= leafIds.length) {
      setSelectedFolderIds([]);
    } else {
      setSelectedFolderIds(leafIds);
    }
  };

  const handleImportSelected = () => {
    if (selectedTrackIds.length === 0) return;
    onImportTrackIdsToPlaylist(selectedTrackIds);
    setImportFeedback(`Imported ${selectedTrackIds.length} tracks into "${activePlaylistName}"`);
    window.setTimeout(() => setImportFeedback(''), 3500);
  };

  const handleImportSearchMatches = () => {
    if (focusedTracks.length === 0) return;
    onImportTrackIdsToPlaylist(focusedTracks.map((t) => t.id));
    setImportFeedback(`Imported ${focusedTracks.length} matching track(s) into "${activePlaylistName}"`);
    window.setTimeout(() => setImportFeedback(''), 3500);
  };

  const handleFolderInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const rootName = firstRel.split('/')[0] || 'Local Folder';
    await onImportRealFiles(files, rootName);
    setImportFeedback(`Mounted folder "${rootName}" (${files.length} files scanned)`);
    e.target.value = '';
  };

  const handleFilesInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await onImportRealFiles(files, 'Imported Files');
    setImportFeedback(`Imported ${files.length} audio file(s)`);
    e.target.value = '';
  };

  const renderNode = (node: VirtualFolderNode, depth = 0) => {
    const isChecked = selectedFolderIds.includes(node.id);
    const isFocused = !searchQuery.trim() && focusedFolderId === node.id;
    const directCount = node.trackIds.length;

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

  return (
    <div className="flex h-full min-h-0 flex-row gap-3 p-3 sm:p-5">
      {/* Hidden native inputs for OS multi-folder & multi-file import */}
      <input
        ref={dirInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        accept=".flac,.ogg,.oga,.mp3,.wav,audio/*"
        onChange={handleFolderInputChange}
        className="hidden"
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".flac,.ogg,.oga,.mp3,.wav,audio/*"
        onChange={handleFilesInputChange}
        className="hidden"
      />

      {/* Contextual Vertical Icon Command Menu */}
      <SwFrame className="flex w-[54px] shrink-0 flex-col items-center gap-1.5 py-2.5 px-1.5">
        <SwKey
          size="icon"
          aria-label="Choose local folders to import"
          title="Choose local folders"
          onClick={() => dirInputRef.current?.click()}
        >
          <KubaiIcons.FolderOpen size={19} />
        </SwKey>
        <SwKey
          size="icon"
          aria-label="Import individual audio files"
          title="Import audio files"
          onClick={() => fileInputRef.current?.click()}
        >
          <KubaiIcons.FileAudio size={19} />
        </SwKey>
        <SwKey
          size="icon"
          active={selectedFolderIds.length > 0}
          aria-label="Toggle select all folders"
          title="Select all folders"
          onClick={handleSelectAllFolders}
        >
          <KubaiIcons.Check size={19} />
        </SwKey>
        <div className="my-1 h-px w-7 bg-[var(--hairline)]" />
        <SwKey
          size="icon"
          variant="primary"
          disabled={selectedTrackIds.length === 0}
          aria-label={`Import ${selectedTrackIds.length} selected tracks into playlist`}
          title="Import selected folders to active playlist"
          onClick={handleImportSelected}
        >
          <KubaiIcons.Import size={19} />
        </SwKey>
      </SwFrame>

      {/* Main Split Explorer Surface */}
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[290px_1fr] overflow-hidden">
        {/* Directory Tree */}
        <SwFrame
          label="DIRECTORIES"
          rightSlot={
            <span className="font-mono-tabular text-[11px] text-[var(--signal)]">
              {selectedFolderIds.length} SEL
            </span>
          }
          className="flex min-h-0 flex-col overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto">
            {folders.map((node) => renderNode(node, 0))}
          </div>
          <div className="border-t border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.7)] px-3 py-2.5 flex items-center justify-between gap-2">
            <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)] truncate">
              {selectedTrackIds.length} audio tracks ready
            </span>
            <SwKey
              size="sm"
              variant="primary"
              disabled={selectedTrackIds.length === 0}
              onClick={handleImportSelected}
            >
              Import All
            </SwKey>
          </div>
        </SwFrame>

        {/* Directory Contents + Real-Time File System Search */}
        <SwFrame
          label={
            isSearching
              ? `SEARCH RESULTS · "${searchQuery.trim()}"`
              : 'DIRECTORY CONTENTS · FLAC / OGG / MP3 / WAV'
          }
          rightSlot={
            importFeedback ? (
              <span className="font-mono-tabular text-[11px] text-[var(--signal)] truncate">
                {importFeedback}
              </span>
            ) : (
              <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                {focusedTracks.length} {isSearching ? 'MATCHES' : 'ITEMS'}
              </span>
            )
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
                placeholder="Search folders & files by title, artist, album, format (FLAC, WAV)..."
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
                    ? `No audio files matched "${searchQuery.trim()}".`
                    : 'Select a folder on the left or mount a local directory from your computer.'}
                </p>
                {isSearching ? (
                  <SwKey size="sm" onClick={() => setSearchQuery('')}>
                    Reset Search
                  </SwKey>
                ) : (
                  <SwKey size="sm" onClick={() => dirInputRef.current?.click()}>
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
                  {focusedTracks.map((trk) => (
                    <tr
                      key={trk.id}
                      onDoubleClick={() => onPlayTrack(trk)}
                      className="border-b border-[var(--hairline)] hover:bg-[rgba(var(--panel-rgb),0.6)] transition-colors"
                    >
                      <td className="py-2.5 pl-3.5 pr-2">
                        <button
                          type="button"
                          onClick={() => onPlayTrack(trk)}
                          className="flex items-center gap-2.5 text-left cursor-pointer"
                        >
                          <KubaiIcons.Play size={14} className="text-[var(--signal)] shrink-0" />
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
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </SwFrame>
      </div>
    </div>
  );
};
