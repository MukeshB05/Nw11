import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Search,
  Plus,
  Check,
  Trash2,
  ImagePlus,
  Layers,
  Disc3,
  User as UserIcon,
  Music2,
  Sparkles,
  Loader2,
} from 'lucide-react';
import { AlbumSummary, ArtistSummary, RegionalLanguage, Track } from '../types/music';
import { BRAND_ASSETS, REGIONAL_LANGUAGES } from '../lib/constants';
import {
  fetchAlbumTracks,
  fetchArtistSongs,
  fetchNewReleases,
  searchAlbums,
  searchArtists,
  searchSongs,
} from '../lib/musicApi';
import { ArtworkImage } from './ArtworkImage';
import { PlaylistArtwork, collectDistinctCovers } from './PlaylistArtwork';

export interface CreatePlaylistPayload {
  name: string;
  description: string;
  coverUrl: string;
  customCoverDataUrl?: string;
  coverMode: 'auto-collage' | 'single' | 'custom';
  language: RegionalLanguage | 'all';
  tracks: Track[];
}

interface CreatePlaylistModalProps {
  isOpen: boolean;
  defaultLanguage?: RegionalLanguage | 'all';
  initialTrack?: Track | null;
  onClose: () => void;
  onCreate: (payload: CreatePlaylistPayload) => Promise<void> | void;
}

type SearchTab = 'all' | 'songs' | 'albums' | 'artists';

async function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format'));
      img.onload = () => {
        const size = 360;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function CreatePlaylistModal({
  isOpen,
  defaultLanguage = 'all',
  initialTrack = null,
  onClose,
  onCreate,
}: CreatePlaylistModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState<RegionalLanguage | 'all'>(defaultLanguage);

  const [tracks, setTracks] = useState<Track[]>([]);
  const [extraCovers, setExtraCovers] = useState<string[]>([]);
  const [coverMode, setCoverMode] = useState<'auto-collage' | 'single' | 'custom'>('auto-collage');
  const [selectedCoverUrl, setSelectedCoverUrl] = useState<string>('');
  const [customCoverDataUrl, setCustomCoverDataUrl] = useState<string | undefined>(undefined);

  const [searchInput, setSearchInput] = useState('');
  const [searchTab, setSearchTab] = useState<SearchTab>('all');
  const [searching, setSearching] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [songResults, setSongResults] = useState<Track[]>([]);
  const [albumResults, setAlbumResults] = useState<AlbumSummary[]>([]);
  const [artistResults, setArtistResults] = useState<ArtistSummary[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setDescription('');
    setLanguage(defaultLanguage);
    setTracks(initialTrack ? [initialTrack] : []);
    setExtraCovers(initialTrack?.artwork ? [initialTrack.artwork] : []);
    setCoverMode('auto-collage');
    setSelectedCoverUrl(initialTrack?.artwork || '');
    setCustomCoverDataUrl(undefined);
    setSearchInput('');
    setSearchTab('all');
    setSongResults([]);
    setAlbumResults([]);
    setArtistResults([]);
    setErrorText(null);
  }, [isOpen, defaultLanguage, initialTrack]);

  // Auto-load starter suggestions for active language when opening
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const langToFetch: RegionalLanguage = language === 'all' ? 'tamil' : language;
    const run = async () => {
      setSearching(true);
      const [rel, artists] = await Promise.all([
        fetchNewReleases(langToFetch),
        searchArtists(`${langToFetch} music`, 6),
      ]);
      if (cancelled) return;
      setSongResults(rel.songs.slice(0, 10));
      setAlbumResults(rel.albums.slice(0, 8));
      setArtistResults(artists);
      setSearching(false);
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [isOpen, language]);

  const allCoverChoices = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const url of [
      ...extraCovers,
      ...tracks.map((t) => t.artwork || t.artworkSmall || ''),
    ]) {
      const clean = (url || '').trim();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      list.push(clean);
    }
    return list;
  }, [extraCovers, tracks]);

  const collageCount = useMemo(
    () => collectDistinctCovers(tracks, extraCovers).length,
    [tracks, extraCovers]
  );

  if (!isOpen) return null;

  const trackIdSet = new Set(tracks.map((t) => t.id));

  const addTracksUnique = (incoming: Track[], suggestedTitle?: string, extraCover?: string) => {
    setTracks((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      const added = incoming.filter((t) => !existingIds.has(t.id));
      return [...prev, ...added];
    });
    if (extraCover) {
      setExtraCovers((prev) => (prev.includes(extraCover) ? prev : [extraCover, ...prev]));
    }
    if (!selectedCoverUrl) {
      const firstArt = extraCover || incoming.find((t) => t.artwork)?.artwork || '';
      if (firstArt) setSelectedCoverUrl(firstArt);
    }
    if (!name.trim() && suggestedTitle) {
      setName(suggestedTitle);
    }
  };

  const handleToggleSong = (song: Track) => {
    if (trackIdSet.has(song.id)) {
      setTracks((prev) => prev.filter((t) => t.id !== song.id));
    } else {
      addTracksUnique([song], undefined, song.artwork);
    }
  };

  const handleAddAlbum = async (album: AlbumSummary) => {
    setBusyItemId(`album_${album.id}`);
    const res = await fetchAlbumTracks(album.id);
    if (res.tracks.length > 0) {
      addTracksUnique(res.tracks, album.name, album.artwork);
    }
    setBusyItemId(null);
  };

  const handleAddArtist = async (artist: ArtistSummary) => {
    setBusyItemId(`artist_${artist.id}`);
    const songs = await fetchArtistSongs(artist.id, artist.name);
    if (songs.length > 0) {
      addTracksUnique(songs, `${artist.name} Mix`, artist.artwork);
    } else if (artist.artwork) {
      setExtraCovers((prev) => (prev.includes(artist.artwork) ? prev : [artist.artwork, ...prev]));
    }
    setBusyItemId(null);
  };

  const handleSearchCatalog = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = searchInput.trim();
    if (!q) return;
    setSearching(true);
    const [songs, albums, artists] = await Promise.all([
      searchSongs(q, 12),
      searchAlbums(q, 8),
      searchArtists(q, 8),
    ]);
    setSongResults(songs);
    setAlbumResults(albums);
    setArtistResults(artists);
    setSearching(false);
  };

  const handleAutoFillLanguage = async (lang: RegionalLanguage) => {
    setLanguage(lang);
    setBusyItemId(`autofill_${lang}`);
    const rel = await fetchNewReleases(lang);
    let collected = [...rel.songs.slice(0, 8)];
    if (collected.length < 5 && rel.albums[0]) {
      const alb = await fetchAlbumTracks(rel.albums[0].id);
      collected = [...collected, ...alb.tracks.slice(0, 6)];
    }
    const langLabel = REGIONAL_LANGUAGES.find((l) => l.id === lang)?.label || lang;
    addTracksUnique(collected, `${langLabel} Favorites`, rel.albums[0]?.artwork);
    setBusyItemId(null);
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setCustomCoverDataUrl(dataUrl);
      setCoverMode('custom');
    } catch {
      setErrorText('Could not load selected cover image');
    }
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setErrorText('Please enter a playlist name.');
      return;
    }
    setSubmitting(true);
    setErrorText(null);
    const fallbackHttpCover =
      selectedCoverUrl ||
      allCoverChoices[0] ||
      tracks.find((t) => t.artwork)?.artwork ||
      BRAND_ASSETS.playlistNights;
    try {
      await onCreate({
        name: cleanName,
        description: description.trim() || `${tracks.length} tracks · Custom Dreamly5 playlist`,
        coverUrl: fallbackHttpCover,
        customCoverDataUrl: coverMode === 'custom' ? customCoverDataUrl : undefined,
        coverMode,
        language,
        tracks,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Create Playlist"
    >
      <div className="glass-elevated w-full max-w-4xl max-h-[92dvh] rounded-2xl border border-white/[0.12] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              Create Playlist
            </h2>
            <p className="text-xs text-zinc-400">
              Name, custom or 4-in-1 cover image, and automatic songs, albums &amp; artists in one place
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.08]"
            aria-label="Close Create Playlist"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Builder Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Top Row: Cover Image Preview & Upload + Name + Description + Language */}
          <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-5">
            {/* Cover Preview & Controls */}
            <div className="space-y-3">
              <div className="relative aspect-square w-44 md:w-full mx-auto rounded-2xl overflow-hidden border border-white/[0.12] bg-black/50 shadow-xl">
                <PlaylistArtwork
                  name={name || 'New Playlist'}
                  coverUrl={selectedCoverUrl}
                  customCoverDataUrl={customCoverDataUrl}
                  coverMode={coverMode}
                  tracks={tracks}
                  extraCovers={extraCovers}
                  className="w-full h-full"
                  iconSize={36}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="absolute inset-x-2 bottom-2 py-2 px-2.5 rounded-xl bg-black/80 hover:bg-black text-white text-xs font-medium flex items-center justify-center gap-1.5 border border-white/15 backdrop-blur-md"
                >
                  <ImagePlus size={14} className="text-[var(--accent-hex)]" />
                  <span>Add Cover Image</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCoverUpload}
                  className="hidden"
                />
              </div>

              {/* Cover Mode Buttons */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setCoverMode('auto-collage')}
                  className={`px-2.5 py-2 rounded-xl text-[11px] font-medium flex items-center justify-center gap-1 border transition-colors ${
                    coverMode === 'auto-collage'
                      ? 'bg-[var(--accent-hex)] text-zinc-950 border-[var(--accent-hex)]'
                      : 'bg-white/[0.04] text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
                  }`}
                >
                  <Layers size={12} />
                  <span>{collageCount >= 2 ? '4-in-1 Auto' : 'Auto Cover'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCoverMode('single')}
                  className={`px-2.5 py-2 rounded-xl text-[11px] font-medium flex items-center justify-center gap-1 border transition-colors ${
                    coverMode === 'single'
                      ? 'bg-[var(--accent-hex)] text-zinc-950 border-[var(--accent-hex)]'
                      : 'bg-white/[0.04] text-zinc-300 border-white/[0.08] hover:bg-white/[0.08]'
                  }`}
                >
                  <Disc3 size={12} />
                  <span>Single Cover</span>
                </button>
              </div>
            </div>

            {/* Name, Description, Language & Auto Cover Picker */}
            <div className="space-y-4 min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-300" htmlFor="playlist-name-input">
                    Playlist Name *
                  </label>
                  <input
                    id="playlist-name-input"
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (errorText) setErrorText(null);
                    }}
                    placeholder="e.g. Tamil Night Drive"
                    maxLength={120}
                    className="w-full h-11 px-3.5 rounded-xl bg-white/[0.06] border border-white/[0.12] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-300" htmlFor="playlist-lang-select">
                    Language Category
                  </label>
                  <select
                    id="playlist-lang-select"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as RegionalLanguage | 'all')}
                    className="w-full h-11 px-3 rounded-xl bg-zinc-900 border border-white/[0.12] text-sm text-white focus:outline-none focus:border-[var(--accent-hex)]"
                  >
                    <option value="all">All Languages (Multi-Language)</option>
                    {REGIONAL_LANGUAGES.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label} ({l.native})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300" htmlFor="playlist-desc-input">
                  Description (Optional)
                </label>
                <input
                  id="playlist-desc-input"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Songs, albums & artists mixed together..."
                  maxLength={300}
                  className="w-full h-10 px-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
                />
              </div>

              {/* Automatic Cover Gallery from Added Songs / Albums / Artists */}
              {allCoverChoices.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs text-zinc-400">
                    Cover images collected from added songs, albums &amp; artists (click to set primary):
                  </p>
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {allCoverChoices.slice(0, 12).map((url) => {
                      const active = coverMode === 'single' && selectedCoverUrl === url;
                      return (
                        <button
                          key={url}
                          type="button"
                          onClick={() => {
                            setSelectedCoverUrl(url);
                            setCoverMode('single');
                          }}
                          className={`relative w-11 h-11 rounded-lg overflow-hidden shrink-0 border-2 transition-all ${
                            active
                              ? 'border-[var(--accent-hex)] scale-105'
                              : 'border-white/10 hover:border-white/40'
                          }`}
                        >
                          <ArtworkImage src={url} alt="Cover option" className="w-full h-full" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quick Language Auto-Fill */}
              <div className="space-y-1.5">
                <p className="text-xs text-zinc-400 flex items-center gap-1.5">
                  <Sparkles size={13} className="text-[var(--accent-hex)]" />
                  <span>Quick auto-fill songs &amp; covers by language:</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {REGIONAL_LANGUAGES.map((lang) => {
                    const busy = busyItemId === `autofill_${lang.id}`;
                    return (
                      <button
                        key={lang.id}
                        type="button"
                        disabled={busy}
                        onClick={() => handleAutoFillLanguage(lang.id)}
                        className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5"
                      >
                        {busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                        <span>{lang.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Automatic Song, Album, Artists Multi-Picker (All in 1) */}
          <div className="glass-panel rounded-2xl p-4 space-y-4 border border-white/[0.08]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-white">
                  Add Songs, Albums &amp; Artists (Multiple in 1)
                </h3>
                <p className="text-xs text-zinc-400">
                  Search once to add individual songs, full albums, or artist collections automatically.
                </p>
              </div>
              <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/[0.07]">
                {(['all', 'songs', 'albums', 'artists'] as SearchTab[]).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setSearchTab(tab)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                      searchTab === tab
                        ? 'bg-[var(--accent-hex)] text-zinc-950'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            {/* Search Input */}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none"
                />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSearchCatalog();
                    }
                  }}
                  placeholder="Search songs, albums, or artists (e.g. Anirudh, A.R. Rahman, Leo, Arijit)..."
                  className="w-full h-10 pl-10 pr-3 rounded-xl bg-white/[0.06] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
                />
              </div>
              <button
                type="button"
                onClick={() => handleSearchCatalog()}
                disabled={searching}
                className="px-4 h-10 rounded-xl bg-white/[0.1] hover:bg-white/[0.16] text-xs font-semibold text-white whitespace-nowrap"
              >
                {searching ? 'Searching...' : 'Search'}
              </button>
            </div>

            {searching ? (
              <div className="py-8 text-center text-xs text-zinc-400 flex items-center justify-center gap-2">
                <Loader2 size={15} className="animate-spin text-[var(--accent-hex)]" />
                <span>Searching songs, albums &amp; artists...</span>
              </div>
            ) : (
              <div className="space-y-5 max-h-72 overflow-y-auto pr-1">
                {/* Artists Results */}
                {(searchTab === 'all' || searchTab === 'artists') && artistResults.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                      <UserIcon size={12} />
                      <span>Artists (Adds top songs + cover)</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {artistResults.map((artist) => {
                        const busy = busyItemId === `artist_${artist.id}`;
                        return (
                          <div
                            key={artist.id}
                            className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ArtworkImage
                                src={artist.artwork}
                                alt={artist.name}
                                className="w-10 h-10 rounded-full shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">{artist.name}</p>
                                <p className="text-[11px] text-zinc-400 truncate capitalize">{artist.role}</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAddArtist(artist)}
                              className="px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-[var(--accent-hex)] hover:text-zinc-950 text-xs font-medium text-zinc-200 inline-flex items-center gap-1 shrink-0 transition-colors"
                            >
                              {busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                              <span>Add Songs</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Albums Results */}
                {(searchTab === 'all' || searchTab === 'albums') && albumResults.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                      <Disc3 size={12} />
                      <span>Albums (Adds full album tracks + cover)</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {albumResults.map((alb) => {
                        const busy = busyItemId === `album_${alb.id}`;
                        return (
                          <div
                            key={alb.id}
                            className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ArtworkImage
                                src={alb.artwork}
                                alt={alb.name}
                                className="w-10 h-10 rounded-lg shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">{alb.name}</p>
                                <p className="text-[11px] text-zinc-400 truncate">
                                  {alb.subtitle || alb.language}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAddAlbum(alb)}
                              className="px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-[var(--accent-hex)] hover:text-zinc-950 text-xs font-medium text-zinc-200 inline-flex items-center gap-1 shrink-0 transition-colors"
                            >
                              {busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                              <span>Add Album</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Songs Results */}
                {(searchTab === 'all' || searchTab === 'songs') && songResults.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                      <Music2 size={12} />
                      <span>Songs</span>
                    </p>
                    <div className="space-y-1.5">
                      {songResults.map((song) => {
                        const added = trackIdSet.has(song.id);
                        return (
                          <div
                            key={song.id}
                            className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ArtworkImage
                                src={song.artworkSmall || song.artwork}
                                alt={song.title}
                                className="w-10 h-10 rounded-lg shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">{song.title}</p>
                                <p className="text-[11px] text-zinc-400 truncate">
                                  {song.artist} {song.album ? `· ${song.album}` : ''}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleToggleSong(song)}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 shrink-0 transition-colors ${
                                added
                                  ? 'bg-[var(--accent-hex)] text-zinc-950'
                                  : 'bg-white/[0.08] hover:bg-white/[0.15] text-zinc-200'
                              }`}
                            >
                              {added ? <Check size={12} /> : <Plus size={12} />}
                              <span>{added ? 'Added' : 'Add'}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Queued Tracks Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-white font-mono-tabular">
                Selected Tracks ({tracks.length})
              </p>
              {tracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTracks([])}
                  className="text-xs text-zinc-400 hover:text-rose-400"
                >
                  Clear All
                </button>
              )}
            </div>

            {tracks.length === 0 ? (
              <p className="text-xs text-zinc-500 py-3 px-4 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                Add songs, full albums, or artist collections above — or create an empty playlist first.
              </p>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                {tracks.map((t, idx) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-white/[0.04]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-[11px] font-mono-tabular text-zinc-500 w-5">{idx + 1}</span>
                      <ArtworkImage
                        src={t.artworkSmall || t.artwork}
                        alt={t.title}
                        className="w-8 h-8 rounded-md shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-white truncate">{t.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate">{t.artist}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTracks((prev) => prev.filter((x) => x.id !== t.id))}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400"
                      aria-label={`Remove ${t.title}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {errorText && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3.5 py-2.5">
              {errorText}
            </p>
          )}

          {/* Footer Actions */}
          <div className="pt-2 border-t border-white/[0.08] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 h-10 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs hover:opacity-90 inline-flex items-center gap-1.5"
            >
              <Plus size={15} />
              <span>{submitting ? 'Creating...' : `Create Playlist (${tracks.length})`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
