import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, Film, Loader2, Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { MusicVideoMatch, Track } from '../types/music';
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
        onError?: (e: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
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
}

interface MusicVideoPlayerProps {
  track: Track;
  videoMatch: MusicVideoMatch | null;
  loading: boolean;
  isPlaying: boolean;
  initialSeekSeconds: number;
  volume: number;
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onPlayStateChange: (playing: boolean) => void;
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
      initialSeekSeconds,
      volume,
      onTimeUpdate,
      onPlayStateChange,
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

    const [isStageFullscreen, setIsStageFullscreen] = useState(false);
    const [playerReady, setPlayerReady] = useState(false);

    const callbacksRef = useRef({
      onTimeUpdate,
      onPlayStateChange,
      onVideoEnded,
      onVideoUnavailable,
      isPlaying,
      volume,
      initialSeekSeconds,
    });

    useEffect(() => {
      callbacksRef.current = {
        onTimeUpdate,
        onPlayStateChange,
        onVideoEnded,
        onVideoUnavailable,
        isPlaying,
        volume,
        initialSeekSeconds,
      };
    });

    useEffect(() => {
      const onFs = () => {
        setIsStageFullscreen(
          Boolean(document.fullscreenElement && stageRef.current && document.fullscreenElement === stageRef.current)
        );
      };
      document.addEventListener('fullscreenchange', onFs);
      return () => document.removeEventListener('fullscreenchange', onFs);
    }, []);

    const toggleFullscreen = async () => {
      try {
        if (document.fullscreenElement === stageRef.current) {
          await document.exitFullscreen();
        } else if (stageRef.current?.requestFullscreen) {
          await stageRef.current.requestFullscreen();
        }
      } catch {
        // Fallback gracefully if fullscreen blocked
      }
    };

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
    }));

    // Mount & manage YouTube IFrame Player API when provider === 'youtube'
    useEffect(() => {
      if (!videoMatch?.available || videoMatch.provider !== 'youtube' || !videoMatch.videoId) {
        return;
      }

      let cancelled = false;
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
              controls: 1,
              modestbranding: 1,
              rel: 0,
              playsinline: 1,
              fs: 1,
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
                  if (callbacksRef.current.isPlaying) {
                    target.playVideo();
                  } else {
                    target.pauseVideo();
                  }
                } catch {
                  // ignore YouTube ready quirks
                }
              },
              onStateChange: (ev) => {
                if (cancelled) return;
                if (ev.data === 1) {
                  callbacksRef.current.onPlayStateChange(true);
                } else if (ev.data === 2) {
                  callbacksRef.current.onPlayStateChange(false);
                } else if (ev.data === 0) {
                  callbacksRef.current.onVideoEnded();
                }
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
    }, [videoMatch?.available, videoMatch?.provider, videoMatch?.videoId]);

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

    return (
      <div
        ref={stageRef}
        className={`relative w-full overflow-hidden bg-black border border-white/[0.14] shadow-2xl group ${
          isStageFullscreen
            ? 'fixed inset-0 z-50 w-screen h-[100dvh] rounded-none border-0'
            : 'aspect-video max-h-[44dvh] sm:max-h-[48dvh] landscape:max-h-[54dvh] rounded-2xl'
        }`}
      >
        {videoMatch.provider === 'youtube' ? (
          <div ref={ytHostRef} className="w-full h-full bg-black" />
        ) : (
          <video
            ref={htmlVideoRef}
            src={videoMatch.videoUrl}
            poster={track.artwork}
            playsInline
            controls
            autoPlay={isPlaying}
            onLoadedMetadata={(e) => {
              const el = e.currentTarget;
              if (initialSeekSeconds > 1 && Number.isFinite(el.duration) && initialSeekSeconds < el.duration) {
                el.currentTime = initialSeekSeconds;
              }
              el.volume = Math.max(0, Math.min(1, volume));
              el.muted = volume === 0;
              setPlayerReady(true);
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

        {/* Top-Right Video Stage Toolbar (Fullscreen + Audio Fallback Switch + External Link) */}
        <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5 opacity-95 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <button
            type="button"
            onClick={onBackToAudio}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/75 hover:bg-black/90 border border-white/15 text-[11px] font-semibold text-white backdrop-blur-md transition-colors"
            title="Switch to Audio Artwork Mode"
          >
            <Film size={12} className="text-[var(--accent-hex)]" />
            <span>Audio Mode</span>
          </button>

          {videoMatch.videoUrl && (
            <a
              href={videoMatch.videoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center p-1.5 rounded-lg bg-black/75 hover:bg-black/90 border border-white/15 text-zinc-200 hover:text-white backdrop-blur-md transition-colors"
              title="Open video on YouTube"
              aria-label="Open video on YouTube"
            >
              <ExternalLink size={13} />
            </a>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/75 hover:bg-black/90 border border-white/15 text-[11px] font-semibold text-white backdrop-blur-md transition-colors"
            title={isStageFullscreen ? 'Exit Fullscreen Video' : 'Fullscreen Widescreen Video'}
            aria-label={isStageFullscreen ? 'Exit Fullscreen Video' : 'Fullscreen Widescreen Video'}
          >
            {isStageFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span className="hidden sm:inline">{isStageFullscreen ? 'Exit' : 'Fullscreen'}</span>
          </button>
        </div>

        {/* Subtle Volume Mute Indicator when Muted */}
        {volume === 0 && playerReady && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/75 border border-white/15 text-[11px] text-zinc-200 backdrop-blur-md">
            <VolumeX size={12} />
            <span>Muted</span>
          </div>
        )}
        {volume > 0 && isStageFullscreen && (
          <div className="pointer-events-none absolute bottom-14 left-3 z-20 hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/60 text-[11px] text-zinc-300 backdrop-blur-md">
            <Volume2 size={12} className="text-[var(--accent-hex)]" />
            <span className="truncate max-w-[260px]">{videoMatch.title || track.title}</span>
          </div>
        )}
      </div>
    );
  }
);
