import { X, Play, Loader2 } from 'lucide-react';
import { AlbumSummary, Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface CollectionDetailModalProps {
  collection: AlbumSummary | null;
  tracks: Track[];
  loading: boolean;
  currentTrackId?: string;
  isPlaying: boolean;
  likedIds: Set<string>;
  offlineIds: Set<string>;
  downloadingIds: Set<string>;
  onClose: () => void;
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onDownload: (track: Track) => void;
  onShare: (track: Track) => void;
}

export function CollectionDetailModal({
  collection,
  tracks,
  loading,
  currentTrackId,
  isPlaying,
  likedIds,
  offlineIds,
  downloadingIds,
  onClose,
  onPlayTrack,
  onToggleLike,
  onAddToPlaylist,
  onDownload,
  onShare,
}: CollectionDetailModalProps) {
  if (!collection) return null;

  return (
    <div
      className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[85vh] glass-elevated rounded-2xl overflow-hidden flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 sm:p-6 border-b border-white/[0.08] flex items-start justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <ArtworkImage
              src={collection.artwork}
              alt={collection.name}
              className="w-20 h-20 rounded-xl ring-1 ring-white/15 shrink-0"
              iconSize={32}
            />
            <div className="min-w-0 space-y-1">
              <p className="text-xs text-zinc-400 capitalize">
                {collection.type}
                {collection.language && ` · ${collection.language}`}
                {collection.year && ` · ${collection.year}`}
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white truncate">
                {collection.name}
              </h2>
              {collection.subtitle && (
                <p className="text-xs text-zinc-400 truncate">{collection.subtitle}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.08] shrink-0"
            aria-label="Close details"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 sm:px-6 py-3 border-b border-white/[0.06] flex items-center justify-between">
          <span className="text-xs font-mono-tabular text-zinc-400">
            {loading ? 'Loading tracks...' : `${tracks.length} tracks`}
          </span>
          {tracks.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTrack(tracks[0], tracks)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs hover:opacity-90 whitespace-nowrap"
            >
              <Play size={14} className="fill-current" />
              <span>Play All</span>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-1">
          {loading ? (
            <div className="py-16 flex items-center justify-center text-zinc-400 gap-2 text-sm">
              <Loader2 size={18} className="animate-spin" />
              <span>Loading tracklist...</span>
            </div>
          ) : tracks.length === 0 ? (
            <div className="py-16 text-center text-sm text-zinc-500">
              No playable tracks found in this collection.
            </div>
          ) : (
            tracks.map((t, i) => (
              <TrackRow
                key={`${t.id}-${i}`}
                track={t}
                index={i}
                isActive={currentTrackId === t.id}
                isPlaying={isPlaying}
                isLiked={likedIds.has(t.id)}
                isOffline={offlineIds.has(t.id)}
                isDownloading={downloadingIds.has(t.id)}
                onPlay={(tr) => onPlayTrack(tr, tracks)}
                onToggleLike={onToggleLike}
                onAddToPlaylist={onAddToPlaylist}
                onDownload={onDownload}
                onShare={onShare}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}
