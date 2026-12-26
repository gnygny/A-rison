import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { COLOR_THEMES, getThemeById } from '../data/themes';
import type { AppearanceSettings, ColorTheme, WindowSizeMode } from '../types/audio';
import { SwFrame, SwKey, SwKnob, SwToggle } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';

interface SettingsViewProps {
  appearance: AppearanceSettings;
  windowSize: WindowSizeMode;
  onChangeAppearance: (next: AppearanceSettings) => void;
  onChangeWindowSize: (size: WindowSizeMode) => void;
  onResetDefaults: () => void;
}

const THEME_GROUPS: Array<'All' | ColorTheme['group']> = [
  'All',
  'Dark Studio',
  'Swiss Industrial',
  'Analog Warmth',
  'Daylight Atelier',
];

const BACKDROP_PRESETS = [
  {
    id: 'relief-atlas',
    label: 'Topographic Relief',
    url: '/assets/aistudio/globe2_baf3000a.png',
  },
  {
    id: 'analog-horizon',
    label: 'Analog Horizon',
    url: '/src/assets/images/cover_analog_horizon_1798282745325.jpg',
  },
  {
    id: 'nordic-echoes',
    label: 'Nordic Echoes',
    url: '/src/assets/images/cover_nordic_echoes_1798282745262.jpg',
  },
  {
    id: 'tokyo-nocturne',
    label: 'Tokyo Nocturne',
    url: '/src/assets/images/cover_tokyo_nocturne_1798282746554.jpg',
  },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  appearance,
  windowSize,
  onChangeAppearance,
  onChangeWindowSize,
  onResetDefaults,
}) => {
  const [themeDrawerOpen, setThemeDrawerOpen] = useState(false);
  const [themeGroupFilter, setThemeGroupFilter] = useState<'All' | ColorTheme['group']>('All');
  const [themeQuery, setThemeQuery] = useState('');
  const [urlDraft, setUrlDraft] = useState(appearance.backgroundUrl);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);

  const activeTheme = useMemo(() => getThemeById(appearance.themeId), [appearance.themeId]);

  const filteredThemes = useMemo(() => {
    const q = themeQuery.trim().toLowerCase();
    return COLOR_THEMES.filter((t) => {
      if (themeGroupFilter !== 'All' && t.group !== themeGroupFilter) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.group.toLowerCase().includes(q);
    });
  }, [themeGroupFilter, themeQuery]);

  const handleUploadMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith('video/');
    const objUrl = URL.createObjectURL(file);
    setUrlDraft(objUrl);
    onChangeAppearance({
      ...appearance,
      backgroundType: isVideo ? 'video' : 'image',
      backgroundUrl: objUrl,
      transparentPlayer: true,
    });
    e.target.value = '';
  };

  const handleApplyMediaUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlDraft.trim();
    if (!trimmed) {
      onChangeAppearance({ ...appearance, backgroundType: 'none', backgroundUrl: '' });
      return;
    }
    const lower = trimmed.toLowerCase();
    const inferredVideo =
      appearance.backgroundType === 'video' ||
      lower.endsWith('.mp4') ||
      lower.endsWith('.webm') ||
      lower.endsWith('.mov') ||
      lower.endsWith('.ogg');

    onChangeAppearance({
      ...appearance,
      backgroundType: inferredVideo ? 'video' : 'image',
      backgroundUrl: trimmed,
      transparentPlayer: true,
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3 sm:p-5">
      {/* Window Architecture & Floating Window */}
      <SwFrame
        label="WINDOW CHASSIS · FLOATING & BORDERLESS SIZING"
        rightSlot={
          <SwKey size="sm" onClick={onResetDefaults}>
            <KubaiIcons.Refresh size={14} />
            <span>Reset Defaults</span>
          </SwKey>
        }
        className="p-4"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <SwToggle
              label="Floating Window"
              checked={appearance.floatingWindow}
              onChange={(floatingWindow) =>
                onChangeAppearance({ ...appearance, floatingWindow })
              }
            />
            <span className="text-xs text-[var(--ink-muted)]">
              Elevates the borderless chassis with inset framing above the backdrop.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'fullscreen', label: 'Full Screen', Icon: KubaiIcons.SizeFull },
                { id: 'studio', label: 'Studio Deck', Icon: KubaiIcons.SizeStudio },
                { id: 'compact', label: 'Compact Rack', Icon: KubaiIcons.SizeCompact },
                { id: 'widget', label: 'Micro Widget', Icon: KubaiIcons.SizeWidget },
              ] as const
            ).map(({ id, label, Icon }) => (
              <SwKey
                key={id}
                size="sm"
                active={windowSize === id}
                led
                onClick={() => onChangeWindowSize(id)}
              >
                <Icon size={15} />
                <span>{label}</span>
              </SwKey>
            ))}
          </div>
        </div>
      </SwFrame>

      {/* Transparent Player & Background Image / Video */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <SwFrame label="TRANSPARENT PLAYER · TRANSLUCENT CHASSIS" className="p-4">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SwToggle
                label="Transparent Player"
                checked={appearance.transparentPlayer}
                onChange={(transparentPlayer) =>
                  onChangeAppearance({ ...appearance, transparentPlayer })
                }
              />
              <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
                {appearance.transparentPlayer
                  ? `ALPHA ${appearance.chassisOpacity}% · BLUR ${appearance.backdropBlurPx}PX`
                  : 'SOLID CHASSIS'}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-around gap-4 border border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.5)] py-3 px-2">
              <SwKnob
                label="Opacity"
                value={appearance.chassisOpacity}
                min={30}
                max={100}
                step={2}
                unit="%"
                disabled={!appearance.transparentPlayer}
                onChange={(chassisOpacity) =>
                  onChangeAppearance({ ...appearance, chassisOpacity })
                }
              />
              <SwKnob
                label="Glass Blur"
                value={appearance.backdropBlurPx}
                min={0}
                max={24}
                step={1}
                unit="px"
                disabled={!appearance.transparentPlayer}
                onChange={(backdropBlurPx) =>
                  onChangeAppearance({ ...appearance, backdropBlurPx })
                }
              />
              <SwKnob
                label="Backdrop Dim"
                value={appearance.backgroundDim}
                min={0}
                max={85}
                step={5}
                unit="%"
                disabled={appearance.backgroundType === 'none'}
                onChange={(backgroundDim) =>
                  onChangeAppearance({ ...appearance, backgroundDim })
                }
              />
            </div>
          </div>
        </SwFrame>

        <SwFrame label="BACKGROUND IMAGE OR VIDEO" className="p-4">
          <input
            ref={mediaInputRef}
            type="file"
            accept="image/*,video/*"
            onChange={handleUploadMedia}
            className="hidden"
          />

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <SwKey
                size="sm"
                active={appearance.backgroundType === 'none'}
                led
                onClick={() =>
                  onChangeAppearance({ ...appearance, backgroundType: 'none', backgroundUrl: '' })
                }
              >
                None
              </SwKey>
              <SwKey
                size="sm"
                active={appearance.backgroundType === 'image'}
                led
                onClick={() =>
                  onChangeAppearance({
                    ...appearance,
                    backgroundType: 'image',
                    backgroundUrl: appearance.backgroundUrl || BACKDROP_PRESETS[0].url,
                    transparentPlayer: true,
                  })
                }
              >
                <KubaiIcons.Image size={15} />
                <span>Image</span>
              </SwKey>
              <SwKey
                size="sm"
                active={appearance.backgroundType === 'video'}
                led
                onClick={() =>
                  onChangeAppearance({
                    ...appearance,
                    backgroundType: 'video',
                    transparentPlayer: true,
                  })
                }
              >
                <KubaiIcons.Video size={15} />
                <span>Video</span>
              </SwKey>

              <SwKey
                size="sm"
                variant="primary"
                onClick={() => mediaInputRef.current?.click()}
                className="ml-auto"
              >
                <KubaiIcons.Upload size={14} />
                <span>Upload Image / Video</span>
              </SwKey>
            </div>

            <form onSubmit={handleApplyMediaUrl} className="flex items-center gap-2">
              <label htmlFor="bg-media-url" className="sr-only">
                Background image or video URL
              </label>
              <input
                id="bg-media-url"
                type="text"
                value={urlDraft}
                onChange={(e) => setUrlDraft(e.target.value)}
                placeholder="Paste image (.jpg/.png/.webp) or video (.mp4/.webm) URL..."
                className="min-h-[38px] flex-1 border border-[var(--hairline-strong)] bg-[var(--well-bg)] px-3 font-mono-tabular text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
              />
              <SwKey type="submit" size="sm">
                Apply
              </SwKey>
            </form>

            {/* Built-in Studio Image Presets */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {BACKDROP_PRESETS.map((preset) => {
                const isSelected =
                  appearance.backgroundType === 'image' && appearance.backgroundUrl === preset.url;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setUrlDraft(preset.url);
                      onChangeAppearance({
                        ...appearance,
                        backgroundType: 'image',
                        backgroundUrl: preset.url,
                        transparentPlayer: true,
                      });
                    }}
                    className={`group relative overflow-hidden border text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[var(--signal)]'
                        : 'border-[var(--hairline)] hover:border-[var(--hairline-strong)]'
                    }`}
                  >
                    <img
                      src={preset.url}
                      alt={preset.label}
                      className="h-14 w-full object-cover"
                    />
                    <div className="bg-[rgba(var(--well-rgb),0.86)] px-1.5 py-1 text-[10px] font-mono-tabular text-[var(--ink)] truncate">
                      {preset.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </SwFrame>
      </div>

      {/* 40 Color Themes Section + Trigger for Sliding Theme Picker Window */}
      <SwFrame
        label="COLOR THEMES · 40 CURATED AUDIOPHILE PALETTES"
        rightSlot={
          <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
            {COLOR_THEMES.length} THEMES AVAILABLE
          </span>
        }
        className="p-4"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5 min-w-0">
            {/* Active 4-Swatch Preview */}
            <div className="grid grid-cols-2 h-12 w-12 shrink-0 border border-[var(--hairline-strong)] overflow-hidden">
              <span style={{ backgroundColor: activeTheme.chassisBg }} />
              <span style={{ backgroundColor: activeTheme.panelBg }} />
              <span style={{ backgroundColor: activeTheme.signal }} />
              <span style={{ backgroundColor: activeTheme.ink }} />
            </div>
            <div className="min-w-0">
              <div className="font-display text-base font-semibold text-[var(--ink)] truncate">
                {activeTheme.name}
              </div>
              <div className="font-mono-tabular text-xs text-[var(--ink-muted)]">
                {activeTheme.group} · {activeTheme.isLight ? 'Light Chassis' : 'Dark Chassis'}
              </div>
            </div>
          </div>

          <SwKey
            variant="primary"
            size="md"
            data-testid="open-theme-picker-btn"
            onClick={() => setThemeDrawerOpen(true)}
          >
            <KubaiIcons.Palette size={17} />
            <span>Open Theme Picker (40)</span>
          </SwKey>
        </div>
      </SwFrame>

      {/* Sliding 40-Color Theme Picker Window (Portaled above sliding stage transform) */}
      {createPortal(
        <div
          aria-hidden={!themeDrawerOpen}
          className={`fixed inset-0 z-50 flex justify-end transition-opacity duration-200 ${
            themeDrawerOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Scrim */}
          <div
            onClick={() => setThemeDrawerOpen(false)}
            className="absolute inset-0 bg-black/55"
          />

          {/* Sliding Drawer Window */}
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="40 Color Themes Picker"
            data-testid="theme-picker-drawer"
            data-open={themeDrawerOpen ? 'true' : 'false'}
            className={`theme-drawer-panel relative z-10 flex h-full w-full max-w-lg flex-col border-l border-[var(--hairline-strong)] bg-[var(--chassis-bg)] shadow-[-24px_0_64px_rgba(0,0,0,0.65)] ${
              themeDrawerOpen ? 'translate-x-0' : 'translate-x-full'
            }`}
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-[var(--hairline)] bg-[var(--panel-bg)] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <KubaiIcons.Palette size={18} className="text-[var(--signal)]" />
                <div>
                  <h2 className="font-display text-sm font-semibold text-[var(--ink)]">
                    Color Themes ({COLOR_THEMES.length})
                  </h2>
                  <p className="font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                    ACTIVE: {activeTheme.name.toUpperCase()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close theme picker"
                onClick={() => setThemeDrawerOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center border border-[var(--hairline)] text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <KubaiIcons.Close size={16} />
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className="flex flex-col gap-2 border-b border-[var(--hairline)] bg-[var(--panel-bg)] px-4 py-3">
              <div className="relative flex items-center">
                <KubaiIcons.Search
                  size={14}
                  className="pointer-events-none absolute left-2.5 text-[var(--ink-muted)]"
                />
                <input
                  type="search"
                  value={themeQuery}
                  onChange={(e) => setThemeQuery(e.target.value)}
                  placeholder="Search 40 themes..."
                  aria-label="Search color themes"
                  className="w-full border border-[var(--hairline)] bg-[var(--well-bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--ink)] placeholder-[var(--ink-muted)] focus:border-[var(--signal)] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {THEME_GROUPS.map((grp) => (
                  <SwKey
                    key={grp}
                    size="sm"
                    active={themeGroupFilter === grp}
                    onClick={() => setThemeGroupFilter(grp)}
                    className="!min-h-[30px] !px-2 !text-[11px]"
                  >
                    {grp}
                  </SwKey>
                ))}
              </div>
            </div>

            {/* 40-Theme Grid */}
            <div className="flex-1 overflow-y-auto p-3.5">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {filteredThemes.map((theme) => {
                  const isActive = theme.id === appearance.themeId;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      data-theme-option={theme.id}
                      onClick={() => onChangeAppearance({ ...appearance, themeId: theme.id })}
                      className={`flex flex-col gap-2 border p-2.5 text-left transition-all cursor-pointer ${
                        isActive
                          ? 'border-[var(--signal)] bg-[rgba(var(--signal-rgb),0.12)]'
                          : 'border-[var(--hairline)] bg-[var(--panel-bg)] hover:border-[var(--hairline-strong)]'
                      }`}
                    >
                      {/* 4-Swatch Precision Strip */}
                      <div className="flex h-6 w-full overflow-hidden border border-black/25">
                        <span className="flex-1" style={{ backgroundColor: theme.chassisBg }} />
                        <span className="flex-1" style={{ backgroundColor: theme.panelBg }} />
                        <span className="w-7" style={{ backgroundColor: theme.signal }} />
                        <span className="w-5" style={{ backgroundColor: theme.ink }} />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[var(--ink)]">
                            {theme.name}
                          </div>
                          <div className="truncate font-mono-tabular text-[10px] text-[var(--ink-muted)]">
                            {theme.group}
                          </div>
                        </div>
                        {isActive && (
                          <KubaiIcons.Check size={15} className="text-[var(--signal)] shrink-0" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>,
        document.body
      )}
    </div>
  );
};
