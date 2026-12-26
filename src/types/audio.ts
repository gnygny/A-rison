export type AudioFormat = 'FLAC' | 'OGG' | 'MP3' | 'WAV' | 'ICECAST' | 'SHOUTCAST';

export type WindowSizeMode = 'fullscreen' | 'studio' | 'compact' | 'widget';

export type FeatureScreen = 'player' | 'explorer' | 'playlists' | 'equalizer' | 'radio' | 'settings';

export type CrossfadeCurve = 'equal-power' | 'bass-swap' | 'filter-sweep' | 'linear';

export type PlayerSortBy = 'default' | 'artist' | 'album' | 'title';

export type RadioCategory = 'broadcast' | 'ham';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds
  style: string;
  bpm: number;
  musicalKey: string;
  format: AudioFormat;
  bitrateKbps: number;
  sampleRateHz: number;
  bitDepth?: number;
  loudnessLufs?: number; // Integrated loudness in LUFS for Auto-Gain normalization
  coverUrl?: string;
  coverSource?: 'embedded' | 'internet' | 'bundled' | 'cached' | 'neutral';
  sourceUrl?: string; // Lazy ObjectURL or native /api/fs/stream URL (never stores full audio bytes)
  filePath: string;
  synthSeed?: number; // For built-in audiophile demo synthesis
  isLocalImport?: boolean; // Reference-only imported local track
  nativePath?: string; // OS filesystem path on native Rust desktop
  fileHandleKey?: string; // IndexedDB FileSystemFileHandle key in web browser
  driveId?: string; // Source drive id
  fileSizeBytes?: number; // Lightweight byte size metadata
}

export interface DriveInfo {
  id: string;
  label: string;
  path: string;
  kind: 'native' | 'mounted' | 'virtual';
  freeSpaceHint?: string;
}

export interface PqVaultPayload {
  version: 1;
  updatedAt: string;
  lovedTrackIds: string[];
  tracks: Array<Omit<Track, 'sourceUrl'>>;
  radioStations?: RadioStation[];
}

export interface PqVaultEnvelope {
  format: 'SONOR-PQ-VAULT-V1';
  cipher: 'AES-256-GCM';
  kdf: 'PBKDF2-HMAC-SHA-512';
  iterations: number;
  quantumSecurityBits: 128;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  updatedAt: string;
  trackCount: number;
  stationCount?: number;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  trackIds: string[];
}

export interface VirtualFolderNode {
  id: string;
  name: string;
  path: string;
  trackIds: string[];
  children?: VirtualFolderNode[];
  isRealImport?: boolean;
  driveId?: string;
  isNativeDir?: boolean;
}

export type RadioProtocol = 'Icecast 2' | 'Shoutcast v2' | 'Shoutcast v1' | 'HTTP Audio';

export type RadioGroupMode = 'country' | 'style' | 'language';

export type CountryPresentationMode = 'list' | 'globe';

export type MapProjectionMode = 'globe' | 'flat';

export interface RadioStation {
  id: string;
  name: string;
  streamURL: string;
  protocol: RadioProtocol;
  category?: RadioCategory; // 'broadcast' (default) | 'ham'
  callsign?: string; // Amateur HAM callsign (e.g. HB9GL, W1AW)
  frequencyMhz?: string; // Frequency readout (e.g. 14.230 MHz)
  modulation?: string; // USB, LSB, FM, CW, DMR, WebSDR
  genre: string;
  country: string; // ISO 3166-1 alpha-2
  countryName: string;
  language: string; // BCP 47
  languageName: string;
  bitrate: number;
  codec: string;
  homepage: string;
  lat: number;
  lng: number;
  city: string;
  icyTitle?: string;
  isCustom?: boolean;
}

export interface EqBand {
  id: string;
  frequency: number;
  label: string;
  gain: number; // -12 to +12 dB
  q: number;
  type: BiquadFilterType;
}

export interface EqPreset {
  id: string;
  name: string;
  preamp: number;
  stereoWidth: number; // 0 to 200%
  subHarmonic: number; // 0 to 100%
  limiterDb: number; // -24 to 0 dB
  gains: number[]; // length 10
}

export interface DspEffectsConfig {
  chorusEnabled: boolean;
  chorusDepth: number; // 0 to 100%
  echoEnabled: boolean;
  echoMix: number; // 0 to 100%
  echoTimeMs: number; // 80 to 650 ms
  flangerEnabled: boolean;
  flangerDepth: number; // 0 to 100%
  dolbyAtmosEnabled: boolean;
  dolbyAtmosDepth: number; // 0 to 100%
}

export interface AutoDjConfig {
  enabled: boolean;
  beatSync: boolean;
  crossfadeSeconds: number;
  curve: CrossfadeCurve;
  autoTriggerRemainingSec: number;
}

export interface DeckTelemetry {
  activeDeck: 'A' | 'B';
  isTransitioning: boolean;
  transitionProgress: number; // 0 to 1
  pitchRatio: number;
  incomingTrackId: string | null;
}

export interface ColorTheme {
  id: string;
  name: string;
  group: 'Dark Studio' | 'Swiss Industrial' | 'Analog Warmth' | 'Daylight Atelier';
  chassisBg: string;
  panelBg: string;
  wellBg: string;
  hairline: string;
  signal: string;
  signalInk: string;
  ink: string;
  inkMuted: string;
  isLight?: boolean;
}

export interface AppearanceSettings {
  themeId: string;
  floatingWindow: boolean;
  transparentPlayer: boolean;
  chassisOpacity: number; // 30 to 100
  backdropBlurPx: number; // 0 to 24
  backgroundType: 'none' | 'image' | 'video';
  backgroundUrl: string;
  backgroundDim: number; // 0 to 85
}
