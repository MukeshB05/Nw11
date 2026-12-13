import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ExternalLink,
  Film,
  Loader2,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  Settings2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MusicVideoMatch, Track, VideoQuality } from '../types/music';
import { formatTime } from '../lib/audioEngine';
import { ArtworkImage } from './ArtworkImage';

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getAvailableQualityLevels?: () => string[];
  getPlaybackQuality?: () => string;
  setPlaybackQuality?: (suggestedQuality: string) => void;
  setPlaybackQualityRange?: (minQuality: string, maxQuality?: string) => void;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    el: HTMLElement | string,
    opts: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      host?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTPlayerInstance }) => void;
        onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
        onPlaybackQualityChange?: (e: { data: string; target: YTPlayerInstance }) => void;
        onError?: (e: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
}

interface QualityChoice {
  id: string; // YT quality code ('highres', 'hd1080', etc.) or 'auto' or 'source'
  label: string;
  shortLabel: string;
  badge?: string;
}

const YT_QUALITY_ORDER = [
  'highres',
  'hd2160',
  'hd1440',
  'hd1080',
  'hd720',
  'large',
  'medium',
  'small',
  'tiny',
] as const;

const YT_QUALITY_META: Record<string, { label: string; shortLabel: string; badge?: string }> = {
  auto: { label: 'Auto (Recommended)', shortLabel: 'Auto' },
  default: { label: 'Auto (Recommended)', shortLabel: 'Auto' },
  highres: { label: '2160p (4K Ultra HD)', shortLabel: '2160p', badge: '4K' },
  hd2160: { label: '2160p (4K Ultra HD)', shortLabel: '2160p', badge: '4K' },
  hd1440: { label: '1440p (2K QHD)', shortLabel: '1440p', badge: '2K' },
  hd1080: { label: '1080p (Full HD)', shortLabel: '1080p', badge: 'FHD' },
  hd720: { label: '720p (HD)', shortLabel: '720p', badge: 'HD' },
  large: { label: '480p (SD)', shortLabel: '480p' },
  medium: { label: '360p', shortLabel: '360p' },
  small: { label: '240p', shortLabel: '240p' },
  tiny: { label: '144p', shortLabel: '144p' },
};

const DEFAULT_QUALITY_PREF_MAP: Record<VideoQuality, string[]> = {
  auto: ['auto'],
  '2160p': ['highres', 'hd2160', 'hd1440', 'hd1080', 'hd720', 'large', 'medium'],
  '1440p': ['hd1440', 'hd1080', 'hd720', 'large', 'medium'],
  '1080p': ['hd1080', 'hd720', 'large', 'medium'],
  '720p': ['hd720', 'large', 'medium'],
  '480p': ['large', 'medium', 'small'],
  '360p': ['medium', 'small', 'tiny'],
};

const VIDEO_QUALITY_DISPLAY: Record<VideoQuality, string> = {
  auto: 'Auto',
  '2160p': '2160p',
  '1440p': '1440p',
  '1080p': '1080p',
  '720p': '720p',
  '480p': '480p',
  '360p': '360p',
};

function resolveBestYtQualityCode(
  preferred: VideoQuality,
  availableLevels: string[]
): string {
  if (preferred === 'auto') return 'auto';
  const prefs = DEFAULT_QUALITY_PREF_MAP[preferred] || ['auto'];
  if (availableLevels.length === 0) {
    return prefs[0];
  }
  for (const candidate of prefs) {
    if (availableLevels.includes(candidate)) {
      return candidate;
    }
  }
  const highestAvailable = YT_QUALITY_ORDER.find((lvl) => availableLevels.includes(lvl));
  return highestAvailable || 'auto';
}

function getFullscreenDocumentElement(): Element | null {
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
    mozFullScreenElement?: Element | null;
    msFullscreenElement?: Element | null;
  };
  return (
    doc.fullscreenElement ||
    doc.webkitFullscreenElement ||
    doc.mozFullScreenElement ||
    doc.msFullscreenElement ||
    null
  );
}

async function requestCrossBrowserFullscreen(el: HTMLElement): Promise<boolean> {
  const target = el as HTMLElement & {
    webkitRequestFullscreen?: (options?: unknown) => Promise<void> | void;
    webkitRequestFullScreen?: () => Promise<void> | void;
    mozRequestFullScreen?: () => Promise<void> | void;
    msRequestFullscreen?: () => Promise<void> | void;
  };
  try {
    if (typeof target.requestFullscreen === 'function') {
      try {
        await target.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      } catch {
        await target.requestFullscreen();
      }
      return true;
    }
    if (typeof target.webkitRequestFullscreen === 'function') {
      await target.webkitRequestFullscreen();
      return true;
    }
    if (typeof target.webkitRequestFullScreen === 'function') {
      await target.webkitRequestFullScreen();
      return true;
    }
    if (typeof target.mozRequestFullScreen === 'function') {
      await target.mozRequestFullScreen();
      return true;
    }
    if (typeof target.msRequestFullscreen === 'function') {
      await target.msRequestFullscreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

async function exitCrossBrowserFullscreen(): Promise<void> {
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
    mozFullScreenElement?: Element | null;
    msFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void> | void;
    mozCancelFullScreen?: () => Promise<void> | void;
    msExitFullscreen?: () => Promise<void> | void;
  };
  try {
    if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    } else if (doc.mozFullScreenElement && typeof doc.mozCancelFullScreen === 'function') {
      await doc.mozCancelFullScreen();
    } else if (doc.msFullscreenElement && typeof doc.msExitFullscreen === 'function') {
      await doc.msExitFullscreen();
    }
  } catch {
    // ignore native exit quirks
  }
}

async function lockLandscapeOrientation(): Promise<boolean> {
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orientation && typeof orientation.lock === 'function') {
      await orientation.lock('landscape');
      return true;
    }
  } catch {
    // Expected on iOS Safari, desktop browsers, or sandboxed iframes
  }
  try {
    const legacy = screen as unknown as {
      lockOrientation?: (o: string | string[]) => boolean;
      mozLockOrientation?: (o: string | string[]) => boolean;
      msLockOrientation?: (o: string | string[]) => boolean;
    };
    if (typeof legacy.lockOrientation === 'function') {
      return Boolean(legacy.lockOrientation('landscape'));
    }
    if (typeof legacy.mozLockOrientation === 'function') {
      return Boolean(legacy.mozLockOrientation('landscape'));
    }
    if (typeof legacy.msLockOrientation === 'function') {
      return Boolean(legacy.msLockOrientation('landscape'));
    }
  } catch {
    // ignore
  }
  return false;
}

function unlockScreenOrientation(): void {
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      unlock?: () => void;
    };
    orientation?.unlock?.();
  } catch {
    // ignore
  }
  try {
    const legacy = screen as unknown as {
      unlockOrientation?: () => void;
      mozUnlockOrientation?: () => void;
      msUnlockOrientation?: () => void;
    };
    legacy.unlockOrientation?.();
    legacy.mozUnlockOrientation?.();
    legacy.msUnlockOrientation?.();
  } catch {
    // ignore
  }
}

let ytApiPromise: Promise<YTGlobal> | null = null;

function loadYouTubeIframeApi(): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  const win = window as unknown as {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  };
  if (win.YT && typeof win.YT.Player === 'function') {
    return Promise.resolve(win.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTGlobal>((resolve, reject) => {
    const prevReady = win.onYouTubeIframeAPIReady;
    const timeoutId = window.setTimeout(() => {
      ytApiPromise = null;
      reject(new Error('YouTube Player API timed out'));
    }, 10000);

    win.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeoutId);
      if (typeof prevReady === 'function') {
        try {
          prevReady();
        } catch {
          // ignore
        }
      }
      if (win.YT && typeof win.YT.Player === 'function') {
        resolve(win.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('YouTube Player API missing'));
      }
    };

    const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        window.clearTimeout(timeoutId);
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube Player API'));
      };
      document.head.appendChild(tag);
    }
  });

  return ytApiPromise;
}

export interface MusicVideoPlayerHandle {
  getPosition: () => { position: number; duration: number };
  seek: (seconds: number) => void;
  setPlaying: (playing: boolean) => void;
  toggleFullscreen: () => void;
  exitFullscreen: () => void;
  isFullscreen: () => boolean;
}

interface MusicVideoPlayerProps {
  track: Track;
  videoMatch: MusicVideoMatch | null;
  loading: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  initialSeekSeconds: number;
  volume: number;
  defaultVideoQuality: VideoQuality;
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onPlayStateChange: (playing: boolean) => void;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange?: (volume: number) => void;
  onVideoEnded: () => void;
  onVideoUnavailable: (reason: string) => void;
  onBackToAudio: () => void;
}

export const MusicVideoPlayer = forwardRef<MusicVideoPlayerHandle, MusicVideoPlayerProps>(
  function MusicVideoPlayer(
    {
      track,
      videoMatch,
      loading,
      isPlaying,
      currentTime,
      duration,
      initialSeekSeconds,
      volume,
      defaultVideoQuality,
      onTimeUpdate,
      onPlayStateChange,
      onTogglePlay,
      onSeek,
      onVolumeChange,
      onVideoEnded,
      onVideoUnavailable,
      onBackToAudio,
    },
    ref
  ) {
    const stageRef = useRef<HTMLDivElement | null>(null);
    const ytHostRef = useRef<HTMLDivElement | null>(null);
    const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
    const htmlVideoRef = useRef<HTMLVideoElement | null>(null);
    const ytReadyRef = useRef(false);
    const latestPosRef = useRef({ position: initialSeekSeconds, duration: track.duration || 0 });
    const hideTimerRef = useRef<number | null>(null);
    const lastVolumeBeforeMuteRef = useRef<number>(volume > 0 ? volume : 1);
    const isSeekingRef = useRef(false);

    const [isStageFullscreen, setIsStageFullscreen] = useState(false);
    const [isCssFullscreen, setIsCssFullscreen] = useState(false);
    const [playerReady, setPlayerReady] = useState(false);
    const [controlsVisible, setControlsVisible] = useState(true);
    const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
    const [availableYtLevels, setAvailableYtLevels] = useState<string[]>([]);
    const [selectedQualityCode, setSelectedQualityCode] = useState<string>(
      defaultVideoQuality === 'auto' ? 'auto' : DEFAULT_QUALITY_PREF_MAP[defaultVideoQuality][0]
    );
    const [activePlaybackQuality, setActivePlaybackQuality] = useState<string>('');
    const [directVideoHeight, setDirectVideoHeight] = useState<number>(0);
    const [viewportSize, setViewportSize] = useState(() => ({
      width: typeof window !== 'undefined' ? window.innerWidth : 1280,
      height: typeof window !== 'undefined' ? window.innerHeight : 720,
    }));

    const isFullscreenActive = isStageFullscreen || isCssFullscreen;
    const isPortraitViewport = viewportSize.height > viewportSize.width;
    const isRotatedLandscape = isFullscreenActive && isPortraitViewport;

    const qualityMenuOpenRef = useRef(qualityMenuOpen);
    qualityMenuOpenRef.current = qualityMenuOpen;

    const callbacksRef = useRef({
      onTimeUpdate,
      onPlayStateChange,
      onVideoEnded,
      onVideoUnavailable,
      isPlaying,
      volume,
      initialSeekSeconds,
      defaultVideoQuality,
    });

    useEffect(() => {
      if (volume > 0) {
        lastVolumeBeforeMuteRef.current = volume;
      }
      callbacksRef.current = {
        onTimeUpdate,
        onPlayStateChange,
        onVideoEnded,
        onVideoUnavailable,
        isPlaying,
        volume,
        initialSeekSeconds,
        defaultVideoQuality,
      };
    });

    // Clear auto-hide timer helper
    const clearHideTimer = useCallback(() => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    }, []);

    // Schedule 2-second inactivity hide ONLY while playing and quality menu is closed
    const scheduleAutoHide = useCallback(() => {
      clearHideTimer();
      if (!callbacksRef.current.isPlaying || qualityMenuOpenRef.current) {
        setControlsVisible(true);
        return;
      }
      hideTimerRef.current = window.setTimeout(() => {
        if (callbacksRef.current.isPlaying && !qualityMenuOpenRef.current) {
          setControlsVisible(false);
        }
      }, 2000);
    }, [clearHideTimer]);

    // Touch / interaction handler: immediately show controls & restart 2s inactivity timer
    const revealControls = useCallback(() => {
      setControlsVisible(true);
      scheduleAutoHide();
    }, [scheduleAutoHide]);

    // Enforce exact auto-hide rules on Play / Pause / Menu transitions without pausing/restarting video
    useEffect(() => {
      if (!isPlaying) {
        clearHideTimer();
        setControlsVisible(true);
        return;
      }
      setControlsVisible(true);
      if (qualityMenuOpen) {
        clearHideTimer();
      } else {
        scheduleAutoHide();
      }
      return () => clearHideTimer();
    }, [isPlaying, qualityMenuOpen, clearHideTimer, scheduleAutoHide]);

    // Cleanup timer & orientation lock on unmount
    useEffect(() => {
      return () => {
        clearHideTimer();
        unlockScreenOrientation();
        if (typeof document !== 'undefined') {
          document.body.style.overflow = '';
        }
      };
    }, [clearHideTimer]);

    // Track viewport dimensions & orientation changes across all browsers
    useEffect(() => {
      const updateSize = () => {
        setViewportSize({
          width: window.innerWidth,
          height: window.innerHeight,
        });
      };
      window.addEventListener('resize', updateSize);
      window.addEventListener('orientationchange', updateSize);
      return () => {
        window.removeEventListener('resize', updateSize);
        window.removeEventListener('orientationchange', updateSize);
      };
    }, []);

    // Sync cross-browser native fullscreen state
    useEffect(() => {
      const onFs = () => {
        const fsEl = getFullscreenDocumentElement();
        const stageIsNativeFs = Boolean(fsEl && stageRef.current && fsEl === stageRef.current);
        setIsStageFullscreen(stageIsNativeFs);
        if (!stageIsNativeFs && !isCssFullscreen) {
          unlockScreenOrientation();
        }
        revealControls();
      };
      document.addEventListener('fullscreenchange', onFs);
      document.addEventListener('webkitfullscreenchange', onFs);
      document.addEventListener('mozfullscreenchange', onFs);
      document.addEventListener('MSFullscreenChange', onFs);
      return () => {
        document.removeEventListener('fullscreenchange', onFs);
        document.removeEventListener('webkitfullscreenchange', onFs);
        document.removeEventListener('mozfullscreenchange', onFs);
        document.removeEventListener('MSFullscreenChange', onFs);
      };
    }, [isCssFullscreen, revealControls]);

    // Prevent background scroll when CSS fullscreen fallback is active
    useEffect(() => {
      if (isCssFullscreen) {
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
          document.body.style.overflow = prev;
        };
      }
    }, [isCssFullscreen]);

    const enterFullscreen = useCallback(async () => {
      revealControls();
      const stage = stageRef.current;
      let enteredNative = false;
      if (stage) {
        enteredNative = await requestCrossBrowserFullscreen(stage);
      }
      if (!enteredNative) {
        setIsCssFullscreen(true);
      }
      await lockLandscapeOrientation();
      setViewportSize({ width: window.innerWidth, height: window.innerHeight });
    }, [revealControls]);

    const exitFullscreen = useCallback(async () => {
      setIsCssFullscreen(false);
      await exitCrossBrowserFullscreen();
      unlockScreenOrientation();
      setViewportSize({ width: window.innerWidth, height: window.innerHeight });
      revealControls();
    }, [revealControls]);

    const toggleFullscreen = useCallback(async () => {
      if (isFullscreenActive) {
        await exitFullscreen();
      } else {
        await enterFullscreen();
      }
    }, [isFullscreenActive, enterFullscreen, exitFullscreen]);

    // Close quality menu when clicking outside
    useEffect(() => {
      if (!qualityMenuOpen) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setQualityMenuOpen(false);
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [qualityMenuOpen]);

    // Sync YouTube quality helper (never restarts or pauses video)
    const applyYtQuality = useCallback((player: YTPlayerInstance, code: string) => {
      try {
        if (code === 'auto' || code === 'default') {
          player.setPlaybackQuality?.('default');
          player.setPlaybackQualityRange?.('tiny', 'highres');
        } else {
          player.setPlaybackQuality?.(code);
          player.setPlaybackQualityRange?.(code, code);
        }
      } catch {
        // ignore YT API quality hint limitations
      }
    }, []);

    const refreshYtQualities = useCallback(
      (player: YTPlayerInstance, applyDefaultIfAutoPending = false) => {
        try {
          const rawLevels = player.getAvailableQualityLevels?.() || [];
          const filtered = rawLevels.filter((lvl) => lvl && lvl !== 'unknown');
          if (filtered.length > 0) {
            setAvailableYtLevels(filtered);
            if (applyDefaultIfAutoPending) {
              const targetCode = resolveBestYtQualityCode(
                callbacksRef.current.defaultVideoQuality,
                filtered
              );
              setSelectedQualityCode(targetCode);
              if (targetCode !== 'auto') {
                applyYtQuality(player, targetCode);
              }
            }
          }
          const curQ = player.getPlaybackQuality?.();
          if (curQ && curQ !== 'unknown') {
            setActivePlaybackQuality(curQ);
          }
        } catch {
          // ignore
        }
      },
      [applyYtQuality]
    );

    // Reset quality & ready state on new video track while keeping defaultVideoQuality preference
    useEffect(() => {
      setAvailableYtLevels([]);
      setActivePlaybackQuality('');
      setDirectVideoHeight(0);
      setQualityMenuOpen(false);
      setSelectedQualityCode(
        defaultVideoQuality === 'auto' ? 'auto' : DEFAULT_QUALITY_PREF_MAP[defaultVideoQuality][0]
      );
    }, [videoMatch?.videoId, videoMatch?.videoUrl, defaultVideoQuality]);

    // Apply updated defaultVideoQuality setting immediately without reloading iframe
    useEffect(() => {
      const targetCode = resolveBestYtQualityCode(defaultVideoQuality, availableYtLevels);
      setSelectedQualityCode(targetCode);
      if (ytPlayerRef.current && ytReadyRef.current) {
        applyYtQuality(ytPlayerRef.current, targetCode);
      }
    }, [defaultVideoQuality, availableYtLevels, applyYtQuality]);

    useImperativeHandle(ref, () => ({
      getPosition: () => {
        if (ytPlayerRef.current && ytReadyRef.current) {
          try {
            const p = ytPlayerRef.current.getCurrentTime();
            const d = ytPlayerRef.current.getDuration();
            return {
              position: Number.isFinite(p) ? p : latestPosRef.current.position,
              duration: Number.isFinite(d) && d > 0 ? d : latestPosRef.current.duration,
            };
          } catch {
            return latestPosRef.current;
          }
        }
        if (htmlVideoRef.current) {
          return {
            position: htmlVideoRef.current.currentTime || 0,
            duration: Number.isFinite(htmlVideoRef.current.duration)
              ? htmlVideoRef.current.duration
              : latestPosRef.current.duration,
          };
        }
        return latestPosRef.current;
      },
      seek: (seconds: number) => {
        const target = Math.max(0, seconds);
        latestPosRef.current.position = target;
        if (ytPlayerRef.current && ytReadyRef.current) {
          try {
            ytPlayerRef.current.seekTo(target, true);
          } catch {
            // ignore
          }
        } else if (htmlVideoRef.current) {
          htmlVideoRef.current.currentTime = target;
        }
      },
      setPlaying: (playing: boolean) => {
        if (ytPlayerRef.current && ytReadyRef.current) {
          try {
            if (playing) ytPlayerRef.current.playVideo();
            else ytPlayerRef.current.pauseVideo();
          } catch {
            // ignore
          }
        } else if (htmlVideoRef.current) {
          if (playing) htmlVideoRef.current.play().catch(() => {});
          else htmlVideoRef.current.pause();
        }
      },
      toggleFullscreen: () => {
        toggleFullscreen();
      },
      exitFullscreen: () => {
        exitFullscreen();
      },
      isFullscreen: () => isFullscreenActive,
    }));

    // Mount & manage YouTube IFrame Player API when provider === 'youtube'
    useEffect(() => {
      if (!videoMatch?.available || videoMatch.provider !== 'youtube' || !videoMatch.videoId) {
        return;
      }

      let cancelled = false;
      let qualityCheckTimeout: number | null = null;
      ytReadyRef.current = false;
      setPlayerReady(false);
      const startSec = Math.max(0, Math.floor(callbacksRef.current.initialSeekSeconds || 0));

      loadYouTubeIframeApi()
        .then((YT) => {
          if (cancelled || !ytHostRef.current) return;
          ytHostRef.current.innerHTML = '';
          const mountNode = document.createElement('div');
          mountNode.className = 'w-full h-full';
          ytHostRef.current.appendChild(mountNode);

          const player = new YT.Player(mountNode, {
            videoId: videoMatch.videoId!,
            width: '100%',
            height: '100%',
            host: 'https://www.youtube.com',
            playerVars: {
              autoplay: callbacksRef.current.isPlaying ? 1 : 0,
              controls: 0,
              modestbranding: 1,
              rel: 0,
              playsinline: 1,
              fs: 0,
              iv_load_policy: 3,
              enablejsapi: 1,
              start: startSec,
              origin: window.location.origin,
            },
            events: {
              onReady: (ev) => {
                if (cancelled) return;
                ytReadyRef.current = true;
                setPlayerReady(true);
                const target = ev.target;
                try {
                  const volPct = Math.round(Math.max(0, Math.min(1, callbacksRef.current.volume)) * 100);
                  target.setVolume(volPct);
                  if (volPct === 0) target.mute();
                  else target.unMute();
                  if (callbacksRef.current.initialSeekSeconds > 1) {
                    target.seekTo(callbacksRef.current.initialSeekSeconds, true);
                  }
                  refreshYtQualities(target, true);
                  if (callbacksRef.current.isPlaying) {
                    target.playVideo();
                  } else {
                    target.pauseVideo();
                  }
                  qualityCheckTimeout = window.setTimeout(() => {
                    if (!cancelled && ytPlayerRef.current) {
                      refreshYtQualities(ytPlayerRef.current, true);
                    }
                  }, 700);
                } catch {
                  // ignore YouTube ready quirks
                }
              },
              onStateChange: (ev) => {
                if (cancelled) return;
                if (ev.data === 1) {
                  refreshYtQualities(ev.target, false);
                  callbacksRef.current.onPlayStateChange(true);
                } else if (ev.data === 2) {
                  callbacksRef.current.onPlayStateChange(false);
                } else if (ev.data === 3 || ev.data === 5) {
                  refreshYtQualities(ev.target, false);
                } else if (ev.data === 0) {
                  callbacksRef.current.onVideoEnded();
                }
              },
              onPlaybackQualityChange: (ev) => {
                if (cancelled) return;
                if (ev.data) {
                  setActivePlaybackQuality(ev.data);
                }
                refreshYtQualities(ev.target, false);
              },
              onError: (ev) => {
                if (cancelled) return;
                const code = ev.data;
                const msg =
                  code === 101 || code === 150
                    ? 'YouTube embedding is disabled for this official video — continuing audio playback.'
                    : 'This music video is currently unavailable — continuing audio playback.';
                callbacksRef.current.onVideoUnavailable(msg);
              },
            },
          });

          ytPlayerRef.current = player;
        })
        .catch(() => {
          if (!cancelled) {
            callbacksRef.current.onVideoUnavailable(
              'YouTube video player failed to load — continuing audio playback.'
            );
          }
        });

      return () => {
        cancelled = true;
        if (qualityCheckTimeout !== null) {
          window.clearTimeout(qualityCheckTimeout);
        }
        ytReadyRef.current = false;
        setPlayerReady(false);
        if (ytPlayerRef.current) {
          try {
            ytPlayerRef.current.destroy();
          } catch {
            // ignore
          }
          ytPlayerRef.current = null;
        }
      };
    }, [videoMatch?.available, videoMatch?.provider, videoMatch?.videoId, refreshYtQualities]);

    // Poll YouTube time smoothly to keep Seekbar, MiniPlayer, and Lyrics synced
    useEffect(() => {
      if (!videoMatch?.available || videoMatch.provider !== 'youtube' || !playerReady) return;
      const timer = window.setInterval(() => {
        if (!ytPlayerRef.current || !ytReadyRef.current) return;
        try {
          const cur = ytPlayerRef.current.getCurrentTime();
          const dur = ytPlayerRef.current.getDuration();
          if (Number.isFinite(cur)) {
            const safeDur = Number.isFinite(dur) && dur > 0 ? dur : latestPosRef.current.duration;
            latestPosRef.current = { position: cur, duration: safeDur };
            callbacksRef.current.onTimeUpdate(cur, safeDur);
          }
        } catch {
          // ignore
        }
      }, 250);
      return () => window.clearInterval(timer);
    }, [videoMatch?.available, videoMatch?.provider, playerReady]);

    // Sync volume changes cleanly to active video player
    useEffect(() => {
      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          const pct = Math.round(Math.max(0, Math.min(1, volume)) * 100);
          ytPlayerRef.current.setVolume(pct);
          if (pct === 0) ytPlayerRef.current.mute();
          else ytPlayerRef.current.unMute();
        } catch {
          // ignore
        }
      }
      if (htmlVideoRef.current) {
        htmlVideoRef.current.volume = Math.max(0, Math.min(1, volume));
        htmlVideoRef.current.muted = volume === 0;
      }
    }, [volume]);

    // Sync external play/pause toggles cleanly when direct HTML video is active
    useEffect(() => {
      if (!videoMatch?.available || videoMatch.provider !== 'direct' || !htmlVideoRef.current) return;
      if (isPlaying) {
        htmlVideoRef.current.play().catch(() => {});
      } else {
        htmlVideoRef.current.pause();
      }
    }, [isPlaying, videoMatch?.available, videoMatch?.provider]);

    // Compute available Video Quality options strictly based on the video source
    const qualityChoices = useMemo<QualityChoice[]>(() => {
      if (!videoMatch?.available) return [];

      if (videoMatch.provider === 'direct') {
        const resLabel =
          directVideoHeight >= 2160
            ? '2160p (4K)'
            : directVideoHeight >= 1440
            ? '1440p'
            : directVideoHeight >= 1080
            ? '1080p'
            : directVideoHeight >= 720
            ? '720p'
            : directVideoHeight >= 480
            ? '480p'
            : directVideoHeight > 0
            ? `${directVideoHeight}p`
            : 'Source';
        return [
          {
            id: 'source',
            label: directVideoHeight > 0 ? `Source Stream (${resLabel})` : 'Auto (Source Stream)',
            shortLabel: resLabel,
            badge: directVideoHeight >= 720 ? 'HD' : undefined,
          },
        ];
      }

      const choices: QualityChoice[] = [
        {
          id: 'auto',
          label: 'Auto (Recommended)',
          shortLabel: 'Auto',
        },
      ];

      const orderedDetected = YT_QUALITY_ORDER.filter((lvl) => availableYtLevels.includes(lvl));
      for (const lvl of orderedDetected) {
        const meta = YT_QUALITY_META[lvl];
        if (meta && !choices.some((c) => c.shortLabel === meta.shortLabel)) {
          choices.push({
            id: lvl,
            label: meta.label,
            shortLabel: meta.shortLabel,
            badge: meta.badge,
          });
        }
      }

      if (orderedDetected.length === 0 && defaultVideoQuality !== 'auto') {
        const fallbackCode = DEFAULT_QUALITY_PREF_MAP[defaultVideoQuality][0];
        const meta = YT_QUALITY_META[fallbackCode];
        if (meta) {
          choices.push({
            id: fallbackCode,
            label: `${meta.label} (Preferred)`,
            shortLabel: meta.shortLabel,
            badge: meta.badge,
          });
        }
      }

      return choices;
    }, [videoMatch?.available, videoMatch?.provider, availableYtLevels, directVideoHeight, defaultVideoQuality]);

    const currentQualityLabel = useMemo(() => {
      if (videoMatch?.provider === 'direct') {
        return directVideoHeight > 0 ? `${directVideoHeight}p` : 'Source';
      }
      if (selectedQualityCode === 'auto' || selectedQualityCode === 'default') {
        const activeMeta = activePlaybackQuality ? YT_QUALITY_META[activePlaybackQuality] : null;
        if (activeMeta && activeMeta.shortLabel !== 'Auto') {
          return `Auto (${activeMeta.shortLabel})`;
        }
        return defaultVideoQuality !== 'auto' && availableYtLevels.length === 0
          ? VIDEO_QUALITY_DISPLAY[defaultVideoQuality]
          : 'Auto';
      }
      return YT_QUALITY_META[selectedQualityCode]?.shortLabel || 'Auto';
    }, [
      videoMatch?.provider,
      directVideoHeight,
      selectedQualityCode,
      activePlaybackQuality,
      defaultVideoQuality,
      availableYtLevels.length,
    ]);

    const handleSelectQuality = (choiceId: string) => {
      revealControls();
      if (videoMatch?.provider === 'direct') {
        setQualityMenuOpen(false);
        return;
      }
      setSelectedQualityCode(choiceId);
      setQualityMenuOpen(false);
      if (ytPlayerRef.current && ytReadyRef.current) {
        applyYtQuality(ytPlayerRef.current, choiceId);
      }
    };

    const handleStagePlayToggle = (e?: React.MouseEvent) => {
      e?.stopPropagation();
      revealControls();
      const nextPlaying = !isPlaying;
      // Direct synchronous gesture call keeps mobile Safari/Chrome happy
      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          if (nextPlaying) ytPlayerRef.current.playVideo();
          else ytPlayerRef.current.pauseVideo();
        } catch {
          // ignore
        }
      } else if (htmlVideoRef.current) {
        if (nextPlaying) htmlVideoRef.current.play().catch(() => {});
        else htmlVideoRef.current.pause();
      }
      onTogglePlay();
    };

    const updateSeekFromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
      if (duration <= 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = isRotatedLandscape
        ? (e.clientY - rect.top) / Math.max(1, rect.height)
        : (e.clientX - rect.left) / Math.max(1, rect.width);
      const clamped = Math.max(0, Math.min(1, ratio));
      onSeek(clamped * duration);
    };

    const handleCustomSeekBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      revealControls();
      isSeekingRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
      updateSeekFromPointer(e);
    };

    const handleCustomSeekBarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isSeekingRef.current) return;
      e.stopPropagation();
      revealControls();
      updateSeekFromPointer(e);
    };

    const handleCustomSeekBarPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isSeekingRef.current) return;
      e.stopPropagation();
      isSeekingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      revealControls();
    };

    const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

    if (loading) {
      return (
        <div className="relative w-full aspect-video max-h-[44dvh] sm:max-h-[48dvh] rounded-2xl overflow-hidden bg-zinc-950 border border-white/[0.12] flex items-center justify-center shadow-2xl">
          {track.artwork && (
            <img
              src={track.artwork}
              alt={track.title}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-25 blur-xl scale-110"
            />
          )}
          <div className="relative z-10 flex flex-col items-center gap-3 text-center px-4">
            <Loader2 size={28} className="animate-spin text-[var(--accent-hex)]" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">Finding Official Music Video</p>
              <p className="text-xs text-zinc-400">
                Matching &ldquo;{track.title}&rdquo; &middot; {track.artist}
              </p>
            </div>
          </div>
        </div>
      );
    }

    if (!videoMatch?.available) {
      return (
        <div className="relative w-full aspect-video max-h-[44dvh] sm:max-h-[48dvh] rounded-2xl overflow-hidden bg-zinc-950 border border-white/[0.12] flex items-center justify-center shadow-2xl p-6">
          {track.artwork && (
            <ArtworkImage
              src={track.artwork}
              alt={track.title}
              className="absolute inset-0 w-full h-full opacity-20 blur-xl scale-110"
              iconSize={48}
            />
          )}
          <div className="relative z-10 max-w-md text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-white/[0.08] border border-white/[0.12] flex items-center justify-center mx-auto text-zinc-300">
              <AlertCircle size={22} />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">Music Video Unavailable</p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {videoMatch?.reason ||
                  'No embeddable official music video was found for this song. Audio playback remains active.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onBackToAudio}
              className="px-4 py-2 rounded-xl bg-[var(--accent-hex)] text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity"
            >
              Return to Album Artwork
            </button>
          </div>
        </div>
      );
    }

    const stageClassName = isFullscreenActive
      ? isRotatedLandscape
        ? 'fixed z-[100] bg-black overflow-hidden select-none'
        : 'fixed inset-0 z-[100] w-screen h-[100dvh] bg-black overflow-hidden select-none'
      : 'relative w-full aspect-video max-h-[44dvh] sm:max-h-[48dvh] landscape:max-h-[54dvh] rounded-2xl overflow-hidden bg-black border border-white/[0.14] shadow-2xl select-none';

    const rotatedStyle = isRotatedLandscape
      ? {
          width: '100dvh',
          height: '100vw',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%) rotate(90deg)',
        }
      : undefined;

    return (
      <div
        ref={stageRef}
        style={rotatedStyle}
        className={stageClassName}
        onPointerDownCapture={revealControls}
        onTouchStartCapture={revealControls}
        onMouseMove={revealControls}
      >
        {/* Active Video Surface (Never unmounted or paused when controls hide) */}
        {videoMatch.provider === 'youtube' ? (
          <div ref={ytHostRef} className="w-full h-full bg-black pointer-events-none" />
        ) : (
          <video
            ref={htmlVideoRef}
            src={videoMatch.videoUrl}
            poster={track.artwork}
            playsInline
            autoPlay={isPlaying}
            onLoadedMetadata={(e) => {
              const el = e.currentTarget;
              if (initialSeekSeconds > 1 && Number.isFinite(el.duration) && initialSeekSeconds < el.duration) {
                el.currentTime = initialSeekSeconds;
              }
              el.volume = Math.max(0, Math.min(1, volume));
              el.muted = volume === 0;
              if (el.videoHeight > 0) setDirectVideoHeight(el.videoHeight);
              setPlayerReady(true);
            }}
            onResize={(e) => {
              if (e.currentTarget.videoHeight > 0) {
                setDirectVideoHeight(e.currentTarget.videoHeight);
              }
            }}
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              latestPosRef.current = {
                position: el.currentTime || 0,
                duration: Number.isFinite(el.duration) ? el.duration : track.duration || 0,
              };
              onTimeUpdate(el.currentTime || 0, el.duration || 0);
            }}
            onPlay={() => onPlayStateChange(true)}
            onPause={() => onPlayStateChange(false)}
            onEnded={onVideoEnded}
            onError={() =>
              onVideoUnavailable('Direct video stream failed to load — continuing audio playback.')
            }
            className="w-full h-full object-contain bg-black"
          />
        )}

        {/* Transparent Screen Interaction Layer:
            - When controls are hidden during playback, catches first touch/tap/move to reveal controls immediately without pausing video.
            - When controls are visible, allows tapping the video area to reveal/reset 2s timer or close an open quality menu. */}
        <div
          className="absolute inset-0 z-10 cursor-pointer bg-transparent"
          onPointerDown={(e) => {
            e.stopPropagation();
            if (qualityMenuOpen) {
              setQualityMenuOpen(false);
            }
            revealControls();
          }}
          aria-hidden="true"
        />

        {/* Video Overlay Scrims + Top & Bottom Controls (Auto-hide after 2s playing; stay visible on pause) */}
        <div
          className={`absolute inset-0 z-20 flex flex-col justify-between transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Top Gradient Scrim & 4 Video Options Bar */}
          <div
            className="relative flex flex-wrap items-center justify-between gap-2 px-2.5 sm:px-4 pt-2.5 sm:pt-3 pb-6 bg-gradient-to-b from-black/85 via-black/45 to-transparent"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {/* Left Track & Active Source Info */}
            <div className="min-w-0 flex-1 hidden sm:flex items-center gap-2 pr-2">
              <div className="w-7 h-7 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                <Film size={13} className="text-[var(--accent-hex)]" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">
                  {track.title}
                </p>
                <p className="text-[10px] text-zinc-300 truncate">
                  {track.artist}
                  {videoMatch.channel ? ` · ${videoMatch.channel}` : ''}
                </p>
              </div>
            </div>

            {/* Required 4 Full Music Player Video Options:
                1. Audio Mode  |  2. Open External Link  |  3. Fullscreen Video  |  4. Video Quality */}
            <div className="flex flex-wrap items-center justify-end gap-1.5 ml-auto">
              {/* 1. Audio Mode */}
              <button
                type="button"
                onClick={() => {
                  if (isFullscreenActive) {
                    exitFullscreen();
                  }
                  onBackToAudio();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[38px] rounded-xl bg-black/75 hover:bg-black/90 border border-white/15 text-[11px] sm:text-xs font-semibold text-white backdrop-blur-md transition-colors whitespace-nowrap"
                title="1. Switch to Audio Mode"
              >
                <Music size={13} className="text-[var(--accent-hex)] shrink-0" />
                <span>Audio Mode</span>
              </button>

              {/* 2. Open External Link */}
              {videoMatch.videoUrl && (
                <a
                  href={videoMatch.videoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => revealControls()}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[38px] rounded-xl bg-black/75 hover:bg-black/90 border border-white/15 text-[11px] sm:text-xs font-semibold text-zinc-100 hover:text-white backdrop-blur-md transition-colors whitespace-nowrap"
                  title="2. Open External Link"
                  aria-label="Open External Link"
                >
                  <ExternalLink size={13} className="shrink-0" />
                  <span className="hidden xs:inline sm:inline">External Link</span>
                </a>
              )}

              {/* 3. Fullscreen Video (Landscape across all browsers) */}
              <button
                type="button"
                onClick={() => toggleFullscreen()}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[38px] rounded-xl bg-black/75 hover:bg-black/90 border border-white/15 text-[11px] sm:text-xs font-semibold text-white backdrop-blur-md transition-colors whitespace-nowrap"
                title={isFullscreenActive ? 'Exit Fullscreen Video' : '3. Fullscreen Video (Landscape)'}
                aria-label={isFullscreenActive ? 'Exit Fullscreen Video' : 'Fullscreen Video'}
              >
                {isFullscreenActive ? (
                  <Minimize2 size={13} className="text-[var(--accent-hex)] shrink-0" />
                ) : (
                  <Maximize2 size={13} className="text-[var(--accent-hex)] shrink-0" />
                )}
                <span>{isFullscreenActive ? 'Exit' : 'Fullscreen'}</span>
              </button>

              {/* 4. Video Quality */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    revealControls();
                    setQualityMenuOpen((v) => !v);
                  }}
                  aria-expanded={qualityMenuOpen}
                  aria-haspopup="menu"
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[38px] rounded-xl border text-[11px] sm:text-xs font-semibold backdrop-blur-md transition-colors whitespace-nowrap ${
                    qualityMenuOpen
                      ? 'bg-[var(--accent-hex)] text-zinc-950 border-[var(--accent-hex)]'
                      : 'bg-black/75 hover:bg-black/90 border-white/15 text-white'
                  }`}
                  title="4. Video Quality"
                >
                  <Settings2 size={13} className="shrink-0" />
                  <span className="font-mono-tabular">{currentQualityLabel}</span>
                </button>

                {qualityMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Video quality options"
                    className="absolute right-0 top-11 w-60 rounded-2xl bg-zinc-950/95 border border-white/15 p-1.5 shadow-2xl backdrop-blur-xl z-40"
                  >
                    <div className="px-2.5 py-1.5 border-b border-white/[0.08] mb-1">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                        Video Quality
                      </p>
                      <p className="text-[10px] text-zinc-400">
                        Available qualities depend on the video source
                      </p>
                    </div>

                    <div className="max-h-52 overflow-y-auto space-y-0.5">
                      {qualityChoices.map((choice) => {
                        const isSelected = selectedQualityCode === choice.id;
                        return (
                          <button
                            key={choice.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={isSelected}
                            onClick={() => handleSelectQuality(choice.id)}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors ${
                              isSelected
                                ? 'bg-white/[0.12] text-white font-semibold'
                                : 'text-zinc-300 hover:bg-white/[0.07] hover:text-white'
                            }`}
                          >
                            <span className="truncate">{choice.label}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {choice.badge && (
                                <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9px] font-mono-tabular text-[var(--accent-hex)] font-bold">
                                  {choice.badge}
                                </span>
                              )}
                              {isSelected && <Check size={13} className="text-[var(--accent-hex)]" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Center Play / Pause Quick Overlay when Paused or Starting */}
          {!isPlaying && (
            <div className="flex items-center justify-center pointer-events-none">
              <button
                type="button"
                onClick={handleStagePlayToggle}
                className="pointer-events-auto w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-white/95 text-zinc-950 flex items-center justify-center shadow-2xl hover:scale-105 active:scale-95 transition-transform"
                aria-label="Play music video"
              >
                <Play size={26} className="fill-current ml-1" />
              </button>
            </div>
          )}

          {/* Bottom Gradient Scrim + Touch-Friendly Transport & Seek Bar (Works in Normal & Landscape Fullscreen) */}
          <div
            className="px-3 sm:px-5 pt-6 pb-2.5 sm:pb-3.5 bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-2"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {/* Interactive Seek Bar (Supports both standard & 90deg CSS-rotated landscape drag/tap) */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="Video playback seek bar"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration || 0)}
              aria-valuenow={Math.round(currentTime)}
              onPointerDown={handleCustomSeekBarPointerDown}
              onPointerMove={handleCustomSeekBarPointerMove}
              onPointerUp={handleCustomSeekBarPointerUp}
              onPointerCancel={handleCustomSeekBarPointerUp}
              className="group/seek relative h-5 flex items-center cursor-pointer touch-none"
            >
              <div className="w-full h-1.5 rounded-full bg-white/25 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent-hex)] transition-[width] duration-100"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div
                className="absolute w-3.5 h-3.5 rounded-full bg-white shadow-md -translate-x-1/2 pointer-events-none"
                style={{ left: `${progressPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={handleStagePlayToggle}
                  className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
                  aria-label={isPlaying ? 'Pause video' : 'Play video'}
                >
                  {isPlaying ? (
                    <Pause size={17} className="fill-current" />
                  ) : (
                    <Play size={17} className="fill-current ml-0.5" />
                  )}
                </button>

                {onVolumeChange && (
                  <button
                    type="button"
                    onClick={() => {
                      revealControls();
                      if (volume > 0) {
                        lastVolumeBeforeMuteRef.current = volume;
                        onVolumeChange(0);
                      } else {
                        onVolumeChange(lastVolumeBeforeMuteRef.current || 1);
                      }
                    }}
                    className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-white/20 text-zinc-200 hover:text-white flex items-center justify-center transition-colors shrink-0"
                    aria-label={volume === 0 ? 'Unmute video' : 'Mute video'}
                  >
                    {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  </button>
                )}

                <span className="text-xs font-mono-tabular text-zinc-200 whitespace-nowrap">
                  {formatTime(currentTime)} <span className="text-zinc-500">/</span> {formatTime(duration)}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isFullscreenActive && (
                  <span className="hidden sm:inline text-xs font-medium text-zinc-300 truncate max-w-[220px]">
                    {videoMatch.title || track.title}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => toggleFullscreen()}
                  className="min-h-[38px] min-w-[38px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
                  aria-label={isFullscreenActive ? 'Exit Fullscreen Video' : 'Fullscreen Video'}
                  title={isFullscreenActive ? 'Exit Fullscreen Video' : 'Fullscreen Video'}
                >
                  {isFullscreenActive ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
