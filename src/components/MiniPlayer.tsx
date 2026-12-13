import { useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Maximize2,
  Heart,
  Timer,
  Volume2,
  VolumeX,
  PictureInPicture2,
  Film,
} from 'lucide-react';
import { PlayerMediaMode, Track } from '../types/music';
import { formatTime } from '../lib/audioEngine';
import { ArtworkImage } from './ArtworkImage';

interface MiniPlayerProps {
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isLiked: boolean;
  qualityLabel: string;
  sleepRemainingSec: number | null;
  floatingSupported?: boolean;
  musicVideoModeEnabled?: boolean;
  mediaMode?: PlayerMediaMode;
  onWatchVideo?: () => void;
  onToggleFloating?: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onVolumeChange: (v: number) => void;
  onToggleLike: (track: Track) => void;
  onExpand: () => void;
}

export function MiniPlayer({
  track,
  isPlaying,
  currentTime,
  duration,
  volume,
  isLiked,
  qualityLabel,
  sleepRemainingSec,
  floatingSupported = false,
  musicVideoModeEnabled = false,
  mediaMode = 'audio',
  onWatchVideo,
  onToggleFloating,
  onTogglePlay,
  onPrev,
  onNext,
  onVolumeChange,
  onToggleLike,
  onExpand,
}: MiniPlayerProps) {
  const [lastNonZeroVolume, setLastNonZeroVolume] = useState(volume > 0 ? volume : 1);

  if (!track) return null;

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volPct = Math.round(volume * 100);

  const handleSliderChange = (next: number) => {
    if (next > 0) setLastNonZeroVolume(next);
    onVolumeChange(next);
  };

  const handleMuteToggle = () => {
    if (volume > 0) {
      setLastNonZeroVolume(volume);
      onVolumeChange(0);
    } else {
      onVolumeChange(lastNonZeroVolume > 0 ? lastNonZeroVolume : 1);
    }
  };

  return (
    <div className="fixed bottom-0 left-0 right-0 lg:left-72 z-30 glass-elevated border-t border-white/[0.1] pb-[env(safe-area-inset-bottom)]">
      {/* Thin precision progress strip */}
      <div className="h-[3px] w-full bg-white/[0.08] overflow-hidden">
        <div
          className="h-full bg-[var(--accent-hex)] transition-[width] duration-200"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="px-2.5 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-3.5 max-w-7xl mx-auto">
        {/* Track Info - Click to expand Full Player */}
        <button
          type="button"
          onClick={onExpand}
          className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 text-left group min-h-[44px]"
        >
          <ArtworkImage
            src={track.artworkSmall || track.artwork}
            alt={track.title}
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-lg ring-1 ring-white/15 shrink-0"
            iconSize={18}
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-sm font-semibold text-white truncate group-hover:text-[var(--accent-hex)] transition-colors">
              {track.title}
            </p>
            <p className="text-[11px] sm:text-xs text-zinc-400 truncate">
              <span>{track.artist}</span>
              <span className="hidden sm:inline mx-1.5 text-zinc-600" aria-hidden="true">·</span>
              <span className="hidden sm:inline font-mono-tabular text-[11px] text-zinc-500">
                {mediaMode === 'video' ? 'Music Video' : qualityLabel}
              </span>
            </p>
          </div>
        </button>

        {/* Sleep Timer indicator if active */}
        {sleepRemainingSec !== null && sleepRemainingSec > 0 && (
          <div className="hidden xl:flex items-center gap-1.5 text-xs font-mono-tabular text-[var(--accent-hex)] shrink-0">
            <Timer size={14} />
            <span>{formatTime(sleepRemainingSec)}</span>
          </div>
        )}

        {/* Playback & Volume Controls */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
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
            className="min-w-[38px] min-h-[38px] sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
            aria-label="Previous track"
          >
            <SkipBack size={17} className="sm:w-[18px] sm:h-[18px]" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="w-10 h-10 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform mx-0.5"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause size={18} className="fill-current" /> : <Play size={18} className="fill-current ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={onNext}
            className="min-w-[38px] min-h-[38px] sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors"
            aria-label="Next track"
          >
            <SkipForward size={17} className="sm:w-[18px] sm:h-[18px]" />
          </button>

          {/* Inline Volume Control (visible on >= sm desktop/tablet viewports) */}
          <div className="hidden sm:flex items-center gap-2 ml-1.5 pl-2.5 border-l border-white/[0.08]">
            <button
              type="button"
              onClick={handleMuteToggle}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-zinc-300 hover:text-white"
              aria-label={volume === 0 ? 'Unmute' : 'Mute'}
              title={volume === 0 ? 'Unmute' : 'Mute'}
            >
              {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => handleSliderChange(parseFloat(e.target.value))}
              style={{
                background: `linear-gradient(to right, var(--accent-hex) ${volPct}%, rgba(255,255,255,0.2) ${volPct}%)`,
              }}
              className="w-20 md:w-24 lg:w-28 volume-slider"
              aria-label="Volume"
            />
            <span className="hidden xl:inline-block text-[11px] font-mono-tabular text-zinc-400 w-8 text-right">
              {volPct}%
            </span>
          </div>

          <span className="hidden md:inline-block text-xs font-mono-tabular text-zinc-400 ml-1 w-22 lg:w-24 text-right">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>

          {musicVideoModeEnabled && !track.isLocal && onWatchVideo && (
            <button
              type="button"
              onClick={onWatchVideo}
              className={`min-w-[38px] min-h-[38px] px-2 sm:px-2.5 flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                mediaMode === 'video'
                  ? 'border-[var(--accent-hex)]/50 bg-[rgba(var(--accent-rgb),0.16)] text-[var(--accent-hex)]'
                  : 'border-white/[0.08] bg-white/[0.04] text-zinc-300 hover:text-white hover:bg-white/[0.08]'
              }`}
              aria-label="Watch music video"
              title="Switch to Music Video Mode"
            >
              <Film size={15} />
              <span className="hidden md:inline">Video</span>
            </button>
          )}

          {floatingSupported && onToggleFloating && (
            <button
              type="button"
              onClick={onToggleFloating}
              className="hidden sm:flex min-w-[38px] min-h-[38px] items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
              aria-label="Open floating notification mini player"
              title="Floating Mini Player"
            >
              <PictureInPicture2 size={16} />
            </button>
          )}

          <button
            type="button"
            onClick={onExpand}
            className="min-w-[38px] min-h-[38px] sm:w-9 sm:h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors"
            aria-label="Open full player and lyrics"
          >
            <Maximize2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
