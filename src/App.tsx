import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Menu,
  Bell,
  Play,
  Plus,
  Trash2,
  FolderUp,
  Sparkles,
  Heart,
  History,
  Disc3,
  ChevronRight,
  Search,
  Globe,
  Check,
  Loader2,
} from 'lucide-react';
import {
  AlbumSummary,
  AppNotification,
  DownloadQuality,
  DownloadStat,
  LyricsData,
  MusicVideoMatch,
  PlayerMediaMode,
  RegionalLanguage,
  SectionId,
  StreamingQuality,
  Track,
  UserPlaylist,
  UserSettings,
} from './types/music';
import {
  BRAND_ASSETS,
  DEFAULT_SETTINGS,
  DOWNLOAD_QUALITY_OPTIONS,
  MUSIC_API_BASE_URL,
  REGIONAL_LANGUAGES,
  STREAMING_QUALITY_OPTIONS,
  THEME_ACCENTS,
} from './lib/constants';
import {
  addTrackToCloudPlaylist,
  createCloudPlaylist,
  deleteCloudPlaylist,
  ensureUserProfile,
  formatAuthFeedback,
  GoogleAuthFeedback,
  initAuthPersistenceAndRedirect,
  mergeLocalLibraryToCloud,
  recordCloudRecentTrack,
  removeTrackFromCloudPlaylist,
  saveCloudSettings,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  subscribeCloudSettings,
  subscribeFavorites,
  subscribePlaylists,
  subscribeRecentlyPlayed,
  testConnection,
  toggleCloudFavorite,
} from './lib/firebase';
import {
  enrichTrackMetadataForDownload,
  ensureTrackStreamable,
  fetchAlbumTracks,
  fetchDynamicArtwork,
  fetchHomeFeed,
  fetchNewReleases,
  fetchPlaylistTracks,
  fetchRegionalPlaylistsPage,
  fetchSmartRecommendations,
  fetchSongById,
  fetchTrackLyrics,
  getBestStreamUrl,
  resolveTrackMusicVideo,
  searchAlbums,
  searchPlaylists,
  searchSongs,
} from './lib/musicApi';
import {
  getAllOfflineTracks,
  getOfflineTrackBlobUrl,
  importLocalLosslessFile,
  OfflineRecord,
  removeOfflineTrack,
  saveTrackOffline,
} from './lib/offlineStorage';
import { formatBrandedTrackTitle } from './lib/mp3Exporter';
import { audioEngine } from './lib/audioEngine';
import {
  registerMediaSessionHandlers,
  syncMediaSessionMetadata,
  syncMediaSessionPlaybackState,
  syncMediaSessionPosition,
} from './lib/mediaSession';
import {
  floatingMiniPlayer,
  isFloatingMiniPlayerSupported,
} from './lib/pipMiniPlayer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SlidingMenu } from './components/SlidingMenu';
import { ArtworkImage } from './components/ArtworkImage';
import { TrackRow } from './components/TrackRow';
import { MiniPlayer } from './components/MiniPlayer';
import { FullPlayer } from './components/FullPlayer';
import { EqualizerPanel } from './components/EqualizerPanel';
import { LiveTVView } from './components/LiveTVView';
import { SpotifyImportView } from './components/SpotifyImportView';
import { SettingsView } from './components/SettingsView';
import { PlaylistPickerModal } from './components/PlaylistPickerModal';
import { CollectionDetailModal } from './components/CollectionDetailModal';
import { DownloadStatusPanel } from './components/DownloadStatusPanel';
import { CreatePlaylistModal, CreatePlaylistPayload } from './components/CreatePlaylistModal';
import { PlaylistArtwork } from './components/PlaylistArtwork';
import { SplashScreen } from './components/SplashScreen';
import { BrandLogo } from './components/BrandLogo';
import { splashAudio } from './lib/splashAudio';
import { MusicVideoPlayerHandle } from './components/MusicVideoPlayer';
import { NetworkNotification, NetworkIssueState } from './components/NetworkNotification';
import {
  TvDevicePreferences,
  loadTvPreferences,
  saveTvPreferences,
} from './lib/tvDevice';

const STORAGE_KEYS = {
  settings: 'dreamly5_settings_v1',
  favorites: 'dreamly5_favorites_v1',
  recents: 'dreamly5_recents_v1',
  playlists: 'dreamly5_playlists_v1',
  playlistMeta: 'dreamly5_playlist_meta_v1',
  notifications: 'dreamly5_notifications_v1',
};

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  // Navigation & layout
  const [showSplash, setShowSplash] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionId>('home');
  const [fullPlayerOpen, setFullPlayerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [networkStatus, setNetworkStatus] = useState<NetworkIssueState>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online'
  );
  const [networkDismissed, setNetworkDismissed] = useState(false);
  const [networkRetrying, setNetworkRetrying] = useState(false);
  const [offlineRequestPrompt, setOfflineRequestPrompt] = useState<{
    open: boolean;
    reason?: string;
  }>({ open: false });
  const restoredTimerRef = useRef<number | null>(null);

  // Auth & Settings
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState('Local mode');
  const [authError, setAuthError] = useState<GoogleAuthFeedback | null>(null);
  const [manualSyncing, setManualSyncing] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...readLocalJson<Partial<UserSettings>>(STORAGE_KEYS.settings, DEFAULT_SETTINGS),
    splashMusicEnabled: true,
  }));
  const [tvPrefs, setTvPrefs] = useState<TvDevicePreferences>(() => loadTvPreferences());

  const handleUpdateTvPrefs = useCallback((partial: Partial<TvDevicePreferences>) => {
    setTvPrefs((prev) => {
      const next: TvDevicePreferences = { ...prev, ...partial };
      saveTvPreferences(next);
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('android-tv-mode', tvPrefs.androidTvMode);
    return () => {
      document.documentElement.classList.remove('android-tv-mode');
    };
  }, [tvPrefs.androidTvMode]);

  // User Library State
  const [favorites, setFavorites] = useState<Track[]>(() =>
    readLocalJson(STORAGE_KEYS.favorites, [])
  );
  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>(() =>
    readLocalJson(STORAGE_KEYS.recents, [])
  );
  const [playlists, setPlaylists] = useState<UserPlaylist[]>(() =>
    readLocalJson(STORAGE_KEYS.playlists, [])
  );
  const [offlineRecords, setOfflineRecords] = useState<OfflineRecord[]>([]);
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(new Set());
  const [downloadStat, setDownloadStat] = useState<DownloadStat | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>(() =>
    readLocalJson(STORAGE_KEYS.notifications, [])
  );

  // Catalog & Search State
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    songs: Track[];
    albums: AlbumSummary[];
    playlists: AlbumSummary[];
  }>({ songs: [], albums: [], playlists: [] });
  const [searching, setSearching] = useState(false);

  const [homeData, setHomeData] = useState<{
    songs: Track[];
    trending: AlbumSummary[];
    playlists: AlbumSummary[];
    albums: AlbumSummary[];
    charts: AlbumSummary[];
  }>({ songs: [], trending: [], playlists: [], albums: [], charts: [] });
  const [homeLoading, setHomeLoading] = useState(true);
  const [recommendations, setRecommendations] = useState<Track[]>([]);

  const [selectedLang, setSelectedLang] = useState<RegionalLanguage>('tamil');
  const [newReleasesData, setNewReleasesData] = useState<{
    songs: Track[];
    albums: AlbumSummary[];
  }>({ songs: [], albums: [] });
  const [newReleasesLoading, setNewReleasesLoading] = useState(false);

  // Collection Detail Modal
  const [openCollection, setOpenCollection] = useState<AlbumSummary | null>(null);
  const [collectionTracks, setCollectionTracks] = useState<Track[]>([]);
  const [collectionLoading, setCollectionLoading] = useState(false);

  // Playlist Picker, Regional Filter & Creation
  const [pickerTrack, setPickerTrack] = useState<Track | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [playlistLanguage, setPlaylistLanguage] = useState<RegionalLanguage | 'all'>('all');
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [regionalPlaylists, setRegionalPlaylists] = useState<AlbumSummary[]>([]);
  const [regionalPlaylistsTotal, setRegionalPlaylistsTotal] = useState(0);
  const [regionalPlaylistsPage, setRegionalPlaylistsPage] = useState(1);
  const [regionalPlaylistsHasMore, setRegionalPlaylistsHasMore] = useState(false);
  const [regionalPlaylistsLoading, setRegionalPlaylistsLoading] = useState(false);
  const [regionalPlaylistsLoadingMore, setRegionalPlaylistsLoadingMore] = useState(false);
  const [loadingAllRegional, setLoadingAllRegional] = useState(false);
  const [regionalPlaylistSearch, setRegionalPlaylistSearch] = useState('');
  const [regionalPlaylistQuery, setRegionalPlaylistQuery] = useState('');
  const [savingCuratedId, setSavingCuratedId] = useState<string | null>(null);
  const regionalLoadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const stopLoadAllRef = useRef(false);
  const regionalFetchVersionRef = useRef(0);
  const [playlistMeta, setPlaylistMeta] = useState<
    Record<
      string,
      {
        customCoverDataUrl?: string;
        coverMode?: 'auto-collage' | 'single' | 'custom';
        language?: RegionalLanguage | 'all';
      }
    >
  >(() => readLocalJson(STORAGE_KEYS.playlistMeta, {}));

  // Playback State
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState<number>(() => {
    const raw = localStorage.getItem('dreamly5_volume_v3');
    if (raw === null || raw.trim() === '') return 1;
    const saved = Number(raw);
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 1;
  });
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('off');

  useEffect(() => {
    audioEngine.setVolume(volume);
    localStorage.setItem('dreamly5_volume_v3', String(volume));
  }, [volume]);

  // Whenever a song/video is playing in the music player, ensure splash intro music stays off
  useEffect(() => {
    if (isPlaying) {
      splashAudio.stop(true);
    }
  }, [isPlaying]);

  // Music Video Mode State
  const [mediaMode, setMediaMode] = useState<PlayerMediaMode>('audio');
  const [videoMatch, setVideoMatch] = useState<MusicVideoMatch | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoInitialSeekSec, setVideoInitialSeekSec] = useState(0);
  const videoPlayerRef = useRef<MusicVideoPlayerHandle | null>(null);
  const mediaModeRef = useRef<PlayerMediaMode>('audio');
  const videoRequestIdRef = useRef(0);

  // Lyrics State
  const [lyrics, setLyrics] = useState<LyricsData>({ synced: [], plain: [], source: 'none' });
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const lyricsRequestIdRef = useRef(0);

  // Sleep Timer State
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);

  // Live TV Wake Lock Status
  const [wakeLockStatus, setWakeLockStatus] = useState<'Active' | 'Inactive'>('Inactive');

  // Refs for callbacks inside audioEngine & auth listeners
  const queueRef = useRef<Track[]>([]);
  const currentTrackRef = useRef<Track | null>(null);
  const isPlayingRef = useRef(false);
  const currentTimeRef = useRef(0);
  const repeatModeRef = useRef<'off' | 'all' | 'one'>('off');
  const shuffleRef = useRef(false);
  const settingsRef = useRef(settings);
  const favoritesRef = useRef(favorites);
  const recentsRef = useRef(recentlyPlayed);
  const playlistsRef = useRef(playlists);
  const settingsSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    queueRef.current = queue;
    currentTrackRef.current = currentTrack;
    isPlayingRef.current = isPlaying;
    currentTimeRef.current = currentTime;
    mediaModeRef.current = mediaMode;
    repeatModeRef.current = repeatMode;
    shuffleRef.current = shuffle;
    settingsRef.current = settings;
    favoritesRef.current = favorites;
    recentsRef.current = recentlyPlayed;
    playlistsRef.current = playlists;
  }, [queue, currentTrack, isPlaying, currentTime, mediaMode, repeatMode, shuffle, settings, favorites, recentlyPlayed, playlists]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Sync browser tab title with currently playing track and Dreamly5 website name
  useEffect(() => {
    if (currentTrack?.title) {
      document.title = formatBrandedTrackTitle(currentTrack.title);
    } else {
      document.title = 'Dreamly5 Music — Lossless Audio, Synced Lyrics & Live TV';
    }
  }, [currentTrack?.title]);

  // Apply dynamic theme accent & glass appearance CSS variables
  useEffect(() => {
    const accent = THEME_ACCENTS[settings.themeAccent] || THEME_ACCENTS.emerald;
    const root = document.documentElement;
    root.style.setProperty('--accent-hex', accent.hex);
    root.style.setProperty('--accent-rgb', accent.rgb);

    if (settings.glassAppearance === 'pure-black') {
      root.style.setProperty('--surface-bg', '#000000');
      root.style.setProperty('--surface-card', 'rgba(12, 12, 14, 0.92)');
      root.style.setProperty('--surface-elevated', 'rgba(18, 18, 22, 0.95)');
      root.style.setProperty('--glass-blur', '8px');
    } else if (settings.glassAppearance === 'frosted') {
      root.style.setProperty('--surface-bg', '#09090b');
      root.style.setProperty('--surface-card', 'rgba(28, 28, 35, 0.62)');
      root.style.setProperty('--surface-elevated', 'rgba(42, 42, 52, 0.72)');
      root.style.setProperty('--glass-blur', '28px');
    } else {
      root.style.setProperty('--surface-bg', '#09090b');
      root.style.setProperty('--surface-card', 'rgba(24, 24, 27, 0.74)');
      root.style.setProperty('--surface-elevated', 'rgba(36, 36, 42, 0.85)');
      root.style.setProperty('--glass-blur', '18px');
    }

    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    audioEngine.setCrossfadeSeconds(settings.crossfadeSeconds);
    audioEngine.setEqBands(settings.eqBands);
    audioEngine.setDolbyEnabled(settings.dolbyEnabled);
    audioEngine.setDolbyAtmosEnabled(settings.dolbyAtmosEnabled);
    audioEngine.setSpatialAudioEnabled(settings.spatialAudioEnabled);
    audioEngine.setGaplessEnabled(settings.gaplessEnabled);
  }, [settings]);

  // Persist local fallbacks
  useEffect(() => {
    if (!user) {
      localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(favorites));
      localStorage.setItem(STORAGE_KEYS.recents, JSON.stringify(recentlyPlayed));
      localStorage.setItem(STORAGE_KEYS.playlists, JSON.stringify(playlists));
    }
  }, [favorites, recentlyPlayed, playlists, user]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.notifications, JSON.stringify(notifications));
  }, [notifications]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.playlistMeta, JSON.stringify(playlistMeta));
    } catch {
      // ignore storage quota overflow
    }
  }, [playlistMeta]);

  // Initialize Firebase connection check, persistence, redirect completion & Auth subscription
  useEffect(() => {
    testConnection();
    initAuthPersistenceAndRedirect().catch((err) => {
      setAuthError(formatAuthFeedback(err));
    });

    const unsub = subscribeAuth(async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setAuthError(null);
        setSyncStatus('Syncing library...');
        try {
          const syncedSettings = await ensureUserProfile(firebaseUser, settingsRef.current);
          if (syncedSettings) {
            setSettings({ ...syncedSettings, splashMusicEnabled: true });
          }
          await mergeLocalLibraryToCloud(
            firebaseUser.uid,
            favoritesRef.current,
            recentsRef.current,
            playlistsRef.current
          );
          setSyncStatus('Cloud synced');
        } catch {
          setSyncStatus('Sync check error');
        }
      } else {
        setSyncStatus('Local storage mode');
      }
    });
    return unsub;
  }, []);

  // Firestore real-time listeners when authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    const onSyncErr = () => setSyncStatus('Sync check error');
    let isFirstCloudSettings = true;
    const unsubSettings = subscribeCloudSettings(user.uid, settingsRef, (cloudSettings) => {
      if (isFirstCloudSettings) {
        isFirstCloudSettings = false;
        setSettings({ ...cloudSettings, splashMusicEnabled: true });
      } else {
        setSettings(cloudSettings);
      }
    });
    const unsubFav = subscribeFavorites(user.uid, (items) => setFavorites(items), onSyncErr);
    const unsubRec = subscribeRecentlyPlayed(user.uid, (items) => setRecentlyPlayed(items), onSyncErr);
    const unsubPl = subscribePlaylists(user.uid, (lists) => setPlaylists(lists), onSyncErr);
    return () => {
      unsubSettings();
      unsubFav();
      unsubRec();
      unsubPl();
    };
  }, [authReady, user]);

  // Load offline tracks from IndexedDB
  const refreshOfflineTracks = useCallback(async () => {
    const recs = await getAllOfflineTracks();
    setOfflineRecords(recs.sort((a, b) => b.cachedAt - a.cachedAt));
  }, []);

  useEffect(() => {
    refreshOfflineTracks();
  }, [refreshOfflineTracks]);

  // Load Home Feed & Smart Recommendations
  const reloadHomeFeed = useCallback(async () => {
    setHomeLoading(true);
    try {
      const data = await fetchHomeFeed(settings.musicLanguages);
      setHomeData(data);
      const isEmpty =
        data.songs.length === 0 &&
        data.trending.length === 0 &&
        data.playlists.length === 0;
      if (isEmpty && typeof navigator !== 'undefined' && !navigator.onLine) {
        setNetworkStatus('offline');
        setNetworkDismissed(false);
      }
    } catch {
      setNetworkStatus(
        typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'unstable'
      );
      setNetworkDismissed(false);
    } finally {
      setHomeLoading(false);
    }
  }, [settings.musicLanguages]);

  useEffect(() => {
    let active = true;
    setHomeLoading(true);
    fetchHomeFeed(settings.musicLanguages)
      .then((data) => {
        if (!active) return;
        setHomeData(data);
        setHomeLoading(false);
        const isEmpty =
          data.songs.length === 0 &&
          data.trending.length === 0 &&
          data.playlists.length === 0;
        if (isEmpty && typeof navigator !== 'undefined' && !navigator.onLine) {
          setNetworkStatus('offline');
          setNetworkDismissed(false);
        }
      })
      .catch(() => {
        if (!active) return;
        setHomeLoading(false);
        setNetworkStatus(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'unstable'
        );
        setNetworkDismissed(false);
      });
    return () => {
      active = false;
    };
  }, [settings.musicLanguages]);

  // Website Network Status & Offline Notification Listeners
  useEffect(() => {
    const clearRestoredTimer = () => {
      if (restoredTimerRef.current !== null) {
        window.clearTimeout(restoredTimerRef.current);
        restoredTimerRef.current = null;
      }
    };

    const handleOffline = () => {
      clearRestoredTimer();
      setNetworkStatus('offline');
      setNetworkDismissed(false);
    };

    const handleOnline = () => {
      clearRestoredTimer();
      setNetworkStatus('restored');
      setNetworkDismissed(false);
      setOfflineRequestPrompt({ open: false });
      void reloadHomeFeed();
      restoredTimerRef.current = window.setTimeout(() => {
        setNetworkStatus('online');
      }, 3600);
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      clearRestoredTimer();
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [reloadHomeFeed]);

  const handleOpenOfflineLibrary = useCallback(() => {
    setActiveSection('offline');
    setFullPlayerOpen(false);
    setMenuOpen(false);
    setOpenCollection(null);
    setOfflineRequestPrompt({ open: false });
  }, []);

  const handleRetryConnection = useCallback(async () => {
    if (networkRetrying) return;
    setNetworkRetrying(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setNetworkStatus('offline');
        setNetworkDismissed(false);
        showToast('Still offline — check your Wi-Fi or mobile data.');
        return;
      }
      const res = await fetch(`${MUSIC_API_BASE_URL}/home`, { cache: 'no-store' });
      if (res.ok) {
        if (restoredTimerRef.current !== null) {
          window.clearTimeout(restoredTimerRef.current);
        }
        setNetworkStatus('restored');
        setNetworkDismissed(false);
        setOfflineRequestPrompt({ open: false });
        await reloadHomeFeed();
        restoredTimerRef.current = window.setTimeout(() => {
          setNetworkStatus('online');
        }, 3600);
      } else {
        setNetworkStatus('unstable');
        setNetworkDismissed(false);
      }
    } catch {
      setNetworkStatus(
        typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'unstable'
      );
      setNetworkDismissed(false);
    } finally {
      setNetworkRetrying(false);
    }
  }, [networkRetrying, reloadHomeFeed, showToast]);

  // Load New Releases for selected language & emit new track notifications
  useEffect(() => {
    let active = true;
    setNewReleasesLoading(true);
    fetchNewReleases(selectedLang).then((data) => {
      if (!active) return;
      setNewReleasesData(data);
      setNewReleasesLoading(false);

      if (settingsRef.current.notificationsEnabled && data.songs.length > 0) {
        const latest = data.songs[0];
        setNotifications((prev) => {
          if (prev.some((n) => n.id === `rel_${latest.id}`)) return prev;
          const nextNotif: AppNotification = {
            id: `rel_${latest.id}`,
            title: `New ${selectedLang.charAt(0).toUpperCase() + selectedLang.slice(1)} Release`,
            body: `${latest.title} — ${latest.artist}`,
            language: selectedLang,
            artwork: latest.artworkSmall || latest.artwork,
            timestamp: Date.now(),
            read: false,
          };
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            try {
              new Notification(nextNotif.title, {
                body: nextNotif.body,
                icon: nextNotif.artwork || BRAND_ASSETS.logo,
              });
            } catch {
              // ignore iframe notification errors
            }
          }
          return [nextNotif, ...prev].slice(0, 20);
        });
      }
    });
    return () => {
      active = false;
    };
  }, [selectedLang]);

  // Load Regional Playlists (Page 1) when Playlists section, language, or playlist search query changes
  useEffect(() => {
    if (activeSection !== 'playlists') return;
    let active = true;
    stopLoadAllRef.current = true;
    setLoadingAllRegional(false);
    const version = ++regionalFetchVersionRef.current;

    const loadInitialPlaylists = async () => {
      setRegionalPlaylistsLoading(true);
      const res = await fetchRegionalPlaylistsPage(playlistLanguage, 1, regionalPlaylistQuery);
      if (!active || regionalFetchVersionRef.current !== version) return;
      setRegionalPlaylists(res.playlists);
      setRegionalPlaylistsTotal(res.total);
      setRegionalPlaylistsPage(1);
      setRegionalPlaylistsHasMore(res.hasMore);
      setRegionalPlaylistsLoading(false);
    };

    loadInitialPlaylists();
    return () => {
      active = false;
      stopLoadAllRef.current = true;
    };
  }, [activeSection, playlistLanguage, regionalPlaylistQuery]);

  const handleLoadMoreRegionalPlaylists = useCallback(async () => {
    if (regionalPlaylistsLoading || regionalPlaylistsLoadingMore || !regionalPlaylistsHasMore) return;
    const version = regionalFetchVersionRef.current;
    const nextPage = regionalPlaylistsPage + 1;
    setRegionalPlaylistsLoadingMore(true);
    try {
      const res = await fetchRegionalPlaylistsPage(playlistLanguage, nextPage, regionalPlaylistQuery);
      if (regionalFetchVersionRef.current !== version) return;
      setRegionalPlaylists((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const added = res.playlists.filter((p) => !seen.has(p.id));
        return [...prev, ...added];
      });
      if (res.total > 0) setRegionalPlaylistsTotal(res.total);
      setRegionalPlaylistsPage(nextPage);
      setRegionalPlaylistsHasMore(res.hasMore && res.playlists.length > 0);
    } finally {
      setRegionalPlaylistsLoadingMore(false);
    }
  }, [
    regionalPlaylistsLoading,
    regionalPlaylistsLoadingMore,
    regionalPlaylistsHasMore,
    regionalPlaylistsPage,
    playlistLanguage,
    regionalPlaylistQuery,
  ]);

  const handleLoadAllRegionalPlaylists = useCallback(async () => {
    if (loadingAllRegional) {
      stopLoadAllRef.current = true;
      setLoadingAllRegional(false);
      return;
    }
    if (!regionalPlaylistsHasMore) return;

    const version = regionalFetchVersionRef.current;
    stopLoadAllRef.current = false;
    setLoadingAllRegional(true);
    let nextPage = regionalPlaylistsPage + 1;
    const seenIds = new Set(regionalPlaylists.map((p) => p.id));
    let emptyStreak = 0;

    try {
      while (!stopLoadAllRef.current && regionalFetchVersionRef.current === version) {
        const res = await fetchRegionalPlaylistsPage(playlistLanguage, nextPage, regionalPlaylistQuery);
        if (stopLoadAllRef.current || regionalFetchVersionRef.current !== version) break;
        if (res.playlists.length === 0) {
          setRegionalPlaylistsHasMore(false);
          break;
        }
        const added: AlbumSummary[] = [];
        for (const item of res.playlists) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            added.push(item);
          }
        }
        if (added.length > 0) {
          emptyStreak = 0;
          setRegionalPlaylists((prev) => {
            const prevIds = new Set(prev.map((p) => p.id));
            return [...prev, ...added.filter((p) => !prevIds.has(p.id))];
          });
        } else {
          emptyStreak += 1;
        }
        if (res.total > 0) setRegionalPlaylistsTotal(res.total);
        setRegionalPlaylistsPage(nextPage);
        setRegionalPlaylistsHasMore(res.hasMore);
        if (!res.hasMore || emptyStreak >= 2) {
          setRegionalPlaylistsHasMore(false);
          break;
        }
        nextPage += 1;
      }
    } finally {
      setLoadingAllRegional(false);
    }
  }, [
    loadingAllRegional,
    regionalPlaylistsHasMore,
    regionalPlaylistsPage,
    regionalPlaylists,
    playlistLanguage,
    regionalPlaylistQuery,
  ]);

  // Infinite scroll trigger for regional playlists grid
  useEffect(() => {
    if (
      activeSection !== 'playlists' ||
      selectedPlaylistId ||
      !regionalPlaylistsHasMore ||
      regionalPlaylistsLoading ||
      regionalPlaylistsLoadingMore ||
      loadingAllRegional
    ) {
      return;
    }
    const sentinel = regionalLoadMoreSentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          handleLoadMoreRegionalPlaylists();
        }
      },
      { rootMargin: '320px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    activeSection,
    selectedPlaylistId,
    regionalPlaylistsHasMore,
    regionalPlaylistsLoading,
    regionalPlaylistsLoadingMore,
    loadingAllRegional,
    handleLoadMoreRegionalPlaylists,
  ]);

  const loadLyricsForTrack = useCallback(
    (trackToLoad: Track, customQuery?: { title?: string; artist?: string }) => {
      const reqId = ++lyricsRequestIdRef.current;
      setLyrics({ synced: [], plain: [], source: 'none' });
      setLyricsLoading(true);
      fetchTrackLyrics(trackToLoad, customQuery)
        .then((lrc) => {
          if (lyricsRequestIdRef.current !== reqId) return;
          if (currentTrackRef.current && currentTrackRef.current.id !== trackToLoad.id) return;
          setLyrics(lrc);
        })
        .catch(() => {
          if (lyricsRequestIdRef.current === reqId) {
            setLyrics({ synced: [], plain: [], source: 'none' });
          }
        })
        .finally(() => {
          if (lyricsRequestIdRef.current === reqId) {
            setLyricsLoading(false);
          }
        });
    },
    []
  );

  const loadVideoForTrack = useCallback(
    async (trackToLoad: Track, fallbackToAudioOnMiss = false): Promise<MusicVideoMatch> => {
      const reqId = ++videoRequestIdRef.current;
      setVideoMatch(null);
      setVideoLoading(true);
      try {
        const match = await resolveTrackMusicVideo(trackToLoad);
        if (videoRequestIdRef.current !== reqId) return match;
        if (currentTrackRef.current && currentTrackRef.current.id !== trackToLoad.id) return match;
        setVideoMatch(match);

        if (!match.available && (fallbackToAudioOnMiss || mediaModeRef.current === 'video')) {
          const resumeSec = currentTimeRef.current;
          const shouldPlay = isPlayingRef.current;
          mediaModeRef.current = 'audio';
          setMediaMode('audio');
          audioEngine.unlock();
          audioEngine.syncPositionAndPlay(resumeSec, shouldPlay).catch(() => {});
          showToast(match.reason || 'Music video unavailable — continuing audio playback.');
        }
        return match;
      } catch {
        const fail: MusicVideoMatch = { available: false, reason: 'Could not load music video.' };
        if (videoRequestIdRef.current === reqId) {
          setVideoMatch(fail);
          if (fallbackToAudioOnMiss || mediaModeRef.current === 'video') {
            const resumeSec = currentTimeRef.current;
            const shouldPlay = isPlayingRef.current;
            mediaModeRef.current = 'audio';
            setMediaMode('audio');
            audioEngine.unlock();
            audioEngine.syncPositionAndPlay(resumeSec, shouldPlay).catch(() => {});
            showToast(fail.reason || 'Music video unavailable — continuing audio playback.');
          }
        }
        return fail;
      } finally {
        if (videoRequestIdRef.current === reqId) {
          setVideoLoading(false);
        }
      }
    },
    [showToast]
  );

  const handleSelectMediaMode = useCallback(
    (nextMode: PlayerMediaMode) => {
      const curTrack = currentTrackRef.current;
      if (!curTrack) return;

      if (nextMode === 'video') {
        if (!(settingsRef.current.musicVideoModeEnabled ?? true)) {
          showToast('Enable Music Video Mode in Settings first.');
          return;
        }
        if (curTrack.isLocal) {
          showToast('Music videos are only available for streaming tracks.');
          return;
        }
        if (mediaModeRef.current === 'video') {
          setFullPlayerOpen(true);
          return;
        }

        const pos = audioEngine.getPosition();
        const syncSec = Number.isFinite(pos.position) ? pos.position : currentTimeRef.current;
        const wasPlaying = isPlayingRef.current;

        // Immediately switch reference & pause audio so there is never double sound
        mediaModeRef.current = 'video';
        audioEngine.togglePlay(false).catch(() => {});
        setVideoInitialSeekSec(syncSec);
        setIsPlaying(wasPlaying);
        setMediaMode('video');
        setFullPlayerOpen(true);

        if (videoMatch && videoMatch.available) {
          return;
        }
        if (videoMatch && !videoMatch.available) {
          mediaModeRef.current = 'audio';
          setMediaMode('audio');
          audioEngine.unlock();
          audioEngine.syncPositionAndPlay(syncSec, wasPlaying).catch(() => {});
          showToast(videoMatch.reason || 'Official music video unavailable — continuing audio.');
          return;
        }
        loadVideoForTrack(curTrack, true);
        return;
      }

      // Switching back from VIDEO -> AUDIO
      if (mediaModeRef.current === 'audio') return;
      const vPos = videoPlayerRef.current?.getPosition();
      const syncSec =
        vPos && Number.isFinite(vPos.position) && vPos.position >= 0
          ? vPos.position
          : currentTimeRef.current;
      const shouldPlay = isPlayingRef.current;

      mediaModeRef.current = 'audio';
      setMediaMode('audio');
      audioEngine.unlock();
      audioEngine.syncPositionAndPlay(syncSec, shouldPlay).catch(() => {});
    },
    [videoMatch, loadVideoForTrack, showToast]
  );

  const handleVideoUnavailable = useCallback(
    (reason: string) => {
      const vPos = videoPlayerRef.current?.getPosition();
      const syncSec =
        vPos && Number.isFinite(vPos.position) && vPos.position > 0
          ? vPos.position
          : currentTimeRef.current;
      const shouldPlay = isPlayingRef.current;

      setVideoMatch((prev) => (prev ? { ...prev, available: false, reason } : { available: false, reason }));
      mediaModeRef.current = 'audio';
      setMediaMode('audio');
      audioEngine.unlock();
      audioEngine.syncPositionAndPlay(syncSec, shouldPlay).catch(() => {});
      showToast(reason);
    },
    [showToast]
  );

  const handleUnifiedTogglePlay = useCallback(() => {
    const next = !isPlayingRef.current;
    if (next) {
      splashAudio.stop(true);
    }
    if (mediaModeRef.current === 'video') {
      setIsPlaying(next);
      videoPlayerRef.current?.setPlaying(next);
    } else {
      audioEngine.togglePlay().catch(() => {});
    }
  }, []);

  const handleUnifiedSeek = useCallback((sec: number) => {
    if (mediaModeRef.current === 'video') {
      videoPlayerRef.current?.seek(sec);
      setCurrentTime(sec);
    } else {
      audioEngine.seek(sec);
    }
  }, []);

  // Automatically return to audio mode if user disables Music Video Mode in Settings
  useEffect(() => {
    if (!(settings.musicVideoModeEnabled ?? true) && mediaMode === 'video') {
      handleSelectMediaMode('audio');
    }
  }, [settings.musicVideoModeEnabled, mediaMode, handleSelectMediaMode]);

  // Play track core function
  const playTrack = useCallback(
    async (rawTrack: Track, nextQueue?: Track[], withCrossfade = false) => {
      splashAudio.stop(true);
      setShowSplash(false);
      audioEngine.unlock();
      if (nextQueue && nextQueue.length > 0) {
        setQueue(nextQueue);
      } else if (queueRef.current.length === 0) {
        setQueue([rawTrack]);
      }

      // Prefer offline cached blob first so cached & local tracks play instantly offline
      const offlineBlobUrl = await getOfflineTrackBlobUrl(rawTrack.id);
      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (!offlineBlobUrl && !rawTrack.isLocal && !isOnline) {
        setNetworkStatus('offline');
        setNetworkDismissed(false);
        setOfflineRequestPrompt({
          open: true,
          reason: `"${rawTrack.title}" requires an internet connection because it is not cached in your Offline & Lossless Library yet.`,
        });
        return;
      }

      const resolved = offlineBlobUrl || rawTrack.isLocal
        ? rawTrack
        : await ensureTrackStreamable(rawTrack);
      const playableTrack: Track = offlineBlobUrl
        ? { ...resolved, streamUrls: { ...resolved.streamUrls, localBlobUrl: offlineBlobUrl } }
        : resolved;

      const streamUrl = getBestStreamUrl(playableTrack, settingsRef.current.streamingQuality);
      if (!streamUrl) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setNetworkStatus('offline');
          setNetworkDismissed(false);
          setOfflineRequestPrompt({
            open: true,
            reason: `"${rawTrack.title}" cannot stream offline. Open your Offline & Lossless Library to listen to cached or local files.`,
          });
        } else {
          showToast('No audio stream available for this item.');
        }
        return;
      }

      const stayInVideoMode =
        mediaModeRef.current === 'video' &&
        (settingsRef.current.musicVideoModeEnabled ?? true) &&
        !playableTrack.isLocal;

      if (!stayInVideoMode && mediaModeRef.current === 'video') {
        mediaModeRef.current = 'audio';
        setMediaMode('audio');
      }

      setCurrentTrack(playableTrack);
      setCurrentTime(0);
      setVideoInitialSeekSec(0);
      setDuration(playableTrack.duration || 0);
      if (settingsRef.current.autoFullScreen) {
        setFullPlayerOpen(true);
      }

      if (stayInVideoMode) {
        audioEngine.preparePausedUrl(streamUrl);
        setIsPlaying(true);
      } else {
        try {
          await audioEngine.playUrl(streamUrl, withCrossfade);
        } catch {
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setNetworkStatus('offline');
            setNetworkDismissed(false);
            setOfflineRequestPrompt({
              open: true,
              reason: 'Connection lost during playback. Open your Offline & Lossless Library to play saved tracks.',
            });
          } else {
            showToast('Playback blocked or stream unavailable — tap Play again.');
          }
        }
      }

      // Dynamic artwork check via iTunes Search API if artwork missing
      if (!playableTrack.artwork) {
        fetchDynamicArtwork(playableTrack.title, playableTrack.artist).then((art) => {
          if (art) {
            setCurrentTrack((prev) => (prev && prev.id === playableTrack.id ? { ...prev, artwork: art } : prev));
          }
        });
      }

      // Update Recently Played
      setRecentlyPlayed((prev) => [playableTrack, ...prev.filter((t) => t.id !== playableTrack.id)].slice(0, 50));
      if (user) {
        recordCloudRecentTrack(user.uid, playableTrack).catch(() => {});
      }

      // Fetch lyrics + smart recommendations in background
      loadLyricsForTrack(playableTrack);

      if ((settingsRef.current.musicVideoModeEnabled ?? true) && !playableTrack.isLocal) {
        loadVideoForTrack(playableTrack, stayInVideoMode);
      } else {
        setVideoMatch(null);
        setVideoLoading(false);
      }

      if (!playableTrack.isLocal) {
        fetchSmartRecommendations(playableTrack.id).then((recs) => {
          if (recs.length > 0) setRecommendations(recs);
        });
      }
    },
    [user, showToast, loadLyricsForTrack, loadVideoForTrack]
  );

  useEffect(() => {
    audioEngine.setRepeatOne(repeatMode === 'one');
  }, [repeatMode]);

  const playNext = useCallback(
    (withCrossfade = false) => {
      const q = queueRef.current;
      const cur = currentTrackRef.current;
      if (q.length === 0) {
        if ((repeatModeRef.current === 'all' || repeatModeRef.current === 'one') && cur) {
          playTrack(cur, [cur], withCrossfade);
        }
        return;
      }

      const curIdx = cur ? q.findIndex((t) => t.id === cur.id) : -1;
      let nextIdx = curIdx + 1;

      if (shuffleRef.current && q.length > 1) {
        do {
          nextIdx = Math.floor(Math.random() * q.length);
        } while (nextIdx === curIdx);
      } else if (nextIdx >= q.length) {
        if (repeatModeRef.current === 'all' || repeatModeRef.current === 'one') {
          nextIdx = 0;
        } else {
          setIsPlaying(false);
          return;
        }
      }

      playTrack(q[nextIdx], undefined, withCrossfade);
    },
    [playTrack]
  );

  const handleTrackEnded = useCallback(
    async (withCrossfade = false) => {
      const cur = currentTrackRef.current;
      if (repeatModeRef.current === 'one' && cur) {
        if (mediaModeRef.current === 'video') {
          videoPlayerRef.current?.seek(0);
          videoPlayerRef.current?.setPlaying(true);
          setCurrentTime(0);
          setIsPlaying(true);
          syncMediaSessionPosition(0, cur.duration || 0, true);
        } else {
          const restarted = await audioEngine.restartCurrentTrack();
          setCurrentTime(0);
          if (restarted) {
            setIsPlaying(true);
            const pos = audioEngine.getPosition();
            if (pos.duration > 0) {
              syncMediaSessionPosition(0, pos.duration, true);
            }
          } else {
            playTrack(cur, undefined, false);
          }
        }
        return;
      }
      playNext(withCrossfade);
    },
    [playNext, playTrack]
  );

  const playPrev = useCallback(() => {
    const q = queueRef.current;
    const cur = currentTrackRef.current;
    if (q.length === 0) return;
    if (currentTimeRef.current > 4) {
      if (mediaModeRef.current === 'video') {
        videoPlayerRef.current?.seek(0);
        setCurrentTime(0);
      } else {
        audioEngine.seek(0);
      }
      return;
    }
    const curIdx = cur ? q.findIndex((t) => t.id === cur.id) : 0;
    const prevIdx = curIdx <= 0 ? q.length - 1 : curIdx - 1;
    playTrack(q[prevIdx], undefined, false);
  }, [playTrack]);

  const playNextRef = useRef(playNext);
  const playPrevRef = useRef(playPrev);
  useEffect(() => {
    playNextRef.current = playNext;
    playPrevRef.current = playPrev;
  }, [playNext, playPrev]);

  // Standby-deck Gapless preload for next queued track when crossfade is off
  useEffect(() => {
    if (!currentTrack || !settings.gaplessEnabled || settings.crossfadeSeconds > 0 || shuffle) {
      return;
    }
    if (repeatMode === 'one') {
      const url = getBestStreamUrl(currentTrack, settings.streamingQuality);
      if (url) audioEngine.preloadNextUrl(url);
      return;
    }
    const curIdx = queue.findIndex((t) => t.id === currentTrack.id);
    if (curIdx < 0) return;
    let nextIdx = curIdx + 1;
    if (nextIdx >= queue.length) {
      if (repeatMode === 'all' && queue.length > 0) nextIdx = 0;
      else return;
    }
    const nextTrack = queue[nextIdx];
    if (!nextTrack) return;

    let cancelled = false;
    (async () => {
      try {
        const resolved = await ensureTrackStreamable(nextTrack);
        const offlineUrl = await getOfflineTrackBlobUrl(resolved.id);
        const targetTrack: Track = offlineUrl
          ? { ...resolved, streamUrls: { ...resolved.streamUrls, localBlobUrl: offlineUrl } }
          : resolved;
        const nextUrl = getBestStreamUrl(targetTrack, settings.streamingQuality);
        if (!cancelled && nextUrl) {
          audioEngine.preloadNextUrl(nextUrl);
        }
      } catch {
        // Ignore background preload failures
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    currentTrack,
    queue,
    repeatMode,
    shuffle,
    settings.gaplessEnabled,
    settings.crossfadeSeconds,
    settings.streamingQuality,
  ]);

  // Wire audio engine callbacks (suppressed during Video Mode to avoid state conflicts)
  useEffect(() => {
    audioEngine.setCallbacks({
      onTimeUpdate: (cur, dur) => {
        if (mediaModeRef.current === 'video') return;
        setCurrentTime(cur);
        if (dur > 0) {
          setDuration(dur);
          syncMediaSessionPosition(cur, dur);
        }
      },
      onEnded: () => {
        if (mediaModeRef.current === 'video') return;
        handleTrackEnded(false);
      },
      onCrossfadeTrigger: () => {
        if (mediaModeRef.current === 'video') return;
        handleTrackEnded(true);
      },
      onPlayStateChange: (playing) => {
        if (mediaModeRef.current === 'video') return;
        setIsPlaying(playing);
        syncMediaSessionPlaybackState(playing, Boolean(currentTrackRef.current));
        const pos = audioEngine.getPosition();
        if (pos.duration > 0) {
          syncMediaSessionPosition(pos.position, pos.duration, true);
        }
      },
      onError: (msg) => {
        if (mediaModeRef.current === 'video') return;
        showToast(msg);
      },
    });
  }, [handleTrackEnded, showToast]);

  // Sync OS Notification / Lock-Screen / Tab Media Session Metadata & State
  useEffect(() => {
    syncMediaSessionMetadata(currentTrack);
    syncMediaSessionPlaybackState(isPlaying, Boolean(currentTrack));
    if (currentTrack) {
      const pos =
        mediaModeRef.current === 'video'
          ? videoPlayerRef.current?.getPosition() || { position: currentTimeRef.current, duration: currentTrack.duration || 0 }
          : audioEngine.getPosition();
      const dur = pos.duration || currentTrack.duration || 0;
      if (dur > 0) {
        syncMediaSessionPosition(pos.position, dur, true);
      }
    }
  }, [currentTrack, isPlaying]);

  // Sync Floating Tab Mini-Player (Document Picture-in-Picture)
  useEffect(() => {
    floatingMiniPlayer.setCallbacks({
      onTogglePlay: () => {
        if (mediaModeRef.current === 'video') {
          const next = !isPlayingRef.current;
          setIsPlaying(next);
          videoPlayerRef.current?.setPlaying(next);
        } else {
          audioEngine.togglePlay().catch(() => {});
        }
      },
      onPrev: () => playPrevRef.current(),
      onNext: () => playNextRef.current(false),
      onSeek: (sec) => {
        if (mediaModeRef.current === 'video') {
          videoPlayerRef.current?.seek(sec);
          setCurrentTime(sec);
        } else {
          const res = audioEngine.seek(sec);
          setCurrentTime(res.position);
          if (res.duration > 0) syncMediaSessionPosition(res.position, res.duration, true);
        }
      },
    });
  }, []);

  useEffect(() => {
    floatingMiniPlayer.update({
      track: currentTrack,
      isPlaying,
      currentTime,
      duration,
    });
  }, [currentTrack, isPlaying, currentTime, duration]);

  // Register Media Session controls for Mobile Notification Shade, iOS Lock Screen & Browser Tabs
  useEffect(() => {
    const unregister = registerMediaSessionHandlers({
      onPlay: () => {
        if (mediaModeRef.current === 'video') {
          setIsPlaying(true);
          videoPlayerRef.current?.setPlaying(true);
        } else {
          audioEngine.togglePlay(true).catch(() => {});
        }
      },
      onPause: () => {
        if (mediaModeRef.current === 'video') {
          setIsPlaying(false);
          videoPlayerRef.current?.setPlaying(false);
        } else {
          audioEngine.togglePlay(false).catch(() => {});
        }
      },
      onPreviousTrack: () => playPrevRef.current(),
      onNextTrack: () => playNextRef.current(false),
      onSeekTo: (seekTime) => {
        if (mediaModeRef.current === 'video') {
          videoPlayerRef.current?.seek(seekTime);
          setCurrentTime(seekTime);
        } else {
          const res = audioEngine.seek(seekTime);
          setCurrentTime(res.position);
          if (res.duration > 0) syncMediaSessionPosition(res.position, res.duration, true);
        }
      },
      onSeekBackward: (offsetSec) => {
        if (mediaModeRef.current === 'video') {
          const target = Math.max(0, currentTimeRef.current - offsetSec);
          videoPlayerRef.current?.seek(target);
          setCurrentTime(target);
        } else {
          const res = audioEngine.seekBy(-offsetSec);
          setCurrentTime(res.position);
          if (res.duration > 0) syncMediaSessionPosition(res.position, res.duration, true);
        }
      },
      onSeekForward: (offsetSec) => {
        if (mediaModeRef.current === 'video') {
          const target = currentTimeRef.current + offsetSec;
          videoPlayerRef.current?.seek(target);
          setCurrentTime(target);
        } else {
          const res = audioEngine.seekBy(offsetSec);
          setCurrentTime(res.position);
          if (res.duration > 0) syncMediaSessionPosition(res.position, res.duration, true);
        }
      },
      onStop: () => {
        if (mediaModeRef.current === 'video') {
          videoPlayerRef.current?.setPlaying(false);
          videoPlayerRef.current?.seek(0);
          setIsPlaying(false);
        } else {
          audioEngine.togglePlay(false).catch(() => {});
          audioEngine.seek(0);
        }
        setCurrentTime(0);
        syncMediaSessionPlaybackState(false, Boolean(currentTrackRef.current));
      },
    });

    const handleVisibilityChange = () => {
      audioEngine.handleAppVisibilityChange();
      if (document.visibilityState === 'visible' && currentTrackRef.current) {
        syncMediaSessionMetadata(currentTrackRef.current);
        const pos =
          mediaModeRef.current === 'video'
            ? videoPlayerRef.current?.getPosition() || { position: currentTimeRef.current, duration: currentTrackRef.current.duration || 0 }
            : audioEngine.getPosition();
        if (pos.duration > 0) {
          syncMediaSessionPosition(pos.position, pos.duration, true);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      unregister();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Sleep Timer Countdown & Smooth Fade-Out
  useEffect(() => {
    if (sleepRemainingSec === null) return;
    if (sleepRemainingSec <= 0) {
      audioEngine.togglePlay(false);
      if (mediaModeRef.current === 'video') {
        videoPlayerRef.current?.setPlaying(false);
        setIsPlaying(false);
      }
      audioEngine.fadeVolumeForSleep(1);
      setSleepRemainingSec(null);
      showToast('Sleep timer finished — playback paused.');
      return;
    }

    if (sleepRemainingSec <= 8) {
      audioEngine.fadeVolumeForSleep(sleepRemainingSec / 8);
    }

    const timer = setTimeout(() => {
      setSleepRemainingSec((s) => (s !== null ? s - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [sleepRemainingSec, showToast]);

  const handleUpdateSettings = useCallback(
    (partial: Partial<UserSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...partial };
        if (user) {
          if (settingsSaveTimerRef.current) {
            clearTimeout(settingsSaveTimerRef.current);
          }
          setSyncStatus('Syncing settings...');
          settingsSaveTimerRef.current = setTimeout(() => {
            saveCloudSettings(user.uid, next)
              .then(() => setSyncStatus('Cloud synced'))
              .catch(() => setSyncStatus('Sync check error'));
          }, 350);
        }
        return next;
      });
    },
    [user]
  );

  const likedIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);
  const offlineIds = useMemo(() => new Set(offlineRecords.map((r) => r.id)), [offlineRecords]);

  const handleToggleLike = useCallback(
    async (track: Track) => {
      const isLiked = likedIds.has(track.id);
      setFavorites((prev) =>
        isLiked ? prev.filter((t) => t.id !== track.id) : [track, ...prev]
      );
      if (user) {
        await toggleCloudFavorite(user.uid, track, isLiked);
      }
      showToast(isLiked ? 'Removed from Favorites' : 'Added to Favorites');
    },
    [likedIds, user, showToast]
  );

  const handleDownloadTrack = useCallback(
    async (rawTrack: Track) => {
      if (downloadingIds.has(rawTrack.id)) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine && !offlineIds.has(rawTrack.id)) {
        setNetworkStatus('offline');
        setNetworkDismissed(false);
        setOfflineRequestPrompt({
          open: true,
          reason: `Cannot download "${rawTrack.title}" while offline. Open your Offline & Lossless Library to play already-cached tracks or import local FLAC/WAV files.`,
        });
        return;
      }
      const dlQuality: DownloadQuality = settings.downloadQuality || 'mp3-320';
      const dlOpt =
        DOWNLOAD_QUALITY_OPTIONS.find((o) => o.id === dlQuality) ||
        DOWNLOAD_QUALITY_OPTIONS.find((o) => o.id === 'mp3-320')!;
      const fmtLabel = dlQuality === 'flac' ? 'FLAC' : dlQuality === 'alac' ? 'ALAC' : 'MP3';

      setDownloadingIds((prev) => new Set(prev).add(rawTrack.id));
      setDownloadStat({
        trackId: rawTrack.id,
        track: rawTrack,
        phase: 'fetching',
        loadedBytes: 0,
        totalBytes: 0,
        fileSizeBits: 0,
        speedBps: 0,
        downloadTimeSec: null,
        remainingTimeSec: null,
        progressPct: 0,
        elapsedSec: 0,
        hasCover: Boolean(rawTrack.artwork),
        formatLabel: fmtLabel,
        qualityLabel: dlOpt.label,
      });
      try {
        const track = await enrichTrackMetadataForDownload(rawTrack);
        setDownloadStat((prev) =>
          prev && prev.trackId === rawTrack.id
            ? { ...prev, track, hasCover: Boolean(track.artwork) }
            : prev
        );
        const alreadyOffline = offlineIds.has(track.id);
        const savedRecord = await saveTrackOffline(track, dlQuality, true, setDownloadStat);
        await refreshOfflineTracks();
        const brandedTitle = formatBrandedTrackTitle(track.title);
        const savedFile = savedRecord.exportedFileName || `${brandedTitle}.${dlOpt.ext}`;
        showToast(
          alreadyOffline
            ? `Saved "${savedFile}" (${dlOpt.label})`
            : `"${savedFile}" saved (${dlOpt.label}) & cached offline`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Download failed';
        setDownloadStat((prev) =>
          prev
            ? { ...prev, phase: 'error', errorMessage: msg }
            : {
                trackId: rawTrack.id,
                track: rawTrack,
                phase: 'error',
                loadedBytes: 0,
                totalBytes: 0,
                fileSizeBits: 0,
                speedBps: 0,
                downloadTimeSec: null,
                remainingTimeSec: null,
                progressPct: 0,
                elapsedSec: 0,
                hasCover: false,
                formatLabel: fmtLabel,
                qualityLabel: dlOpt.label,
                errorMessage: msg,
              }
        );
        showToast(msg);
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(rawTrack.id);
          return next;
        });
      }
    },
    [downloadingIds, offlineIds, settings.downloadQuality, refreshOfflineTracks, showToast]
  );

  const handleShareTrack = useCallback(
    async (track: Track) => {
      const shareText = `Listen to ${track.title} by ${track.artist} on Dreamly5`;
      try {
        if (navigator.share) {
          await navigator.share({
            title: track.title,
            text: shareText,
            url: window.location.href,
          });
        } else {
          await navigator.clipboard.writeText(`${shareText} — ${window.location.href}`);
          showToast('Track link copied to clipboard');
        }
      } catch {
        // user cancelled share
      }
    },
    [showToast]
  );

  const handleAddToExistingPlaylist = async (playlistId: string, track: Track) => {
    const target = playlists.find((p) => p.id === playlistId);
    if (!target) return;
    if (target.tracks.some((t) => t.id === track.id)) {
      showToast('Track is already in that playlist');
      return;
    }
    setPlaylists((prev) =>
      prev.map((p) =>
        p.id === playlistId
          ? {
              ...p,
              tracks: [...p.tracks, track],
              songCount: p.tracks.length + 1,
              coverUrl: p.coverUrl || track.artwork,
            }
          : p
      )
    );
    if (user) {
      await addTrackToCloudPlaylist(user.uid, target, track);
    }
    showToast(`Added to "${target.name}"`);
  };

  const handleCreatePlaylist = async (
    nameOrPayload: string | CreatePlaylistPayload,
    initialTrack?: Track
  ) => {
    const id = `pl_${Date.now()}`;
    const isPayload = typeof nameOrPayload !== 'string';
    const name = isPayload ? nameOrPayload.name : nameOrPayload;
    const tracks = isPayload ? nameOrPayload.tracks : initialTrack ? [initialTrack] : [];
    const description = isPayload ? nameOrPayload.description : 'Personal collection';
    const coverUrl =
      (isPayload ? nameOrPayload.coverUrl : initialTrack?.artwork) || BRAND_ASSETS.playlistNights;
    const coverMode = isPayload ? nameOrPayload.coverMode : 'auto-collage';
    const customCoverDataUrl = isPayload ? nameOrPayload.customCoverDataUrl : undefined;
    const language = isPayload ? nameOrPayload.language : playlistLanguage;

    const newPl: UserPlaylist = {
      id,
      name,
      description,
      coverUrl,
      customCoverDataUrl,
      coverMode,
      language,
      source: 'custom',
      songCount: tracks.length,
      tracks,
      updatedAt: Date.now(),
    };

    setPlaylistMeta((prev) => ({
      ...prev,
      [id]: {
        customCoverDataUrl,
        coverMode,
        language,
      },
    }));
    setPlaylists((prev) => [newPl, ...prev]);
    if (user) {
      await createCloudPlaylist(user.uid, newPl);
    }
    showToast(`Created playlist "${name}" (${tracks.length} tracks)`);
  };

  const handleSaveCuratedPlaylist = async (summary: AlbumSummary) => {
    if (savingCuratedId) return;
    setSavingCuratedId(summary.id);
    try {
      const res = await fetchPlaylistTracks(summary.id);
      const id = `pl_curated_${Date.now()}`;
      const langTag = (summary.language?.toLowerCase() || playlistLanguage) as RegionalLanguage | 'all';
      const newPl: UserPlaylist = {
        id,
        name: summary.name,
        description: summary.subtitle || 'Saved regional playlist',
        coverUrl: summary.artwork || res.tracks[0]?.artwork || BRAND_ASSETS.playlistNights,
        coverMode: 'auto-collage',
        language: langTag,
        source: 'saved',
        songCount: res.tracks.length,
        tracks: res.tracks,
        updatedAt: Date.now(),
      };
      setPlaylistMeta((prev) => ({
        ...prev,
        [id]: { coverMode: 'auto-collage', language: langTag },
      }));
      setPlaylists((prev) => [newPl, ...prev]);
      if (user) {
        await createCloudPlaylist(user.uid, newPl);
      }
      showToast(`Saved "${summary.name}" to Your Playlists`);
    } finally {
      setSavingCuratedId(null);
    }
  };

  const handleSaveImportedPlaylist = async (pl: UserPlaylist) => {
    setPlaylists((prev) => [pl, ...prev]);
    if (user) {
      await createCloudPlaylist(user.uid, pl);
    }
    showToast(`Synced "${pl.name}"`);
  };

  const handleOpenSummary = async (summary: AlbumSummary) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setNetworkStatus('offline');
      setNetworkDismissed(false);
      setOfflineRequestPrompt({
        open: true,
        reason: `"${summary.name}" cannot load without an internet connection. Open your Offline & Lossless Library to play saved tracks or local audio files.`,
      });
      return;
    }
    if (summary.type === 'song') {
      const song = await fetchSongById(summary.id);
      if (song) {
        playTrack(song, [song]);
      }
      return;
    }
    setOpenCollection(summary);
    setCollectionLoading(true);
    setCollectionTracks([]);
    const res =
      summary.type === 'playlist'
        ? await fetchPlaylistTracks(summary.id)
        : await fetchAlbumTracks(summary.id);
    if (res.info) setOpenCollection(res.info);
    setCollectionTracks(res.tracks);
    setCollectionLoading(false);
  };

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!searchQuery.trim()) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setNetworkStatus('offline');
      setNetworkDismissed(false);
      setOfflineRequestPrompt({
        open: true,
        reason: `Online search for "${searchQuery.trim()}" requires an internet connection. Open your Offline & Lossless Library to listen offline.`,
      });
      return;
    }
    setActiveSection('discover');
    setMenuOpen(false);
    setSearching(true);
    try {
      const [songs, albums, pls] = await Promise.all([
        searchSongs(searchQuery, 30),
        searchAlbums(searchQuery, 20),
        searchPlaylists(searchQuery, 40),
      ]);
      setSearchResults({ songs, albums, playlists: pls });
    } catch {
      setNetworkStatus(
        typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'unstable'
      );
      setNetworkDismissed(false);
    } finally {
      setSearching(false);
    }
  };

  const handleImportLocalAudioFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    let imported = 0;
    for (const file of Array.from(files)) {
      await importLocalLosslessFile(file);
      imported++;
    }
    await refreshOfflineTracks();
    showToast(`Imported ${imported} lossless/local audio file${imported > 1 ? 's' : ''}`);
  };

  const qualityLabel =
    STREAMING_QUALITY_OPTIONS.find((q) => q.id === settings.streamingQuality)?.bitrateLabel ||
    '320 kbps AAC';

  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const enrichedPlaylists = useMemo(
    () =>
      playlists.map((pl) => {
        const meta = playlistMeta[pl.id];
        return meta
          ? {
              ...pl,
              customCoverDataUrl: pl.customCoverDataUrl || meta.customCoverDataUrl,
              coverMode: pl.coverMode || meta.coverMode,
              language: pl.language || meta.language,
            }
          : pl;
      }),
    [playlists, playlistMeta]
  );

  const selectedPlaylist = enrichedPlaylists.find((p) => p.id === selectedPlaylistId) || null;

  const filteredUserPlaylists = useMemo(() => {
    if (playlistLanguage === 'all') return enrichedPlaylists;
    return enrichedPlaylists.filter((pl) => {
      if (pl.language === playlistLanguage) return true;
      return pl.tracks.some((t) => t.language?.toLowerCase() === playlistLanguage);
    });
  }, [enrichedPlaylists, playlistLanguage]);

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[var(--surface-bg)] text-zinc-100 flex">
        {/* Sliding Navigation Menu */}
        <SlidingMenu
          isOpen={menuOpen}
          onClose={() => setMenuOpen(false)}
          activeSection={activeSection}
          onSelectSection={(sec) => {
            if (
              typeof navigator !== 'undefined' &&
              !navigator.onLine &&
              (sec === 'live-tv' || sec === 'spotify-import')
            ) {
              setNetworkStatus('offline');
              setNetworkDismissed(false);
              setOfflineRequestPrompt({
                open: true,
                reason: `${sec === 'live-tv' ? 'Live TV streaming' : 'Spotify Playlist Import'} requires an active internet connection. Open your Offline & Lossless Library instead.`,
              });
              return;
            }
            setActiveSection(sec);
          }}
          playlistLanguage={playlistLanguage}
          onSelectPlaylistLanguage={(lang) => {
            setPlaylistLanguage(lang);
            setSelectedPlaylistId(null);
          }}
          onOpenCreatePlaylist={() => setCreatePlaylistOpen(true)}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onSearchSubmit={handleSearch}
          userDisplayName={user?.displayName}
          userPhotoUrl={user?.photoURL}
          offlineCount={offlineRecords.length}
          wakeLockActive={activeSection === 'live-tv' && wakeLockStatus === 'Active'}
          dolbyEnabled={settings.dolbyEnabled}
          dolbyAtmosEnabled={settings.dolbyAtmosEnabled}
          spatialAudioEnabled={settings.spatialAudioEnabled}
          streamingQuality={settings.streamingQuality}
          downloadQuality={settings.downloadQuality || 'mp3-320'}
          onToggleDolby={() => {
            audioEngine.unlock();
            const nextVal = !settings.dolbyEnabled;
            audioEngine.setDolbyEnabled(nextVal);
            handleUpdateSettings({ dolbyEnabled: nextVal });
            showToast(`Dolby Audio ${nextVal ? 'ON' : 'OFF'}`);
          }}
          onToggleDolbyAtmos={() => {
            audioEngine.unlock();
            const nextVal = !settings.dolbyAtmosEnabled;
            audioEngine.setDolbyAtmosEnabled(nextVal);
            handleUpdateSettings({ dolbyAtmosEnabled: nextVal });
            showToast(`Dolby Atmos Soundbar ${nextVal ? 'ON' : 'OFF'}`);
          }}
          onToggleSpatialAudio={() => {
            audioEngine.unlock();
            const nextVal = !settings.spatialAudioEnabled;
            audioEngine.setSpatialAudioEnabled(nextVal);
            handleUpdateSettings({ spatialAudioEnabled: nextVal });
            showToast(`Spatial Audio Surround ${nextVal ? 'ON' : 'OFF'}`);
          }}
          onChangeStreamingQuality={(quality: StreamingQuality) => {
            handleUpdateSettings({ streamingQuality: quality });
            const label = STREAMING_QUALITY_OPTIONS.find((q) => q.id === quality)?.label || quality;
            showToast(`Streaming Quality: ${label}`);
          }}
          onChangeDownloadQuality={(quality: DownloadQuality) => {
            handleUpdateSettings({ downloadQuality: quality });
            const label = DOWNLOAD_QUALITY_OPTIONS.find((q) => q.id === quality)?.label || quality;
            showToast(`Download Quality: ${label}`);
          }}
        />

        {/* Main Viewport */}
        <div className="flex-1 lg:pl-72 flex flex-col min-w-0">
          {/* Clean Top Bar (3 zones) */}
          <header className="sticky top-0 z-20 glass-panel border-b border-white/[0.07] px-3 sm:px-6 lg:px-8 min-[1920px]:px-10 min-[3200px]:px-14 h-16 flex items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="lg:hidden min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] shrink-0"
                aria-label="Open navigation menu"
              >
                <Menu size={20} />
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('home')}
                className="lg:hidden shrink-0 flex items-center"
                aria-label="Dreamly5 Home"
              >
                <BrandLogo
                  className="h-7 sm:h-8 w-auto max-w-[140px] object-contain"
                  markSizeClass="w-7 h-7"
                  textSizeClass="text-base"
                />
              </button>
              <span className="hidden lg:inline font-display text-base font-semibold text-white truncate capitalize">
                {activeSection.replace('-', ' ')}
              </span>
            </div>

            {/* Quick Inline Search on Tablet & Desktop */}
            <form onSubmit={handleSearch} className="hidden sm:flex items-center relative w-44 md:w-64 lg:w-72 xl:w-80 min-[1920px]:w-96">
              <Search size={15} className="absolute left-3.5 text-zinc-400 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search songs, albums, artists..."
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-white/[0.05] border border-white/[0.08] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
              />
            </form>

            {/* Primary Action: Notification Bell */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
                }}
                className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] flex items-center gap-2 text-xs font-medium text-zinc-200"
                aria-label="New release notifications"
              >
                <Bell size={16} className={unreadNotifs > 0 ? 'text-[var(--accent-hex)]' : ''} />
                {unreadNotifs > 0 && (
                  <span className="font-mono-tabular text-[var(--accent-hex)]">{unreadNotifs}</span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-12 w-[min(20rem,calc(100vw-1.5rem))] glass-elevated rounded-2xl p-3 shadow-2xl z-30 space-y-2">
                  <div className="flex items-center justify-between px-1 pb-2 border-b border-white/[0.08]">
                    <span className="text-xs font-semibold text-white">New Release Alerts</span>
                    <button
                      type="button"
                      onClick={() => setNotifications([])}
                      className="text-[11px] text-zinc-400 hover:text-white"
                    >
                      Clear
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-4 text-center">
                      No recent release notifications yet.
                    </p>
                  ) : (
                    <div className="max-h-72 overflow-y-auto space-y-1.5">
                      {notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            if (n.language) setSelectedLang(n.language as RegionalLanguage);
                            setActiveSection('new-releases');
                          }}
                          className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/[0.07] text-left"
                        >
                          <ArtworkImage src={n.artwork} alt={n.title} className="w-9 h-9 rounded-lg shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">{n.title}</p>
                            <p className="text-[11px] text-zinc-400 truncate">{n.body}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </header>

          {/* Website Network Status & Offline Notification System */}
          <NetworkNotification
            status={networkDismissed && networkStatus !== 'restored' ? 'online' : networkStatus}
            offlineCount={offlineRecords.length}
            isOnOfflineSection={activeSection === 'offline'}
            retrying={networkRetrying}
            offlineRequestPrompt={offlineRequestPrompt}
            onOpenOfflineLibrary={handleOpenOfflineLibrary}
            onRetryConnection={handleRetryConnection}
            onDismissBanner={() => setNetworkDismissed(true)}
            onCloseOfflinePrompt={() => setOfflineRequestPrompt({ open: false })}
          />

          {/* Main Content Scroll Area */}
          <main className={`flex-1 px-3 sm:px-6 lg:px-8 min-[1920px]:px-10 min-[3200px]:px-14 py-5 sm:py-6 min-[1920px]:py-8 ${currentTrack ? 'pb-28 sm:pb-24' : 'pb-12'}`}>
            {/* HOME SECTION */}
            {activeSection === 'home' && (
              <div className="space-y-8 sm:space-y-10 max-w-7xl min-[1920px]:max-w-[1580px] min-[2560px]:max-w-none mx-auto">
                {/* Studio Hero */}
                <section className="relative rounded-2xl overflow-hidden border border-white/[0.09] min-h-[240px] sm:min-h-[280px] min-[1920px]:min-h-[340px] flex items-end">
                  <img
                    src={BRAND_ASSETS.heroStudio}
                    alt="Dreamly5 Audio Mastering Studio"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black via-black/70 to-black/25" />
                  <div className="relative z-10 p-5 sm:p-8 min-[1920px]:p-10 w-full flex flex-col sm:flex-row sm:items-end justify-between gap-5 sm:gap-6">
                    <div className="space-y-2 max-w-2xl">
                      <p className="text-xs font-mono-tabular text-[var(--accent-hex)]">
                        {qualityLabel} · 10-Band Studio EQ · Synced Lyrics
                      </p>
                      <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight [text-wrap:balance]">
                        High-Fidelity Streaming &amp; Offline Listening
                      </h1>
                      <p className="text-sm text-zinc-300">
                        Explore Tamil, Malayalam, Hindi, English, Telugu, and Kannada releases with crossfade transitions and cloud-synced playlists.
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveSection('new-releases')}
                        className="px-5 py-2.5 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-sm hover:opacity-90 whitespace-nowrap"
                      >
                        Explore New Releases
                      </button>
                    </div>
                  </div>
                </section>

                {/* Multi-Language Home Feed Filter */}
                <section className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Globe size={16} className="text-[var(--accent-hex)] shrink-0" />
                      <h2 className="font-display text-sm sm:text-base font-semibold text-white">
                        Music Languages
                      </h2>
                      <span className="text-xs font-mono-tabular text-zinc-400">
                        · {settings.musicLanguages.length === REGIONAL_LANGUAGES.length
                          ? 'All 6 languages'
                          : settings.musicLanguages
                              .map((id) => REGIONAL_LANGUAGES.find((l) => l.id === id)?.label || id)
                              .join(', ')}
                        {homeLoading ? ' · Updating...' : ''}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {settings.musicLanguages.length < REGIONAL_LANGUAGES.length && (
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateSettings({
                              musicLanguages: REGIONAL_LANGUAGES.map((l) => l.id),
                            })
                          }
                          className="text-xs font-medium text-[var(--accent-hex)] hover:underline whitespace-nowrap"
                        >
                          Select All
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveSection('new-releases')}
                        className="text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>By Language</span>
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 sm:gap-2.5">
                    {REGIONAL_LANGUAGES.map((lang) => {
                      const active = settings.musicLanguages.includes(lang.id);
                      return (
                        <button
                          key={lang.id}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? settings.musicLanguages.filter((l) => l !== lang.id)
                              : [...settings.musicLanguages, lang.id];
                            if (next.length === 0) {
                              showToast('Select at least one music language');
                              return;
                            }
                            handleUpdateSettings({ musicLanguages: next });
                          }}
                          aria-pressed={active}
                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${
                            active
                              ? 'border-[var(--accent-hex)] bg-white/[0.09] text-white'
                              : 'border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">{lang.label}</p>
                            <p className="text-[11px] text-zinc-400 truncate">{lang.native}</p>
                          </div>
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${
                              active
                                ? 'bg-[var(--accent-hex)] text-zinc-950'
                                : 'border border-white/20 text-transparent'
                            }`}
                          >
                            <Check size={11} strokeWidth={3} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Smart Recommendations */}
                {recommendations.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-xl font-bold text-white">
                          Smart Recommendations
                        </h2>
                        <p className="text-xs text-zinc-400">
                          Curated from your current listening session
                        </p>
                      </div>
                    </div>
                    <div className="space-y-1">
                      {recommendations.slice(0, 6).map((t, i) => (
                        <TrackRow
                          key={t.id}
                          track={t}
                          index={i}
                          isActive={currentTrack?.id === t.id}
                          isPlaying={isPlaying}
                          isLiked={likedIds.has(t.id)}
                          isOffline={offlineIds.has(t.id)}
                          isDownloading={downloadingIds.has(t.id)}
                          onPlay={(tr) => playTrack(tr, recommendations)}
                          onToggleLike={handleToggleLike}
                          onAddToPlaylist={(tr) => setPickerTrack(tr)}
                          onDownload={handleDownloadTrack}
                          onShare={handleShareTrack}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Fresh Tracks in Selected Languages */}
                {(homeLoading || homeData.songs.length > 0) && (
                  <section className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-xl font-bold text-white">
                          Fresh Tracks in Your Languages
                        </h2>
                        <p className="text-xs text-zinc-400">
                          Latest releases across your selected regional collections
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveSection('new-releases')}
                        className="text-xs font-medium text-zinc-400 hover:text-white inline-flex items-center gap-1"
                      >
                        <span>All Releases</span>
                        <ChevronRight size={14} />
                      </button>
                    </div>

                    {homeLoading ? (
                      <div className="space-y-2">
                        {Array.from({ length: 4 }).map((_, i) => (
                          <div key={i} className="h-14 rounded-xl bg-white/[0.04] animate-pulse" />
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {homeData.songs.slice(0, 8).map((t, i) => (
                          <TrackRow
                            key={t.id}
                            track={t}
                            index={i}
                            isActive={currentTrack?.id === t.id}
                            isPlaying={isPlaying}
                            isLiked={likedIds.has(t.id)}
                            isOffline={offlineIds.has(t.id)}
                            isDownloading={downloadingIds.has(t.id)}
                            onPlay={(tr) => playTrack(tr, homeData.songs)}
                            onToggleLike={handleToggleLike}
                            onAddToPlaylist={(tr) => setPickerTrack(tr)}
                            onDownload={handleDownloadTrack}
                            onShare={handleShareTrack}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* Trending Now */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-xl font-bold text-white">Trending &amp; Spotlight</h2>
                    <button
                      type="button"
                      onClick={() => setActiveSection('discover')}
                      className="text-xs font-medium text-zinc-400 hover:text-white inline-flex items-center gap-1"
                    >
                      <span>View Discover</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>

                  {homeLoading ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 min-[1920px]:grid-cols-6 gap-3 sm:gap-4">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="aspect-square rounded-2xl bg-white/[0.04] animate-pulse" />
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 min-[1920px]:grid-cols-6 gap-3 sm:gap-4">
                      {homeData.trending.slice(0, 10).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleOpenSummary(item)}
                          className="group glass-panel rounded-2xl p-3 text-left hover:bg-white/[0.06] transition-colors space-y-2.5"
                        >
                          <div className="relative aspect-square rounded-xl overflow-hidden">
                            <ArtworkImage src={item.artwork} alt={item.name} className="w-full h-full group-hover:scale-105 transition-transform duration-300" />
                            <div className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-[var(--accent-hex)] text-zinc-950 flex items-center justify-center opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all shadow-lg">
                              <Play size={15} className="fill-current ml-0.5" />
                            </div>
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-white truncate">{item.name}</p>
                            <p className="text-xs text-zinc-400 truncate capitalize mt-0.5">
                              {item.language || item.type}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Top Playlists */}
                {homeData.playlists.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-xl font-bold text-white">Featured Playlists</h2>
                      <button
                        type="button"
                        onClick={() => {
                          setPlaylistLanguage('all');
                          setActiveSection('playlists');
                        }}
                        className="text-xs font-medium text-zinc-400 hover:text-white inline-flex items-center gap-1"
                      >
                        <span>Browse All</span>
                        <ChevronRight size={14} />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 min-[1920px]:grid-cols-7 gap-3 sm:gap-4">
                      {homeData.playlists.map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => handleOpenSummary(pl)}
                          className="group glass-panel rounded-2xl p-3 text-left hover:bg-white/[0.06] transition-colors space-y-2.5"
                        >
                          <div className="aspect-square rounded-xl overflow-hidden">
                            <ArtworkImage src={pl.artwork} alt={pl.name} className="w-full h-full group-hover:scale-105 transition-transform duration-300" />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                            <p className="text-xs text-zinc-400 truncate mt-0.5">{pl.subtitle || 'Playlist'}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* New Albums by Selected Languages */}
                {homeData.albums.length > 0 && (
                  <section className="space-y-4">
                    <h2 className="font-display text-xl font-bold text-white">New Albums</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 min-[1920px]:grid-cols-6 gap-3 sm:gap-4">
                      {homeData.albums.slice(0, 10).map((alb) => (
                        <button
                          key={alb.id}
                          type="button"
                          onClick={() => handleOpenSummary(alb)}
                          className="group glass-panel rounded-2xl p-3 text-left hover:bg-white/[0.06] transition-colors space-y-2.5"
                        >
                          <div className="relative aspect-square rounded-xl overflow-hidden">
                            <ArtworkImage src={alb.artwork} alt={alb.name} className="w-full h-full group-hover:scale-105 transition-transform duration-300" />
                            <div className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-[var(--accent-hex)] text-zinc-950 flex items-center justify-center opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all shadow-lg">
                              <Play size={15} className="fill-current ml-0.5" />
                            </div>
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-white truncate">{alb.name}</p>
                            <p className="text-xs text-zinc-400 truncate capitalize mt-0.5">
                              {alb.language || alb.year || 'Album'}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Quick Recently Played & Favorites */}
                {(recentlyPlayed.length > 0 || favorites.length > 0) && (
                  <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="glass-panel rounded-2xl p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                          <History size={17} className="text-[var(--accent-hex)]" />
                          Recently Played
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveSection('recently-played')}
                          className="text-xs text-zinc-400 hover:text-white"
                        >
                          See all
                        </button>
                      </div>
                      {recentlyPlayed.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4">Play any track to start your listening history.</p>
                      ) : (
                        <div className="space-y-1">
                          {recentlyPlayed.slice(0, 4).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => playTrack(t, recentlyPlayed)}
                              className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.06] text-left"
                            >
                              <ArtworkImage src={t.artworkSmall || t.artwork} alt={t.title} className="w-10 h-10 rounded-lg shrink-0" />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-white truncate">{t.title}</p>
                                <p className="text-xs text-zinc-400 truncate">{t.artist}</p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="glass-panel rounded-2xl p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                          <Heart size={17} className="text-[var(--accent-hex)]" />
                          Favorites
                        </h3>
                        <button
                          type="button"
                          onClick={() => setActiveSection('recently-played')}
                          className="text-xs text-zinc-400 hover:text-white"
                        >
                          See all
                        </button>
                      </div>
                      {favorites.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4">Like any track to save it to your Favorites.</p>
                      ) : (
                        <div className="space-y-1">
                          {favorites.slice(0, 4).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => playTrack(t, favorites)}
                              className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.06] text-left"
                            >
                              <ArtworkImage src={t.artworkSmall || t.artwork} alt={t.title} className="w-10 h-10 rounded-lg shrink-0" />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-white truncate">{t.title}</p>
                                <p className="text-xs text-zinc-400 truncate">{t.artist}</p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* DISCOVER & REGIONAL COLLECTIONS */}
            {activeSection === 'discover' && (
              <div className="space-y-8 max-w-7xl min-[1920px]:max-w-[1580px] min-[2560px]:max-w-none mx-auto">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                      Discover &amp; Regional Collections
                    </h1>
                    <p className="text-sm text-zinc-400 mt-1">
                      Search across millions of songs or jump straight into regional music collections.
                    </p>
                  </div>
                </div>

                {/* Regional Collections Grid */}
                <section className="space-y-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Regional Collections
                  </h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
                    {REGIONAL_LANGUAGES.map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => {
                          setSelectedLang(lang.id);
                          setActiveSection('new-releases');
                        }}
                        className="glass-panel rounded-2xl p-4 text-left hover:bg-white/[0.08] border border-white/[0.08] transition-colors space-y-1"
                      >
                        <p className="font-display text-base font-bold text-white">{lang.label}</p>
                        <p className="text-xs text-zinc-400">{lang.native}</p>
                      </button>
                    ))}
                  </div>
                </section>

                {/* Search Results if active */}
                {searching ? (
                  <div className="py-12 text-center text-sm text-zinc-400">Searching catalog...</div>
                ) : searchResults.songs.length > 0 ? (
                  <div className="space-y-8">
                    <section className="space-y-3">
                      <h2 className="font-display text-xl font-bold text-white">
                        Songs for &ldquo;{searchQuery}&rdquo;
                      </h2>
                      <div className="space-y-1">
                        {searchResults.songs.map((t, i) => (
                          <TrackRow
                            key={t.id}
                            track={t}
                            index={i}
                            isActive={currentTrack?.id === t.id}
                            isPlaying={isPlaying}
                            isLiked={likedIds.has(t.id)}
                            isOffline={offlineIds.has(t.id)}
                            isDownloading={downloadingIds.has(t.id)}
                            onPlay={(tr) => playTrack(tr, searchResults.songs)}
                            onToggleLike={handleToggleLike}
                            onAddToPlaylist={(tr) => setPickerTrack(tr)}
                            onDownload={handleDownloadTrack}
                            onShare={handleShareTrack}
                          />
                        ))}
                      </div>
                    </section>

                    {searchResults.albums.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="font-display text-xl font-bold text-white">Albums</h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 min-[1920px]:grid-cols-6 gap-3 sm:gap-4">
                          {searchResults.albums.map((alb) => (
                            <button
                              key={alb.id}
                              type="button"
                              onClick={() => handleOpenSummary(alb)}
                              className="glass-panel rounded-2xl p-3 text-left hover:bg-white/[0.06] space-y-2"
                            >
                              <ArtworkImage src={alb.artwork} alt={alb.name} className="w-full aspect-square rounded-xl" />
                              <p className="text-sm font-semibold text-white truncate">{alb.name}</p>
                              <p className="text-xs text-zinc-400 truncate">{alb.subtitle}</p>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}

                    {searchResults.playlists.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="font-display text-xl font-bold text-white">Playlists</h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 min-[1920px]:grid-cols-6 gap-3 sm:gap-4">
                          {searchResults.playlists.map((pl) => (
                            <button
                              key={pl.id}
                              type="button"
                              onClick={() => handleOpenSummary(pl)}
                              className="glass-panel rounded-2xl p-3 text-left hover:bg-white/[0.06] space-y-2"
                            >
                              <ArtworkImage src={pl.artwork} alt={pl.name} className="w-full aspect-square rounded-xl" />
                              <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                              <p className="text-xs text-zinc-400 truncate">{pl.subtitle}</p>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                ) : (
                  <section className="space-y-4">
                    <h2 className="font-display text-xl font-bold text-white">Top Charts &amp; Albums</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 min-[1920px]:grid-cols-6 gap-3 sm:gap-4">
                      {[...homeData.charts, ...homeData.albums].slice(0, 15).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleOpenSummary(item)}
                          className="glass-panel rounded-2xl p-3 text-left hover:bg-white/[0.06] space-y-2.5"
                        >
                          <ArtworkImage src={item.artwork} alt={item.name} className="w-full aspect-square rounded-xl" />
                          <div>
                            <p className="text-sm font-semibold text-white truncate">{item.name}</p>
                            <p className="text-xs text-zinc-400 truncate capitalize">
                              {item.language || item.type}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* NEW RELEASES (Tamil, Malayalam, Telugu, Kannada, Hindi, English) */}
            {activeSection === 'new-releases' && (
              <div className="space-y-8 max-w-7xl min-[1920px]:max-w-[1580px] min-[2560px]:max-w-none mx-auto">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5">
                      <Sparkles size={24} className="text-[var(--accent-hex)]" />
                      New Releases
                    </h1>
                    <p className="text-sm text-zinc-400 mt-1">
                      Fresh regional singles, soundtracks, and albums with automatic release notifications.
                    </p>
                  </div>
                </div>

                {/* Language Selector Tabs */}
                <div className="flex flex-wrap items-center gap-2">
                  {REGIONAL_LANGUAGES.map((lang) => {
                    const active = selectedLang === lang.id;
                    return (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => setSelectedLang(lang.id)}
                        className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[var(--accent-hex)] text-zinc-950'
                            : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1] border border-white/[0.07]'
                        }`}
                      >
                        {lang.label} · {lang.native}
                      </button>
                    );
                  })}
                </div>

                {newReleasesLoading ? (
                  <div className="py-12 text-center text-sm text-zinc-400">
                    Loading {selectedLang} new releases...
                  </div>
                ) : (
                  <div className="space-y-8">
                    {newReleasesData.songs.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="font-display text-xl font-bold text-white capitalize">
                          Latest {selectedLang} Songs
                        </h2>
                        <div className="space-y-1">
                          {newReleasesData.songs.map((t, i) => (
                            <TrackRow
                              key={t.id}
                              track={t}
                              index={i}
                              isActive={currentTrack?.id === t.id}
                              isPlaying={isPlaying}
                              isLiked={likedIds.has(t.id)}
                              isOffline={offlineIds.has(t.id)}
                              isDownloading={downloadingIds.has(t.id)}
                              onPlay={(tr) => playTrack(tr, newReleasesData.songs)}
                              onToggleLike={handleToggleLike}
                              onAddToPlaylist={(tr) => setPickerTrack(tr)}
                              onDownload={handleDownloadTrack}
                              onShare={handleShareTrack}
                            />
                          ))}
                        </div>
                      </section>
                    )}

                    {newReleasesData.albums.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="font-display text-xl font-bold text-white capitalize">
                          New {selectedLang} Albums &amp; Soundtracks
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 min-[1920px]:grid-cols-6 gap-3 sm:gap-4">
                          {newReleasesData.albums.map((alb) => (
                            <button
                              key={alb.id}
                              type="button"
                              onClick={() => handleOpenSummary(alb)}
                              className="glass-panel rounded-2xl p-3 text-left hover:bg-white/[0.06] space-y-2.5"
                            >
                              <ArtworkImage src={alb.artwork} alt={alb.name} className="w-full aspect-square rounded-xl" />
                              <div>
                                <p className="text-sm font-semibold text-white truncate">{alb.name}</p>
                                <p className="text-xs text-zinc-400 truncate mt-0.5">
                                  {alb.subtitle || alb.year || 'Album'}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* PLAYLISTS (Regional Languages + All-in-1 Create Playlist + Cloud Synced) */}
            {activeSection === 'playlists' && (
              <div className="space-y-8 max-w-6xl min-[1920px]:max-w-[1580px] min-[2560px]:max-w-none mx-auto">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                      Playlists
                      {playlistLanguage !== 'all' && (
                        <span className="text-[var(--accent-hex)] capitalize">
                          {' '}
                          · {playlistLanguage}
                        </span>
                      )}
                    </h1>
                    <p className="text-sm text-zinc-400 mt-1">
                      {user
                        ? 'Browse Tamil, Malayalam, Hindi, English, Telugu & Kannada playlists or build custom multi-cover playlists.'
                        : 'Browse regional playlists or create custom multi-cover playlists (sign in under Settings to sync).'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCreatePlaylistOpen(true)}
                    className="inline-flex items-center gap-2 px-5 h-11 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs hover:opacity-90 whitespace-nowrap shrink-0 self-start sm:self-auto"
                  >
                    <Plus size={16} />
                    <span>Create Playlist</span>
                  </button>
                </div>

                {/* Regional Language Tabs */}
                {!selectedPlaylist && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPlaylistLanguage('all')}
                      className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                        playlistLanguage === 'all'
                          ? 'bg-[var(--accent-hex)] text-zinc-950'
                          : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1] border border-white/[0.07]'
                      }`}
                    >
                      All Languages
                    </button>
                    {REGIONAL_LANGUAGES.map((lang) => {
                      const active = playlistLanguage === lang.id;
                      return (
                        <button
                          key={lang.id}
                          type="button"
                          onClick={() => setPlaylistLanguage(lang.id)}
                          className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[var(--accent-hex)] text-zinc-950'
                              : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1] border border-white/[0.07]'
                          }`}
                        >
                          {lang.label} · {lang.native}
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedPlaylist ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-4 glass-panel rounded-2xl p-5">
                      <div className="flex items-center gap-4 min-w-0">
                        <PlaylistArtwork
                          name={selectedPlaylist.name}
                          coverUrl={selectedPlaylist.coverUrl}
                          customCoverDataUrl={selectedPlaylist.customCoverDataUrl}
                          coverMode={selectedPlaylist.coverMode}
                          tracks={selectedPlaylist.tracks}
                          className="w-20 h-20 rounded-xl shrink-0"
                        />
                        <div className="min-w-0">
                          <h2 className="font-display text-xl font-bold text-white truncate">
                            {selectedPlaylist.name}
                          </h2>
                          <p className="text-xs text-zinc-400">
                            {selectedPlaylist.tracks.length} tracks · {selectedPlaylist.source}
                            {selectedPlaylist.language && selectedPlaylist.language !== 'all'
                              ? ` · ${selectedPlaylist.language}`
                              : ''}
                          </p>
                          {selectedPlaylist.description && (
                            <p className="text-xs text-zinc-500 truncate mt-1">
                              {selectedPlaylist.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {selectedPlaylist.tracks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => playTrack(selectedPlaylist.tracks[0], selectedPlaylist.tracks)}
                            className="px-4 py-2 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs"
                          >
                            Play All
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedPlaylistId(null)}
                          className="px-3.5 py-2 rounded-xl bg-white/[0.07] text-xs font-medium text-zinc-200 hover:bg-white/[0.12]"
                        >
                          Back
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      {selectedPlaylist.tracks.length === 0 ? (
                        <p className="text-sm text-zinc-500 py-8 text-center">
                          This playlist is empty. Click &ldquo;Playlist&rdquo; on any song to add tracks here.
                        </p>
                      ) : (
                        selectedPlaylist.tracks.map((t, i) => (
                          <div key={t.id} className="flex items-center gap-2">
                            <div className="flex-1 min-w-0">
                              <TrackRow
                                track={t}
                                index={i}
                                isActive={currentTrack?.id === t.id}
                                isPlaying={isPlaying}
                                isLiked={likedIds.has(t.id)}
                                isOffline={offlineIds.has(t.id)}
                                isDownloading={downloadingIds.has(t.id)}
                                onPlay={(tr) => playTrack(tr, selectedPlaylist.tracks)}
                                onToggleLike={handleToggleLike}
                                onAddToPlaylist={(tr) => setPickerTrack(tr)}
                                onDownload={handleDownloadTrack}
                                onShare={handleShareTrack}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                setPlaylists((prev) =>
                                  prev.map((p) =>
                                    p.id === selectedPlaylist.id
                                      ? {
                                          ...p,
                                          tracks: p.tracks.filter((x) => x.id !== t.id),
                                          songCount: Math.max(0, p.tracks.length - 1),
                                        }
                                      : p
                                  )
                                );
                                if (user) {
                                  await removeTrackFromCloudPlaylist(user.uid, selectedPlaylist, t.id);
                                }
                              }}
                              className="p-2 rounded-lg text-zinc-500 hover:text-rose-400"
                              title="Remove from playlist"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-8">
                    {/* User Created & Saved Playlists */}
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="font-display text-lg font-bold text-white">
                          Your Playlists ({filteredUserPlaylists.length})
                        </h2>
                      </div>

                      {filteredUserPlaylists.length === 0 ? (
                        <div className="glass-panel rounded-2xl p-8 text-center space-y-3">
                          <Disc3 size={34} className="mx-auto text-zinc-500" />
                          <p className="text-base font-medium text-white">
                            {playlistLanguage === 'all'
                              ? 'No custom playlists yet'
                              : `No saved ${playlistLanguage} playlists yet`}
                          </p>
                          <p className="text-xs text-zinc-400 max-w-md mx-auto">
                            Click Create Playlist to build one with custom cover art, 4-in-1 collages, and automatic songs, albums &amp; artists.
                          </p>
                          <button
                            type="button"
                            onClick={() => setCreatePlaylistOpen(true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs hover:opacity-90"
                          >
                            <Plus size={14} />
                            <span>Create Playlist</span>
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          {filteredUserPlaylists.map((pl) => (
                            <div
                              key={pl.id}
                              className="glass-panel rounded-2xl p-4 flex items-center justify-between gap-3 hover:bg-white/[0.06] transition-colors"
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedPlaylistId(pl.id)}
                                className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
                              >
                                <PlaylistArtwork
                                  name={pl.name}
                                  coverUrl={pl.coverUrl}
                                  customCoverDataUrl={pl.customCoverDataUrl}
                                  coverMode={pl.coverMode}
                                  tracks={pl.tracks}
                                  className="w-16 h-16 rounded-xl shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                                  <p className="text-xs text-zinc-400 font-mono-tabular mt-0.5">
                                    {pl.tracks.length} tracks
                                    {pl.language && pl.language !== 'all' ? ` · ${pl.language}` : ''}
                                  </p>
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  setPlaylists((prev) => prev.filter((x) => x.id !== pl.id));
                                  if (user) await deleteCloudPlaylist(user.uid, pl.id);
                                }}
                                className="p-2 rounded-lg text-zinc-500 hover:text-rose-400"
                                aria-label={`Delete ${pl.name}`}
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Browse All Regional Playlists (Paginated API — No Limits) */}
                    <section className="space-y-4">
                      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                        <div>
                          <h2 className="font-display text-lg font-bold text-white capitalize">
                            {playlistLanguage === 'all'
                              ? 'Browse All Regional Playlists'
                              : `Browse All ${playlistLanguage} Playlists`}
                          </h2>
                          <p className="text-xs text-zinc-400 font-mono-tabular">
                            Loaded {regionalPlaylists.length.toLocaleString()}
                            {regionalPlaylistsTotal > regionalPlaylists.length
                              ? ` of ${regionalPlaylistsTotal.toLocaleString()}+ playlists from API`
                              : ' playlists from API'}
                            {regionalPlaylistQuery ? ` · Matching "${regionalPlaylistQuery}"` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              setRegionalPlaylistQuery(regionalPlaylistSearch.trim());
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <div className="relative">
                              <Search
                                size={14}
                                className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none"
                              />
                              <input
                                type="search"
                                value={regionalPlaylistSearch}
                                onChange={(e) => {
                                  setRegionalPlaylistSearch(e.target.value);
                                  if (!e.target.value.trim() && regionalPlaylistQuery) {
                                    setRegionalPlaylistQuery('');
                                  }
                                }}
                                placeholder="Search all playlists..."
                                className="h-9 w-48 sm:w-56 pl-8 pr-3 rounded-xl bg-white/[0.05] border border-white/[0.1] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
                              />
                            </div>
                            <button
                              type="submit"
                              className="h-9 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-zinc-100 whitespace-nowrap"
                            >
                              Search
                            </button>
                          </form>

                          {regionalPlaylistsHasMore && (
                            <button
                              type="button"
                              onClick={handleLoadAllRegionalPlaylists}
                              className={`h-9 px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
                                loadingAllRegional
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                                  : 'bg-[rgba(var(--accent-rgb),0.15)] text-[var(--accent-hex)] hover:bg-[rgba(var(--accent-rgb),0.25)] border border-[rgba(var(--accent-rgb),0.3)]'
                              }`}
                            >
                              {loadingAllRegional && <Loader2 size={13} className="animate-spin" />}
                              <span>{loadingAllRegional ? 'Stop Loading All' : 'Load All Playlists'}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {regionalPlaylistsLoading ? (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 min-[1920px]:grid-cols-7 gap-3 sm:gap-4">
                          {Array.from({ length: 12 }).map((_, idx) => (
                            <div key={idx} className="aspect-square rounded-2xl bg-white/[0.04] animate-pulse" />
                          ))}
                        </div>
                      ) : regionalPlaylists.length === 0 ? (
                        <div className="glass-panel rounded-2xl p-8 text-center space-y-2">
                          <p className="text-sm font-medium text-white">No playlists found</p>
                          <p className="text-xs text-zinc-400">
                            Try clearing your playlist search filter or switching language.
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 min-[1920px]:grid-cols-7 gap-3 sm:gap-4">
                            {regionalPlaylists.map((pl) => {
                              const saving = savingCuratedId === pl.id;
                              return (
                                <div
                                  key={pl.id}
                                  className="glass-panel rounded-2xl p-3 flex flex-col justify-between gap-2.5 hover:bg-white/[0.06] transition-colors"
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleOpenSummary(pl)}
                                    className="text-left space-y-2 group"
                                  >
                                    <div className="relative aspect-square rounded-xl overflow-hidden">
                                      <ArtworkImage
                                        src={pl.artwork}
                                        alt={pl.name}
                                        className="w-full h-full group-hover:scale-105 transition-transform duration-300"
                                      />
                                      <div className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-[var(--accent-hex)] text-zinc-950 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                                        <Play size={14} className="fill-current ml-0.5" />
                                      </div>
                                    </div>
                                    <div>
                                      <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                                      <p className="text-xs text-zinc-400 truncate capitalize">
                                        {pl.language || pl.subtitle}
                                        {pl.songCount ? ` · ${pl.songCount} tracks` : ''}
                                      </p>
                                    </div>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => handleSaveCuratedPlaylist(pl)}
                                    className="w-full py-1.5 px-2.5 rounded-lg bg-white/[0.07] hover:bg-[var(--accent-hex)] hover:text-zinc-950 text-[11px] font-semibold text-zinc-200 inline-flex items-center justify-center gap-1 transition-colors"
                                  >
                                    <Plus size={12} />
                                    <span>{saving ? 'Saving...' : 'Save Playlist'}</span>
                                  </button>
                                </div>
                              );
                            })}
                          </div>

                          {/* Infinite Scroll Sentinel + Manual Load More */}
                          <div ref={regionalLoadMoreSentinelRef} className="pt-2 flex flex-col items-center gap-3">
                            {regionalPlaylistsHasMore ? (
                              <button
                                type="button"
                                disabled={regionalPlaylistsLoadingMore || loadingAllRegional}
                                onClick={handleLoadMoreRegionalPlaylists}
                                className="px-5 h-10 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-white inline-flex items-center gap-2 disabled:opacity-60"
                              >
                                {(regionalPlaylistsLoadingMore || loadingAllRegional) && (
                                  <Loader2 size={14} className="animate-spin text-[var(--accent-hex)]" />
                                )}
                                <span>
                                  {loadingAllRegional
                                    ? `Streaming all playlists (${regionalPlaylists.length.toLocaleString()} loaded)...`
                                    : regionalPlaylistsLoadingMore
                                    ? 'Loading more playlists...'
                                    : 'Load More Playlists'}
                                </span>
                              </button>
                            ) : (
                              <p className="text-xs text-zinc-500 font-mono-tabular">
                                All {regionalPlaylists.length.toLocaleString()} playlists loaded from API
                              </p>
                            )}
                          </div>
                        </>
                      )}
                    </section>
                  </div>
                )}
              </div>
            )}

            {/* SPOTIFY IMPORT */}
            {activeSection === 'spotify-import' && (
              <SpotifyImportView
                likedIds={likedIds}
                onSavePlaylist={handleSaveImportedPlaylist}
                onToggleLike={handleToggleLike}
                onAddToPlaylist={(tr) => setPickerTrack(tr)}
                onPlayQueue={(tracks, idx = 0) => playTrack(tracks[idx], tracks)}
              />
            )}

            {/* OFFLINE & LOSSLESS */}
            {activeSection === 'offline' && (
              <div className="space-y-8 max-w-6xl min-[1920px]:max-w-[1580px] min-[2560px]:max-w-none mx-auto">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                      Offline &amp; Lossless Library
                    </h1>
                    <p className="text-sm text-zinc-400 mt-1">
                      Downloaded tracks cached in browser storage plus local FLAC, WAV, and Master audio files.
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs cursor-pointer hover:opacity-90 whitespace-nowrap shrink-0 self-start sm:self-auto">
                    <FolderUp size={15} />
                    <span>Import Local FLAC / Dolby / MP3</span>
                    <input
                      type="file"
                      accept="audio/*,.flac,.wav,.mp3,.m4a,.mp4,.aac,.ogg,.ec3,.ac4,.thd,.mlp"
                      multiple
                      onChange={handleImportLocalAudioFiles}
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Download Quality Quick Selector (FLAC, ALAC, and Multiple MP3 Bitrates) */}
                <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-white">Download Quality &amp; Format</p>
                      <p className="text-xs text-zinc-400">
                        Choose separate Lossless FLAC / Apple ALAC or MP3 bitrate for all track downloads.
                      </p>
                    </div>
                    <span className="text-xs font-mono-tabular text-[var(--accent-hex)] shrink-0">
                      Active: {DOWNLOAD_QUALITY_OPTIONS.find((d) => d.id === (settings.downloadQuality || 'mp3-320'))?.label}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
                    {DOWNLOAD_QUALITY_OPTIONS.map((opt) => {
                      const active = (settings.downloadQuality || 'mp3-320') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            handleUpdateSettings({ downloadQuality: opt.id });
                            showToast(`Download Quality: ${opt.label}`);
                          }}
                          className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors text-center ${
                            active
                              ? 'bg-[var(--accent-hex)] text-zinc-950 border-transparent'
                              : 'bg-white/[0.04] text-zinc-300 border-white/[0.08] hover:bg-white/[0.09] hover:text-white'
                          }`}
                        >
                          <span className="block truncate">{opt.shortLabel}</span>
                          <span className={`block text-[10px] font-mono-tabular ${active ? 'text-zinc-900' : 'text-zinc-500'}`}>
                            .{opt.ext}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {offlineRecords.length === 0 ? (
                  <div className="glass-panel rounded-2xl p-10 text-center space-y-2">
                    <p className="text-base font-medium text-white">No offline tracks cached yet</p>
                    <p className="text-xs text-zinc-400 max-w-md mx-auto">
                      Click Download on any song to store it offline and export the audio file, or import your local FLAC/WAV files above.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {offlineRecords.map((rec, i) => (
                      <div key={rec.id} className="flex items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <TrackRow
                            track={rec.track}
                            index={i}
                            isActive={currentTrack?.id === rec.track.id}
                            isPlaying={isPlaying}
                            isLiked={likedIds.has(rec.track.id)}
                            isOffline={true}
                            isDownloading={downloadingIds.has(rec.track.id)}
                            onPlay={(tr) =>
                              playTrack(
                                tr,
                                offlineRecords.map((r) => r.track)
                              )
                            }
                            onToggleLike={handleToggleLike}
                            onAddToPlaylist={(tr) => setPickerTrack(tr)}
                            onDownload={handleDownloadTrack}
                            onShare={handleShareTrack}
                          />
                        </div>
                        <span className="hidden md:inline-block text-xs font-mono-tabular text-zinc-500 w-20 text-right">
                          {(rec.sizeBytes / (1024 * 1024)).toFixed(1)} MB
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await removeOfflineTrack(rec.id);
                            await refreshOfflineTracks();
                            showToast('Removed from offline storage');
                          }}
                          className="p-2 rounded-lg text-zinc-500 hover:text-rose-400"
                          title="Delete offline cache"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* RECENTLY PLAYED & FAVORITES */}
            {activeSection === 'recently-played' && (
              <div className="space-y-10 max-w-6xl min-[1920px]:max-w-[1580px] min-[2560px]:max-w-none mx-auto">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                    Recently Played &amp; Favorites
                  </h1>
                  <p className="text-sm text-zinc-400 mt-1">
                    Your listening history, liked tracks, and personalized recommendations.
                  </p>
                </div>

                <section className="space-y-3">
                  <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                    <Heart size={18} className="text-[var(--accent-hex)]" />
                    Favorites ({favorites.length})
                  </h2>
                  {favorites.length === 0 ? (
                    <p className="text-sm text-zinc-500 py-4">No favorite songs yet.</p>
                  ) : (
                    <div className="space-y-1">
                      {favorites.map((t, i) => (
                        <TrackRow
                          key={t.id}
                          track={t}
                          index={i}
                          isActive={currentTrack?.id === t.id}
                          isPlaying={isPlaying}
                          isLiked={true}
                          isOffline={offlineIds.has(t.id)}
                          isDownloading={downloadingIds.has(t.id)}
                          onPlay={(tr) => playTrack(tr, favorites)}
                          onToggleLike={handleToggleLike}
                          onAddToPlaylist={(tr) => setPickerTrack(tr)}
                          onDownload={handleDownloadTrack}
                          onShare={handleShareTrack}
                        />
                      ))}
                    </div>
                  )}
                </section>

                <section className="space-y-3">
                  <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                    <History size={18} className="text-[var(--accent-hex)]" />
                    Recently Played ({recentlyPlayed.length})
                  </h2>
                  {recentlyPlayed.length === 0 ? (
                    <p className="text-sm text-zinc-500 py-4">No playback history yet.</p>
                  ) : (
                    <div className="space-y-1">
                      {recentlyPlayed.map((t, i) => (
                        <TrackRow
                          key={`${t.id}-${i}`}
                          track={t}
                          index={i}
                          isActive={currentTrack?.id === t.id}
                          isPlaying={isPlaying}
                          isLiked={likedIds.has(t.id)}
                          isOffline={offlineIds.has(t.id)}
                          isDownloading={downloadingIds.has(t.id)}
                          onPlay={(tr) => playTrack(tr, recentlyPlayed)}
                          onToggleLike={handleToggleLike}
                          onAddToPlaylist={(tr) => setPickerTrack(tr)}
                          onDownload={handleDownloadTrack}
                          onShare={handleShareTrack}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* LIVE TV */}
            {activeSection === 'live-tv' && (
              <LiveTVView
                wakeLockStatus={wakeLockStatus}
                onWakeLockStatusChange={setWakeLockStatus}
                onPauseMusic={() => {
                  audioEngine.togglePlay(false).catch(() => {});
                  if (mediaModeRef.current === 'video') {
                    videoPlayerRef.current?.setPlaying(false);
                    setIsPlaying(false);
                  }
                }}
                onClose={() => setActiveSection('home')}
                autoFullScreen={settings.autoFullScreen}
              />
            )}

            {/* EQUALIZER */}
            {activeSection === 'equalizer' && (
              <EqualizerPanel
                eqPreset={settings.eqPreset}
                eqBands={settings.eqBands}
                crossfadeSeconds={settings.crossfadeSeconds}
                isPlaying={isPlaying}
                dolbyEnabled={settings.dolbyEnabled}
                dolbyAtmosEnabled={settings.dolbyAtmosEnabled}
                spatialAudioEnabled={settings.spatialAudioEnabled}
                gaplessEnabled={settings.gaplessEnabled}
                onChangePreset={(presetId, bands) =>
                  handleUpdateSettings({ eqPreset: presetId, eqBands: bands })
                }
                onChangeBand={(idx, val) => {
                  const nextBands = [...settings.eqBands];
                  nextBands[idx] = val;
                  handleUpdateSettings({ eqPreset: 'custom', eqBands: nextBands });
                }}
                onChangeCrossfade={(sec) => handleUpdateSettings({ crossfadeSeconds: sec })}
                onToggleDolby={() => {
                  audioEngine.unlock();
                  const nextVal = !settings.dolbyEnabled;
                  audioEngine.setDolbyEnabled(nextVal);
                  handleUpdateSettings({ dolbyEnabled: nextVal });
                  showToast(`Dolby Audio ${nextVal ? 'ON' : 'OFF'}`);
                }}
                onToggleDolbyAtmos={() => {
                  audioEngine.unlock();
                  const nextVal = !settings.dolbyAtmosEnabled;
                  audioEngine.setDolbyAtmosEnabled(nextVal);
                  handleUpdateSettings({ dolbyAtmosEnabled: nextVal });
                  showToast(`Dolby Atmos Soundbar ${nextVal ? 'ON' : 'OFF'}`);
                }}
                onToggleSpatialAudio={() => {
                  audioEngine.unlock();
                  const nextVal = !settings.spatialAudioEnabled;
                  audioEngine.setSpatialAudioEnabled(nextVal);
                  handleUpdateSettings({ spatialAudioEnabled: nextVal });
                  showToast(`Spatial Audio Surround ${nextVal ? 'ON' : 'OFF'}`);
                }}
                onToggleGapless={() => {
                  const nextVal = !settings.gaplessEnabled;
                  handleUpdateSettings({ gaplessEnabled: nextVal });
                  showToast(`Gapless Playback ${nextVal ? 'ON' : 'OFF'}`);
                }}
              />
            )}

            {/* SETTINGS */}
            {activeSection === 'settings' && (
              <SettingsView
                user={user}
                settings={settings}
                syncStatus={syncStatus}
                authError={authError}
                syncing={manualSyncing}
                tvPrefs={tvPrefs}
                onUpdateTvPrefs={handleUpdateTvPrefs}
                onLaunchTvPlayer={() => {
                  if (currentTrack) {
                    setFullPlayerOpen(true);
                  } else {
                    showToast('Play any song to open the full-screen TV player');
                  }
                }}
                onUpdateSettings={handleUpdateSettings}
                onSignIn={async () => {
                  setAuthError(null);
                  try {
                    const res = await signInWithGoogle();
                    if (res !== 'redirect') {
                      showToast('Connected Google Cloud Sync');
                    }
                  } catch (err) {
                    const feedback = formatAuthFeedback(err);
                    setAuthError(feedback);
                    showToast(feedback.message);
                  }
                }}
                onSignOut={async () => {
                  await signOutUser();
                  setAuthError(null);
                  showToast('Signed out of Cloud Sync');
                }}
                onSyncNow={async () => {
                  if (!user || manualSyncing) return;
                  setManualSyncing(true);
                  setSyncStatus('Syncing...');
                  try {
                    await ensureUserProfile(user, settingsRef.current);
                    await saveCloudSettings(user.uid, settingsRef.current);
                    await mergeLocalLibraryToCloud(
                      user.uid,
                      favoritesRef.current,
                      recentsRef.current,
                      playlistsRef.current
                    );
                    setSyncStatus('Cloud synced');
                    showToast('Playlists, favorites, history & EQ synced across devices');
                  } catch {
                    setSyncStatus('Sync check error');
                    showToast('Sync failed — check network or Firebase permissions');
                  } finally {
                    setManualSyncing(false);
                  }
                }}
                onRequestNotifications={async () => {
                  if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
                    await Notification.requestPermission().catch(() => {});
                  }
                  handleUpdateSettings({ notificationsEnabled: !settings.notificationsEnabled });
                  showToast(
                    !settings.notificationsEnabled
                      ? 'New release notifications enabled'
                      : 'New release notifications muted'
                  );
                }}
                onPreviewSplash={() => {
                  setShowSplash(true);
                }}
              />
            )}
          </main>
        </div>

        {/* Startup SplashScreen with Dreamly5 Logo & Web Audio Ambient Intro Music */}
        <SplashScreen
          isOpen={showSplash}
          musicEnabled={settings.splashMusicEnabled ?? true}
          isSongPlaying={isPlaying}
          androidTvMode={tvPrefs.androidTvMode}
          onToggleMusicEnabled={(enabled) => handleUpdateSettings({ splashMusicEnabled: enabled })}
          onFinish={() => setShowSplash(false)}
        />

        {/* Mini Player */}
        <MiniPlayer
          track={currentTrack}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          volume={volume}
          isLiked={currentTrack ? likedIds.has(currentTrack.id) : false}
          qualityLabel={qualityLabel}
          sleepRemainingSec={sleepRemainingSec}
          floatingSupported={isFloatingMiniPlayerSupported()}
          musicVideoModeEnabled={settings.musicVideoModeEnabled ?? true}
          mediaMode={mediaMode}
          onWatchVideo={() => handleSelectMediaMode('video')}
          onToggleFloating={() => {
            floatingMiniPlayer.toggle({
              track: currentTrack,
              isPlaying,
              currentTime,
              duration,
            });
          }}
          onTogglePlay={handleUnifiedTogglePlay}
          onPrev={playPrev}
          onNext={() => playNext(false)}
          onVolumeChange={(v) => {
            setVolume(v);
            audioEngine.setVolume(v);
          }}
          onToggleLike={handleToggleLike}
          onExpand={() => setFullPlayerOpen(true)}
        />

        {/* Full Screen Player + Audio/Video Mode + Cover / Auto-Scrolling Synced Lyrics */}
        <FullPlayer
          isOpen={fullPlayerOpen}
          onClose={() => {
            if (mediaModeRef.current === 'video') {
              handleSelectMediaMode('audio');
            }
            setFullPlayerOpen(false);
          }}
          track={currentTrack}
          queue={queue}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          shuffle={shuffle}
          repeatMode={repeatMode}
          crossfadeSeconds={settings.crossfadeSeconds}
          qualityLabel={qualityLabel}
          lyrics={lyrics}
          lyricsLoading={lyricsLoading}
          isLiked={currentTrack ? likedIds.has(currentTrack.id) : false}
          isOffline={currentTrack ? offlineIds.has(currentTrack.id) : false}
          isDownloading={currentTrack ? downloadingIds.has(currentTrack.id) : false}
          sleepRemainingSec={sleepRemainingSec}
          wakeLockStatus={wakeLockStatus}
          onWakeLockStatusChange={setWakeLockStatus}
          autoFullScreen={settings.autoFullScreen}
          rgbCoverBackground={settings.rgbCoverBackground}
          musicVideoModeEnabled={settings.musicVideoModeEnabled ?? true}
          defaultVideoQuality={settings.defaultVideoQuality || 'auto'}
          androidTvMode={tvPrefs.androidTvMode}
          tvPrefs={tvPrefs}
          isOnline={networkStatus !== 'offline'}
          mediaMode={mediaMode}
          videoMatch={videoMatch}
          videoLoading={videoLoading}
          videoInitialSeekSec={videoInitialSeekSec}
          volume={volume}
          onVolumeChange={(v) => {
            setVolume(v);
            audioEngine.setVolume(v);
          }}
          videoPlayerRef={videoPlayerRef}
          onSelectMediaMode={handleSelectMediaMode}
          onVideoTimeUpdate={(cur, dur) => {
            if (mediaModeRef.current !== 'video') return;
            setCurrentTime(cur);
            if (dur > 0) {
              setDuration(dur);
              syncMediaSessionPosition(cur, dur);
            }
          }}
          onVideoPlayStateChange={(playing) => {
            if (mediaModeRef.current !== 'video') return;
            setIsPlaying(playing);
            syncMediaSessionPlaybackState(playing, Boolean(currentTrackRef.current));
          }}
          onVideoEnded={() => {
            if (mediaModeRef.current !== 'video') return;
            handleTrackEnded(false);
          }}
          onVideoUnavailable={handleVideoUnavailable}
          onSetSleepTimer={(mins) => {
            if (mins === null) {
              setSleepRemainingSec(null);
              audioEngine.fadeVolumeForSleep(1);
              showToast('Sleep timer turned off');
            } else {
              setSleepRemainingSec(mins * 60);
              showToast(`Sleep timer set for ${mins} minutes`);
            }
          }}
          onTogglePlay={handleUnifiedTogglePlay}
          onPrev={playPrev}
          onNext={() => playNext(false)}
          onSeek={handleUnifiedSeek}
          onToggleShuffle={() => setShuffle((s) => !s)}
          onCycleRepeat={() =>
            setRepeatMode((r) => {
              const next = r === 'off' ? 'all' : r === 'all' ? 'one' : 'off';
              showToast(
                next === 'all'
                  ? 'Repeat: All Songs'
                  : next === 'one'
                  ? 'Repeat: Current Song (1)'
                  : 'Repeat: Off'
              );
              return next;
            })
          }
          onToggleLike={handleToggleLike}
          onAddToPlaylist={(tr) => setPickerTrack(tr)}
          onDownload={handleDownloadTrack}
          onShare={handleShareTrack}
          onPlayQueueTrack={(tr) => playTrack(tr)}
          onOpenEqualizer={() => setActiveSection('equalizer')}
          onRefreshLyrics={(customQuery) => {
            if (currentTrackRef.current) {
              loadLyricsForTrack(currentTrackRef.current, customQuery);
            }
          }}
        />

        {/* Album / Playlist Detail Modal */}
        <CollectionDetailModal
          collection={openCollection}
          tracks={collectionTracks}
          loading={collectionLoading}
          currentTrackId={currentTrack?.id}
          isPlaying={isPlaying}
          likedIds={likedIds}
          offlineIds={offlineIds}
          downloadingIds={downloadingIds}
          onClose={() => setOpenCollection(null)}
          onPlayTrack={(tr, list) => playTrack(tr, list)}
          onToggleLike={handleToggleLike}
          onAddToPlaylist={(tr) => setPickerTrack(tr)}
          onDownload={handleDownloadTrack}
          onShare={handleShareTrack}
        />

        {/* Add-to-Playlist Picker Modal */}
        <PlaylistPickerModal
          track={pickerTrack}
          playlists={enrichedPlaylists}
          onClose={() => setPickerTrack(null)}
          onAddToExisting={handleAddToExistingPlaylist}
          onCreateAndAdd={(name, tr) => handleCreatePlaylist(name, tr)}
        />

        {/* All-in-1 Create Playlist Studio Modal */}
        <CreatePlaylistModal
          isOpen={createPlaylistOpen}
          defaultLanguage={playlistLanguage}
          onClose={() => setCreatePlaylistOpen(false)}
          onCreate={(payload) => handleCreatePlaylist(payload)}
        />

        {/* Live Download Stats & Metadata Progress Card */}
        <DownloadStatusPanel
          stat={downloadStat}
          onDismiss={() => setDownloadStat(null)}
        />

        {/* Toast Notification */}
        {toast && !downloadStat && (
          <div className="fixed bottom-24 right-4 sm:right-5 z-50 glass-elevated px-4 py-2.5 rounded-xl text-xs font-medium text-white shadow-xl border border-white/[0.12]">
            {toast}
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}
