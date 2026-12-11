import React, { useState } from 'react';
import { UploadCloud, FileSpreadsheet, Play, CheckCircle2, Loader2 } from 'lucide-react';
import { Track, UserPlaylist } from '../types/music';
import {
  fetchSpotifyOEmbedMeta,
  matchSpotifyQueriesToCatalog,
  parseTrackLinesFromInput,
} from '../lib/spotifyParser';
import { ArtworkImage } from './ArtworkImage';

interface SpotifyImportViewProps {
  onSavePlaylist: (playlist: UserPlaylist) => Promise<void>;
  onPlayQueue: (tracks: Track[], startIdx?: number) => void;
}

export function SpotifyImportView({ onSavePlaylist, onPlayQueue }: SpotifyImportViewProps) {
  const [spotifyUrl, setSpotifyUrl] = useState('');
  const [playlistTitle, setPlaylistTitle] = useState('');
  const [trackInput, setTrackInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [preview, setPreview] = useState<{
    name: string;
    cover: string;
    tracks: Track[];
    unmatched: string[];
  } | null>(null);
  const [savedBanner, setSavedBanner] = useState('');

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!playlistTitle) {
      setPlaylistTitle(file.name.replace(/\.[^/.]+$/, ''));
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setTrackInput(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedBanner('');
    setLoading(true);
    try {
      let metaTitle = playlistTitle.trim();
      let cover = '';

      if (spotifyUrl.trim()) {
        const meta = await fetchSpotifyOEmbedMeta(spotifyUrl);
        if (meta) {
          if (!metaTitle) metaTitle = meta.title;
          cover = meta.thumbnail;
        }
      }

      let queries = parseTrackLinesFromInput(trackInput);
      if (queries.length === 0 && metaTitle) {
        // Fallback: search using Spotify playlist title if user only pasted a URL
        queries = [metaTitle];
      }

      if (queries.length === 0) {
        setLoading(false);
        return;
      }

      setProgress({ done: 0, total: queries.length });
      const res = await matchSpotifyQueriesToCatalog(
        queries,
        metaTitle || 'Imported Spotify Playlist',
        cover,
        (done, total) => setProgress({ done, total })
      );

      setPreview({
        name: res.playlistName,
        cover: res.coverUrl,
        tracks: res.matchedTracks,
        unmatched: res.unmatchedQueries,
      });
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  const handleSave = async () => {
    if (!preview || preview.tracks.length === 0) return;
    const pl: UserPlaylist = {
      id: `sp_${Date.now()}`,
      name: preview.name,
      description: `Imported from Spotify · ${preview.tracks.length} matched tracks`,
      coverUrl: preview.cover,
      source: 'spotify-import',
      songCount: preview.tracks.length,
      tracks: preview.tracks,
      updatedAt: Date.now(),
    };
    await onSavePlaylist(pl);
    setSavedBanner(`Saved "${pl.name}" to your Playlists`);
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">Spotify Import</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Bring your Spotify playlists into Dreamly5 using a playlist URL, Exportify CSV, or pasted track list.
        </p>
      </div>

      <form onSubmit={handleImport} className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300">Spotify Playlist or Track Link</span>
            <input
              type="url"
              value={spotifyUrl}
              onChange={(e) => setSpotifyUrl(e.target.value)}
              placeholder="https://open.spotify.com/playlist/..."
              className="w-full h-11 px-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300">Playlist Name</span>
            <input
              type="text"
              value={playlistTitle}
              onChange={(e) => setPlaylistTitle(e.target.value)}
              placeholder="e.g. Midnight Tamil Classics"
              className="w-full h-11 px-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-300">
              Track List or Exportify CSV (one song per line: Title - Artist)
            </span>
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-hex)] cursor-pointer hover:underline">
              <FileSpreadsheet size={14} />
              <span>Upload CSV / TXT</span>
              <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>
          <textarea
            rows={6}
            value={trackInput}
            onChange={(e) => setTrackInput(e.target.value)}
            placeholder={`Hukum - Anirudh Ravichander\nIlluminati - Sushin Shyam\nKun Faya Kun - A.R. Rahman\nBlinding Lights - The Weeknd`}
            className="w-full p-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)] font-mono-tabular"
          />
        </div>

        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-zinc-500">
            Matches up to 50 tracks per batch into 320 kbps streams with synced lyrics.
          </p>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <UploadCloud size={16} />}
            <span>
              {loading && progress
                ? `Matching ${progress.done}/${progress.total}...`
                : 'Match & Preview'}
            </span>
          </button>
        </div>
      </form>

      {savedBanner && (
        <div className="glass-panel rounded-xl px-4 py-3 flex items-center gap-2.5 text-sm text-[var(--accent-hex)]">
          <CheckCircle2 size={17} />
          <span>{savedBanner}</span>
        </div>
      )}

      {preview && (
        <div className="glass-panel rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
            <div className="flex items-center gap-4">
              <ArtworkImage
                src={preview.cover}
                alt={preview.name}
                className="w-16 h-16 rounded-xl ring-1 ring-white/15 shrink-0"
              />
              <div>
                <h2 className="font-display text-xl font-bold text-white">{preview.name}</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {preview.tracks.length} tracks matched
                  {preview.unmatched.length > 0 && ` · ${preview.unmatched.length} unmatched`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {preview.tracks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => onPlayQueue(preview.tracks, 0)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 whitespace-nowrap"
                  >
                    <Play size={14} className="fill-current" />
                    <span>Play All</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent-hex)] text-zinc-950 text-xs font-semibold hover:opacity-90 whitespace-nowrap"
                  >
                    <span>Save Playlist</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="space-y-1 max-h-96 overflow-y-auto">
            {preview.tracks.map((t, idx) => (
              <button
                key={`${t.id}-${idx}`}
                type="button"
                onClick={() => onPlayQueue(preview.tracks, idx)}
                className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/[0.05] text-left transition-colors"
              >
                <span className="w-6 text-xs font-mono-tabular text-zinc-500 text-center">{idx + 1}</span>
                <ArtworkImage src={t.artworkSmall || t.artwork} alt={t.title} className="w-10 h-10 rounded-lg shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-white truncate">{t.title}</p>
                  <p className="text-xs text-zinc-400 truncate">{t.artist}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
