import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Volume2,
  VolumeX,
  Timer,
  Sliders,
  ListMusic,
  AlignLeft,
} from 'lucide-react';
import { LyricsData, Track } from '../types/music';
import { audioEngine, formatTime } from '../lib/audioEngine';
import { ArtworkImage } from './ArtworkImage';
import { ActionBar } from './ActionBar';

interface FullPlayerProps {
  isOpen: boolean;
  onClose: () => void;
  track: Track | null;
  queue: Track[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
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
  onSetSleepTimer: (minutes: number | null) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (v: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onDownload: (track: Track) => void;
  onShare: (track: Track) => void;
  onPlayQueueTrack: (track: Track) => void;
  onOpenEqualizer: () => void;
}

export function FullPlayer({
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
  crossfadeSeconds,
  qualityLabel,
  lyrics,
  lyricsLoading,
  isLiked,
  isOffline,
  isDownloading,
  sleepRemainingSec,
  onSetSleepTimer,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onAddToPlaylist,
  onDownload,
  onShare,
  onPlayQueueTrack,
  onOpenEqualizer,
}: FullPlayerProps) {
  const [rightTab, setRightTab] = useState<'lyrics' | 'queue'>('lyrics');
  const [autoScroll, setAutoScroll] = useState(true);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Active synced lyric index
  const activeLyricIdx = (() => {
    if (lyrics.synced.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.synced.length; i++) {
      if (currentTime >= lyrics.synced[i].time - 0.15) idx = i;
      else break;
    }
    return idx;
  })();

  // Automatic scrolling synced lyrics
  useEffect(() => {
    if (!isOpen || !autoScroll || rightTab !== 'lyrics') return;
    if (activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeLyricIdx, isOpen, autoScroll, rightTab]);

  // Live Audio Spectrum Visualizer
  useEffect(() => {
    if (!isOpen) return;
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
          const accent = getComputedStyle(document.documentElement)
            .getPropertyValue('--accent-hex')
            .trim() || '#10b981';

          for (let i = 0; i < barCount; i++) {
            const val = hasData ? freqData[i] / 255 : isPlaying ? 0.15 : 0.06;
            const barH = Math.max(3, val * h);
            const x = i * (barWidth + 4);
            const y = h - barH;
            ctx.fillStyle = accent;
            ctx.globalAlpha = 0.35 + val * 0.65;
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
  }, [isOpen, isPlaying]);

  if (!isOpen || !track) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#09090b] flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Full screen music player"
    >
      {/* Dynamic Album Art Ambient Backdrop */}
      {track.artwork && (
        <div
          className="absolute inset-0 opacity-30 blur-3xl scale-125 pointer-events-none transition-all duration-700"
          style={{
            backgroundImage: `url(${track.artwork})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-[#09090b]/85 to-[#09090b] pointer-events-none" />

      {/* Top Header */}
      <header className="relative z-10 flex items-center justify-between px-5 sm:px-8 py-4 border-b border-white/[0.07]">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 text-sm font-medium text-zinc-300 hover:text-white min-h-[40px]"
        >
          <ChevronDown size={20} />
          <span>Minimize</span>
        </button>

        <div className="text-center hidden sm:block">
          <p className="text-xs font-mono-tabular text-zinc-400">
            {qualityLabel}
            {crossfadeSeconds > 0 && ` · Crossfade ${crossfadeSeconds}s`}
          </p>
        </div>

        <div className="flex items-center gap-2 relative">
          <button
            type="button"
            onClick={() => setShowSleepMenu((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
              sleepRemainingSec
                ? 'border-[var(--accent-hex)] text-[var(--accent-hex)] bg-white/[0.06]'
                : 'border-white/[0.1] text-zinc-300 hover:text-white bg-white/[0.04]'
            }`}
          >
            <Timer size={14} />
            <span className="font-mono-tabular">
              {sleepRemainingSec ? formatTime(sleepRemainingSec) : 'Sleep Timer'}
            </span>
          </button>

          {showSleepMenu && (
            <div className="absolute right-0 top-11 w-44 glass-elevated rounded-xl p-1.5 shadow-2xl z-30">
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
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenEqualizer();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-white/[0.1] text-zinc-300 hover:text-white bg-white/[0.04] whitespace-nowrap"
          >
            <Sliders size={14} />
            <span className="hidden sm:inline">Equalizer</span>
          </button>
        </div>
      </header>

      {/* Main Split Body: Left Deck & Controls, Right Synced Lyrics / Queue */}
      <div className="relative z-10 flex-1 overflow-y-auto px-5 sm:px-8 py-6">
        <div className="max-w-6xl mx-auto h-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Player Column */}
          <div className="lg:col-span-5 flex flex-col items-center lg:items-stretch space-y-5">
            <div className="w-full max-w-[360px] mx-auto aspect-square rounded-2xl overflow-hidden shadow-2xl ring-1 ring-white/15">
              <ArtworkImage src={track.artwork} alt={track.title} className="w-full h-full" iconSize={64} />
            </div>

            {/* Live Frequency Spectrum */}
            <div className="w-full max-w-[360px] mx-auto">
              <canvas ref={canvasRef} width={360} height={34} className="w-full h-8" />
            </div>

            <div className="w-full max-w-[360px] mx-auto space-y-1 text-center lg:text-left">
              <h2 className="font-display text-2xl font-bold text-white truncate">{track.title}</h2>
              <p className="text-sm text-zinc-300 truncate">{track.artist}</p>
              <p className="text-xs text-zinc-500 truncate">
                {track.album || 'Single'}
                {track.language && ` · ${track.language.charAt(0).toUpperCase() + track.language.slice(1)}`}
                {track.year && ` · ${track.year}`}
              </p>
            </div>

            {/* Strictly One-Line Action Bar: Like | Playlist | Download | Share */}
            <div className="w-full max-w-[360px] mx-auto flex justify-center lg:justify-start">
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
            <div className="w-full max-w-[360px] mx-auto space-y-1.5">
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 100}
                step={0.5}
                value={Math.min(currentTime, duration || 100)}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="w-full studio-slider"
                aria-label="Seek track position"
              />
              <div className="flex justify-between text-xs font-mono-tabular text-zinc-400">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(duration)}</span>
              </div>
            </div>

            {/* Transport Controls */}
            <div className="w-full max-w-[360px] mx-auto flex items-center justify-between">
              <button
                type="button"
                onClick={onToggleShuffle}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors ${
                  shuffle ? 'text-[var(--accent-hex)]' : 'text-zinc-400 hover:text-white'
                }`}
                aria-label="Toggle shuffle"
              >
                <Shuffle size={18} />
              </button>

              <button
                type="button"
                onClick={onPrev}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-200 hover:text-white"
                aria-label="Previous track"
              >
                <SkipBack size={24} />
              </button>

              <button
                type="button"
                onClick={onTogglePlay}
                className="w-14 h-14 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-xl"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause size={24} className="fill-current" /> : <Play size={24} className="fill-current ml-1" />}
              </button>

              <button
                type="button"
                onClick={onNext}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-200 hover:text-white"
                aria-label="Next track"
              >
                <SkipForward size={24} />
              </button>

              <button
                type="button"
                onClick={onCycleRepeat}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors relative ${
                  repeatMode !== 'off' ? 'text-[var(--accent-hex)]' : 'text-zinc-400 hover:text-white'
                }`}
                aria-label={`Repeat mode: ${repeatMode}`}
              >
                <Repeat size={18} />
                {repeatMode === 'one' && (
                  <span className="absolute text-[9px] font-bold bottom-2 right-2">1</span>
                )}
              </button>
            </div>

            {/* Volume Control */}
            <div className="w-full max-w-[360px] mx-auto flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onVolumeChange(volume > 0 ? 0 : 0.85)}
                className="text-zinc-400 hover:text-white"
                aria-label={volume === 0 ? 'Unmute' : 'Mute'}
              >
                {volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="flex-1 studio-slider"
                aria-label="Volume"
              />
              <span className="text-xs font-mono-tabular text-zinc-500 w-9 text-right">
                {Math.round(volume * 100)}%
              </span>
            </div>
          </div>

          {/* Right Lyrics & Queue Column */}
          <div className="lg:col-span-7 flex flex-col h-[520px] lg:h-[620px] glass-panel rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRightTab('lyrics')}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    rightTab === 'lyrics'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <AlignLeft size={14} />
                  <span>Lyrics</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('queue')}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    rightTab === 'queue'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <ListMusic size={14} />
                  <span>Up Next ({queue.length})</span>
                </button>
              </div>

              {rightTab === 'lyrics' && lyrics.synced.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAutoScroll((s) => !s)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    autoScroll
                      ? 'text-[var(--accent-hex)] bg-white/[0.08]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Auto-Scroll: {autoScroll ? 'On' : 'Off'}
                </button>
              )}
            </div>

            {rightTab === 'lyrics' ? (
              <div className="flex-1 overflow-y-auto px-6 py-8 space-y-4">
                {lyricsLoading ? (
                  <div className="h-full flex items-center justify-center text-sm text-zinc-400">
                    Loading synchronized lyrics...
                  </div>
                ) : lyrics.synced.length > 0 ? (
                  <div className="space-y-4 py-12">
                    {lyrics.synced.map((line, i) => {
                      const isCurrent = i === activeLyricIdx;
                      const isPast = i < activeLyricIdx;
                      return (
                        <button
                          key={`${line.time}-${i}`}
                          ref={isCurrent ? activeLyricRef : null}
                          type="button"
                          onClick={() => onSeek(line.time)}
                          className={`block w-full text-left transition-all duration-300 font-display leading-snug ${
                            isCurrent
                              ? 'text-2xl sm:text-3xl font-bold text-white scale-[1.01]'
                              : isPast
                              ? 'text-lg sm:text-xl text-zinc-500 hover:text-zinc-300'
                              : 'text-lg sm:text-xl text-zinc-400/80 hover:text-zinc-200'
                          }`}
                        >
                          {line.text}
                        </button>
                      );
                    })}
                  </div>
                ) : lyrics.plain.length > 0 ? (
                  <div className="space-y-3">
                    <p className="text-xs text-zinc-500 mb-4">
                      Plain lyrics ({lyrics.source === 'saavn' ? 'Catalog' : 'LRCLIB'})
                    </p>
                    {lyrics.plain.map((line, idx) => (
                      <p key={idx} className="text-base sm:text-lg text-zinc-200 leading-relaxed">
                        {line}
                      </p>
                    ))}
                  </div>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center space-y-2 text-zinc-400">
                    <p className="text-base font-medium text-zinc-200">
                      {lyrics.instrumental ? 'Instrumental Track' : 'Lyrics unavailable for this track'}
                    </p>
                    <p className="text-xs text-zinc-500 max-w-sm">
                      Enjoy uninterrupted high-fidelity playback with your studio equalizer settings.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-3 space-y-1">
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
        </div>
      </div>
    </div>
  );
}
