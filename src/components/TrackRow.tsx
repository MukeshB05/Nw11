import { Play, Pause } from 'lucide-react';
import { Track } from '../types/music';
import { formatTime } from '../lib/audioEngine';
import { ArtworkImage } from './ArtworkImage';
import { ActionBar } from './ActionBar';

interface TrackRowProps {
  track: Track;
  index?: number;
  isActive: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  isOffline: boolean;
  isDownloading: boolean;
  onPlay: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onDownload: (track: Track) => void;
  onShare: (track: Track) => void;
}

export function TrackRow({
  track,
  index,
  isActive,
  isPlaying,
  isLiked,
  isOffline,
  isDownloading,
  onPlay,
  onToggleLike,
  onAddToPlaylist,
  onDownload,
  onShare,
}: TrackRowProps) {
  return (
    <div
      onClick={() => onPlay(track)}
      className={`group flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-colors border ${
        isActive
          ? 'bg-white/[0.08] border-white/[0.12]'
          : 'border-transparent hover:bg-white/[0.04] hover:border-white/[0.05]'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {typeof index === 'number' && (
          <span className="w-6 text-center text-xs font-mono-tabular text-zinc-500 hidden sm:inline-block shrink-0">
            {isActive && isPlaying ? (
              <span className="text-[var(--accent-hex)] font-semibold">▶</span>
            ) : (
              index + 1
            )}
          </span>
        )}

        <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0 ring-1 ring-white/10">
          <ArtworkImage src={track.artworkSmall || track.artwork} alt={track.title} className="w-full h-full" iconSize={18} />
          <div
            className={`absolute inset-0 bg-black/55 flex items-center justify-center transition-opacity ${
              isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isActive && isPlaying ? (
              <Pause size={16} className="text-white fill-white" />
            ) : (
              <Play size={16} className="text-white fill-white ml-0.5" />
            )}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <p
            className={`text-sm font-medium truncate ${
              isActive ? 'text-[var(--accent-hex)]' : 'text-zinc-100'
            }`}
          >
            {track.title}
          </p>
          <p className="text-xs text-zinc-400 truncate mt-0.5">
            <span>{track.artist}</span>
            {track.album && (
              <>
                <span className="mx-1.5 text-zinc-600" aria-hidden="true">·</span>
                <span>{track.album}</span>
              </>
            )}
            {track.language && (
              <>
                <span className="mx-1.5 text-zinc-600" aria-hidden="true">·</span>
                <span className="capitalize">{track.language}</span>
              </>
            )}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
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
        <span className="text-xs font-mono-tabular text-zinc-500 w-10 text-right hidden md:inline-block">
          {formatTime(track.duration)}
        </span>
      </div>
    </div>
  );
}
