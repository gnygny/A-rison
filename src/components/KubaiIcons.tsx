import React from 'react';

export interface KubaiIconProps {
  className?: string;
  size?: number;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true as const,
});

/**
 * Kubai Line Icon Set (icons.kubai.design/?style=line aesthetic)
 * Clean geometric 1.5px stroke icons on a strict 24x24 optical grid.
 */
export const KubaiIcons = {
  // Navigation & Features
  Deck: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.75" />
      <path d="M12 3.5v2M18 12h2.5" />
    </svg>
  ),
  Folder: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M3.5 7.5a2 2 0 0 1 2-2h4.2l2 2.2h6.8a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5Z" />
    </svg>
  ),
  FolderOpen: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M3.5 7.2a1.8 1.8 0 0 1 1.8-1.8h4l1.9 2.1h6.5a1.8 1.8 0 0 1 1.8 1.8v1.2" />
      <path d="M3.5 18.2 5.4 11h15.1l-1.9 7.2a1.6 1.6 0 0 1-1.6 1.2H5.1a1.6 1.6 0 0 1-1.6-1.2Z" />
    </svg>
  ),
  Playlist: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4 6.5h11M4 11.5h11M4 16.5h6.5" />
      <path d="M16.5 17.5V10l4-1v7" />
      <circle cx="14.75" cy="17.5" r="1.75" />
    </svg>
  ),
  Equalizer: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M6 4.5v15M12 4.5v15M18 4.5v15" />
      <circle cx="6" cy="9.5" r="2" fill="var(--panel-bg, #13161C)" />
      <circle cx="12" cy="15" r="2" fill="var(--panel-bg, #13161C)" />
      <circle cx="18" cy="8" r="2" fill="var(--panel-bg, #13161C)" />
    </svg>
  ),
  Radio: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="2" />
      <path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M5.6 18.4a9 9 0 0 1 0-12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
    </svg>
  ),

  // Transport Controls
  Play: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M7.5 5.8 18.2 12 7.5 18.2V5.8Z" />
    </svg>
  ),
  Pause: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <rect x="6.5" y="5.5" width="3.8" height="13" rx="0.8" />
      <rect x="13.7" y="5.5" width="3.8" height="13" rx="0.8" />
    </svg>
  ),
  Stop: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <rect x="6" y="6" width="12" height="12" rx="1.2" />
    </svg>
  ),
  Prev: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M6 6v12" />
      <path d="M17.5 6.5 9 12l8.5 5.5v-11Z" />
    </svg>
  ),
  Next: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M18 6v12" />
      <path d="M6.5 6.5 15 12l-8.5 5.5v-11Z" />
    </svg>
  ),
  Shuffle: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4 7h3.2c1.8 0 2.8 1 4.2 3.2L13 13c1.4 2.2 2.4 3.2 4.2 3.2H20" />
      <path d="M4 17h3.2c1.5 0 2.4-.7 3.5-2.1" />
      <path d="M13.5 9.1c1.1-1.4 2-2.1 3.7-2.1H20" />
      <path d="m17.5 4.5 2.5 2.5-2.5 2.5M17.5 13.7l2.5 2.5-2.5 2.5" />
    </svg>
  ),
  Repeat: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 11.5V9.8A2.8 2.8 0 0 1 7.3 7h11.2" />
      <path d="m16 4.5 2.5 2.5-2.5 2.5" />
      <path d="M19.5 12.5v1.7a2.8 2.8 0 0 1-2.8 2.8H5.5" />
      <path d="M8 19.5 5.5 17 8 14.5" />
    </svg>
  ),
  Volume: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 9.5h3.5l4.8-4v13l-4.8-4H4.5v-5Z" />
      <path d="M16 9.2a4 4 0 0 1 0 5.6M18.6 6.8a7.4 7.4 0 0 1 0 10.4" />
    </svg>
  ),
  VolumeMute: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 9.5h3.5l4.8-4v13l-4.8-4H4.5v-5Z" />
      <path d="m16 9.5 5 5m0-5-5 5" />
    </svg>
  ),

  // CRUD & Actions
  Plus: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  Minus: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M5 12h14" />
    </svg>
  ),
  Edit: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 19.5h4.2l9.8-9.8a1.8 1.8 0 0 0 0-2.6l-1.6-1.6a1.8 1.8 0 0 0-2.6 0l-9.8 9.8v4.2Z" />
      <path d="m12.8 7 4.2 4.2" />
    </svg>
  ),
  Trash: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 7h15M9.5 4.5h5M7 7l.8 11.2a1.6 1.6 0 0 0 1.6 1.3h5.2a1.6 1.6 0 0 0 1.6-1.3L17 7" />
      <path d="M10.5 11v5M13.5 11v5" />
    </svg>
  ),
  Check: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  ),
  Close: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  ),
  Import: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M12 4.5v10.5m0 0-3.8-3.8M12 15l3.8-3.8" />
      <path d="M4.5 15.5v2.2a1.8 1.8 0 0 0 1.8 1.8h11.4a1.8 1.8 0 0 0 1.8-1.8v-2.2" />
    </svg>
  ),
  Refresh: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M19.2 11a7.3 7.3 0 1 1-1.9-5.2" />
      <path d="M19.5 4.5v4h-4" />
    </svg>
  ),

  // Views & Presentation
  GridCovers: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" />
    </svg>
  ),
  ListRows: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h11" />
      <circle cx="5" cy="6.5" r="0.9" fill="currentColor" />
      <circle cx="5" cy="12" r="0.9" fill="currentColor" />
      <circle cx="5" cy="17.5" r="0.9" fill="currentColor" />
    </svg>
  ),
  Globe: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="8.5" />
      <ellipse cx="12" cy="12" rx="3.8" ry="8.5" />
      <path d="M4 9.5h16M4 14.5h16" />
    </svg>
  ),
  FlatMap: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="m3.5 6.5 5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2v-13Z" />
      <path d="M9 4.5v13M15 6.5v13" />
    </svg>
  ),
  MusicStyle: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M9 17V6.5l10-2V15" />
      <circle cx="6.8" cy="17" r="2.2" />
      <circle cx="16.8" cy="15" r="2.2" />
    </svg>
  ),
  Language: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 6.5h9M9 4.5v2M6.2 6.5c.8 3.6 3.1 6.5 6.3 8" />
      <path d="M11.8 6.5c-.8 3.6-3.1 6.5-6.3 8" />
      <path d="m13.5 19.5 3-7.5 3 7.5M14.5 17h4" />
    </svg>
  ),
  CountryPin: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M12 20.2s6.5-5.3 6.5-10.2a6.5 6.5 0 1 0-13 0c0 4.9 6.5 10.2 6.5 10.2Z" />
      <circle cx="12" cy="10" r="2.2" />
    </svg>
  ),
  BpmPulse: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M3.5 12h3.8l2-5.5 3.4 11 2.3-5.5h5.5" />
    </svg>
  ),
  Crossfade: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4 17 12 7l8 10" />
      <path d="M4 7l8 10 8-10" strokeOpacity="0.45" />
    </svg>
  ),
  DragHandle: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M8 7h8M8 12h8M8 17h8" />
    </svg>
  ),
  RotateLeft: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M6.5 8.5A6.5 6.5 0 1 1 5.8 14" />
      <path d="M6.5 4.5v4h4" />
    </svg>
  ),
  RotateRight: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M17.5 8.5A6.5 6.5 0 1 0 18.2 14" />
      <path d="M17.5 4.5v4h-4" />
    </svg>
  ),
  HandPan: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M12 3.5v17M3.5 12h17" />
      <path d="m9.5 6 2.5-2.5L14.5 6M9.5 18l2.5 2.5 2.5-2.5M6 9.5 3.5 12 6 14.5M18 9.5 20.5 12 18 14.5" />
    </svg>
  ),
  ChevronUp: ({ size = 16, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="m6 14.5 6-6 6 6" />
    </svg>
  ),
  ChevronDown: ({ size = 16, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="m6 9.5 6 6 6-6" />
    </svg>
  ),

  // 4 Borderless Window Size Icons
  SizeFull: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15" />
    </svg>
  ),
  SizeStudio: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <rect x="4" y="5.5" width="16" height="13" rx="1.2" />
      <path d="M9 5.5v13" />
    </svg>
  ),
  SizeCompact: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <rect x="6" y="4.5" width="12" height="15" rx="1.2" />
      <path d="M6 14.5h12" />
    </svg>
  ),
  SizeWidget: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <rect x="4" y="9" width="16" height="7" rx="1.2" />
      <circle cx="8" cy="12.5" r="1.2" />
      <path d="M12 12.5h5" />
    </svg>
  ),
  PackageRust: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M12 3.5 19.5 7.8v8.4L12 20.5l-7.5-4.3V7.8L12 3.5Z" />
      <path d="M12 12 19.5 7.8M12 12v8.5M12 12 4.5 7.8" />
    </svg>
  ),
  Search: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <circle cx="10.8" cy="10.8" r="6.2" />
      <path d="m15.5 15.5 4 4" />
    </svg>
  ),
  FileAudio: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M6 4h8l4 4v11.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
      <path d="M14 4v4h4M10 15.5v-4.2l3.5-.8v4" />
      <circle cx="9" cy="15.5" r="1.1" />
    </svg>
  ),
  Settings: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.6 1.6 0 0 0 .32 1.76l.06.06a1.9 1.9 0 1 1-2.68 2.68l-.06-.06a1.6 1.6 0 0 0-1.76-.32 1.6 1.6 0 0 0-.96 1.46V21a1.9 1.9 0 1 1-3.8 0v-.09a1.6 1.6 0 0 0-1-1.46 1.6 1.6 0 0 0-1.76.32l-.06.06a1.9 1.9 0 1 1-2.68-2.68l.06-.06a1.6 1.6 0 0 0 .32-1.76 1.6 1.6 0 0 0-1.46-.96H3a1.9 1.9 0 1 1 0-3.8h.09a1.6 1.6 0 0 0 1.46-1 1.6 1.6 0 0 0-.32-1.76l-.06-.06a1.9 1.9 0 1 1 2.68-2.68l.06.06a1.6 1.6 0 0 0 1.76.32h.08A1.6 1.6 0 0 0 10.1 3.1V3a1.9 1.9 0 1 1 3.8 0v.09a1.6 1.6 0 0 0 .96 1.46 1.6 1.6 0 0 0 1.76-.32l.06-.06a1.9 1.9 0 1 1 2.68 2.68l-.06.06a1.6 1.6 0 0 0-.32 1.76v.08a1.6 1.6 0 0 0 1.46.96H21a1.9 1.9 0 1 1 0 3.8h-.09a1.6 1.6 0 0 0-1.51 1.49Z" />
    </svg>
  ),
  Palette: ({ size = 20, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17h1.2a2.2 2.2 0 0 0 1.6-3.7 1.8 1.8 0 0 1 1.3-3h1.4A3.5 3.5 0 0 0 20.5 10 8.5 8.5 0 0 0 12 3.5Z" />
      <circle cx="8" cy="10" r="1" fill="currentColor" />
      <circle cx="11.5" cy="7.5" r="1" fill="currentColor" />
      <circle cx="15.5" cy="9.5" r="1" fill="currentColor" />
    </svg>
  ),
  Image: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="1.4" />
      <circle cx="8.5" cy="9.2" r="1.4" />
      <path d="m20.5 15.8-4.5-4.3-4.8 4.6-2.4-2.3-5.3 5" />
    </svg>
  ),
  Video: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <rect x="3.5" y="6" width="12.5" height="12" rx="1.4" />
      <path d="m16 10 4.5-2.6v9.2L16 14" />
    </svg>
  ),
  Upload: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M12 15.5V5m0 0-3.8 3.8M12 5l3.8 3.8" />
      <path d="M4.5 15.5v2.2a1.8 1.8 0 0 0 1.8 1.8h11.4a1.8 1.8 0 0 0 1.8-1.8v-2.2" />
    </svg>
  ),
  Spatial: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="2.2" />
      <ellipse cx="12" cy="12" rx="8.5" ry="4.2" />
      <ellipse cx="12" cy="12" rx="4.2" ry="8.5" />
    </svg>
  ),
  Heart: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M12 19.6 4.8 12.8a4.5 4.5 0 0 1 6.4-6.4L12 7.2l.8-.8a4.5 4.5 0 0 1 6.4 6.4L12 19.6Z" />
    </svg>
  ),
  HeartFilled: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path
        d="M12 19.6 4.8 12.8a4.5 4.5 0 0 1 6.4-6.4L12 7.2l.8-.8a4.5 4.5 0 0 1 6.4 6.4L12 19.6Z"
        fill="currentColor"
      />
    </svg>
  ),
  LockShield: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M12 3.5 5 6.3v5.4c0 4.3 3 7.6 7 8.8 4-1.2 7-4.5 7-8.8V6.3L12 3.5Z" />
      <rect x="9.3" y="11" width="5.4" height="4.2" rx="0.8" />
      <path d="M10.4 11V9.6a1.6 1.6 0 0 1 3.2 0V11" />
    </svg>
  ),
  AntennaHam: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M12 20V8.5M8.5 20h7M9 15.5h6M10.2 12h3.6" />
      <circle cx="12" cy="6.5" r="1.8" />
      <path d="M7.6 4.2a6.2 6.2 0 0 0 0 5.4M16.4 4.2a6.2 6.2 0 0 1 0 5.4" />
    </svg>
  ),
  SortAlpha: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 6.5h9M4.5 12h6.5M4.5 17.5h4.5" />
      <path d="M16.5 6.5v11m0 0-2.8-2.8m2.8 2.8 2.8-2.8" />
    </svg>
  ),
  AutoGain: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M3.5 12h17" strokeDasharray="2 2" strokeOpacity="0.45" />
      <path d="M5 15.5v-7M8.5 17.5v-11M12 14.5v-5M15.5 16v-8M19 14v-4" />
    </svg>
  ),
  HardDrive: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 14h15l-1.8-7.2A1.6 1.6 0 0 0 16.1 5.5H7.9a1.6 1.6 0 0 0-1.6 1.3L4.5 14Z" />
      <rect x="4.5" y="14" width="15" height="4.8" rx="1.2" />
      <circle cx="8" cy="16.4" r="0.8" fill="currentColor" />
      <path d="M13 16.4h3.5" />
    </svg>
  ),
  SubFolder: ({ size = 18, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <path d="M5.5 4.5v9.5a2 2 0 0 0 2 2h3" />
      <path d="M5.5 9.5h4.5" />
      <rect x="10.5" y="7" width="9" height="5" rx="1" />
      <rect x="10.5" y="13.5" width="9" height="5" rx="1" />
    </svg>
  ),
  Spinner: ({ size = 16, className }: KubaiIconProps) => (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="8.5" strokeOpacity="0.22" />
      <path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5" />
    </svg>
  ),
};


