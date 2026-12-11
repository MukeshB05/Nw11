import { AlbumSummary, LyricsData, LyricsLine, RegionalLanguage, StreamingQuality, Track } from '../types/music';
import { ART_API_BASE_URL, LYRICS_API_BASE_URL, MUSIC_API_BASE_URL } from './constants';

export function decodeHtml(input: string | undefined | null): string {
  if (!input) return '';
  return input
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function pickImage(img: unknown): { large: string; small: string } {
  if (typeof img === 'string') {
    const high = img.replace(/-(50x50|150x150)\./, '-500x500.');
    return { large: high, small: img };
  }
  if (Array.isArray(img) && img.length > 0) {
    const by500 = img.find((x) => x?.quality === '500x500')?.url;
    const by150 = img.find((x) => x?.quality === '150x150')?.url;
    const last = img[img.length - 1]?.url || img[0]?.url || '';
    return {
      large: by500 || last,
      small: by150 || last,
    };
  }
  return { large: '', small: '' };
}

function mapSongObject(raw: any): Track | null {
  if (!raw || !raw.id) return null;
  const img = pickImage(raw.image);
  const artistNames =
    raw.artists?.primary?.map((a: any) => decodeHtml(a.name)).filter(Boolean).join(', ') ||
    (Array.isArray(raw.artists)
      ? raw.artists.map((a: any) => decodeHtml(a.name)).filter(Boolean).join(', ')
      : '') ||
    decodeHtml(raw.primaryArtists) ||
    decodeHtml(raw.more_info?.music) ||
    decodeHtml(raw.subtitle?.split(' - ')?.[0]) ||
    'Unknown Artist';

  const urls: Track['streamUrls'] = {};
  if (Array.isArray(raw.downloadUrl)) {
    for (const d of raw.downloadUrl) {
      if (d?.quality && d?.url) {
        urls[d.quality as keyof Track['streamUrls']] = d.url;
      }
    }
  }

  return {
    id: String(raw.id),
    title: decodeHtml(raw.name || raw.title || 'Untitled'),
    artist: artistNames,
    album: decodeHtml(raw.album?.name || raw.more_info?.album || ''),
    language: String(raw.language || 'tamil').toLowerCase(),
    year: raw.year ? String(raw.year) : undefined,
    duration: Number(raw.duration || raw.more_info?.duration || 0),
    artwork: img.large,
    artworkSmall: img.small,
    playCount: Number(raw.playCount || raw.play_count || 0),
    hasLyrics: Boolean(raw.hasLyrics || raw.more_info?.has_lyrics === 'true'),
    streamUrls: urls,
  };
}

export function getBestStreamUrl(track: Track, quality: StreamingQuality): string | undefined {
  if (track.streamUrls.localBlobUrl) return track.streamUrls.localBlobUrl;
  const order: Array<keyof Track['streamUrls']> =
    quality === '48kbps'
      ? ['48kbps', '96kbps', '160kbps', '320kbps', '12kbps']
      : quality === '96kbps'
      ? ['96kbps', '48kbps', '160kbps', '320kbps']
      : quality === '160kbps'
      ? ['160kbps', '320kbps', '96kbps', '48kbps']
      : ['320kbps', '160kbps', '96kbps', '48kbps'];

  for (const key of order) {
    if (track.streamUrls[key]) return track.streamUrls[key];
  }
  return undefined;
}

export async function ensureTrackStreamable(track: Track): Promise<Track> {
  if (track.isLocal || track.streamUrls.localBlobUrl || track.streamUrls['320kbps'] || track.streamUrls['160kbps']) {
    return track;
  }
  const detail = await fetchSongById(track.id);
  return detail || track;
}

export async function fetchSongById(id: string): Promise<Track | null> {
  try {
    const res = await fetch(`${MUSIC_API_BASE_URL}/songs/${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    const json = await res.json();
    const item = Array.isArray(json?.data) ? json.data[0] : json?.data;
    return mapSongObject(item);
  } catch {
    return null;
  }
}

export async function searchSongs(queryStr: string, limitCount = 16): Promise<Track[]> {
  if (!queryStr.trim()) return [];
  try {
    const res = await fetch(
      `${MUSIC_API_BASE_URL}/search/songs?query=${encodeURIComponent(queryStr.trim())}&limit=${limitCount}`
    );
    if (!res.ok) return [];
    const json = await res.json();
    const list = json?.data?.results || [];
    return list.map(mapSongObject).filter(Boolean) as Track[];
  } catch {
    return [];
  }
}

export async function searchAlbums(queryStr: string, limitCount = 12): Promise<AlbumSummary[]> {
  if (!queryStr.trim()) return [];
  try {
    const res = await fetch(
      `${MUSIC_API_BASE_URL}/search/albums?query=${encodeURIComponent(queryStr.trim())}&limit=${limitCount}`
    );
    if (!res.ok) return [];
    const json = await res.json();
    const list = json?.data?.results || [];
    return list.map((a: any) => ({
      id: String(a.id),
      name: decodeHtml(a.name || a.title),
      subtitle: decodeHtml(a.artists?.primary?.map((x: any) => x.name).join(', ') || a.language || ''),
      language: String(a.language || ''),
      year: a.year ? String(a.year) : undefined,
      artwork: pickImage(a.image).large,
      type: 'album' as const,
      songCount: Number(a.songCount || 0),
    }));
  } catch {
    return [];
  }
}

export async function searchPlaylists(queryStr: string, limitCount = 12): Promise<AlbumSummary[]> {
  if (!queryStr.trim()) return [];
  try {
    const res = await fetch(
      `${MUSIC_API_BASE_URL}/search/playlists?query=${encodeURIComponent(queryStr.trim())}&limit=${limitCount}`
    );
    if (!res.ok) return [];
    const json = await res.json();
    const list = json?.data?.results || [];
    return list.map((p: any) => ({
      id: String(p.id),
      name: decodeHtml(p.name || p.title),
      subtitle: `${Number(p.songCount || 0)} tracks`,
      language: String(p.language || ''),
      artwork: pickImage(p.image).large,
      type: 'playlist' as const,
      songCount: Number(p.songCount || 0),
    }));
  } catch {
    return [];
  }
}

export async function fetchAlbumTracks(albumId: string): Promise<{ info: AlbumSummary | null; tracks: Track[] }> {
  try {
    const res = await fetch(`${MUSIC_API_BASE_URL}/albums?id=${encodeURIComponent(albumId)}`);
    if (!res.ok) return { info: null, tracks: [] };
    const json = await res.json();
    const d = json?.data;
    if (!d) return { info: null, tracks: [] };
    const tracks = Array.isArray(d.songs) ? (d.songs.map(mapSongObject).filter(Boolean) as Track[]) : [];
    const info: AlbumSummary = {
      id: String(d.id),
      name: decodeHtml(d.name),
      subtitle: decodeHtml(d.description || d.artists?.primary?.map((a: any) => a.name).join(', ') || ''),
      language: String(d.language || ''),
      year: d.year ? String(d.year) : undefined,
      artwork: pickImage(d.image).large,
      type: 'album',
      songCount: tracks.length,
      tracks,
    };
    return { info, tracks };
  } catch {
    return { info: null, tracks: [] };
  }
}

export async function fetchPlaylistTracks(playlistId: string): Promise<{ info: AlbumSummary | null; tracks: Track[] }> {
  try {
    const res = await fetch(`${MUSIC_API_BASE_URL}/playlists?id=${encodeURIComponent(playlistId)}&limit=50`);
    if (!res.ok) return { info: null, tracks: [] };
    const json = await res.json();
    const d = json?.data;
    if (!d) return { info: null, tracks: [] };
    const tracks = Array.isArray(d.songs) ? (d.songs.map(mapSongObject).filter(Boolean) as Track[]) : [];
    const info: AlbumSummary = {
      id: String(d.id),
      name: decodeHtml(d.name),
      subtitle: decodeHtml(d.description || `${tracks.length} songs`),
      language: String(d.language || ''),
      artwork: pickImage(d.image).large,
      type: 'playlist',
      songCount: tracks.length,
      tracks,
    };
    return { info, tracks };
  } catch {
    return { info: null, tracks: [] };
  }
}

function interleaveLists<T>(lists: T[][], getId: (item: T) => string, limit: number): T[] {
  const result: T[] = [];
  const seen = new Set<string>();
  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < maxLen && result.length < limit; i++) {
    for (const list of lists) {
      const item = list[i];
      if (!item) continue;
      const id = getId(item);
      if (seen.has(id)) continue;
      seen.add(id);
      result.push(item);
      if (result.length >= limit) break;
    }
  }
  return result;
}

export async function fetchHomeFeed(languages: RegionalLanguage[]): Promise<{
  songs: Track[];
  trending: AlbumSummary[];
  playlists: AlbumSummary[];
  albums: AlbumSummary[];
  charts: AlbumSummary[];
}> {
  const activeLangs: RegionalLanguage[] =
    languages.length > 0 ? languages : ['tamil', 'malayalam', 'hindi', 'english', 'telugu', 'kannada'];
  const langSet = new Set(activeLangs.map((l) => l.toLowerCase()));

  try {
    const [releaseResults, playlistResults, homeRaw] = await Promise.all([
      Promise.all(activeLangs.map((lang) => fetchNewReleases(lang))),
      Promise.all(
        activeLangs.map(async (lang) => {
          const list = await searchPlaylists(`${lang} hits`, 4);
          return list.map((p) => ({ ...p, language: p.language || lang }));
        })
      ),
      fetch(`${MUSIC_API_BASE_URL}/home`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    const d = homeRaw?.data || {};
    const mapSummary = (item: any, fallbackType: 'album' | 'playlist' | 'song'): AlbumSummary => ({
      id: String(item.id),
      name: decodeHtml(item.title || item.name),
      subtitle: decodeHtml(item.subtitle || item.more_info?.artistMap?.artists?.map((a: any) => a.name).join(', ') || ''),
      language: String(item.language || '').toLowerCase(),
      year: item.year ? String(item.year) : undefined,
      artwork: pickImage(item.image).large,
      type: item.type === 'playlist' || item.type === 'album' || item.type === 'song' ? item.type : fallbackType,
      songCount: Number(item.count || item.more_info?.song_count || 0),
    });

    const globalTrending: AlbumSummary[] = Array.isArray(d.new_trending)
      ? d.new_trending.map((x: any) => mapSummary(x, 'album')).filter((x: AlbumSummary) => x.language && langSet.has(x.language))
      : [];
    const globalPlaylists: AlbumSummary[] = Array.isArray(d.top_playlists)
      ? d.top_playlists.map((x: any) => mapSummary(x, 'playlist')).filter((x: AlbumSummary) => x.language && langSet.has(x.language))
      : [];
    const globalCharts: AlbumSummary[] = Array.isArray(d.charts)
      ? d.charts.map((x: any) => mapSummary(x, 'playlist'))
      : [];

    const songs = interleaveLists(
      releaseResults.map((r) => r.songs),
      (s) => s.id,
      12
    );

    const albums = interleaveLists(
      releaseResults.map((r) => r.albums),
      (a) => a.id,
      15
    );

    const releaseMixPerLang = releaseResults.map((r) => {
      const songCards: AlbumSummary[] = r.songs.map((s) => ({
        id: s.id,
        name: s.title,
        subtitle: s.artist,
        language: s.language,
        year: s.year,
        artwork: s.artwork,
        type: 'song',
        songCount: 1,
      }));
      return [...songCards.slice(0, 3), ...r.albums.slice(0, 3)];
    });

    const trending = interleaveLists(
      [...releaseMixPerLang, globalTrending],
      (item) => item.id,
      15
    );

    const playlists = interleaveLists(
      [...playlistResults, globalPlaylists],
      (item) => item.id,
      12
    );

    const matchedCharts = globalCharts.filter((c) => !c.language || langSet.has(c.language));

    return {
      songs,
      trending,
      playlists,
      albums,
      charts: matchedCharts.length > 0 ? matchedCharts : globalCharts,
    };
  } catch {
    return { songs: [], trending: [], playlists: [], albums: [], charts: [] };
  }
}

export async function fetchNewReleases(language: RegionalLanguage): Promise<{
  songs: Track[];
  albums: AlbumSummary[];
}> {
  try {
    const res = await fetch(`${MUSIC_API_BASE_URL}/new-releases/${encodeURIComponent(language)}`);
    if (!res.ok) return { songs: [], albums: [] };
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : [];
    const songs: Track[] = [];
    const albums: AlbumSummary[] = [];

    for (const item of list) {
      if (item.type === 'song' && Array.isArray(item.downloadUrl) && item.downloadUrl.length > 0) {
        const mapped = mapSongObject(item);
        if (mapped) songs.push(mapped);
      } else {
        albums.push({
          id: String(item.id),
          name: decodeHtml(item.name || item.title),
          subtitle: decodeHtml(
            item.artists?.map((a: any) => a.name).join(', ') || item.subtitle || item.language || ''
          ),
          language: String(item.language || language),
          year: item.year ? String(item.year) : undefined,
          artwork: pickImage(item.image).large,
          type: item.type === 'song' ? 'song' : 'album',
          songCount: Number(item.songCount || 0),
        });
      }
    }
    return { songs, albums };
  } catch {
    return { songs: [], albums: [] };
  }
}

export async function fetchSmartRecommendations(songId: string): Promise<Track[]> {
  if (!songId) return [];
  try {
    const res = await fetch(`${MUSIC_API_BASE_URL}/songs/${encodeURIComponent(songId)}/suggestions?limit=12`);
    if (res.ok) {
      const json = await res.json();
      const arr = Array.isArray(json?.data) ? json.data : [];
      if (arr.length > 0) {
        return arr.map(mapSongObject).filter(Boolean) as Track[];
      }
    }
  } catch {
    // fallback below
  }
  try {
    const res = await fetch(`${MUSIC_API_BASE_URL}/recommendations/songs/${encodeURIComponent(songId)}`);
    if (!res.ok) return [];
    const json = await res.json();
    const arr = Array.isArray(json?.data) ? json.data : [];
    return arr.map(mapSongObject).filter(Boolean) as Track[];
  } catch {
    return [];
  }
}

export async function fetchDynamicArtwork(title: string, artist: string): Promise<string | null> {
  try {
    const term = `${title} ${artist.split(',')[0]}`.trim();
    const res = await fetch(
      `${ART_API_BASE_URL}?term=${encodeURIComponent(term)}&media=music&entity=song&limit=1`
    );
    if (!res.ok) return null;
    const json = await res.json();
    const artwork100 = json?.results?.[0]?.artworkUrl100;
    if (typeof artwork100 === 'string') {
      return artwork100.replace('100x100bb', '600x600bb');
    }
    return null;
  } catch {
    return null;
  }
}

export function parseLrcString(lrc: string): LyricsLine[] {
  const lines: LyricsLine[] = [];
  const regex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const rawLine of lrc.split('\n')) {
    const matches = [...rawLine.matchAll(regex)];
    const text = rawLine.replace(regex, '').trim();
    if (!text) continue;
    for (const m of matches) {
      const mins = parseInt(m[1], 10);
      const secs = parseInt(m[2], 10);
      const frac = m[3] ? parseInt(m[3].padEnd(3, '0').slice(0, 3), 10) / 1000 : 0;
      lines.push({ time: mins * 60 + secs + frac, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

export async function fetchTrackLyrics(track: Track): Promise<LyricsData> {
  const cleanTitle = track.title.replace(/\s*\(From\s*["'][^"']+["']\)/gi, '').replace(/\s*\([^)]*\)/g, '').trim();
  const primaryArtist = track.artist.split(',')[0]?.trim() || '';

  // 1. Try lrclib /api/get
  try {
    const params = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: primaryArtist,
    });
    if (track.album) params.set('album_name', track.album);
    if (track.duration > 0) params.set('duration', String(Math.round(track.duration)));

    const res = await fetch(`${LYRICS_API_BASE_URL}/get?${params.toString()}`);
    if (res.ok) {
      const d = await res.json();
      const synced = d.syncedLyrics ? parseLrcString(d.syncedLyrics) : [];
      const plain = d.plainLyrics ? String(d.plainLyrics).split('\n').filter(Boolean) : [];
      if (synced.length > 0 || plain.length > 0 || d.instrumental) {
        return { synced, plain, source: 'lrclib', instrumental: Boolean(d.instrumental) };
      }
    }
  } catch {
    // continue to search
  }

  // 2. Try lrclib /api/search
  try {
    const q = `${cleanTitle} ${primaryArtist}`.trim();
    const res = await fetch(`${LYRICS_API_BASE_URL}/search?q=${encodeURIComponent(q)}`);
    if (res.ok) {
      const arr = await res.json();
      if (Array.isArray(arr) && arr.length > 0) {
        const best = arr.find((x: any) => x.syncedLyrics) || arr[0];
        const synced = best.syncedLyrics ? parseLrcString(best.syncedLyrics) : [];
        const plain = best.plainLyrics ? String(best.plainLyrics).split('\n').filter(Boolean) : [];
        if (synced.length > 0 || plain.length > 0) {
          return { synced, plain, source: 'lrclib', instrumental: Boolean(best.instrumental) };
        }
      }
    }
  } catch {
    // continue to Saavn lyrics fallback
  }

  // 3. Fallback to dreamly5api /songs/{id}/lyrics
  if (!track.isLocal) {
    try {
      const res = await fetch(`${MUSIC_API_BASE_URL}/songs/${encodeURIComponent(track.id)}/lyrics`);
      if (res.ok) {
        const json = await res.json();
        const rawLyrics = json?.data?.lyrics;
        if (typeof rawLyrics === 'string' && rawLyrics.trim()) {
          const plain = rawLyrics
            .replace(/<br\s*\/?>/gi, '\n')
            .split('\n')
            .map((l: string) => l.trim())
            .filter(Boolean);
          return { synced: [], plain, source: 'saavn' };
        }
      }
    } catch {
      // none
    }
  }

  return { synced: [], plain: [], source: 'none' };
}
