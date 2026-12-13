import {
  DownloadQualityOption,
  EqPreset,
  RegionalLanguage,
  StreamQualityOption,
  ThemeAccent,
  UserSettings,
  VideoQualityOption,
} from '../types/music';

export const MUSIC_API_BASE_URL = 'https://dreamly5api-three.vercel.app/api';
export const LYRICS_API_BASE_URL = 'https://lrclib.net/api';
export const ART_API_BASE_URL = 'https://itunes.apple.com/search';

export const TV_URL = 'https://tv23.mukeshlive.workers.dev';
export const TV_BANNER_URL = 'https://mukeshmusic4u.pages.dev/image/dreamly5musictv.png';
export const INTRO_SOUNDTRACK_URL = 'https://dreamly7.pages.dev/intro/audio.m4a';

export const BRAND_ASSETS = {
  logo: 'https://mukeshmusic4u.pages.dev/image/dreamly5musictv.png',
  brandMark: '/src/assets/images/dreamly_brand_mark_1797011917052.jpg',
  heroStudio: '/src/assets/images/hero_studio_acoustics_1797011914778.jpg',
  playlistNights: '/src/assets/images/playlist_regional_nights_1797011917737.jpg',
  playlistLossless: '/src/assets/images/playlist_lossless_master_1797011916630.jpg',
};

export const DEVELOPER_INFO = {
  logo: 'https://mukeshmusic4u.pages.dev/image/MukeshB.png',
  name: 'Mukesh B',
  location: 'Places near Marthandam, Kanyakumari District',
  website: 'https://mukeshb.pages.dev',
};

export const REGIONAL_LANGUAGES: { id: RegionalLanguage; label: string; native: string }[] = [
  { id: 'tamil', label: 'Tamil', native: 'தமிழ்' },
  { id: 'malayalam', label: 'Malayalam', native: 'മലയാളം' },
  { id: 'hindi', label: 'Hindi', native: 'हिन्दी' },
  { id: 'english', label: 'English', native: 'English' },
  { id: 'telugu', label: 'Telugu', native: 'తెలుగు' },
  { id: 'kannada', label: 'Kannada', native: 'ಕನ್ನಡ' },
];

export const INTERFACE_LANGUAGES = [
  { id: 'en', label: 'English' },
  { id: 'ta', label: 'Tamil (தமிழ்)' },
  { id: 'ml', label: 'Malayalam (മലയാളം)' },
  { id: 'hi', label: 'Hindi (हिन्दी)' },
  { id: 'te', label: 'Telugu (తెలుగు)' },
  { id: 'kn', label: 'Kannada (ಕನ್ನಡ)' },
];

export const STREAMING_QUALITY_OPTIONS: StreamQualityOption[] = [
  {
    id: 'lossless',
    label: 'Lossless & Master',
    subtitle: 'Local FLAC/WAV + 320 kbps Master AAC',
    bitrateLabel: 'FLAC / 320 kbps',
  },
  {
    id: '320kbps',
    label: 'High-Res 320 kbps',
    subtitle: 'Maximum streaming fidelity (AAC)',
    bitrateLabel: '320 kbps AAC',
  },
  {
    id: '160kbps',
    label: 'Balanced 160 kbps',
    subtitle: 'Crisp audio with moderate bandwidth',
    bitrateLabel: '160 kbps AAC',
  },
  {
    id: '96kbps',
    label: 'Data Saver 96 kbps',
    subtitle: 'Fast loading on mobile networks',
    bitrateLabel: '96 kbps AAC',
  },
  {
    id: '48kbps',
    label: 'Low Bandwidth 48 kbps',
    subtitle: 'Minimal data usage',
    bitrateLabel: '48 kbps AAC',
  },
];

export const DOWNLOAD_QUALITY_OPTIONS: DownloadQualityOption[] = [
  {
    id: 'flac',
    category: 'lossless',
    label: 'FLAC Lossless',
    shortLabel: 'FLAC',
    subtitle: 'Uncompromised 16-bit lossless (.flac) with Vorbis tags & cover art',
    formatBadge: 'FLAC (.flac)',
    ext: 'flac',
  },
  {
    id: 'alac',
    category: 'lossless',
    label: 'ALAC Lossless (Apple)',
    shortLabel: 'ALAC',
    subtitle: 'Bit-exact Apple Lossless (.m4a) with iTunes metadata & cover art',
    formatBadge: 'ALAC (.m4a)',
    ext: 'm4a',
  },
  {
    id: 'mp3-320',
    category: 'mp3',
    label: 'MP3 320 kbps',
    shortLabel: '320 kbps',
    subtitle: 'Extreme fidelity MP3 with embedded ID3v2 cover & tags',
    formatBadge: 'MP3 320k',
    ext: 'mp3',
  },
  {
    id: 'mp3-256',
    category: 'mp3',
    label: 'MP3 256 kbps',
    shortLabel: '256 kbps',
    subtitle: 'High-fidelity MP3 for studio & portable listening',
    formatBadge: 'MP3 256k',
    ext: 'mp3',
  },
  {
    id: 'mp3-192',
    category: 'mp3',
    label: 'MP3 192 kbps',
    shortLabel: '192 kbps',
    subtitle: 'Balanced MP3 quality with smaller file size',
    formatBadge: 'MP3 192k',
    ext: 'mp3',
  },
  {
    id: 'mp3-128',
    category: 'mp3',
    label: 'MP3 128 kbps',
    shortLabel: '128 kbps',
    subtitle: 'Compact MP3 for fast downloads & storage savings',
    formatBadge: 'MP3 128k',
    ext: 'mp3',
  },
  {
    id: 'mp3-96',
    category: 'mp3',
    label: 'MP3 96 kbps',
    shortLabel: '96 kbps',
    subtitle: 'Data-saver MP3 for low-storage devices',
    formatBadge: 'MP3 96k',
    ext: 'mp3',
  },
];

export const DEFAULT_VIDEO_QUALITY_OPTIONS: VideoQualityOption[] = [
  {
    id: 'auto',
    label: 'Auto (Recommended)',
    shortLabel: 'Auto',
    subtitle: 'Adapts automatically to your connection and video source',
  },
  {
    id: '2160p',
    label: '2160p (4K Ultra HD)',
    shortLabel: '2160p',
    subtitle: 'Highest available master video resolution',
  },
  {
    id: '1440p',
    label: '1440p (2K QHD)',
    shortLabel: '1440p',
    subtitle: 'Ultra-sharp widescreen clarity',
  },
  {
    id: '1080p',
    label: '1080p (Full HD)',
    shortLabel: '1080p',
    subtitle: 'Crisp full high-definition music video playback',
  },
  {
    id: '720p',
    label: '720p (HD)',
    shortLabel: '720p',
    subtitle: 'Smooth HD playback with balanced bandwidth',
  },
  {
    id: '480p',
    label: '480p (SD)',
    shortLabel: '480p',
    subtitle: 'Standard definition for mobile connections',
  },
  {
    id: '360p',
    label: '360p (Data Saver)',
    shortLabel: '360p',
    subtitle: 'Fast start with minimal mobile data usage',
  },
];

export const THEME_ACCENTS: Record<
  ThemeAccent,
  { name: string; hex: string; rgb: string; ring: string; text: string; bgSoft: string }
> = {
  emerald: {
    name: 'Studio Emerald',
    hex: '#10b981',
    rgb: '16 185 129',
    ring: 'ring-emerald-500/40',
    text: 'text-emerald-400',
    bgSoft: 'bg-emerald-500/15',
  },
  amber: {
    name: 'Warm Vinyl Amber',
    hex: '#f59e0b',
    rgb: '245 158 11',
    ring: 'ring-amber-500/40',
    text: 'text-amber-400',
    bgSoft: 'bg-amber-500/15',
  },
  crimson: {
    name: 'Velvet Crimson',
    hex: '#f43f5e',
    rgb: '244 63 94',
    ring: 'ring-rose-500/40',
    text: 'text-rose-400',
    bgSoft: 'bg-rose-500/15',
  },
  sapphire: {
    name: 'Sapphire Reference',
    hex: '#38bdf8',
    rgb: '56 189 248',
    ring: 'ring-sky-500/40',
    text: 'text-sky-400',
    bgSoft: 'bg-sky-500/15',
  },
  violet: {
    name: 'Midnight Violet',
    hex: '#a78bfa',
    rgb: '167 139 250',
    ring: 'ring-violet-500/40',
    text: 'text-violet-400',
    bgSoft: 'bg-violet-500/15',
  },
};

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_LABELS = ['32', '64', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'];

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', name: 'Flat Reference', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bass-boost', name: 'Deep Bass', bands: [6, 5, 4, 2, 0, 0, 1, 2, 3, 3] },
  { id: 'studio-vocal', name: 'Studio Vocal', bands: [-2, -1, 0, 2, 4, 5, 4, 2, 1, 0] },
  { id: 'acoustic', name: 'Acoustic Warmth', bands: [2, 3, 2, 1, 0, 1, 3, 3, 2, 1] },
  { id: 'electronic', name: 'Electronic Club', bands: [5, 4, 2, 0, -2, 0, 2, 4, 5, 4] },
  { id: 'late-night', name: 'Late Night', bands: [-4, -2, 1, 3, 3, 2, 1, 0, -2, -3] },
];

export const DEFAULT_SETTINGS: UserSettings = {
  themeAccent: 'emerald',
  glassAppearance: 'obsidian',
  streamingQuality: '320kbps',
  downloadQuality: 'mp3-320',
  crossfadeSeconds: 4,
  interfaceLanguage: 'en',
  musicLanguages: ['tamil', 'malayalam', 'hindi', 'english', 'telugu', 'kannada'],
  eqPreset: 'flat',
  eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  notificationsEnabled: true,
  autoFullScreen: false,
  rgbCoverBackground: true,
  dolbyEnabled: false,
  dolbyAtmosEnabled: false,
  spatialAudioEnabled: false,
  gaplessEnabled: true,
  splashMusicEnabled: true,
  musicVideoModeEnabled: true,
  defaultVideoQuality: 'auto',
};
