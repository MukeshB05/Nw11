import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bluetooth,
  Film,
  Heart,
  ListMusic,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { LyricsData, Track } from '../types/music';
import { audioEngine, formatTime } from '../lib/audioEngine';
import { CoverRgbPalette } from '../lib/colorExtractor';
import { TvDevicePreferences } from '../lib/tvDevice';
import { ArtworkImage } from './ArtworkImage';

interface AndroidTVPlayerProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track;
  queue: Track[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  qualityLabel: string;
  lyrics: LyricsData;
  lyricsLoading: boolean;
  isLiked: boolean;
  rgbCoverBackground: boolean;
  coverRgb: CoverRgbPalette;
  musicVideoModeEnabled: boolean;
  isNativeFullscreen: boolean;
  isOnline: boolean;
  tvPrefs: TvDevicePreferences;
  onToggleFullscreen: () => void;
  onOpenVideoMode: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (track: Track) => void;
  onPlayQueueTrack: (track: Track) => void;
  onRefreshLyrics?: () => void;
}

type TvControlId =
  | 'back'
  | 'video'
  | 'fullscreen'
  | 'tab-lyrics'
  | 'tab-queue'
  | 'lyrics'
  | 'queue-list'
  | 'seek'
  | 'shuffle'
  | 'like'
  | 'repeat'
  | 'queue-btn'
  | 'prev'
  | 'play'
  | 'next'
  | 'mute'
  | 'volume';

type TvRightTab = 'lyrics' | 'queue';

export function AndroidTVPlayer({
  isOpen,
  onClose,
  track,
  queue,
  isPlaying,
  currentTime,
  duration,
  volume,
  shuffle,
  repeatMode,
  qualityLabel,
  lyrics,
  lyricsLoading,
  isLiked,
  rgbCoverBackground,
  coverRgb,
  musicVideoModeEnabled,
  isNativeFullscreen,
  isOnline,
  tvPrefs,
  onToggleFullscreen,
  onOpenVideoMode,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onPlayQueueTrack,
  onRefreshLyrics,
}: AndroidTVPlayerProps) {
  const [liveTime, setLiveTime] = useState(currentTime);
  const [focusedId, setFocusedId] = useState<TvControlId>('play');
  const [rightTab, setRightTab] = useState<TvRightTab>('lyrics');
  const [selectedQueueIdx, setSelectedQueueIdx] = useState(0);
  const [lastNonZeroVol, setLastNonZeroVol] = useState(volume > 0 ? volume : 0.8);
  const [autoScrollLyrics, setAutoScrollLyrics] = useState(true);

  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const queueScrollRef = useRef<HTMLDivElement | null>(null);
  const queueRowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeSyncedRef = useRef<HTMLButtonElement | null>(null);
  const activePlainRef = useRef<HTMLParagraphElement | null>(null);
  const spectrumRef = useRef<HTMLCanvasElement | null>(null);
  const controlRefs = useRef<Partial<Record<TvControlId, HTMLElement | null>>>({});

  const showVideoBtn = musicVideoModeEnabled && !track.isLocal;

  const topRow = useMemo<TvControlId[]>(
    () => (showVideoBtn ? ['back', 'video', 'fullscreen'] : ['back', 'fullscreen']),
    [showVideoBtn]
  );

  const tabRow = useMemo<TvControlId[]>(() => ['tab-lyrics', 'tab-queue'], []);

  const bottomRow = useMemo<TvControlId[]>(
    () => ['shuffle', 'like', 'repeat', 'queue-btn', 'prev', 'play', 'next', 'mute', 'volume'],
    []
  );

  const setRef = useCallback(
    (id: TvControlId) => (el: HTMLElement | null) => {
      controlRefs.current[id] = el;
    },
    []
  );

  const focusControl = useCallback((id: TvControlId) => {
    setFocusedId(id);
    const el = controlRefs.current[id];
    if (el && typeof el.focus === 'function') {
      el.focus({ preventScroll: true });
    }
  }, []);

  // Auto-focus Play/Pause when entering Android TV player
  useEffect(() => {
    if (!isOpen) return;
    const id = window.setTimeout(() => focusControl('play'), 40);
    return () => window.clearTimeout(id);
  }, [isOpen, focusControl]);

  // Keep selected queue index synced to the currently playing track when switching to Queue tab
  useEffect(() => {
    if (!isOpen || rightTab !== 'queue' || queue.length === 0) return;
    const currentIdx = queue.findIndex((item) => item.id === track.id);
    const nextIdx = currentIdx >= 0 ? currentIdx : 0;
    setSelectedQueueIdx(nextIdx);
    const id = window.setTimeout(() => {
      queueRowRefs.current[nextIdx]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 60);
    return () => window.clearTimeout(id);
  }, [isOpen, rightTab, track.id, queue]);

  // Ensure focused queue row stays scrolled into view on D-pad navigation
  useEffect(() => {
    if (!isOpen || rightTab !== 'queue' || focusedId !== 'queue-list') return;
    queueRowRefs.current[selectedQueueIdx]?.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [isOpen, rightTab, focusedId, selectedQueueIdx]);

  // Keep last non-zero volume for mute toggle
  useEffect(() => {
    if (volume > 0.01) {
      setLastNonZeroVol(volume);
    }
  }, [volume]);

  // Keep live time synced on seek/pause/track updates
  useEffect(() => {
    setLiveTime(currentTime);
  }, [currentTime]);

  // High-precision 75ms clock for synchronized lyrics in TV view
  useEffect(() => {
    if (!isOpen || !isPlaying || lyrics.synced.length === 0) return;
    const id = window.setInterval(() => {
      const pos = audioEngine.getPosition().position;
      if (Number.isFinite(pos)) {
        setLiveTime(pos);
      }
    }, 75);
    return () => window.clearInterval(id);
  }, [isOpen, isPlaying, lyrics.synced.length]);

  // Reset lyrics scroll when track changes
  useEffect(() => {
    setAutoScrollLyrics(true);
    if (lyricsScrollRef.current) {
      lyricsScrollRef.current.scrollTo({ top: 0 });
    }
  }, [track.id]);

  // Active synced lyric index (-1 during instrumental intro)
  const activeSyncedIdx = useMemo(() => {
    if (lyrics.synced.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.synced.length; i++) {
      if (liveTime >= lyrics.synced[i].time - 0.12) idx = i;
      else break;
    }
    return idx;
  }, [lyrics.synced, liveTime]);

  // Estimated active line for unsynced plain lyrics
  const activePlainIdx = useMemo(() => {
    if (lyrics.synced.length > 0 || lyrics.plain.length === 0 || duration <= 0) return -1;
    const ratio = Math.max(0, Math.min(0.999, currentTime / duration));
    return Math.floor(ratio * lyrics.plain.length);
  }, [lyrics.synced.length, lyrics.plain.length, currentTime, duration]);

  // Auto-scroll right-side lyrics container to keep the active line centered
  useEffect(() => {
    if (!isOpen || !autoScrollLyrics) return;
    const container = lyricsScrollRef.current;
    if (!container) return;

    if (lyrics.synced.length > 0 && activeSyncedIdx === -1) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const target =
      lyrics.synced.length > 0 ? activeSyncedRef.current : activePlainRef.current;
    if (!target) return;

    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const offsetInside = targetRect.top - containerRect.top + container.scrollTop;
    const centeredTop = Math.max(
      0,
      offsetInside - container.clientHeight / 2 + target.clientHeight / 2
    );

    container.scrollTo({ top: centeredTop, behavior: 'smooth' });
  }, [activeSyncedIdx, activePlainIdx, isOpen, autoScrollLyrics, lyrics.synced.length, lyrics.plain.length]);

  // Live frequency spectrum beneath album cover
  useEffect(() => {
    if (!isOpen) return;
    let rafId = 0;
    const freqData = new Uint8Array(new ArrayBuffer(64));

    const draw = () => {
      const canvas = spectrumRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          const hasData = isPlaying && audioEngine.getFrequencyData(freqData);
          const barCount = 36;
          const gap = 5;
          const barWidth = Math.max(3, Math.floor((w - (barCount - 1) * gap) / barCount));
          const accentColor =
            getComputedStyle(document.documentElement).getPropertyValue('--accent-hex').trim() || '#10b981';
          const spectrumColor = rgbCoverBackground
            ? `rgb(${coverRgb.glow[0]}, ${coverRgb.glow[1]}, ${coverRgb.glow[2]})`
            : accentColor;
          const nowSec = performance.now() / 1000;

          for (let i = 0; i < barCount; i++) {
            const val = hasData
              ? freqData[i % freqData.length] / 255
              : isPlaying
              ? 0.22 + 0.25 * Math.abs(Math.sin(nowSec * 3.1 + i * 0.4))
              : 0.06;
            const barH = Math.max(4, val * h);
            const x = i * (barWidth + gap);
            const y = h - barH;
            ctx.fillStyle = spectrumColor;
            ctx.globalAlpha = 0.45 + val * 0.55;
            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barH, 3);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, isPlaying, coverRgb, rgbCoverBackground]);

  const toggleMute = useCallback(() => {
    if (volume > 0.01) {
      setLastNonZeroVol(volume);
      onVolumeChange(0);
    } else {
      onVolumeChange(Math.max(0.2, lastNonZeroVol));
    }
  }, [volume, lastNonZeroVol, onVolumeChange]);

  const triggerControlAction = useCallback(
    (id: TvControlId) => {
      switch (id) {
        case 'back':
          onClose();
          break;
        case 'video':
          onOpenVideoMode();
          break;
        case 'fullscreen':
          onToggleFullscreen();
          break;
        case 'tab-lyrics':
          setRightTab('lyrics');
          break;
        case 'tab-queue':
          setRightTab('queue');
          break;
        case 'lyrics':
          setAutoScrollLyrics((prev) => !prev);
          break;
        case 'queue-list': {
          const picked = queue[selectedQueueIdx];
          if (picked) {
            onPlayQueueTrack(picked);
          }
          break;
        }
        case 'queue-btn': {
          const nextTab: TvRightTab = rightTab === 'queue' ? 'lyrics' : 'queue';
          setRightTab(nextTab);
          if (nextTab === 'queue' && queue.length > 0) {
            window.setTimeout(() => focusControl('queue-list'), 30);
          }
          break;
        }
        case 'seek':
        case 'play':
          onTogglePlay();
          break;
        case 'shuffle':
          onToggleShuffle();
          break;
        case 'like':
          onToggleLike(track);
          break;
        case 'repeat':
          onCycleRepeat();
          break;
        case 'prev':
          onPrev();
          break;
        case 'next':
          onNext();
          break;
        case 'mute':
          toggleMute();
          break;
        case 'volume':
          toggleMute();
          break;
      }
    },
    [
      onClose,
      onOpenVideoMode,
      onToggleFullscreen,
      onTogglePlay,
      onToggleShuffle,
      onToggleLike,
      onCycleRepeat,
      onPrev,
      onNext,
      onPlayQueueTrack,
      toggleMute,
      focusControl,
      track,
      queue,
      selectedQueueIdx,
      rightTab,
    ]
  );

  // Android TV / Google TV D-pad, OK Select, Back & hardware media key navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target &&
        (target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'text'));
      if (isTextInput) return;

      const key = e.key;

      // TV Back / Exit
      if (key === 'Escape' || key === 'Backspace' || key === 'BrowserBack' || key === 'GoBack') {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        } else {
          onClose();
        }
        return;
      }

      // TV Remote Hardware Media Keys
      if (key === 'MediaPlayPause') {
        e.preventDefault();
        onTogglePlay();
        return;
      }
      if (key === 'MediaPlay') {
        e.preventDefault();
        if (!isPlaying) onTogglePlay();
        return;
      }
      if (key === 'MediaPause') {
        e.preventDefault();
        if (isPlaying) onTogglePlay();
        return;
      }
      if (key === 'MediaTrackNext') {
        e.preventDefault();
        onNext();
        return;
      }
      if (key === 'MediaTrackPrevious') {
        e.preventDefault();
        onPrev();
        return;
      }
      if (key === 'AudioVolumeUp') {
        e.preventDefault();
        onVolumeChange(Math.min(1, volume + 0.05));
        return;
      }
      if (key === 'AudioVolumeDown') {
        e.preventDefault();
        onVolumeChange(Math.max(0, volume - 0.05));
        return;
      }
      if (key === 'AudioVolumeMute') {
        e.preventDefault();
        toggleMute();
        return;
      }

      // D-pad Directional Navigation
      if (key === 'ArrowLeft') {
        e.preventDefault();
        if (focusedId === 'seek') {
          onSeek(Math.max(0, currentTime - 10));
          return;
        }
        if (focusedId === 'volume') {
          onVolumeChange(Math.max(0, Number((volume - 0.05).toFixed(2))));
          return;
        }
        if (topRow.includes(focusedId)) {
          const i = topRow.indexOf(focusedId);
          focusControl(topRow[Math.max(0, i - 1)]);
          return;
        }
        if (tabRow.includes(focusedId)) {
          const i = tabRow.indexOf(focusedId);
          if (i === 0) {
            focusControl('back');
          } else {
            focusControl(tabRow[i - 1]);
          }
          return;
        }
        if (bottomRow.includes(focusedId)) {
          const i = bottomRow.indexOf(focusedId);
          focusControl(bottomRow[Math.max(0, i - 1)]);
          return;
        }
        if (focusedId === 'lyrics' || focusedId === 'queue-list') {
          focusControl('back');
        }
        return;
      }

      if (key === 'ArrowRight') {
        e.preventDefault();
        if (focusedId === 'seek') {
          const maxDur = duration > 0 ? duration : currentTime + 10;
          onSeek(Math.min(maxDur, currentTime + 10));
          return;
        }
        if (focusedId === 'volume') {
          onVolumeChange(Math.min(1, Number((volume + 0.05).toFixed(2))));
          return;
        }
        if (topRow.includes(focusedId)) {
          const i = topRow.indexOf(focusedId);
          focusControl(topRow[Math.min(topRow.length - 1, i + 1)]);
          return;
        }
        if (tabRow.includes(focusedId)) {
          const i = tabRow.indexOf(focusedId);
          focusControl(tabRow[Math.min(tabRow.length - 1, i + 1)]);
          return;
        }
        if (bottomRow.includes(focusedId)) {
          const i = bottomRow.indexOf(focusedId);
          focusControl(bottomRow[Math.min(bottomRow.length - 1, i + 1)]);
          return;
        }
        if (focusedId === 'lyrics' || focusedId === 'queue-list') {
          focusControl(topRow[topRow.length - 1]);
        }
        return;
      }

      if (key === 'ArrowUp') {
        e.preventDefault();
        if (tabRow.includes(focusedId)) {
          focusControl(topRow[topRow.length - 1]);
          return;
        }
        if (focusedId === 'lyrics') {
          if (lyricsScrollRef.current && lyricsScrollRef.current.scrollTop > 16) {
            setAutoScrollLyrics(false);
            lyricsScrollRef.current.scrollBy({ top: -110, behavior: 'smooth' });
          } else {
            focusControl('tab-lyrics');
          }
          return;
        }
        if (focusedId === 'queue-list') {
          if (selectedQueueIdx > 0) {
            setSelectedQueueIdx((prev) => Math.max(0, prev - 1));
          } else {
            focusControl('tab-queue');
          }
          return;
        }
        if (bottomRow.includes(focusedId)) {
          focusControl('seek');
          return;
        }
        if (focusedId === 'seek') {
          focusControl(rightTab === 'queue' && queue.length > 0 ? 'queue-list' : rightTab === 'queue' ? 'tab-queue' : 'lyrics');
          return;
        }
        return;
      }

      if (key === 'ArrowDown') {
        e.preventDefault();
        if (topRow.includes(focusedId)) {
          focusControl(rightTab === 'queue' ? 'tab-queue' : 'tab-lyrics');
          return;
        }
        if (tabRow.includes(focusedId)) {
          if (rightTab === 'queue') {
            focusControl(queue.length > 0 ? 'queue-list' : 'seek');
          } else {
            focusControl('lyrics');
          }
          return;
        }
        if (focusedId === 'lyrics') {
          const el = lyricsScrollRef.current;
          if (!el || el.scrollHeight - el.scrollTop - el.clientHeight <= 24) {
            focusControl('seek');
          } else {
            setAutoScrollLyrics(false);
            el.scrollBy({ top: 110, behavior: 'smooth' });
          }
          return;
        }
        if (focusedId === 'queue-list') {
          if (selectedQueueIdx < queue.length - 1) {
            setSelectedQueueIdx((prev) => Math.min(queue.length - 1, prev + 1));
          } else {
            focusControl('seek');
          }
          return;
        }
        if (focusedId === 'seek') {
          focusControl('play');
          return;
        }
        return;
      }

      // OK / Select / Space
      if (key === 'Enter' || key === ' ') {
        e.preventDefault();
        if (key === ' ') {
          onTogglePlay();
          return;
        }
        triggerControlAction(focusedId);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    focusedId,
    rightTab,
    queue.length,
    selectedQueueIdx,
    topRow,
    tabRow,
    bottomRow,
    focusControl,
    triggerControlAction,
    onClose,
    onTogglePlay,
    onNext,
    onPrev,
    onSeek,
    onVolumeChange,
    toggleMute,
    currentTime,
    duration,
    volume,
    isPlaying,
  ]);

  if (!isOpen) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volPct = Math.round(volume * 100);
  const primaryRgbStr = `${coverRgb.primary[0]}, ${coverRgb.primary[1]}, ${coverRgb.primary[2]}`;
  const secondaryRgbStr = `${coverRgb.secondary[0]}, ${coverRgb.secondary[1]}, ${coverRgb.secondary[2]}`;
  const glowRgbStr = `${coverRgb.glow[0]}, ${coverRgb.glow[1]}, ${coverRgb.glow[2]}`;
  const hasAnyLyrics = lyrics.synced.length > 0 || lyrics.plain.length > 0;

  const tvBtnBase =
    'tv-focus-ring rounded-2xl border transition-all duration-150 flex items-center justify-center shrink-0 outline-none';
  const tvFocusStyle = (id: TvControlId) =>
    focusedId === id
      ? 'border-[var(--accent-hex)] bg-white/[0.16] text-white scale-105 shadow-[0_0_0_4px_rgba(var(--accent-rgb),0.28)]'
      : 'border-white/[0.1] bg-white/[0.06] text-zinc-200';

  return (
    <div
      className="fixed inset-0 z-50 w-screen h-[100dvh] bg-[#050507] text-white overflow-hidden flex flex-col select-none tv-hide-cursor"
      role="dialog"
      aria-modal="true"
      aria-label="Dreamly5 Android TV Full-Screen Music Player"
    >
      {/* Dynamic Album Art Ambient Background (16:9 edge-to-edge) */}
      {track.artwork && (
        <div
          className={`absolute inset-0 blur-3xl scale-125 pointer-events-none transition-opacity duration-700 ${
            rgbCoverBackground ? 'opacity-30' : 'opacity-12'
          }`}
          style={{
            backgroundImage: `url("${track.artwork}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}
      <div
        className="absolute inset-0 pointer-events-none transition-all duration-700"
        style={
          rgbCoverBackground
            ? {
                background: `
                  radial-gradient(circle at 22% 45%, rgba(${primaryRgbStr}, 0.58) 0%, transparent 55%),
                  radial-gradient(circle at 82% 55%, rgba(${secondaryRgbStr}, 0.45) 0%, transparent 60%),
                  linear-gradient(135deg, rgba(5, 5, 8, 0.72) 0%, rgba(5, 5, 8, 0.88) 55%, rgba(5, 5, 8, 0.94) 100%)
                `,
              }
            : {
                background:
                  'linear-gradient(180deg, rgba(16, 16, 20, 0.75) 0%, rgba(5, 5, 7, 0.96) 100%)',
              }
        }
      />

      {/* Minimal Top TV Header — No Mobile Chrome */}
      <header className="relative z-20 flex items-center justify-between gap-4 px-8 lg:px-12 xl:px-16 min-[3200px]:px-20 pt-5 pb-3 shrink-0">
        <div className="flex items-center gap-4 min-w-0">
          <button
            ref={setRef('back')}
            type="button"
            tabIndex={0}
            onFocus={() => setFocusedId('back')}
            onClick={onClose}
            className={`${tvBtnBase} gap-2.5 px-5 py-2.5 text-sm lg:text-base font-semibold whitespace-nowrap ${tvFocusStyle('back')}`}
            aria-label="Back"
          >
            <ArrowLeft size={20} />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-3 min-w-0 pl-2 border-l border-white/15">
            <span className="font-display font-bold text-lg lg:text-xl tracking-tight text-white">
              Dreamly5
            </span>
            <span className="text-xs font-mono-tabular uppercase tracking-[0.2em] text-[var(--accent-hex)] whitespace-nowrap">
              {tvPrefs.pairedDeviceName || 'Android TV'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Live Device / Network Telemetry Icons (Minimal TV Status Bar) */}
          <div className="hidden md:flex items-center gap-3 pr-3 mr-1 border-r border-white/10 text-xs font-mono-tabular text-zinc-300">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              {isOnline ? (
                <Wifi size={15} className="text-[var(--accent-hex)]" />
              ) : (
                <WifiOff size={15} className="text-amber-400" />
              )}
              <span className="max-w-[140px] truncate">
                {!isOnline
                  ? 'Offline'
                  : tvPrefs.wifiNetworkName || 'Connected'}
              </span>
            </span>

            {tvPrefs.bluetoothDeviceName && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <Bluetooth
                  size={15}
                  className={tvPrefs.bluetoothConnected ? 'text-sky-400' : 'text-zinc-400'}
                />
                <span className="max-w-[150px] truncate">{tvPrefs.bluetoothDeviceName}</span>
              </span>
            )}
          </div>

          {showVideoBtn && (
            <button
              ref={setRef('video')}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusedId('video')}
              onClick={onOpenVideoMode}
              className={`${tvBtnBase} gap-2 px-4 py-2.5 text-sm font-semibold whitespace-nowrap ${tvFocusStyle('video')}`}
              aria-label="Switch to Music Video"
            >
              <Film size={18} />
              <span>Music Video</span>
            </button>
          )}

          <button
            ref={setRef('fullscreen')}
            type="button"
            tabIndex={0}
            onFocus={() => setFocusedId('fullscreen')}
            onClick={onToggleFullscreen}
            className={`${tvBtnBase} w-12 h-12 ${tvFocusStyle('fullscreen')}`}
            aria-label={isNativeFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {isNativeFullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
          </button>
        </div>
      </header>

      {/* Main 16:9 Split Stage — Left: Large Square HD Cover | Right: Auto-Scrolling Synced Lyrics */}
      <main className="relative z-10 flex-1 min-h-0 grid grid-cols-[minmax(0,44%)_minmax(0,56%)] items-center gap-8 lg:gap-12 xl:gap-16 px-8 lg:px-12 xl:px-16 min-[3200px]:px-20 py-3">
        {/* LEFT COLUMN: Large Square HD Album Cover + Metadata + Live Spectrum */}
        <section className="flex flex-col items-center justify-center min-h-0 h-full gap-5 lg:gap-6">
          <div
            className="w-full max-w-[min(42vw,58dvh)] aspect-square rounded-3xl overflow-hidden ring-1 ring-white/20 shrink-0 transition-shadow duration-700"
            style={{
              boxShadow: rgbCoverBackground
                ? `0 32px 84px -14px rgba(${glowRgbStr}, 0.56), 0 18px 42px -10px rgba(0, 0, 0, 0.85)`
                : '0 28px 64px -12px rgba(0, 0, 0, 0.9)',
            }}
          >
            <ArtworkImage
              src={track.artwork}
              alt={track.title}
              className="w-full h-full object-cover"
              iconSize={112}
            />
          </div>

          <div className="w-full max-w-[min(42vw,58dvh)] space-y-2 text-center">
            <h1 className="font-display text-2xl lg:text-4xl xl:text-[2.6rem] font-bold text-white leading-tight truncate">
              {track.title}
            </h1>
            <p className="text-base lg:text-xl text-zinc-200 font-medium truncate">
              {track.artist}
            </p>
            <p className="text-xs lg:text-sm font-mono-tabular text-zinc-400 truncate">
              {track.album || 'Single'}
              {track.year ? ` · ${track.year}` : ''}
              {` · ${qualityLabel}`}
            </p>
            <div className="pt-1 w-full">
              <canvas
                ref={spectrumRef}
                width={520}
                height={32}
                className="w-full h-6 lg:h-8"
              />
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN: Tabbed Synchronized Lyrics & Up Next Queue Panel */}
        <section
          aria-label={rightTab === 'queue' ? 'Playback queue' : 'Synchronized lyrics'}
          className="relative h-full min-h-0 max-h-[68dvh] rounded-3xl border border-white/[0.12] bg-black/35 backdrop-blur-xl overflow-hidden flex flex-col"
        >
          {/* Dedicated TV Tab Switcher: Lyrics | Queue */}
          <div className="relative z-20 flex items-center justify-between gap-3 px-6 lg:px-8 py-3.5 border-b border-white/[0.08] bg-black/35 shrink-0">
            <div className="flex items-center gap-2" role="tablist" aria-label="TV player right panel">
              <button
                ref={setRef('tab-lyrics')}
                type="button"
                role="tab"
                tabIndex={0}
                aria-selected={rightTab === 'lyrics'}
                onFocus={() => setFocusedId('tab-lyrics')}
                onClick={() => setRightTab('lyrics')}
                className={`tv-focus-ring inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs lg:text-sm font-semibold uppercase tracking-wider transition-all outline-none whitespace-nowrap ${
                  focusedId === 'tab-lyrics'
                    ? 'border-[var(--accent-hex)] bg-white/[0.16] text-white scale-105 shadow-[0_0_0_3px_rgba(var(--accent-rgb),0.28)]'
                    : rightTab === 'lyrics'
                    ? 'border-[var(--accent-hex)]/60 bg-[var(--accent-hex)]/20 text-white'
                    : 'border-white/[0.08] bg-white/[0.04] text-zinc-400'
                }`}
              >
                <Music size={15} className={rightTab === 'lyrics' ? 'text-[var(--accent-hex)]' : ''} />
                <span>Lyrics</span>
              </button>

              <button
                ref={setRef('tab-queue')}
                type="button"
                role="tab"
                tabIndex={0}
                aria-selected={rightTab === 'queue'}
                onFocus={() => setFocusedId('tab-queue')}
                onClick={() => setRightTab('queue')}
                className={`tv-focus-ring inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs lg:text-sm font-semibold uppercase tracking-wider transition-all outline-none whitespace-nowrap ${
                  focusedId === 'tab-queue'
                    ? 'border-[var(--accent-hex)] bg-white/[0.16] text-white scale-105 shadow-[0_0_0_3px_rgba(var(--accent-rgb),0.28)]'
                    : rightTab === 'queue'
                    ? 'border-[var(--accent-hex)]/60 bg-[var(--accent-hex)]/20 text-white'
                    : 'border-white/[0.08] bg-white/[0.04] text-zinc-400'
                }`}
              >
                <ListMusic size={15} className={rightTab === 'queue' ? 'text-[var(--accent-hex)]' : ''} />
                <span>Queue{queue.length > 0 ? ` (${queue.length})` : ''}</span>
              </button>
            </div>

            {rightTab === 'lyrics' ? (
              <span className="text-[11px] lg:text-xs font-mono-tabular uppercase tracking-[0.16em] text-zinc-400 truncate">
                {!autoScrollLyrics && hasAnyLyrics
                  ? 'OK: Auto-Scroll'
                  : lyricsLoading
                  ? 'Loading...'
                  : lyrics.synced.length > 0
                  ? 'Synced'
                  : lyrics.plain.length > 0
                  ? 'Text'
                  : 'Audio'}
              </span>
            ) : (
              <span className="text-[11px] lg:text-xs font-mono-tabular uppercase tracking-[0.16em] text-zinc-400 truncate">
                OK to Play
              </span>
            )}
          </div>

          {rightTab === 'lyrics' ? (
            <div
              ref={setRef('lyrics')}
              tabIndex={0}
              onFocus={() => setFocusedId('lyrics')}
              className={`relative flex-1 min-h-0 flex flex-col overflow-hidden outline-none transition-all duration-150 tv-focus-ring rounded-b-3xl ${
                focusedId === 'lyrics'
                  ? 'ring-inset ring-2 ring-[var(--accent-hex)]'
                  : ''
              }`}
            >
              {/* Subtle top/bottom fade masks for smooth TV lyric scrolling */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-14 z-10 bg-gradient-to-b from-[#09090d]/90 via-[#09090d]/45 to-transparent" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-18 z-10 bg-gradient-to-t from-[#09090d]/90 via-[#09090d]/45 to-transparent" />

              <div
                ref={lyricsScrollRef}
                className="flex-1 min-h-0 overflow-y-auto px-7 lg:px-10 xl:px-12 scroll-smooth"
              >
                {lyricsLoading ? (
                  <div className="h-full flex flex-col items-center justify-center gap-4 text-zinc-300">
                    <RefreshCw size={32} className="animate-spin text-[var(--accent-hex)]" />
                    <p className="text-lg font-medium">Fetching synchronized lyrics...</p>
                  </div>
                ) : lyrics.synced.length > 0 ? (
                  <div className="py-[20vh] space-y-5 lg:space-y-6">
                    {lyrics.synced.map((line, idx) => {
                      const isActive = idx === activeSyncedIdx;
                      const distance =
                        activeSyncedIdx === -1 ? idx + 1 : Math.abs(idx - activeSyncedIdx);
                      const textOpacity = isActive
                        ? 'opacity-100'
                        : distance === 1
                        ? 'opacity-65'
                        : distance === 2
                        ? 'opacity-40'
                        : 'opacity-22';

                      return (
                        <button
                          key={`${line.time}-${idx}`}
                          ref={isActive ? activeSyncedRef : null}
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            onSeek(line.time);
                            setAutoScrollLyrics(true);
                          }}
                          className={`w-full text-left flex items-center gap-4 rounded-2xl px-4 py-2 transition-all duration-300 origin-left ${textOpacity} ${
                            isActive ? 'bg-white/[0.07]' : 'bg-transparent'
                          }`}
                        >
                          <span
                            className={`w-1.5 shrink-0 rounded-full transition-all duration-300 ${
                              isActive
                                ? 'h-9 bg-[var(--accent-hex)] shadow-[0_0_16px_var(--accent-hex)]'
                                : 'h-3 bg-white/15'
                            }`}
                          />
                          <span
                            className={`font-display leading-snug transition-all duration-300 ${
                              isActive
                                ? 'text-2xl lg:text-3xl xl:text-4xl font-bold text-white drop-shadow-[0_0_24px_rgba(var(--accent-rgb),0.45)]'
                                : 'text-xl lg:text-2xl xl:text-[1.7rem] font-medium text-zinc-200'
                            }`}
                          >
                            {line.text || '♪'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : lyrics.plain.length > 0 ? (
                  <div className="py-[14vh] space-y-4 lg:space-y-5">
                    {lyrics.plain.map((line, idx) => {
                      const isActive = idx === activePlainIdx;
                      return (
                        <p
                          key={idx}
                          ref={isActive ? activePlainRef : null}
                          className={`font-display leading-snug px-4 py-1.5 rounded-xl transition-all duration-300 ${
                            isActive
                              ? 'text-2xl lg:text-3xl font-bold text-white bg-white/[0.06] border-l-4 border-[var(--accent-hex)]'
                              : 'text-xl lg:text-2xl font-medium text-zinc-300/70'
                          }`}
                        >
                          {line}
                        </p>
                      );
                    })}
                  </div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center gap-4 px-8">
                    <Music size={48} className="text-zinc-600" />
                    <p className="font-display text-2xl font-semibold text-zinc-200">
                      No synchronized lyrics found
                    </p>
                    <p className="text-base text-zinc-400 max-w-md">
                      Enjoy uninterrupted HD audio playback on your TV.
                    </p>
                    {onRefreshLyrics && (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={onRefreshLyrics}
                        className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/[0.08] border border-white/15 text-sm font-semibold text-white"
                      >
                        <RefreshCw size={16} />
                        <span>Retry Lyrics Search</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div
              ref={setRef('queue-list')}
              tabIndex={0}
              onFocus={() => setFocusedId('queue-list')}
              className={`relative flex-1 min-h-0 flex flex-col overflow-hidden outline-none transition-all duration-150 tv-focus-ring rounded-b-3xl ${
                focusedId === 'queue-list'
                  ? 'ring-inset ring-2 ring-[var(--accent-hex)]'
                  : ''
              }`}
            >
              <div
                ref={queueScrollRef}
                className="flex-1 min-h-0 overflow-y-auto px-5 lg:px-7 py-4 space-y-2.5"
              >
                {queue.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center gap-3 px-6">
                    <ListMusic size={44} className="text-zinc-600" />
                    <p className="font-display text-2xl font-semibold text-zinc-200">
                      Queue is empty
                    </p>
                    <p className="text-sm lg:text-base text-zinc-400 max-w-md">
                      Play a playlist, album, or radio mix to fill your Up Next list on TV.
                    </p>
                  </div>
                ) : (
                  queue.map((item, idx) => {
                    const isCurrent = item.id === track.id;
                    const isFocusedRow =
                      focusedId === 'queue-list' && selectedQueueIdx === idx;

                    return (
                      <button
                        key={`${item.id}-${idx}`}
                        ref={(el) => {
                          queueRowRefs.current[idx] = el;
                        }}
                        type="button"
                        tabIndex={-1}
                        onClick={() => {
                          setSelectedQueueIdx(idx);
                          onPlayQueueTrack(item);
                        }}
                        className={`w-full flex items-center gap-4 px-4 py-3 rounded-2xl border text-left transition-all duration-150 ${
                          isFocusedRow
                            ? 'border-[var(--accent-hex)] bg-white/[0.16] scale-[1.01] shadow-[0_0_0_3px_rgba(var(--accent-rgb),0.28)]'
                            : isCurrent
                            ? 'border-[var(--accent-hex)]/45 bg-[var(--accent-hex)]/14'
                            : 'border-white/[0.06] bg-white/[0.03] hover:bg-white/[0.08]'
                        }`}
                      >
                        <div className="w-8 text-center shrink-0">
                          {isCurrent ? (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--accent-hex)] text-zinc-950">
                              {isPlaying ? (
                                <Pause size={12} className="fill-current" />
                              ) : (
                                <Play size={12} className="fill-current ml-0.5" />
                              )}
                            </span>
                          ) : (
                            <span className="text-xs lg:text-sm font-mono-tabular text-zinc-400">
                              {idx + 1}
                            </span>
                          )}
                        </div>

                        <ArtworkImage
                          src={item.artworkSmall || item.artwork}
                          alt={item.title}
                          className="w-13 h-13 lg:w-14 lg:h-14 rounded-xl ring-1 ring-white/15 shrink-0"
                          iconSize={22}
                        />

                        <div className="min-w-0 flex-1">
                          <p
                            className={`font-display text-base lg:text-lg font-semibold truncate ${
                              isCurrent ? 'text-[var(--accent-hex)]' : 'text-white'
                            }`}
                          >
                            {item.title}
                          </p>
                          <p className="text-xs lg:text-sm text-zinc-400 truncate">
                            {item.artist}
                            {item.album ? ` · ${item.album}` : ''}
                          </p>
                        </div>

                        <span className="text-xs lg:text-sm font-mono-tabular text-zinc-400 shrink-0 pl-2">
                          {item.duration > 0 ? formatTime(item.duration) : '--:--'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </section>
      </main>

      {/* BOTTOM PLAYBACK CONTROLS DOCK — Progress Bar, Volume, Play/Pause, Next/Previous */}
      <footer className="relative z-20 px-8 lg:px-12 xl:px-16 min-[3200px]:px-20 pt-3 pb-6 shrink-0 bg-gradient-to-t from-black/90 via-black/65 to-transparent space-y-4">
        {/* Progress / Seek Bar */}
        <div
          ref={setRef('seek')}
          tabIndex={0}
          role="group"
          aria-label="Playback progress bar"
          onFocus={() => setFocusedId('seek')}
          className={`tv-focus-ring rounded-2xl px-4 py-2.5 border transition-all duration-150 outline-none ${
            focusedId === 'seek'
              ? 'border-[var(--accent-hex)] bg-white/[0.08] shadow-[0_0_0_4px_rgba(var(--accent-rgb),0.25)]'
              : 'border-transparent bg-transparent'
          }`}
        >
          <div className="flex items-center gap-4">
            <span className="text-sm lg:text-base font-mono-tabular text-zinc-200 w-16 text-right shrink-0">
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              tabIndex={-1}
              min={0}
              max={duration > 0 ? duration : 100}
              step={1}
              value={Math.min(currentTime, duration || 100)}
              onChange={(e) => onSeek(parseFloat(e.target.value))}
              style={{
                background: `linear-gradient(to right, var(--accent-hex) ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
              }}
              className="w-full seek-slider h-2"
              aria-label="Seek track position"
            />
            <span className="text-sm lg:text-base font-mono-tabular text-zinc-400 w-16 shrink-0">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* Transport + Secondary + Volume Row */}
        <div className="flex items-center justify-between gap-6">
          {/* Left: Shuffle, Like, Repeat */}
          <div className="flex items-center gap-3 w-[28%]">
            <button
              ref={setRef('shuffle')}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusedId('shuffle')}
              onClick={onToggleShuffle}
              className={`${tvBtnBase} w-13 h-13 ${tvFocusStyle('shuffle')} ${
                shuffle ? 'text-[var(--accent-hex)]' : ''
              }`}
              aria-label="Shuffle"
              aria-pressed={shuffle}
            >
              <Shuffle size={22} />
            </button>

            <button
              ref={setRef('like')}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusedId('like')}
              onClick={() => onToggleLike(track)}
              className={`${tvBtnBase} w-13 h-13 ${tvFocusStyle('like')} ${
                isLiked ? 'text-rose-400' : ''
              }`}
              aria-label={isLiked ? 'Remove from favorites' : 'Save to favorites'}
              aria-pressed={isLiked}
            >
              <Heart size={22} className={isLiked ? 'fill-current' : ''} />
            </button>

            <button
              ref={setRef('repeat')}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusedId('repeat')}
              onClick={onCycleRepeat}
              className={`${tvBtnBase} relative w-13 h-13 ${tvFocusStyle('repeat')} ${
                repeatMode !== 'off' ? 'text-[var(--accent-hex)]' : ''
              }`}
              aria-label={`Repeat: ${repeatMode}`}
            >
              <Repeat size={22} />
              {repeatMode === 'one' && (
                <span className="absolute bottom-2 right-2 text-[10px] font-bold">1</span>
              )}
            </button>

            <button
              ref={setRef('queue-btn')}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusedId('queue-btn')}
              onClick={() => triggerControlAction('queue-btn')}
              className={`${tvBtnBase} relative w-13 h-13 ${tvFocusStyle('queue-btn')} ${
                rightTab === 'queue' ? 'text-[var(--accent-hex)]' : ''
              }`}
              aria-label={rightTab === 'queue' ? 'Show lyrics' : 'Show playback queue'}
              aria-pressed={rightTab === 'queue'}
            >
              <ListMusic size={22} />
            </button>
          </div>

          {/* Center: Previous, Hero Play/Pause, Next */}
          <div className="flex items-center justify-center gap-5 lg:gap-7 flex-1">
            <button
              ref={setRef('prev')}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusedId('prev')}
              onClick={onPrev}
              className={`${tvBtnBase} w-15 h-15 ${tvFocusStyle('prev')}`}
              aria-label="Previous track"
            >
              <SkipBack size={28} />
            </button>

            <button
              ref={setRef('play')}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusedId('play')}
              onClick={onTogglePlay}
              className={`tv-focus-ring w-18 h-18 lg:w-20 lg:h-20 rounded-full bg-white text-zinc-950 flex items-center justify-center transition-all duration-150 shrink-0 shadow-2xl outline-none ${
                focusedId === 'play'
                  ? 'scale-110 ring-4 ring-[var(--accent-hex)] shadow-[0_0_0_8px_rgba(var(--accent-rgb),0.32)]'
                  : 'border border-white/40'
              }`}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause size={34} className="fill-current" />
              ) : (
                <Play size={34} className="fill-current ml-1" />
              )}
            </button>

            <button
              ref={setRef('next')}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusedId('next')}
              onClick={onNext}
              className={`${tvBtnBase} w-15 h-15 ${tvFocusStyle('next')}`}
              aria-label="Next track"
            >
              <SkipForward size={28} />
            </button>
          </div>

          {/* Right: Mute + Volume Slider */}
          <div className="flex items-center justify-end gap-3 w-[28%]">
            <button
              ref={setRef('mute')}
              type="button"
              tabIndex={0}
              onFocus={() => setFocusedId('mute')}
              onClick={toggleMute}
              className={`${tvBtnBase} w-13 h-13 ${tvFocusStyle('mute')}`}
              aria-label={volume === 0 ? 'Unmute' : 'Mute'}
            >
              {volume === 0 ? <VolumeX size={22} className="text-zinc-400" /> : <Volume2 size={22} />}
            </button>

            <div
              ref={setRef('volume')}
              tabIndex={0}
              role="group"
              aria-label="TV Volume control"
              onFocus={() => setFocusedId('volume')}
              className={`tv-focus-ring flex items-center gap-3 px-4 py-3 rounded-2xl border transition-all duration-150 w-full max-w-[230px] outline-none ${
                focusedId === 'volume'
                  ? 'border-[var(--accent-hex)] bg-white/[0.12] shadow-[0_0_0_4px_rgba(var(--accent-rgb),0.25)]'
                  : 'border-white/[0.1] bg-white/[0.05]'
              }`}
            >
              <input
                type="range"
                tabIndex={-1}
                min={0}
                max={1}
                step={0.02}
                value={volume}
                onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                style={{
                  background: `linear-gradient(to right, var(--accent-hex) ${volPct}%, rgba(255,255,255,0.22) ${volPct}%)`,
                }}
                className="w-full volume-slider"
                aria-label="Volume"
              />
              <span className="text-xs lg:text-sm font-mono-tabular text-zinc-200 w-10 text-right shrink-0">
                {volPct}%
              </span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
