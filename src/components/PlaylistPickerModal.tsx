import React, { useState } from 'react';
import { X, Plus, ListMusic } from 'lucide-react';
import { Track, UserPlaylist } from '../types/music';
import { ArtworkImage } from './ArtworkImage';
import { PlaylistArtwork } from './PlaylistArtwork';

interface PlaylistPickerModalProps {
  track: Track | null;
  playlists: UserPlaylist[];
  onClose: () => void;
  onAddToExisting: (playlistId: string, track: Track) => Promise<void>;
  onCreateAndAdd: (name: string, track: Track) => Promise<void>;
}

export function PlaylistPickerModal({
  track,
  playlists,
  onClose,
  onAddToExisting,
  onCreateAndAdd,
}: PlaylistPickerModalProps) {
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  if (!track) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || busy) return;
    setBusy(true);
    try {
      await onCreateAndAdd(newName.trim(), track);
      setNewName('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md glass-elevated rounded-2xl p-5 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-white">Add to Playlist</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.07]">
          <ArtworkImage src={track.artworkSmall || track.artwork} alt={track.title} className="w-10 h-10 rounded-lg shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-white truncate">{track.title}</p>
            <p className="text-xs text-zinc-400 truncate">{track.artist}</p>
          </div>
        </div>

        <form onSubmit={handleCreate} className="flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Create new playlist..."
            className="flex-1 h-10 px-3 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
          />
          <button
            type="submit"
            disabled={!newName.trim() || busy}
            className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus size={15} />
            <span>Create</span>
          </button>
        </form>

        <div className="space-y-1.5 max-h-60 overflow-y-auto">
          {playlists.length === 0 ? (
            <p className="text-xs text-zinc-500 text-center py-4">
              No playlists yet. Create your first playlist above.
            </p>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onAddToExisting(pl.id, track);
                    onClose();
                  } finally {
                    setBusy(false);
                  }
                }}
                className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-white/[0.07] transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-white/[0.06] flex items-center justify-center text-zinc-400 shrink-0 overflow-hidden">
                    {pl.coverUrl || pl.customCoverDataUrl || pl.tracks.length > 0 ? (
                      <PlaylistArtwork
                        name={pl.name}
                        coverUrl={pl.coverUrl}
                        customCoverDataUrl={pl.customCoverDataUrl}
                        coverMode={pl.coverMode}
                        tracks={pl.tracks}
                        className="w-full h-full"
                        iconSize={15}
                      />
                    ) : (
                      <ListMusic size={16} />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{pl.name}</p>
                    <p className="text-xs text-zinc-500 font-mono-tabular">{pl.tracks.length} tracks</p>
                  </div>
                </div>
                <Plus size={16} className="text-zinc-400" />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
