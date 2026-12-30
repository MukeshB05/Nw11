import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Heart,
  Link2,
  ListPlus,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { Track, UserPlaylist } from '../types/music';
import { formatTime } from '../lib/audioEngine';
import { searchSongs } from '../lib/musicApi';
import {
  extractSpotifyUrls,
  isSpotifyInput,
  matchSpotifyQueriesToCatalog,
  parseTrackLinesFromInput,
  resolveSpotifyUrl,
  SpotifyEntityKind,
  SpotifyMatchedEntry,
  SpotifyTrackQuery,
} from '../lib/spotifyParser';
import { ArtworkImage } from './ArtworkImage';

interface SpotifyImportViewProps {
  likedIds: Set<string>;
  onSavePlaylist: (playlist: UserPlaylist) => Promise<void>;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onPlayQueue: (tracks: Track[], startIdx?: number) => void;
}

interface PreviewState {
  kind: SpotifyEntityKind;
  name: string;
  cover: string;
  entries: SpotifyMatchedEntry[];
  unmatched: SpotifyTrackQuery[];
}

export function SpotifyImportView({
  likedIds,
  onSavePlaylist,
  onToggleLike,
  onAddToPlaylist,
  onPlayQueue,
}: SpotifyImportViewProps) {
  const [spotifyUrl, setSpotifyUrl] = useState('');
  const [playlistTitle, setPlaylistTitle] = useState('');
  const [trackInput, setTrackInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [savedBanner, setSavedBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [savingPlaylist, setSavingPlaylist] = useState(false);

  // Per-row "Swap / Change song" drawer state
  const [swapIndex, setSwapIndex] = useState<number | null>(null);
  const [swapSearchText, setSwapSearchText] = useState('');
  const [swapSearchResults, setSwapSearchResults] = useState<Track[]>([]);
  const [swapSearching, setSwapSearching] = useState(false);

  // "Add Another Song" / resolve unmatched query state
  const [addSongQuery, setAddSongQuery] = useState('');
  const [addSongResults, setAddSongResults] = useState<Track[]>([]);
  const [addSongSearching, setAddSongSearching] = useState(false);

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

  const normalizeSpotifyInputUrl = (raw: string): string => {
    const t = raw.trim();
    if (!t) return '';
    if (/^(?:open|play)\.spotify\.com\//i.test(t) || /^spotify\.link\//i.test(t)) {
      return `https://${t}`;
    }
    return t;
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedBanner('');
    setErrorBanner('');
    setSwapIndex(null);
    setAddSongResults([]);

    const primaryUrl = normalizeSpotifyInputUrl(spotifyUrl);
    const urlsFromText = extractSpotifyUrls(trackInput).map(normalizeSpotifyInputUrl);
    const allUrls = Array.from(new Set([primaryUrl, ...urlsFromText].filter(Boolean)));
    const textQueries = parseTrackLinesFromInput(trackInput);

    if (allUrls.length === 0 && textQueries.length === 0) {
      setErrorBanner('Paste a Spotify playlist, album, or track link, or enter song names below.');
      return;
    }

    for (const u of allUrls) {
      if (!isSpotifyInput(u)) {
        setErrorBanner(
          'That link does not look like a valid Spotify track, playlist, album, or artist URL.'
        );
        return;
      }
    }

    setLoading(true);
    try {
      let resolvedTitle = playlistTitle.trim();
      let resolvedCover = '';
      let resolvedKind: SpotifyEntityKind = 'playlist';
      const urlQueries: SpotifyTrackQuery[] = [];
      const resolveErrors: string[] = [];

      if (allUrls.length > 0) {
        setStatusMessage('Reading tracks from Spotify link...');
        for (let idx = 0; idx < allUrls.length; idx++) {
          const resolved = await resolveSpotifyUrl(allUrls[idx]);
          if (idx === 0) {
            resolvedKind = resolved.kind;
            if (!resolvedTitle && resolved.title) {
              resolvedTitle =
                resolved.kind === 'track' && resolved.subtitle
                  ? `${resolved.title} - ${resolved.subtitle}`
                  : resolved.title;
            }
            if (!resolvedCover && resolved.coverUrl) {
              resolvedCover = resolved.coverUrl;
            }
          }
          if (resolved.tracks.length > 0) {
            urlQueries.push(...resolved.tracks);
          } else if (resolved.error) {
            resolveErrors.push(resolved.error);
          }
        }
      }

      const combinedQueries = [...urlQueries, ...textQueries].slice(0, 100);

      if (combinedQueries.length === 0) {
        setErrorBanner(
          resolveErrors[0] ||
            'Could not extract tracks from that Spotify link. Check that it is public, or paste "Song - Artist" lines below.'
        );
        return;
      }

      if (urlQueries.length > 1 && !playlistTitle.trim() && resolvedTitle) {
        setPlaylistTitle(resolvedTitle);
      }

      setStatusMessage('');
      setProgress({ done: 0, total: combinedQueries.length });

      const res = await matchSpotifyQueriesToCatalog(
        combinedQueries,
        resolvedTitle || 'Imported Spotify Playlist',
        resolvedCover,
        combinedQueries.length > 1 && resolvedKind === 'track' ? 'playlist' : resolvedKind,
        (done, total) => setProgress({ done, total })
      );

      setPreview({
        kind: res.kind,
        name: res.playlistName,
        cover: res.coverUrl,
        entries: res.matchedEntries,
        unmatched: res.unmatchedQueries,
      });

      if (res.matchedEntries.length === 0 && res.unmatchedQueries.length > 0) {
        setErrorBanner(
          'No confident catalog match was found for those tracks. Use "Search & Add Song" below to pick the exact track manually.'
        );
      }
    } finally {
      setLoading(false);
      setStatusMessage('');
      setProgress(null);
    }
  };

  const handleSave = async () => {
    if (!preview || preview.entries.length === 0 || savingPlaylist) return;
    setSavingPlaylist(true);
    try {
      const tracks = preview.entries.map((e) => e.track);
      const plName = playlistTitle.trim() || preview.name || 'Imported Spotify Playlist';
      const pl: UserPlaylist = {
        id: `sp_${Date.now()}`,
        name: plName,
        description: `Imported from Spotify · ${tracks.length} matched tracks`,
        coverUrl: preview.cover || tracks[0]?.artwork || '',
        source: 'spotify-import',
        songCount: tracks.length,
        tracks,
        updatedAt: Date.now(),
      };
      await onSavePlaylist(pl);
      setSavedBanner(`Saved "${pl.name}" (${tracks.length} track${tracks.length > 1 ? 's' : ''}) to Your Playlists`);
    } finally {
      setSavingPlaylist(false);
    }
  };

  const handleOpenSwap = (idx: number, entry: SpotifyMatchedEntry) => {
    if (swapIndex === idx) {
      setSwapIndex(null);
      return;
    }
    setSwapIndex(idx);
    setSwapSearchText(entry.query.raw || `${entry.query.title} ${entry.query.artist}`.trim());
    setSwapSearchResults(entry.alternatives);
  };

  const handleRunSwapSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!swapSearchText.trim()) return;
    setSwapSearching(true);
    try {
      const results = await searchSongs(swapSearchText.trim(), 10);
      setSwapSearchResults(results);
    } finally {
      setSwapSearching(false);
    }
  };

  const handleSelectReplacement = (idx: number, newTrack: Track) => {
    setPreview((prev) => {
      if (!prev) return prev;
      const nextEntries = prev.entries.map((item, i) =>
        i === idx ? { ...item, track: newTrack } : item
      );
      return { ...prev, entries: nextEntries };
    });
    setSwapIndex(null);
  };

  const handleRemovePreviewRow = (idx: number) => {
    setPreview((prev) => {
      if (!prev) return prev;
      const nextEntries = prev.entries.filter((_, i) => i !== idx);
      return { ...prev, entries: nextEntries };
    });
    if (swapIndex === idx) setSwapIndex(null);
  };

  const handleSearchExtraSong = async (queryOverride?: string) => {
    const q = (queryOverride ?? addSongQuery).trim();
    if (!q) return;
    if (queryOverride !== undefined) setAddSongQuery(queryOverride);
    setAddSongSearching(true);
    try {
      const results = await searchSongs(q, 10);
      setAddSongResults(results);
    } finally {
      setAddSongSearching(false);
    }
  };

  const handleAppendExtraTrack = (track: Track) => {
    setPreview((prev) => {
      const base: PreviewState = prev || {
        kind: 'playlist',
        name: playlistTitle.trim() || 'Imported Spotify Playlist',
        cover: track.artwork || '',
        entries: [],
        unmatched: [],
      };
      if (base.entries.some((e) => e.track.id === track.id)) {
        return base;
      }
      const nextUnmatched = base.unmatched.filter(
        (u) => u.raw.toLowerCase() !== addSongQuery.trim().toLowerCase()
      );
      return {
        ...base,
        cover: base.cover || track.artwork || '',
        entries: [
          ...base.entries,
          {
            query: { title: track.title, artist: track.artist, durationSec: track.duration, raw: track.title },
            track,
            alternatives: [track],
            score: 100,
          },
        ],
        unmatched: nextUnmatched,
      };
    });
    setAddSongResults([]);
    setAddSongQuery('');
  };

  const previewTracks = preview ? preview.entries.map((e) => e.track) : [];

  return (
    <div className="space-y-8 max-w-4xl min-[1920px]:max-w-6xl min-[2560px]:max-w-none">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">Spotify Import</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Paste any Spotify playlist, album, or song URL — or upload Exportify CSV / track names — to match the exact tracks cleanly.
        </p>
      </div>

      <form onSubmit={handleImport} className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
              <Link2 size={13} className="text-[var(--accent-hex)]" />
              Spotify Playlist, Album, or Track Link
            </span>
            <input
              type="text"
              value={spotifyUrl}
              onChange={(e) => setSpotifyUrl(e.target.value)}
              placeholder="https://open.spotify.com/track/... or /playlist/..."
              className="w-full h-11 px-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300">Playlist Name (Optional)</span>
            <input
              type="text"
              value={playlistTitle}
              onChange={(e) => setPlaylistTitle(e.target.value)}
              placeholder="Auto-detected from Spotify link"
              className="w-full h-11 px-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-300">
              Track List, Spotify Links, or Exportify CSV (optional if pasting link above)
            </span>
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-hex)] cursor-pointer hover:underline shrink-0">
              <FileSpreadsheet size={14} />
              <span>Upload CSV / TXT</span>
              <input type="file" accept=".csv,.txt" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>
          <textarea
            rows={5}
            value={trackInput}
            onChange={(e) => setTrackInput(e.target.value)}
            placeholder={`Optional: Paste additional Spotify links or lines like:\nHukum - Anirudh Ravichander\nIlluminati - Sushin Shyam\nKun Faya Kun - A.R. Rahman`}
            className="w-full p-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)] font-mono-tabular"
          />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-zinc-500">
            Verifies title, artist, and duration so unrelated songs are never auto-saved.
          </p>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <UploadCloud size={16} />}
            <span>
              {loading
                ? statusMessage
                  ? statusMessage
                  : progress
                  ? `Matching ${progress.done}/${progress.total}...`
                  : 'Resolving...'
                : 'Match & Preview'}
            </span>
          </button>
        </div>
      </form>

      {errorBanner && (
        <div className="glass-panel rounded-xl px-4 py-3 flex items-start gap-2.5 text-sm text-amber-300 border border-amber-500/30">
          <AlertCircle size={17} className="shrink-0 mt-0.5" />
          <span>{errorBanner}</span>
        </div>
      )}

      {savedBanner && (
        <div className="glass-panel rounded-xl px-4 py-3 flex items-center gap-2.5 text-sm text-[var(--accent-hex)] border border-emerald-500/25">
          <CheckCircle2 size={17} />
          <span>{savedBanner}</span>
        </div>
      )}

      {preview && (
        <div className="glass-panel rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
            <div className="flex items-center gap-4 min-w-0">
              <ArtworkImage
                src={preview.cover}
                alt={preview.name}
                className="w-16 h-16 rounded-xl ring-1 ring-white/15 shrink-0"
              />
              <div className="min-w-0">
                <h2 className="font-display text-xl font-bold text-white truncate">
                  {playlistTitle.trim() || preview.name}
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {preview.entries.length} track{preview.entries.length === 1 ? '' : 's'} matched
                  {preview.unmatched.length > 0 && ` · ${preview.unmatched.length} unmatched`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {previewTracks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => onPlayQueue(previewTracks, 0)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 whitespace-nowrap"
                  >
                    <Play size={14} className="fill-current" />
                    <span>{previewTracks.length === 1 ? 'Play Song' : 'Play All'}</span>
                  </button>
                  {previewTracks.length === 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => onToggleLike(previewTracks[0])}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                          likedIds.has(previewTracks[0].id)
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/35'
                            : 'bg-white/[0.06] text-zinc-100 border-white/[0.1] hover:bg-white/[0.12]'
                        }`}
                      >
                        <Heart
                          size={14}
                          className={likedIds.has(previewTracks[0].id) ? 'fill-current' : ''}
                        />
                        <span>
                          {likedIds.has(previewTracks[0].id) ? 'Saved to Favorites' : 'Save Song'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToPlaylist(previewTracks[0])}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.08] text-white text-xs font-semibold hover:bg-white/[0.14] border border-white/[0.1] whitespace-nowrap"
                      >
                        <ListPlus size={14} />
                        <span>Add to Playlist</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={savingPlaylist}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent-hex)] text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
                  >
                    <span>{savingPlaylist ? 'Saving...' : 'Save Playlist'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Matched Track Rows with Swap / Save to Favorites / Add to Playlist / Remove */}
          {preview.entries.length > 0 && (
            <div className="space-y-1.5 max-h-[28rem] overflow-y-auto pr-1">
              {preview.entries.map((entry, idx) => {
                const t = entry.track;
                const liked = likedIds.has(t.id);
                const isSwapping = swapIndex === idx;
                return (
                  <div
                    key={`${t.id}-${idx}`}
                    className="rounded-xl bg-white/[0.025] border border-white/[0.06] overflow-hidden"
                  >
                    <div className="flex items-center gap-3 p-2.5">
                      <span className="w-6 text-xs font-mono-tabular text-zinc-500 text-center shrink-0">
                        {idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => onPlayQueue(previewTracks, idx)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left hover:opacity-90"
                      >
                        <ArtworkImage
                          src={t.artworkSmall || t.artwork}
                          alt={t.title}
                          className="w-10 h-10 rounded-lg shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-white truncate">{t.title}</p>
                          <p className="text-xs text-zinc-400 truncate">
                            {t.artist}
                            {t.duration > 0 ? ` · ${formatTime(t.duration)}` : ''}
                          </p>
                          {entry.query.raw && (
                            <p className="text-[11px] text-zinc-500 truncate">
                              Spotify: {entry.query.raw}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenSwap(idx, entry)}
                          title="Wrong song? Swap or pick another version"
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                            isSwapping
                              ? 'bg-[var(--accent-hex)] text-zinc-950'
                              : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white'
                          }`}
                        >
                          <RefreshCw size={12} />
                          <span className="hidden sm:inline">Change</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleLike(t)}
                          title={liked ? 'Remove from Favorites' : 'Save song to Favorites'}
                          className={`p-2 rounded-lg transition-colors ${
                            liked
                              ? 'text-rose-400 bg-rose-500/15'
                              : 'text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                          }`}
                        >
                          <Heart size={15} className={liked ? 'fill-current' : ''} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddToPlaylist(t)}
                          title="Save song to another playlist"
                          className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08]"
                        >
                          <ListPlus size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemovePreviewRow(idx)}
                          title="Remove from import"
                          className="p-2 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-white/[0.08]"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {isSwapping && (
                      <div className="px-3 pb-3 pt-2 border-t border-white/[0.07] bg-black/30 space-y-2.5">
                        <form onSubmit={handleRunSwapSearch} className="flex gap-2">
                          <input
                            type="text"
                            value={swapSearchText}
                            onChange={(e) => setSwapSearchText(e.target.value)}
                            placeholder="Search exact song title & artist..."
                            className="flex-1 h-9 px-3 rounded-lg bg-white/[0.06] border border-white/[0.1] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
                          />
                          <button
                            type="submit"
                            disabled={swapSearching}
                            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-[var(--accent-hex)] text-zinc-950 text-xs font-semibold hover:opacity-90 shrink-0"
                          >
                            {swapSearching ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Search size={13} />
                            )}
                            <span>Search</span>
                          </button>
                        </form>
                        <div className="space-y-1 max-h-48 overflow-y-auto">
                          {swapSearchResults.map((alt) => {
                            const isSelected = alt.id === t.id;
                            return (
                              <button
                                key={alt.id}
                                type="button"
                                onClick={() => handleSelectReplacement(idx, alt)}
                                className={`w-full flex items-center gap-2.5 p-2 rounded-lg text-left transition-colors ${
                                  isSelected
                                    ? 'bg-[rgba(var(--accent-rgb),0.16)] border border-[rgba(var(--accent-rgb),0.4)]'
                                    : 'hover:bg-white/[0.06]'
                                }`}
                              >
                                <ArtworkImage
                                  src={alt.artworkSmall || alt.artwork}
                                  alt={alt.title}
                                  className="w-8 h-8 rounded shrink-0"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-medium text-white truncate">
                                    {alt.title}
                                  </p>
                                  <p className="text-[11px] text-zinc-400 truncate">
                                    {alt.artist}
                                    {alt.album ? ` · ${alt.album}` : ''}
                                    {alt.duration > 0 ? ` · ${formatTime(alt.duration)}` : ''}
                                  </p>
                                </div>
                                <span className="text-[11px] font-semibold text-[var(--accent-hex)] shrink-0">
                                  {isSelected ? 'Selected' : 'Use'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Unmatched Songs + Search & Add Another Song */}
          <div className="pt-3 border-t border-white/[0.08] space-y-3">
            {preview.unmatched.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-amber-300">
                  Skipped ({preview.unmatched.length}) to avoid saving wrong matches — search manually to add:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {preview.unmatched.map((u, idx) => (
                    <button
                      key={`${u.raw}-${idx}`}
                      type="button"
                      onClick={() => handleSearchExtraSong(u.raw)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-zinc-200"
                    >
                      <Search size={11} className="text-[var(--accent-hex)]" />
                      <span>{u.raw}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-medium text-zinc-300">Add another song to this import</p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={addSongQuery}
                  onChange={(e) => setAddSongQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSearchExtraSong();
                    }
                  }}
                  placeholder="Search song name & artist to add..."
                  className="flex-1 h-10 px-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
                />
                <button
                  type="button"
                  onClick={() => handleSearchExtraSong()}
                  disabled={addSongSearching}
                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-semibold text-white shrink-0"
                >
                  {addSongSearching ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Search size={14} />
                  )}
                  <span>Find Song</span>
                </button>
              </div>

              {addSongResults.length > 0 && (
                <div className="rounded-xl bg-black/35 border border-white/[0.08] p-2 space-y-1 max-h-56 overflow-y-auto">
                  {addSongResults.map((song) => (
                    <div
                      key={song.id}
                      className="flex items-center gap-3 p-2 rounded-lg hover:bg-white/[0.05]"
                    >
                      <ArtworkImage
                        src={song.artworkSmall || song.artwork}
                        alt={song.title}
                        className="w-9 h-9 rounded-lg shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-white truncate">{song.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {song.artist}
                          {song.duration > 0 ? ` · ${formatTime(song.duration)}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAppendExtraTrack(song)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent-hex)] text-zinc-950 text-xs font-semibold hover:opacity-90 shrink-0"
                      >
                        <Plus size={12} />
                        <span>Add</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddToPlaylist(song)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.08] text-white text-xs font-medium hover:bg-white/[0.14] shrink-0"
                      >
                        <ListPlus size={12} />
                        <span>Save</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
