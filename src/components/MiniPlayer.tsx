import { Play, Pause, SkipBack, SkipForward, Maximize2, Heart, Timer } from 'lucide-react';
import { Track } from '../types/music';
import { formatTime } from '../lib/audioEngine';
import { ArtworkImage } from './ArtworkImage';

interface MiniPlayerProps {
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  isLiked: boolean;
  qualityLabel: string;
  sleepRemainingSec: number | null;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleLike: (track: Track) => void;
  onExpand: () => void;
}

export function MiniPlayer({
  track,
  isPlaying,
  currentTime,
  duration,
  isLiked,
  qualityLabel,
  sleepRemainingSec,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleLike,
  onExpand,
}: MiniPlayerProps) {
  if (!track) return null;

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="fixed bottom-0 left-0 right-0 lg:left-72 z-30 glass-elevated border-t border-white/[0.1]">
      {/* Thin precision progress strip */}
      <div className="h-[3px] w-full bg-white/[0.08] overflow-hidden">
        <div
          className="h-full bg-[var(--accent-hex)] transition-[width] duration-200"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="px-4 py-2.5 flex items-center justify-between gap-4 max-w-7xl mx-auto">
        {/* Track Info - Click to expand Full Player */}
        <button
          type="button"
          onClick={onExpand}
          className="flex items-center gap-3 min-w-0 flex-1 text-left group"
        >
          <ArtworkImage
            src={track.artworkSmall || track.artwork}
            alt={track.title}
            className="w-11 h-11 rounded-lg ring-1 ring-white/15 shrink-0"
            iconSize={18}
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white truncate group-hover:text-[var(--accent-hex)] transition-colors">
              {track.title}
            </p>
            <p className="text-xs text-zinc-400 truncate">
              <span>{track.artist}</span>
              <span className="mx-1.5 text-zinc-600" aria-hidden="true">·</span>
              <span className="font-mono-tabular text-[11px] text-zinc-500">{qualityLabel}</span>
            </p>
          </div>
        </button>

        {/* Sleep Timer indicator if active */}
        {sleepRemainingSec !== null && sleepRemainingSec > 0 && (
          <div className="hidden md:flex items-center gap-1.5 text-xs font-mono-tabular text-[var(--accent-hex)] shrink-0">
            <Timer size={14} />
            <span>{formatTime(sleepRemainingSec)}</span>
          </div>
        )}

        {/* Playback Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onToggleLike(track)}
            className={`hidden sm:flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl transition-colors ${
              isLiked ? 'text-[var(--accent-hex)]' : 'text-zinc-400 hover:text-white'
            }`}
            aria-label="Like track"
          >
            <Heart size={17} className={isLiked ? 'fill-current' : ''} />
          </button>

          <button
            type="button"
            onClick={onPrev}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
            aria-label="Previous track"
          >
            <SkipBack size={18} />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="w-10 h-10 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause size={18} className="fill-current" /> : <Play size={18} className="fill-current ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={onNext}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
            aria-label="Next track"
          >
            <SkipForward size={18} />
          </button>

          <span className="hidden md:inline-block text-xs font-mono-tabular text-zinc-400 ml-2 w-24 text-right">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>

          <button
            type="button"
            onClick={onExpand}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
            aria-label="Open full player and lyrics"
          >
            <Maximize2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
