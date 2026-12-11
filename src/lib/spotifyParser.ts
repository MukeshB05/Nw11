import { Track } from '../types/music';
import { searchSongs } from './musicApi';

export interface SpotifyImportResult {
  playlistName: string;
  coverUrl: string;
  matchedTracks: Track[];
  unmatchedQueries: string[];
}

export async function fetchSpotifyOEmbedMeta(url: string): Promise<{ title: string; thumbnail: string } | null> {
  if (!url.includes('spotify.com')) return null;
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(url.trim())}`);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      title: data.title || 'Imported Spotify Playlist',
      thumbnail: data.thumbnail_url || '',
    };
  } catch {
    return null;
  }
}

export function parseTrackLinesFromInput(rawText: string): string[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  // Detect Exportify CSV header ("Track Name", "Artist Name(s)", ...)
  const headerLower = lines[0].toLowerCase();
  if (headerLower.includes('track name') && headerLower.includes('artist')) {
    const headers = splitCsvRow(lines[0]).map((h) => h.toLowerCase().trim());
    const trackIdx = headers.findIndex((h) => h.includes('track name') || h === 'name' || h === 'title');
    const artistIdx = headers.findIndex((h) => h.includes('artist'));
    const queries: string[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvRow(lines[i]);
      const t = cols[trackIdx] || '';
      const a = cols[artistIdx] || '';
      if (t) queries.push(`${t} ${a}`.trim());
    }
    return queries.slice(0, 50);
  }

  // Standard line-by-line "Title - Artist" or "1. Title by Artist"
  return lines
    .map((line) => line.replace(/^\d+[\).\s-]+/, '').replace(/\s+[-–—]\s+/g, ' ').trim())
    .filter((l) => l.length > 1 && !l.startsWith('http'))
    .slice(0, 50);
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

export async function matchSpotifyQueriesToCatalog(
  queries: string[],
  playlistName: string,
  coverUrl: string,
  onProgress?: (done: number, total: number) => void
): Promise<SpotifyImportResult> {
  const matchedTracks: Track[] = [];
  const unmatchedQueries: string[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    const results = await searchSongs(q, 2);
    if (results.length > 0 && !seenIds.has(results[0].id)) {
      seenIds.add(results[0].id);
      matchedTracks.push(results[0]);
    } else if (results.length === 0) {
      unmatchedQueries.push(q);
    }
    onProgress?.(i + 1, queries.length);
  }

  return {
    playlistName,
    coverUrl: coverUrl || matchedTracks[0]?.artwork || '/src/assets/images/playlist_regional_nights_1797011917737.jpg',
    matchedTracks,
    unmatchedQueries,
  };
}
