import { Heart, ListPlus, Download, Check, Share2, Loader2 } from 'lucide-react';
import { Track } from '../types/music';

interface ActionBarProps {
  track: Track;
  isLiked: boolean;
  isOffline: boolean;
  isDownloading: boolean;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onDownload: (track: Track) => void;
  onShare: (track: Track) => void;
  compact?: boolean;
}

export function ActionBar({
  track,
  isLiked,
  isOffline,
  isDownloading,
  onToggleLike,
  onAddToPlaylist,
  onDownload,
  onShare,
  compact = false,
}: ActionBarProps) {
  const btnBase = compact
    ? 'inline-flex items-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0'
    : 'inline-flex items-center gap-1 sm:gap-2 px-2 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08]';

  return (
    <div
      className="flex items-center gap-1 sm:gap-1.5 flex-nowrap overflow-x-auto max-w-full"
      role="group"
      aria-label="Track actions"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleLike(track);
        }}
        className={`${btnBase} ${
          isLiked
            ? 'text-[var(--accent-hex)] bg-white/[0.09]'
            : 'text-zinc-300 hover:text-white hover:bg-white/[0.08]'
        }`}
        title={isLiked ? 'Remove from Favorites' : 'Like'}
      >
        <Heart size={14} className={isLiked ? 'fill-current' : ''} />
        <span>Like</span>
      </button>

      <span className="text-zinc-700 select-none" aria-hidden="true">|</span>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onAddToPlaylist(track);
        }}
        className={`${btnBase} text-zinc-300 hover:text-white hover:bg-white/[0.08]`}
        title="Add to Playlist"
      >
        <ListPlus size={14} />
        <span>Playlist</span>
      </button>

      <span className="text-zinc-700 select-none" aria-hidden="true">|</span>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDownload(track);
        }}
        disabled={isDownloading}
        className={`${btnBase} ${
          isOffline
            ? 'text-[var(--accent-hex)]'
            : 'text-zinc-300 hover:text-white hover:bg-white/[0.08]'
        } disabled:opacity-60`}
        title={isOffline ? 'Saved Offline (Click to save file)' : 'Download MP3/AAC for offline'}
      >
        {isDownloading ? (
          <Loader2 size={14} className="animate-spin" />
        ) : isOffline ? (
          <Check size={14} />
        ) : (
          <Download size={14} />
        )}
        <span>{isOffline ? 'Offline' : 'Download'}</span>
      </button>

      <span className="text-zinc-700 select-none" aria-hidden="true">|</span>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onShare(track);
        }}
        className={`${btnBase} text-zinc-300 hover:text-white hover:bg-white/[0.08]`}
        title="Share Track"
      >
        <Share2 size={14} />
        <span>Share</span>
      </button>
    </div>
  );
}
