import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Timer,
  Sliders,
  ListMusic,
  AlignLeft,
  Disc3,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  Minus,
  Plus,
  Film,
  Music,
  ShieldCheck,
} from 'lucide-react';
import { LyricsData, MusicVideoMatch, PlayerMediaMode, Track, VideoQuality } from '../types/music';
import { audioEngine, formatTime } from '../lib/audioEngine';
import { CoverRgbPalette, extractCoverRgbPalette } from '../lib/colorExtractor';
import { TvDevicePreferences } from '../lib/tvDevice';
import { ArtworkImage } from './ArtworkImage';
import { ActionBar } from './ActionBar';
import { MusicVideoPlayer, MusicVideoPlayerHandle } from './MusicVideoPlayer';
import { AndroidTVPlayer } from './AndroidTVPlayer';

interface FullPlayerProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track | null;
  queue: Track[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  crossfadeSeconds: number;
  qualityLabel: string;
  lyrics: LyricsData;
  lyricsLoading: boolean;
  isLiked: boolean;
  isOffline: boolean;
  isDownloading: boolean;
  sleepRemainingSec: number | null;
  wakeLockStatus: 'Active' | 'Inactive';
  onWakeLockStatusChange: (status: 'Active' | 'Inactive') => void;
  autoFullScreen: boolean;
  rgbCoverBackground: boolean;
  musicVideoModeEnabled: boolean;
  defaultVideoQuality: VideoQuality;
  mediaMode: PlayerMediaMode;
  videoMatch: MusicVideoMatch | null;
  videoLoading: boolean;
  videoInitialSeekSec: number;
  volume: number;
  onVolumeChange?: (volume: number) => void;
  videoPlayerRef: React.RefObject<MusicVideoPlayerHandle | null>;
  onSelectMediaMode: (mode: PlayerMediaMode) => void;
  onVideoTimeUpdate: (cur: number, dur: number) => void;
  onVideoPlayStateChange: (playing: boolean) => void;
  onVideoEnded: () => void;
  onVideoUnavailable: (reason: string) => void;
  onSetSleepTimer: (minutes: number | null) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onDownload: (track: Track) => void;
  onShare: (track: Track) => void;
  onPlayQueueTrack: (track: Track) => void;
  onOpenEqualizer: () => void;
  onRefreshLyrics?: (customQuery?: { title?: string; artist?: string }) => void;
  androidTvMode?: boolean;
  tvPrefs?: TvDevicePreferences;
  isOnline?: boolean;
}

type FullViewMode = 'cover' | 'lyrics' | 'queue';

export function FullPlayer({
  isOpen,
  onClose,
  track,
  queue,
  isPlaying,
  currentTime,
  duration,
  shuffle,
  repeatMode,
  crossfadeSeconds,
  qualityLabel,
  lyrics,
  lyricsLoading,
  isLiked,
  isOffline,
  isDownloading,
  sleepRemainingSec,
  wakeLockStatus,
  onWakeLockStatusChange,
  autoFullScreen,
  rgbCoverBackground,
  musicVideoModeEnabled,
  defaultVideoQuality,
  mediaMode,
  videoMatch,
  videoLoading,
  videoInitialSeekSec,
  volume,
  onVolumeChange,
  videoPlayerRef,
  onSelectMediaMode,
  onVideoTimeUpdate,
  onVideoPlayStateChange,
  onVideoEnded,
  onVideoUnavailable,
  onSetSleepTimer,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onAddToPlaylist,
  onDownload,
  onShare,
  onPlayQueueTrack,
  onOpenEqualizer,
  onRefreshLyrics,
  androidTvMode = false,
  tvPrefs,
  isOnline = true,
}: FullPlayerProps) {
  const [viewMode, setViewMode] = useState<FullViewMode>('cover');
  const [autoScroll, setAutoScroll] = useState(true);
  const [syncOffsetSec, setSyncOffsetSec] = useState(0);
  const [liveTime, setLiveTime] = useState(currentTime);
  const [showManualSearch, setShowManualSearch] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualArtist, setManualArtist] = useState('');
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [coverRgb, setCoverRgb] = useState<CoverRgbPalette>({
    primary: [24, 92, 74],
    secondary: [28, 36, 62],
    glow: [16, 185, 129],
  });

  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const activePlainRef = useRef<HTMLParagraphElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const ownsWakeLockRef = useRef(false);

  const isVideoViewActive =
    musicVideoModeEnabled && mediaMode === 'video' && Boolean(track && !track.isLocal);
  const useAndroidTvLayout = androidTvMode && !isVideoViewActive;
  const shouldKeepScreenAwake =
    isOpen && isPlaying && (isVideoViewActive || viewMode === 'lyrics' || useAndroidTvLayout);

  // Automatic Screen Wake Lock during Music Video playback & Lyrics scrolling;
  // automatically releases when shifting back to Audio mode, pausing, or minimizing.
  useEffect(() => {
    let mounted = true;

    const releaseOwnedWakeLock = async () => {
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // ignore release errors
        }
        wakeLockRef.current = null;
      }
      if (ownsWakeLockRef.current) {
        ownsWakeLockRef.current = false;
        onWakeLockStatusChange('Inactive');
      }
    };

    const requestPlayerWakeLock = async () => {
      if (!shouldKeepScreenAwake) {
        await releaseOwnedWakeLock();
        return;
      }
      if (wakeLockRef.current) {
        ownsWakeLockRef.current = true;
        onWakeLockStatusChange('Active');
        return;
      }
      try {
        if (
          typeof navigator !== 'undefined' &&
          'wakeLock' in navigator &&
          document.visibilityState === 'visible'
        ) {
          const sentinel = await navigator.wakeLock.request('screen');
          if (!mounted || !shouldKeepScreenAwake) {
            await sentinel.release().catch(() => {});
            return;
          }
          wakeLockRef.current = sentinel;
          ownsWakeLockRef.current = true;
          onWakeLockStatusChange('Active');
          sentinel.addEventListener('release', () => {
            if (wakeLockRef.current === sentinel) {
              wakeLockRef.current = null;
            }
            if (mounted && ownsWakeLockRef.current) {
              ownsWakeLockRef.current = false;
              onWakeLockStatusChange('Inactive');
            }
          });
        }
      } catch {
        if (mounted && ownsWakeLockRef.current) {
          ownsWakeLockRef.current = false;
          onWakeLockStatusChange('Inactive');
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && shouldKeepScreenAwake && mounted) {
        requestPlayerWakeLock();
      }
    };

    requestPlayerWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      if (ownsWakeLockRef.current) {
        ownsWakeLockRef.current = false;
        onWakeLockStatusChange('Inactive');
      }
    };
  }, [shouldKeepScreenAwake, onWakeLockStatusChange]);

  // Extract dynamic RGB colors from current track cover artwork when enabled
  useEffect(() => {
    if (!rgbCoverBackground) return;
    let active = true;
    const artUrl = track?.artwork || track?.artworkSmall;
    extractCoverRgbPalette(artUrl).then((palette) => {
      if (active) setCoverRgb(palette);
    });
    return () => {
      active = false;
    };
  }, [track?.artwork, track?.artworkSmall, rgbCoverBackground]);

  // Sync native browser fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Close on Escape (when not in native fullscreen) or dismiss sleep menu
  useEffect(() => {
    if (!isOpen || useAndroidTvLayout) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (videoPlayerRef.current?.isFullscreen()) {
          videoPlayerRef.current.exitFullscreen();
        } else if (showSleepMenu) {
          setShowSleepMenu(false);
        } else if (!document.fullscreenElement) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, useAndroidTvLayout, showSleepMenu, onClose, videoPlayerRef]);

  // Automatically enter native browser fullscreen if enabled when FullPlayer opens
  useEffect(() => {
    if (isOpen && autoFullScreen && !document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => {});
    }
    if (!isOpen && document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  }, [isOpen, autoFullScreen]);

  const toggleNativeFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        const target = containerRef.current || document.documentElement;
        await target.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback gracefully if restricted inside embedded frame
    }
  };

  // Keep liveTime synced with prop updates (seeks / pause / initial load)
  useEffect(() => {
    setLiveTime(currentTime);
  }, [currentTime]);

  // High-precision 75ms playback clock while viewing synchronized lyrics for instant word/line response
  useEffect(() => {
    if (!isOpen || viewMode !== 'lyrics' || !isPlaying || lyrics.synced.length === 0) return;
    const id = window.setInterval(() => {
      const pos = audioEngine.getPosition().position;
      if (Number.isFinite(pos)) {
        setLiveTime(pos);
      }
    }, 75);
    return () => window.clearInterval(id);
  }, [isOpen, viewMode, isPlaying, lyrics.synced.length]);

  const effectiveSyncedTime = Math.max(0, liveTime + syncOffsetSec);

  // Active synced lyric index (-1 during instrumental intro before first timestamp)
  const activeSyncedIdx = (() => {
    if (lyrics.synced.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.synced.length; i++) {
      if (effectiveSyncedTime >= lyrics.synced[i].time - 0.12) idx = i;
      else break;
    }
    return idx;
  })();

  // Estimated active line index for plain (unsynced) lyrics so auto-scroll works on all songs
  const activePlainIdx = (() => {
    if (lyrics.synced.length > 0 || lyrics.plain.length === 0 || duration <= 0) return -1;
    const ratio = Math.max(0, Math.min(0.999, currentTime / duration));
    return Math.floor(ratio * lyrics.plain.length);
  })();

  // Reset lyrics scroll, sync offset, and manual search fields on track change
  useEffect(() => {
    setSyncOffsetSec(0);
    setShowManualSearch(false);
    setManualTitle(track?.title || '');
    setManualArtist(track?.artist?.split(',')[0]?.trim() || '');
    if (lyricsScrollRef.current) {
      lyricsScrollRef.current.scrollTo({ top: 0 });
    }
  }, [track?.id]);

  // Automatic scrolling strictly inside lyrics container (never jumps outer page)
  useEffect(() => {
    if (!isOpen || !autoScroll || viewMode !== 'lyrics') return;
    const container = lyricsScrollRef.current;
    if (!container) return;

    if (lyrics.synced.length > 0 && activeSyncedIdx === -1) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const targetEl =
      lyrics.synced.length > 0 ? activeLyricRef.current : activePlainRef.current;

    if (!targetEl) return;

    const containerRect = container.getBoundingClientRect();
    const targetRect = targetEl.getBoundingClientRect();
    const offsetInside = targetRect.top - containerRect.top + container.scrollTop;
    const centerTop = Math.max(
      0,
      offsetInside - container.clientHeight / 2 + targetEl.clientHeight / 2
    );

    container.scrollTo({
      top: centerTop,
      behavior: 'smooth',
    });
  }, [activeSyncedIdx, activePlainIdx, isOpen, autoScroll, viewMode, lyrics.synced.length, lyrics.plain.length]);

  // Live Audio Spectrum Visualizer (active in Cover audio mode)
  useEffect(() => {
    if (!isOpen || useAndroidTvLayout || viewMode !== 'cover' || mediaMode === 'video') return;
    let rafId = 0;
    const freqData = new Uint8Array(new ArrayBuffer(64));

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          const hasData = isPlaying && audioEngine.getFrequencyData(freqData);
          const barCount = 32;
          const barWidth = Math.max(3, Math.floor((w - (barCount - 1) * 4) / barCount));
          const accentColor =
            getComputedStyle(document.documentElement).getPropertyValue('--accent-hex').trim() || '#10b981';
          const spectrumColor = rgbCoverBackground
            ? `rgb(${coverRgb.glow[0]}, ${coverRgb.glow[1]}, ${coverRgb.glow[2]})`
            : accentColor;
          const nowSec = performance.now() / 1000;

          for (let i = 0; i < barCount; i++) {
            const val = hasData
              ? freqData[i] / 255
              : isPlaying
              ? 0.24 + 0.22 * Math.abs(Math.sin(nowSec * 3.1 + i * 0.42))
              : 0.06;
            const barH = Math.max(3, val * h);
            const x = i * (barWidth + 4);
            const y = h - barH;
            ctx.fillStyle = spectrumColor;
            ctx.globalAlpha = 0.4 + val * 0.6;
            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barH, 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, isPlaying, useAndroidTvLayout, viewMode, mediaMode, coverRgb, rgbCoverBackground]);

  if (!isOpen || !track) return null;

  if (useAndroidTvLayout && tvPrefs) {
    return (
      <div ref={containerRef} className="fixed inset-0 z-50 w-screen h-[100dvh]">
        <AndroidTVPlayer
          isOpen={isOpen}
          onClose={onClose}
          track={track}
          queue={queue}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          volume={volume}
          shuffle={shuffle}
          repeatMode={repeatMode}
          qualityLabel={qualityLabel}
          lyrics={lyrics}
          lyricsLoading={lyricsLoading}
          isLiked={isLiked}
          rgbCoverBackground={rgbCoverBackground}
          coverRgb={coverRgb}
          musicVideoModeEnabled={musicVideoModeEnabled}
          isNativeFullscreen={isNativeFullscreen}
          isOnline={isOnline}
          tvPrefs={tvPrefs}
          onToggleFullscreen={toggleNativeFullscreen}
          onOpenVideoMode={() => onSelectMediaMode('video')}
          onTogglePlay={onTogglePlay}
          onPrev={onPrev}
          onNext={onNext}
          onSeek={onSeek}
          onVolumeChange={(v) => onVolumeChange?.(v)}
          onToggleShuffle={onToggleShuffle}
          onCycleRepeat={onCycleRepeat}
          onToggleLike={onToggleLike}
          onPlayQueueTrack={onPlayQueueTrack}
          onRefreshLyrics={onRefreshLyrics ? () => onRefreshLyrics() : undefined}
        />
      </div>
    );
  }

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const hasAnyLyrics = lyrics.synced.length > 0 || lyrics.plain.length > 0;
  const primaryRgbStr = `${coverRgb.primary[0]}, ${coverRgb.primary[1]}, ${coverRgb.primary[2]}`;
  const secondaryRgbStr = `${coverRgb.secondary[0]}, ${coverRgb.secondary[1]}, ${coverRgb.secondary[2]}`;
  const glowRgbStr = `${coverRgb.glow[0]}, ${coverRgb.glow[1]}, ${coverRgb.glow[2]}`;

  const isVideoView = musicVideoModeEnabled && mediaMode === 'video' && !track.isLocal;

  const handleSelectAudioTab = (tab: FullViewMode) => {
    setViewMode(tab);
    if (mediaMode === 'video') {
      onSelectMediaMode('audio');
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 w-screen h-[100dvh] bg-[#09090b] flex flex-col overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      role="dialog"
      aria-modal="true"
      aria-label="Full screen music player"
    >
      {/* Dynamic Album Art Ambient Image Layer */}
      {track.artwork && (
        <div
          className={`absolute inset-0 blur-3xl scale-125 pointer-events-none transition-all duration-700 ${
            rgbCoverBackground ? 'opacity-25' : 'opacity-10'
          }`}
          style={{
            backgroundImage: `url("${track.artwork}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}
      {/* Dynamic Extracted Cover RGB Ambient Gradient (when enabled) */}
      <div
        className="absolute inset-0 pointer-events-none transition-all duration-700"
        style={
          rgbCoverBackground
            ? {
                background: `
                  radial-gradient(circle at 22% 18%, rgba(${primaryRgbStr}, 0.68) 0%, transparent 56%),
                  radial-gradient(circle at 80% 78%, rgba(${secondaryRgbStr}, 0.56) 0%, transparent 58%),
                  linear-gradient(160deg, rgba(${primaryRgbStr}, 0.38) 0%, rgba(9, 9, 11, 0.84) 56%, rgba(${secondaryRgbStr}, 0.34) 100%)
                `,
              }
            : {
                background: 'linear-gradient(180deg, rgba(24, 24, 27, 0.55) 0%, rgba(9, 9, 11, 0.94) 70%)',
              }
        }
      />
      <div className="absolute inset-0 bg-black/25 pointer-events-none" />

      {/* Top Header with AUDIO | VIDEO Toggle and Center View Switcher */}
      <header className="relative z-20 flex items-center justify-between gap-2 px-3 sm:px-6 lg:px-8 min-[1920px]:px-10 min-[3200px]:px-14 py-2.5 sm:py-3.5 border-b border-white/[0.07] shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-zinc-300 hover:text-white min-h-10 shrink-0"
        >
          <ChevronDown size={19} />
          <span>Minimize</span>
        </button>

        {/* Center Switchers: AUDIO | VIDEO + Cover | Lyrics | Up Next (Desktop/Tablet) */}
        <div className="hidden sm:flex items-center gap-2 min-w-0">
          {musicVideoModeEnabled && !track.isLocal && (
            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.07] border border-white/[0.1]"
              role="group"
              aria-label="Audio or Video playback mode"
            >
              <button
                type="button"
                aria-pressed={!isVideoView}
                onClick={() => {
                  setViewMode('cover');
                  onSelectMediaMode('audio');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold tracking-wider transition-colors whitespace-nowrap ${
                  !isVideoView
                    ? 'bg-[var(--accent-hex)] text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Music size={12} />
                <span>AUDIO</span>
              </button>

              <button
                type="button"
                aria-pressed={isVideoView}
                onClick={() => {
                  setViewMode('cover');
                  onSelectMediaMode('video');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold tracking-wider transition-colors whitespace-nowrap ${
                  isVideoView
                    ? 'bg-[var(--accent-hex)] text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Film size={12} />
                <span>VIDEO</span>
              </button>
            </div>
          )}

          <div
            className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] border border-white/[0.08]"
            role="tablist"
            aria-label="Player view mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isVideoView && viewMode === 'cover'}
              onClick={() => handleSelectAudioTab('cover')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                !isVideoView && viewMode === 'cover'
                  ? 'bg-[var(--accent-hex)] text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Disc3 size={14} />
              <span>Cover</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={!isVideoView && viewMode === 'lyrics'}
              onClick={() => handleSelectAudioTab('lyrics')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                !isVideoView && viewMode === 'lyrics'
                  ? 'bg-[var(--accent-hex)] text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <AlignLeft size={14} />
              <span>Lyrics</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={!isVideoView && viewMode === 'queue'}
              onClick={() => handleSelectAudioTab('queue')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                !isVideoView && viewMode === 'queue'
                  ? 'bg-[var(--accent-hex)] text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <ListMusic size={14} />
              <span className="hidden md:inline">Up Next ({queue.length})</span>
              <span className="md:hidden">Queue ({queue.length})</span>
            </button>
          </div>
        </div>

        {/* Right Header Utilities */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span
            className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-mono-tabular border whitespace-nowrap ${
              wakeLockStatus === 'Active'
                ? 'border-[var(--accent-hex)]/40 bg-white/[0.06] text-[var(--accent-hex)]'
                : 'border-white/[0.08] bg-white/[0.03] text-zinc-400'
            }`}
            title={`Screen Wake Lock: ${wakeLockStatus}`}
          >
            <ShieldCheck size={13} />
            <span>Wake Lock: {wakeLockStatus}</span>
          </span>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowSleepMenu((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                sleepRemainingSec
                  ? 'border-[var(--accent-hex)] text-[var(--accent-hex)] bg-white/[0.06]'
                  : 'border-white/[0.1] text-zinc-300 hover:text-white bg-white/[0.04]'
              }`}
            >
              <Timer size={14} />
              <span className="font-mono-tabular">
                {sleepRemainingSec ? formatTime(sleepRemainingSec) : 'Sleep'}
              </span>
            </button>

            {showSleepMenu && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setShowSleepMenu(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 top-10 w-44 glass-elevated rounded-xl p-1.5 shadow-2xl z-30 border border-white/[0.1]">
                  {[null, 15, 30, 45, 60].map((mins) => (
                    <button
                      key={String(mins)}
                      type="button"
                      onClick={() => {
                        onSetSleepTimer(mins);
                        setShowSleepMenu(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs text-zinc-200 hover:bg-white/[0.08] transition-colors"
                    >
                      {mins === null ? 'Turn Off Timer' : `${mins} Minutes`}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenEqualizer();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium border border-white/[0.1] text-zinc-300 hover:text-white bg-white/[0.04] whitespace-nowrap"
            title="Equalizer"
          >
            <Sliders size={14} />
            <span className="hidden lg:inline">Equalizer</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (isVideoView && videoMatch?.available) {
                videoPlayerRef.current?.toggleFullscreen();
              } else {
                toggleNativeFullscreen();
              }
            }}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium border border-white/[0.1] text-zinc-300 hover:text-white bg-white/[0.04] whitespace-nowrap"
            title={isVideoView ? 'Fullscreen Music Video' : isNativeFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
            aria-label={isVideoView ? 'Fullscreen Music Video' : isNativeFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
          >
            {isNativeFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </header>

      {/* Mobile Switcher Bar: AUDIO | VIDEO + Cover | Lyrics | Queue */}
      <div className="sm:hidden relative z-10 px-3 pt-2 pb-1 flex flex-wrap items-center justify-center gap-1.5 shrink-0">
        {musicVideoModeEnabled && !track.isLocal && (
          <div
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.07] border border-white/[0.1]"
            role="group"
            aria-label="Audio or Video playback mode"
          >
            <button
              type="button"
              aria-pressed={!isVideoView}
              onClick={() => {
                setViewMode('cover');
                onSelectMediaMode('audio');
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold tracking-wider transition-colors whitespace-nowrap ${
                !isVideoView
                  ? 'bg-[var(--accent-hex)] text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Music size={11} />
              <span>AUDIO</span>
            </button>
            <button
              type="button"
              aria-pressed={isVideoView}
              onClick={() => {
                setViewMode('cover');
                onSelectMediaMode('video');
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold tracking-wider transition-colors whitespace-nowrap ${
                isVideoView
                  ? 'bg-[var(--accent-hex)] text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Film size={11} />
              <span>VIDEO</span>
            </button>
          </div>
        )}

        <div
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] border border-white/[0.08]"
          role="tablist"
          aria-label="Player view mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isVideoView && viewMode === 'cover'}
            onClick={() => handleSelectAudioTab('cover')}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              !isVideoView && viewMode === 'cover'
                ? 'bg-[var(--accent-hex)] text-zinc-950'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Disc3 size={12} />
            <span>Cover</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={!isVideoView && viewMode === 'lyrics'}
            onClick={() => handleSelectAudioTab('lyrics')}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              !isVideoView && viewMode === 'lyrics'
                ? 'bg-[var(--accent-hex)] text-zinc-950'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <AlignLeft size={12} />
            <span>Lyrics</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={!isVideoView && viewMode === 'queue'}
            onClick={() => handleSelectAudioTab('queue')}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              !isVideoView && viewMode === 'queue'
                ? 'bg-[var(--accent-hex)] text-zinc-950'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            <ListMusic size={12} />
            <span>Queue ({queue.length})</span>
          </button>
        </div>
      </div>

      {/* Main Stage */}
      {isVideoView ? (
        /* VIDEO MODE — Widescreen Official Music Video + Synchronized Playback Controls */
        <div className="relative z-10 flex-1 overflow-y-auto px-3 sm:px-6 lg:px-8 min-[1920px]:px-10 min-[3200px]:px-14 py-2.5 sm:py-4 flex flex-col items-center justify-center">
          <div className="w-full max-w-4xl min-[1920px]:max-w-5xl min-[2560px]:max-w-6xl mx-auto flex flex-col items-center space-y-3 sm:space-y-3.5 landscape:space-y-2">
            <MusicVideoPlayer
              ref={videoPlayerRef}
              track={track}
              videoMatch={videoMatch}
              loading={videoLoading}
              isPlaying={isPlaying}
              currentTime={currentTime}
              duration={duration}
              initialSeekSeconds={videoInitialSeekSec}
              volume={volume}
              defaultVideoQuality={defaultVideoQuality}
              onTimeUpdate={onVideoTimeUpdate}
              onPlayStateChange={onVideoPlayStateChange}
              onTogglePlay={onTogglePlay}
              onSeek={onSeek}
              onVolumeChange={onVolumeChange}
              onVideoEnded={onVideoEnded}
              onVideoUnavailable={onVideoUnavailable}
              onBackToAudio={() => onSelectMediaMode('audio')}
            />

            {/* Track & Video Info */}
            <div className="w-full max-w-2xl space-y-0.5 text-center px-2">
              <h2 className="font-display text-lg sm:text-2xl font-bold text-white truncate">
                {track.title}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-300 truncate">
                {track.artist}
                {videoMatch?.available && videoMatch.channel ? ` · ${videoMatch.channel}` : ''}
                {videoMatch?.available && videoMatch.channelHandle ? ` (${videoMatch.channelHandle})` : ''}
              </p>
              <p className="text-[11px] sm:text-xs text-zinc-500 truncate flex items-center justify-center gap-2">
                <span>
                  {videoMatch?.available
                    ? [
                        videoMatch.officialChannel ? 'Verified Official Channel' : 'Music Video',
                        videoMatch.videoTag,
                        videoMatch.viewCountLabel,
                        videoMatch.title,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : videoLoading
                    ? 'Matching Official Music Video...'
                    : 'Audio Fallback Ready'}
                </span>
                <span className="md:hidden inline-flex items-center gap-1 font-mono-tabular">
                  <ShieldCheck
                    size={11}
                    className={wakeLockStatus === 'Active' ? 'text-[var(--accent-hex)]' : 'text-zinc-500'}
                  />
                  <span className={wakeLockStatus === 'Active' ? 'text-[var(--accent-hex)]' : 'text-zinc-500'}>
                    {wakeLockStatus}
                  </span>
                </span>
              </p>
            </div>

            {/* Action Bar + Fullscreen Video Shortcut */}
            <div className="w-full flex flex-wrap items-center justify-center gap-2">
              <ActionBar
                track={track}
                isLiked={isLiked}
                isOffline={isOffline}
                isDownloading={isDownloading}
                onToggleLike={onToggleLike}
                onAddToPlaylist={onAddToPlaylist}
                onDownload={onDownload}
                onShare={onShare}
                compact
              />
              {videoMatch?.available && (
                <button
                  type="button"
                  onClick={() => videoPlayerRef.current?.toggleFullscreen()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold text-white transition-colors whitespace-nowrap"
                >
                  <Maximize2 size={13} className="text-[var(--accent-hex)]" />
                  <span>Fullscreen Video</span>
                </button>
              )}
            </div>

            {/* Synchronized Seekbar */}
            <div className="w-full max-w-xl mx-auto space-y-1 pt-0.5">
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 100}
                step={0.5}
                value={Math.min(currentTime, duration || 100)}
                onChange={(e) => onSeek(parseFloat(e.target.value))}
                style={{
                  background: `linear-gradient(to right, var(--accent-hex) ${progressPct}%, rgba(255,255,255,0.2) ${progressPct}%)`,
                }}
                className="w-full seek-slider"
                aria-label="Seek music video position"
              />
              <div className="flex justify-between text-xs font-mono-tabular text-zinc-400">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(duration)}</span>
              </div>
            </div>

            {/* Synchronized Transport Controls */}
            <div className="w-full max-w-sm mx-auto flex items-center justify-between pt-0.5">
              <button
                type="button"
                onClick={onToggleShuffle}
                className={`min-h-11 min-w-11 flex items-center justify-center rounded-xl transition-colors ${
                  shuffle ? 'text-[var(--accent-hex)]' : 'text-zinc-400 hover:text-white'
                }`}
                aria-label="Toggle shuffle"
              >
                <Shuffle size={18} />
              </button>

              <button
                type="button"
                onClick={onPrev}
                className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-zinc-200 hover:text-white"
                aria-label="Previous track"
              >
                <SkipBack size={22} />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-xl"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause size={22} className="fill-current" /> : <Play size={22} className="fill-current ml-0.5" />}
              </button>

              <button
                type="button"
                onClick={onNext}
                className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-zinc-200 hover:text-white"
                aria-label="Next track"
              >
                <SkipForward size={22} />
              </button>

              <button
                type="button"
                onClick={onCycleRepeat}
                className={`min-h-11 min-w-11 flex items-center justify-center rounded-xl transition-colors relative ${
                  repeatMode !== 'off' ? 'text-[var(--accent-hex)]' : 'text-zinc-400 hover:text-white'
                }`}
                aria-label={`Repeat mode: ${repeatMode}`}
                title={
                  repeatMode === 'one'
                    ? 'Repeat: Current Song'
                    : repeatMode === 'all'
                    ? 'Repeat: All Songs'
                    : 'Repeat: Off'
                }
              >
                <Repeat size={18} />
                {repeatMode === 'one' && (
                  <span className="absolute text-[9px] font-bold bottom-2 right-2">1</span>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : viewMode === 'cover' ? (
        /* COVER MODE — Centered Artwork & Controls without center volume clutter */
        <div className="relative z-10 flex-1 overflow-y-auto px-4 sm:px-8 min-[1920px]:px-10 min-[3200px]:px-14 py-2.5 sm:py-4 flex flex-col items-center justify-center">
          <div className="w-full max-w-xl min-[1920px]:max-w-2xl min-[2560px]:max-w-3xl mx-auto flex flex-col items-center space-y-3 sm:space-y-3.5">
            <div
              className="w-[min(80vw,42dvh)] h-[min(80vw,42dvh)] sm:w-[min(390px,46dvh)] sm:h-[min(390px,46dvh)] md:w-[min(430px,48dvh)] md:h-[min(430px,48dvh)] lg:w-[min(460px,48dvh)] lg:h-[min(460px,48dvh)] xl:w-[min(500px,52dvh)] xl:h-[min(500px,52dvh)] min-[2560px]:w-[min(36rem,50dvh)] min-[2560px]:h-[min(36rem,50dvh)] aspect-square rounded-2xl sm:rounded-3xl overflow-hidden ring-1 ring-white/20 shrink-0 transition-shadow duration-700"
              style={{
                boxShadow: rgbCoverBackground
                  ? `0 28px 72px -12px rgba(${glowRgbStr}, 0.52), 0 14px 32px -8px rgba(0, 0, 0, 0.72)`
                  : '0 24px 56px -12px rgba(0, 0, 0, 0.85)',
              }}
            >
              <ArtworkImage src={track.artwork} alt={track.title} className="w-full h-full" iconSize={84} />
            </div>

            {/* Live Frequency Spectrum */}
            <div className="w-full max-w-sm mx-auto">
              <canvas ref={canvasRef} width={380} height={26} className="w-full h-5 sm:h-6" />
            </div>

            {/* Centered Track Details */}
            <div className="w-full space-y-0.5 text-center px-2">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
                {track.title}
              </h2>
              <p className="text-sm text-zinc-300 truncate">{track.artist}</p>
              <p className="text-xs text-zinc-500 truncate flex items-center justify-center gap-1.5">
                <span className="truncate">
                  {track.album || 'Single'}
                  {track.language && ` · ${track.language.charAt(0).toUpperCase() + track.language.slice(1)}`}
                  {track.year && ` · ${track.year}`}
                  {` · ${qualityLabel}`}
                  {crossfadeSeconds > 0 && ` · Crossfade ${crossfadeSeconds}s`}
                </span>
                <span className="md:hidden inline-flex items-center gap-1 font-mono-tabular shrink-0 text-zinc-500">
                  <ShieldCheck
                    size={11}
                    className={wakeLockStatus === 'Active' ? 'text-[var(--accent-hex)]' : 'text-zinc-500'}
                  />
                  <span className={wakeLockStatus === 'Active' ? 'text-[var(--accent-hex)]' : 'text-zinc-500'}>
                    {wakeLockStatus}
                  </span>
                </span>
              </p>
            </div>

            {/* Strictly One-Line Action Bar: Like | Playlist | Download | Share */}
            <div className="w-full flex justify-center">
              <ActionBar
                track={track}
                isLiked={isLiked}
                isOffline={isOffline}
                isDownloading={isDownloading}
                onToggleLike={onToggleLike}
                onAddToPlaylist={onAddToPlaylist}
                onDownload={onDownload}
                onShare={onShare}
              />
            </div>

            {/* Seekbar */}
            <div className="w-full max-w-sm mx-auto space-y-1.5 pt-1">
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 100}
                step={0.5}
                value={Math.min(currentTime, duration || 100)}
                onChange={(e) => onSeek(parseFloat(e.target.value))}
                style={{
                  background: `linear-gradient(to right, var(--accent-hex) ${progressPct}%, rgba(255,255,255,0.2) ${progressPct}%)`,
                }}
                className="w-full seek-slider"
                aria-label="Seek track position"
              />
              <div className="flex justify-between text-xs font-mono-tabular text-zinc-400">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(duration)}</span>
              </div>
            </div>

            {/* Centered Transport Controls (No Center Volume Button) */}
            <div className="w-full max-w-sm mx-auto flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={onToggleShuffle}
                className={`min-h-11 min-w-11 flex items-center justify-center rounded-xl transition-colors ${
                  shuffle ? 'text-[var(--accent-hex)]' : 'text-zinc-400 hover:text-white'
                }`}
                aria-label="Toggle shuffle"
              >
                <Shuffle size={19} />
              </button>

              <button
                type="button"
                onClick={onPrev}
                className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-zinc-200 hover:text-white"
                aria-label="Previous track"
              >
                <SkipBack size={23} />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                className="w-13 h-13 sm:w-14 sm:h-14 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-xl"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause size={23} className="fill-current" /> : <Play size={23} className="fill-current ml-1" />}
              </button>

              <button
                type="button"
                onClick={onNext}
                className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-zinc-200 hover:text-white"
                aria-label="Next track"
              >
                <SkipForward size={23} />
              </button>

              <button
                type="button"
                onClick={onCycleRepeat}
                className={`min-h-11 min-w-11 flex items-center justify-center rounded-xl transition-colors relative ${
                  repeatMode !== 'off' ? 'text-[var(--accent-hex)]' : 'text-zinc-400 hover:text-white'
                }`}
                aria-label={`Repeat mode: ${repeatMode}`}
                title={
                  repeatMode === 'one'
                    ? 'Repeat: Current Song'
                    : repeatMode === 'all'
                    ? 'Repeat: All Songs'
                    : 'Repeat: Off'
                }
              >
                <Repeat size={19} />
                {repeatMode === 'one' && (
                  <span className="absolute text-[9px] font-bold bottom-2 right-2">1</span>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* LYRICS OR UP NEXT MODE — Centered Lyrics / Queue + Compact Bottom Playback Bar */
        <div className="relative z-10 flex-1 flex flex-col min-h-0 px-4 sm:px-6 lg:px-8 min-[1920px]:px-10 min-[3200px]:px-14 pt-3 pb-4 max-w-4xl min-[1920px]:max-w-5xl min-[2560px]:max-w-6xl w-full mx-auto gap-3">
          {/* Main Centered Panel */}
          <div className="flex-1 min-h-0 glass-panel rounded-2xl flex flex-col overflow-hidden">
            {/* Compact Track Strip + Sync Calibration / Auto-Scroll / LRCLIB Search */}
            <div className="border-b border-white/[0.08] shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-5 py-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <ArtworkImage
                    src={track.artworkSmall || track.artwork}
                    alt={track.title}
                    className="w-10 h-10 rounded-lg ring-1 ring-white/15 shrink-0"
                    iconSize={16}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{track.title}</p>
                    <p className="text-xs text-zinc-400 truncate">
                      {track.artist}
                      {viewMode === 'lyrics' && (
                        <>
                          <span className="mx-1.5 text-zinc-600" aria-hidden="true">·</span>
                          <span className="text-zinc-300">
                            {lyricsLoading
                              ? 'Searching LRCLIB...'
                              : lyrics.synced.length > 0
                              ? 'LRCLIB · Time-Synced'
                              : lyrics.plain.length > 0
                              ? lyrics.source === 'saavn'
                                ? 'Catalog Lyrics'
                                : 'LRCLIB · Lyrics'
                              : lyrics.instrumental
                              ? 'Instrumental'
                              : 'No Lyrics'}
                          </span>
                          <span className="md:hidden inline-flex items-center gap-1 ml-1.5 font-mono-tabular">
                            <ShieldCheck
                              size={11}
                              className={wakeLockStatus === 'Active' ? 'text-[var(--accent-hex)]' : 'text-zinc-500'}
                            />
                            <span className={wakeLockStatus === 'Active' ? 'text-[var(--accent-hex)]' : 'text-zinc-500'}>
                              {wakeLockStatus}
                            </span>
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {viewMode === 'lyrics' && (
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {lyrics.synced.length > 0 && (
                      <div
                        className="inline-flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[11px] font-mono-tabular"
                        title="Adjust lyric timing offset"
                      >
                        <button
                          type="button"
                          onClick={() => setSyncOffsetSec((v) => Math.max(-10, Number((v - 0.5).toFixed(1))))}
                          className="px-2 py-1.5 text-zinc-400 hover:text-white transition-colors"
                          aria-label="Delay lyrics by 0.5 seconds"
                          title="-0.5s"
                        >
                          <Minus size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSyncOffsetSec(0)}
                          className={`px-1.5 py-1.5 min-w-[46px] text-center transition-colors ${
                            syncOffsetSec !== 0 ? 'text-[var(--accent-hex)]' : 'text-zinc-400'
                          }`}
                          title="Reset timing offset"
                        >
                          {syncOffsetSec > 0 ? `+${syncOffsetSec.toFixed(1)}s` : `${syncOffsetSec.toFixed(1)}s`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSyncOffsetSec((v) => Math.min(10, Number((v + 0.5).toFixed(1))))}
                          className="px-2 py-1.5 text-zinc-400 hover:text-white transition-colors"
                          aria-label="Advance lyrics by 0.5 seconds"
                          title="+0.5s"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    )}

                    {hasAnyLyrics && (
                      <button
                        type="button"
                        onClick={() => setAutoScroll((s) => !s)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                          autoScroll
                            ? 'border-[var(--accent-hex)]/50 text-[var(--accent-hex)] bg-white/[0.08]'
                            : 'border-white/[0.08] text-zinc-400 hover:text-white bg-white/[0.03]'
                        }`}
                      >
                        Auto-Scroll: {autoScroll ? 'On' : 'Off'}
                      </button>
                    )}

                    {onRefreshLyrics && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowManualSearch((v) => !v)}
                          className={`p-1.5 rounded-lg border transition-colors ${
                            showManualSearch
                              ? 'border-[var(--accent-hex)]/50 text-[var(--accent-hex)] bg-white/[0.08]'
                              : 'border-white/[0.08] text-zinc-400 hover:text-white bg-white/[0.03]'
                          }`}
                          title="Search LRCLIB manually"
                          aria-label="Search LRCLIB manually"
                        >
                          <Search size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRefreshLyrics()}
                          disabled={lyricsLoading}
                          className="p-1.5 rounded-lg border border-white/[0.08] text-zinc-400 hover:text-white bg-white/[0.03] disabled:opacity-40 transition-colors"
                          title="Reload lyrics from LRCLIB"
                          aria-label="Reload lyrics from LRCLIB"
                        >
                          <RefreshCw size={14} className={lyricsLoading ? 'animate-spin' : ''} />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {viewMode === 'lyrics' && showManualSearch && onRefreshLyrics && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!manualTitle.trim()) return;
                    onRefreshLyrics({ title: manualTitle.trim(), artist: manualArtist.trim() });
                    setShowManualSearch(false);
                  }}
                  className="px-4 sm:px-5 pb-3 pt-1 flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="text"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder="Song title..."
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
                  />
                  <input
                    type="text"
                    value={manualArtist}
                    onChange={(e) => setManualArtist(e.target.value)}
                    placeholder="Artist (optional)..."
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-lg bg-[var(--accent-hex)] text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity shrink-0"
                  >
                    Search LRCLIB
                  </button>
                </form>
              )}
            </div>

            {viewMode === 'lyrics' ? (
              <div
                ref={lyricsScrollRef}
                className="flex-1 overflow-y-auto px-5 sm:px-10 py-6"
              >
                {lyricsLoading ? (
                  <div className="h-full flex items-center justify-center text-sm text-zinc-400">
                    Loading synchronized lyrics...
                  </div>
                ) : lyrics.synced.length > 0 ? (
                  <div className="space-y-5 py-[24vh] max-w-2xl mx-auto text-center">
                    {lyrics.synced.map((line, i) => {
                      const isCurrent = i === activeSyncedIdx;
                      const isPast = activeSyncedIdx >= 0 && i < activeSyncedIdx;
                      const isBreak = line.text === '♪';
                      return (
                        <button
                          key={`${line.time}-${i}`}
                          ref={isCurrent ? activeLyricRef : null}
                          type="button"
                          onClick={() => onSeek(Math.max(0, line.time - syncOffsetSec))}
                          className={`block w-full text-center transition-all duration-300 font-display leading-snug px-2 ${
                            isBreak
                              ? isCurrent
                                ? 'text-lg tracking-[0.35em] text-[var(--accent-hex)]'
                                : 'text-sm tracking-[0.35em] text-zinc-600'
                              : isCurrent
                              ? 'text-xl sm:text-2xl lg:text-3xl font-bold text-white scale-[1.03]'
                              : isPast
                              ? 'text-base sm:text-lg lg:text-xl text-zinc-500 hover:text-zinc-300'
                              : 'text-base sm:text-lg lg:text-xl text-zinc-400/80 hover:text-zinc-200'
                          }`}
                        >
                          {isBreak ? '• • •' : line.text}
                        </button>
                      );
                    })}
                    {lyrics.matchedTrackName && (
                      <p className="pt-6 text-[11px] font-mono-tabular text-zinc-600">
                        Synced via lrclib.net · {lyrics.matchedTrackName}
                        {lyrics.matchedArtistName ? ` — ${lyrics.matchedArtistName}` : ''}
                      </p>
                    )}
                  </div>
                ) : lyrics.plain.length > 0 ? (
                  <div className="space-y-4 py-[18vh] max-w-2xl mx-auto text-center">
                    <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-zinc-500 pb-2">
                      {lyrics.source === 'saavn' ? 'Catalog Lyrics' : 'LRCLIB Lyrics'} · Progress Auto-Scroll
                    </p>
                    {lyrics.plain.map((line, idx) => {
                      const isCurrent = idx === activePlainIdx;
                      const isPast = activePlainIdx >= 0 && idx < activePlainIdx;
                      return (
                        <p
                          key={idx}
                          ref={isCurrent ? activePlainRef : null}
                          className={`font-display leading-relaxed transition-colors duration-300 ${
                            isCurrent
                              ? 'text-lg sm:text-xl lg:text-2xl font-bold text-white'
                              : isPast
                              ? 'text-sm sm:text-base lg:text-lg text-zinc-500'
                              : 'text-sm sm:text-base lg:text-lg text-zinc-300/85'
                          }`}
                        >
                          {line}
                        </p>
                      );
                    })}
                  </div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center space-y-3 text-zinc-400 px-4">
                    <p className="text-base font-medium text-zinc-200">
                      {lyrics.instrumental ? 'Instrumental Track' : 'Lyrics unavailable for this track'}
                    </p>
                    <p className="text-xs text-zinc-500 max-w-sm">
                      Try searching LRCLIB with an alternate title or switch back to Cover view.
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      {onRefreshLyrics && (
                        <button
                          type="button"
                          onClick={() => setShowManualSearch(true)}
                          className="px-4 py-2 rounded-xl bg-[var(--accent-hex)] text-zinc-950 text-xs font-semibold hover:opacity-90 transition-opacity"
                        >
                          Search LRCLIB
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setViewMode('cover')}
                        className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white transition-colors"
                      >
                        Show Album Cover
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-1">
                {queue.map((qTrack, idx) => {
                  const current = qTrack.id === track.id;
                  return (
                    <button
                      key={`${qTrack.id}-${idx}`}
                      type="button"
                      onClick={() => onPlayQueueTrack(qTrack)}
                      className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-colors ${
                        current ? 'bg-white/[0.1]' : 'hover:bg-white/[0.05]'
                      }`}
                    >
                      <ArtworkImage
                        src={qTrack.artworkSmall || qTrack.artwork}
                        alt={qTrack.title}
                        className="w-10 h-10 rounded-lg shrink-0"
                        iconSize={16}
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-sm font-medium truncate ${
                            current ? 'text-[var(--accent-hex)]' : 'text-zinc-100'
                          }`}
                        >
                          {qTrack.title}
                        </p>
                        <p className="text-xs text-zinc-400 truncate">{qTrack.artist}</p>
                      </div>
                      <span className="text-xs font-mono-tabular text-zinc-500">
                        {formatTime(qTrack.duration)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Compact Centered Playback Bar for Lyrics & Queue Views */}
          <div className="glass-panel rounded-2xl px-4 py-3 space-y-2.5 shrink-0">
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono-tabular text-zinc-400 w-10 text-right shrink-0">
                {formatTime(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 100}
                step={0.5}
                value={Math.min(currentTime, duration || 100)}
                onChange={(e) => onSeek(parseFloat(e.target.value))}
                style={{
                  background: `linear-gradient(to right, var(--accent-hex) ${progressPct}%, rgba(255,255,255,0.2) ${progressPct}%)`,
                }}
                className="flex-1 seek-slider"
                aria-label="Seek track position"
              />
              <span className="text-[11px] font-mono-tabular text-zinc-400 w-10 shrink-0">
                {formatTime(duration)}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5">
              <div className="flex justify-center sm:justify-start">
                <ActionBar
                  track={track}
                  isLiked={isLiked}
                  isOffline={isOffline}
                  isDownloading={isDownloading}
                  onToggleLike={onToggleLike}
                  onAddToPlaylist={onAddToPlaylist}
                  onDownload={onDownload}
                  onShare={onShare}
                  compact
                />
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  className={`min-h-10 min-w-10 flex items-center justify-center rounded-xl transition-colors ${
                    shuffle ? 'text-[var(--accent-hex)]' : 'text-zinc-400 hover:text-white'
                  }`}
                  aria-label="Toggle shuffle"
                >
                  <Shuffle size={17} />
                </button>

                <button
                  type="button"
                  onClick={onPrev}
                  className="min-h-10 min-w-10 flex items-center justify-center rounded-xl text-zinc-200 hover:text-white"
                  aria-label="Previous track"
                >
                  <SkipBack size={20} />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlay}
                  className="w-11 h-11 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-lg"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause size={20} className="fill-current" /> : <Play size={20} className="fill-current ml-0.5" />}
                </button>

                <button
                  type="button"
                  onClick={onNext}
                  className="min-h-10 min-w-10 flex items-center justify-center rounded-xl text-zinc-200 hover:text-white"
                  aria-label="Next track"
                >
                  <SkipForward size={20} />
                </button>

                <button
                  type="button"
                  onClick={onCycleRepeat}
                  className={`min-h-10 min-w-10 flex items-center justify-center rounded-xl transition-colors relative ${
                    repeatMode !== 'off' ? 'text-[var(--accent-hex)]' : 'text-zinc-400 hover:text-white'
                  }`}
                  aria-label={`Repeat mode: ${repeatMode}`}
                  title={
                    repeatMode === 'one'
                      ? 'Repeat: Current Song'
                      : repeatMode === 'all'
                      ? 'Repeat: All Songs'
                      : 'Repeat: Off'
                  }
                >
                  <Repeat size={17} />
                  {repeatMode === 'one' && (
                    <span className="absolute text-[9px] font-bold bottom-1.5 right-1.5">1</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
