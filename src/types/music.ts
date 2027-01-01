export type SectionId =
  | 'home'
  | 'discover'
  | 'new-releases'
  | 'playlists'
  | 'spotify-import'
  | 'offline'
  | 'recently-played'
  | 'live-tv'
  | 'equalizer'
  | 'settings';

export type RegionalLanguage =
  | 'tamil'
  | 'malayalam'
  | 'hindi'
  | 'english'
  | 'telugu'
  | 'kannada';

export type StreamingQuality =
  | 'lossless'
  | '320kbps'
  | '160kbps'
  | '96kbps'
  | '48kbps';

export type DownloadQuality =
  | 'flac'
  | 'alac'
  | 'mp3-320'
  | 'mp3-256'
  | 'mp3-192'
  | 'mp3-128'
  | 'mp3-96';

export type ThemeAccent = 'emerald' | 'amber' | 'crimson' | 'sapphire' | 'violet';
export type GlassAppearance = 'obsidian' | 'frosted' | 'pure-black';

export interface StreamQualityOption {
  id: StreamingQuality;
  label: string;
  subtitle: string;
  bitrateLabel: string;
}

export interface DownloadQualityOption {
  id: DownloadQuality;
  category: 'lossless' | 'mp3';
  label: string;
  shortLabel: string;
  subtitle: string;
  formatBadge: string;
  ext: 'flac' | 'm4a' | 'mp3';
}

export type PlayerMediaMode = 'audio' | 'video';

export type VideoQuality =
  | 'auto'
  | '2160p'
  | '1440p'
  | '1080p'
  | '720p'
  | '480p'
  | '360p';

export interface VideoQualityOption {
  id: VideoQuality;
  label: string;
  shortLabel: string;
  subtitle: string;
}

export interface MusicVideoMatch {
  available: boolean;
  provider?: 'youtube' | 'direct';
  videoId?: string;
  videoUrl?: string;
  embedUrl?: string;
  title?: string;
  channel?: string;
  channelId?: string;
  channelHandle?: string;
  officialChannel?: boolean;
  viewCount?: number;
  viewCountLabel?: string;
  is4K?: boolean;
  videoTag?: string;
  durationSec?: number;
  embeddable?: boolean;
  reason?: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  albumArtist?: string;
  album: string;
  albumId?: string;
  language: string;
  year?: string;
  releaseDate?: string;
  copyright?: string;
  label?: string;
  duration: number;
  artwork: string;
  artworkSmall?: string;
  playCount?: number;
  hasLyrics?: boolean;
  videoId?: string;
  videoUrl?: string;
  isLocal?: boolean;
  localFormat?: string;
  streamUrls: {
    '320kbps'?: string;
    '160kbps'?: string;
    '96kbps'?: string;
    '48kbps'?: string;
    '12kbps'?: string;
    localBlobUrl?: string;
  };
}

export type DownloadPhase = 'fetching' | 'encoding' | 'tagging' | 'complete' | 'error';

export interface DownloadStat {
  trackId: string;
  track: Track;
  phase: DownloadPhase;
  loadedBytes: number;
  totalBytes: number;
  fileSizeBits: number;
  speedBps: number;
  downloadTimeSec: number | null;
  remainingTimeSec: number | null;
  progressPct: number;
  elapsedSec: number;
  hasCover: boolean;
  formatLabel?: string;
  qualityLabel?: string;
  fileName?: string;
  errorMessage?: string;
}

export interface AlbumSummary {
  id: string;
  name: string;
  subtitle: string;
  language: string;
  year?: string;
  artwork: string;
  type: 'album' | 'playlist' | 'song';
  songCount?: number;
  tracks?: Track[];
}

export interface ArtistSummary {
  id: string;
  name: string;
  role: string;
  artwork: string;
}

export interface UserPlaylist {
  id: string;
  name: string;
  description: string;
  coverUrl: string;
  customCoverDataUrl?: string;
  coverMode?: 'auto-collage' | 'single' | 'custom';
  language?: RegionalLanguage | 'all';
  source: 'custom' | 'spotify-import' | 'saved';
  songCount: number;
  tracks: Track[];
  updatedAt?: number;
}

export interface LyricsLine {
  time: number; // seconds
  text: string;
}

export interface LyricsData {
  synced: LyricsLine[];
  plain: string[];
  source: 'lrclib' | 'saavn' | 'none';
  instrumental?: boolean;
  matchedTrackName?: string;
  matchedArtistName?: string;
}

export interface EqPreset {
  id: string;
  name: string;
  bands: number[]; // 10 bands (-12 to +12 dB)
}

export interface UserSettings {
  themeAccent: ThemeAccent;
  glassAppearance: GlassAppearance;
  streamingQuality: StreamingQuality;
  downloadQuality: DownloadQuality;
  crossfadeSeconds: number;
  interfaceLanguage: string;
  musicLanguages: RegionalLanguage[];
  eqPreset: string;
  eqBands: number[];
  notificationsEnabled: boolean;
  autoFullScreen: boolean;
  rgbCoverBackground: boolean;
  dolbyEnabled: boolean;
  dolbyAtmosEnabled: boolean;
  spatialAudioEnabled: boolean;
  gaplessEnabled: boolean;
  splashMusicEnabled?: boolean;
  musicVideoModeEnabled?: boolean;
  defaultVideoQuality?: VideoQuality;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  language?: string;
  artwork?: string;
  timestamp: number;
  read: boolean;
}
