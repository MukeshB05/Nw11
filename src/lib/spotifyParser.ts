import { Track } from '../types/music';
import { decodeHtml, searchSongs } from './musicApi';

export type SpotifyEntityKind = 'track' | 'playlist' | 'album' | 'artist';

export interface SpotifyTrackQuery {
  title: string;
  artist: string;
  durationSec?: number;
  raw: string;
}

export interface SpotifyResolvedLink {
  kind: SpotifyEntityKind;
  title: string;
  subtitle: string;
  coverUrl: string;
  tracks: SpotifyTrackQuery[];
  error?: string;
}

export interface SpotifyMatchedEntry {
  query: SpotifyTrackQuery;
  track: Track;
  alternatives: Track[];
  score: number;
}

export interface SpotifyImportResult {
  kind: SpotifyEntityKind;
  playlistName: string;
  coverUrl: string;
  matchedEntries: SpotifyMatchedEntry[];
  matchedTracks: Track[];
  unmatchedQueries: SpotifyTrackQuery[];
}

function normalizeText(input: string): string {
  return decodeHtml(input)
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, '')
    .replace(/[^a-z0-9\u00c0-\u024f\u0900-\u0d7f\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanQueryTitle(raw: string): string {
  return decodeHtml(raw)
    .replace(
      /\s*[\(\[]\s*(?:feat\.?|ft\.?|with|from|original motion picture soundtrack|remaster(?:ed)?(?:\s+\d{4})?|radio edit|single version|album version|explicit)[^\)\]]*[\)\]]/gi,
      ''
    )
    .replace(
      /\s*[-–—]\s*(?:from\s+["']?[^"'-]+["']?|remaster(?:ed)?(?:\s+\d{4})?|single version|radio edit|soundtrack).*$/gi,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function stripAllParentheticals(raw: string): string {
  return cleanQueryTitle(raw)
    .replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtistNames(raw: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of decodeHtml(raw).split(/,|&|;|\/|\bfeat\.?\b|\bft\.?\b/i)) {
    const clean = part.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean || clean.toLowerCase() === 'unknown artist') continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function isSpotifyInput(val: string): boolean {
  const t = val.trim().toLowerCase();
  return (
    t.includes('open.spotify.com/') ||
    t.includes('play.spotify.com/') ||
    t.includes('spotify.link/') ||
    t.includes('spotify.app.link/') ||
    t.includes('spoti.fi/') ||
    /^spotify:(track|playlist|album|artist):[a-z0-9]+$/i.test(t)
  );
}

export function extractSpotifyUrls(rawText: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (isSpotifyInput(trimmed)) {
      const token = trimmed.split(/\s+/)[0];
      if (!seen.has(token)) {
        seen.add(token);
        found.push(token);
      }
    }
  }
  return found;
}

function inferKindFromUrl(url: string): SpotifyEntityKind {
  const lower = url.toLowerCase();
  if (lower.includes('/track/') || lower.startsWith('spotify:track:')) return 'track';
  if (lower.includes('/album/') || lower.startsWith('spotify:album:')) return 'album';
  if (lower.includes('/artist/') || lower.startsWith('spotify:artist:')) return 'artist';
  return 'playlist';
}

export async function fetchSpotifyOEmbedMeta(
  url: string
): Promise<{ title: string; thumbnail: string } | null> {
  if (!url.includes('spotify.com')) return null;
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url.trim())}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string; thumbnail_url?: string };
    return {
      title: data.title || 'Imported Spotify Playlist',
      thumbnail: data.thumbnail_url || '',
    };
  } catch {
    return null;
  }
}

export async function resolveSpotifyUrl(rawUrl: string): Promise<SpotifyResolvedLink> {
  const trimmed = rawUrl.trim();
  const guessedKind = inferKindFromUrl(trimmed);

  try {
    const res = await fetch(`/api/spotify-resolve?url=${encodeURIComponent(trimmed)}`);
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as {
        kind?: SpotifyEntityKind;
        title?: string;
        subtitle?: string;
        coverUrl?: string;
        tracks?: Array<{ title: string; artist: string; durationSec?: number }>;
        error?: string;
      };

      if (res.ok && Array.isArray(data.tracks)) {
        const tracks: SpotifyTrackQuery[] = data.tracks
          .filter((t) => t && t.title)
          .map((t) => ({
            title: t.title.trim(),
            artist: (t.artist || '').trim(),
            durationSec: typeof t.durationSec === 'number' ? t.durationSec : undefined,
            raw: t.artist ? `${t.title.trim()} - ${t.artist.trim()}` : t.title.trim(),
          }));

        return {
          kind: data.kind || guessedKind,
          title: data.title || 'Imported Spotify Playlist',
          subtitle: data.subtitle || '',
          coverUrl: data.coverUrl || '',
          tracks,
          error:
            tracks.length === 0
              ? 'No playable tracks were found in this Spotify link. Ensure the playlist is public or paste tracks/CSV below.'
              : undefined,
        };
      }

      if (data?.error) {
        return {
          kind: guessedKind,
          title: 'Imported Spotify Playlist',
          subtitle: '',
          coverUrl: '',
          tracks: [],
          error: data.error,
        };
      }
    }
  } catch {
    // Fallback below if /api/spotify-resolve is unavailable on a static-only host
  }

  const oembed = await fetchSpotifyOEmbedMeta(trimmed);
  if (oembed) {
    if (guessedKind === 'track') {
      return {
        kind: 'track',
        title: oembed.title,
        subtitle: '',
        coverUrl: oembed.thumbnail,
        tracks: [{ title: oembed.title, artist: '', raw: oembed.title }],
      };
    }
    return {
      kind: guessedKind,
      title: oembed.title,
      subtitle: '',
      coverUrl: oembed.thumbnail,
      tracks: [],
      error:
        'Spotify playlist track details require the live resolver endpoint. Export via Exportify CSV or paste "Song - Artist" lines below.',
    };
  }

  return {
    kind: guessedKind,
    title: 'Imported Spotify Playlist',
    subtitle: '',
    coverUrl: '',
    tracks: [],
    error: 'Could not resolve this Spotify link. Check the URL or paste track names / CSV below.',
  };
}

function splitCsvRow(row: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseTrackLinesFromInput(rawText: string): SpotifyTrackQuery[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  // Detect Exportify CSV header ("Track Name", "Artist Name(s)", optional "Track Duration (ms)")
  const headerLower = lines[0].toLowerCase();
  if (headerLower.includes('track name') && headerLower.includes('artist')) {
    const headers = splitCsvRow(lines[0]).map((h) => h.toLowerCase().trim());
    const trackIdx = headers.findIndex(
      (h) => h.includes('track name') || h === 'name' || h === 'title'
    );
    const artistIdx = headers.findIndex((h) => h.includes('artist'));
    const durationIdx = headers.findIndex((h) => h.includes('duration'));
    const queries: SpotifyTrackQuery[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvRow(lines[i]);
      const title = (cols[trackIdx] || '').trim();
      const artist = (cols[artistIdx] || '').replace(/;/g, ', ').trim();
      const rawDur = durationIdx >= 0 ? Number(cols[durationIdx]) : NaN;
      const durationSec =
        Number.isFinite(rawDur) && rawDur > 0
          ? rawDur > 10000
            ? Math.round(rawDur / 1000)
            : Math.round(rawDur)
          : undefined;

      if (title) {
        queries.push({
          title,
          artist,
          durationSec,
          raw: artist ? `${title} - ${artist}` : title,
        });
      }
    }
    return queries.slice(0, 100);
  }

  const queries: SpotifyTrackQuery[] = [];
  for (const line of lines) {
    if (isSpotifyInput(line) || line.startsWith('http://') || line.startsWith('https://')) {
      continue;
    }
    const cleaned = line.replace(/^\d+[\).\s-]+/, '').trim();
    if (cleaned.length < 2) continue;

    // Support "Title - Artist", "Title – Artist", "Title — Artist", or "Title by Artist"
    const sepMatch = cleaned.match(/^(.+?)\s+(?:[-–—]|by)\s+(.+)$/i);
    if (sepMatch) {
      const title = sepMatch[1].trim();
      const artist = sepMatch[2].trim();
      queries.push({ title, artist, raw: cleaned });
    } else {
      queries.push({ title: cleaned, artist: '', raw: cleaned });
    }
  }

  return queries.slice(0, 100);
}

function scoreCatalogTrackMatch(candidate: Track, query: SpotifyTrackQuery): number {
  const candTitleNorm = normalizeText(candidate.title);
  const candArtistNorm = normalizeText(
    [candidate.artist, candidate.albumArtist].filter(Boolean).join(' ')
  );
  if (!candTitleNorm) return -200;

  const titleVariants = Array.from(
    new Set([query.title, cleanQueryTitle(query.title), stripAllParentheticals(query.title)].filter(Boolean))
  );
  const targetArtists = splitArtistNames(query.artist);

  let score = 0;

  // 1. Title similarity (exact match > prefix > containment > token overlap)
  let bestTitleScore = -90;
  for (const variant of titleVariants) {
    const varNorm = normalizeText(variant);
    if (!varNorm) continue;

    if (candTitleNorm === varNorm) {
      bestTitleScore = Math.max(bestTitleScore, 70);
    } else if (candTitleNorm.startsWith(varNorm) || varNorm.startsWith(candTitleNorm)) {
      bestTitleScore = Math.max(bestTitleScore, 50);
    } else if (candTitleNorm.includes(varNorm) || varNorm.includes(candTitleNorm)) {
      bestTitleScore = Math.max(bestTitleScore, 36);
    } else {
      const varWords = varNorm.split(' ').filter((w) => w.length >= 2);
      const candWords = new Set(candTitleNorm.split(' '));
      if (varWords.length > 0) {
        const hits = varWords.filter((w) => candWords.has(w)).length;
        const ratio = hits / varWords.length;
        if (ratio >= 0.8) bestTitleScore = Math.max(bestTitleScore, 32);
        else if (ratio >= 0.55) bestTitleScore = Math.max(bestTitleScore, 14);
        else if (ratio === 0) bestTitleScore = Math.max(bestTitleScore, -60);
      }
    }
  }
  score += bestTitleScore;

  // Penalize unintended covers/karaoke/remixes/slowed versions unless requested
  const combinedQuery = `${query.title} ${query.artist}`.toLowerCase();
  const noisyTags = [
    'karaoke',
    'instrumental',
    'sped up',
    'slowed',
    'reverb',
    'nightcore',
    '8d',
    'lofi',
    'lo-fi',
    'ringtone',
    'tribute',
    'cover version',
  ];
  for (const tag of noisyTags) {
    if (candTitleNorm.includes(tag) && !combinedQuery.includes(tag)) {
      score -= 55;
      break;
    }
  }

  // 2. Artist similarity
  let artistMatches = 0;
  for (const a of targetArtists) {
    const aNorm = normalizeText(a);
    if (!aNorm) continue;
    if (candArtistNorm.includes(aNorm) || aNorm.includes(candArtistNorm)) {
      artistMatches += 1;
    } else {
      const tokens = aNorm.split(' ').filter((w) => w.length >= 3);
      if (tokens.length > 0 && tokens.every((t) => candArtistNorm.includes(t))) {
        artistMatches += 1;
      }
    }
  }

  const durationDiff =
    typeof query.durationSec === 'number' &&
    query.durationSec > 0 &&
    candidate.duration > 0
      ? Math.abs(query.durationSec - candidate.duration)
      : null;

  if (targetArtists.length > 0) {
    if (artistMatches > 0) {
      score += 40 + Math.min(15, (artistMatches - 1) * 7);
    } else if (durationDiff !== null && durationDiff <= 3 && bestTitleScore >= 60) {
      // Exact song title & exact runtime even if composer vs singer metadata differs
      score += 4;
    } else {
      score -= 45;
    }
  }

  // 3. Duration closeness
  if (durationDiff !== null) {
    if (durationDiff <= 3) score += 30;
    else if (durationDiff <= 8) score += 16;
    else if (durationDiff <= 15) score += 5;
    else if (durationDiff > 55) score -= 75;
    else if (durationDiff > 28) score -= 40;
  }

  // Prefer playable 320 kbps streams
  if (candidate.streamUrls?.['320kbps']) score += 4;

  return score;
}

export async function findRankedCatalogMatches(
  query: SpotifyTrackQuery
): Promise<Array<{ track: Track; score: number }>> {
  const cleanTitle = cleanQueryTitle(query.title) || query.title;
  const coreTitle = stripAllParentheticals(query.title) || cleanTitle;
  const artists = splitArtistNames(query.artist);
  const primaryArtist = artists[0] || '';

  const pool = new Map<string, Track>();
  const addResults = (list: Track[]) => {
    for (const t of list) {
      if (!pool.has(t.id)) pool.set(t.id, t);
    }
  };

  const searchTerms: string[] = [];
  if (primaryArtist) {
    searchTerms.push(`${cleanTitle} ${primaryArtist}`.trim());
    if (coreTitle && coreTitle !== cleanTitle) {
      searchTerms.push(`${coreTitle} ${primaryArtist}`.trim());
    }
  } else {
    searchTerms.push(cleanTitle);
  }

  // First query
  addResults(await searchSongs(searchTerms[0], 10));

  const getRanked = () =>
    Array.from(pool.values())
      .map((track) => ({ track, score: scoreCatalogTrackMatch(track, query) }))
      .sort((a, b) => b.score - a.score);

  let ranked = getRanked();

  // Secondary cleaned query if confidence is still low
  if ((ranked.length === 0 || ranked[0].score < 68) && searchTerms[1]) {
    addResults(await searchSongs(searchTerms[1], 10));
    ranked = getRanked();
  }

  // Title-only fallback (helpful for soundtracks where composer vs vocalist differs)
  if ((ranked.length === 0 || ranked[0].score < 58) && coreTitle && primaryArtist) {
    addResults(await searchSongs(coreTitle, 10));
    ranked = getRanked();
  }

  return ranked;
}

export async function matchSpotifyQueriesToCatalog(
  queries: SpotifyTrackQuery[],
  playlistName: string,
  coverUrl: string,
  kind: SpotifyEntityKind = 'playlist',
  onProgress?: (done: number, total: number) => void
): Promise<SpotifyImportResult> {
  const matchedEntries: SpotifyMatchedEntry[] = [];
  const unmatchedQueries: SpotifyTrackQuery[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    const ranked = await findRankedCatalogMatches(q);
    const minScore = q.artist ? 42 : 34;

    const passing = ranked.filter((r) => r.score >= minScore);
    const chosen = passing.find((r) => !seenIds.has(r.track.id));

    if (chosen) {
      seenIds.add(chosen.track.id);
      matchedEntries.push({
        query: q,
        track: chosen.track,
        alternatives: ranked.slice(0, 6).map((r) => r.track),
        score: chosen.score,
      });
    } else {
      unmatchedQueries.push(q);
    }

    onProgress?.(i + 1, queries.length);
  }

  const matchedTracks = matchedEntries.map((e) => e.track);

  return {
    kind,
    playlistName,
    coverUrl:
      coverUrl ||
      matchedTracks[0]?.artwork ||
      '/src/assets/images/playlist_regional_nights_1797011917737.jpg',
    matchedEntries,
    matchedTracks,
    unmatchedQueries,
  };
}
