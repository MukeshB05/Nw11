import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type SpotifyEntityKind = 'track' | 'playlist' | 'album' | 'artist';

interface ResolvedSpotifyTrack {
  title: string;
  artist: string;
  durationSec?: number;
  previewUrl?: string;
}

interface ResolvedSpotifyPayload {
  kind: SpotifyEntityKind;
  id: string;
  title: string;
  subtitle: string;
  coverUrl: string;
  tracks: ResolvedSpotifyTrack[];
}

const ALLOWED_SHORT_HOSTS = new Set(['spotify.link', 'spotify.app.link', 'spoti.fi']);
const ALLOWED_SPOTIFY_HOSTS = new Set(['open.spotify.com', 'play.spotify.com']);

function cleanSpaces(val: unknown): string {
  return typeof val === 'string' ? val.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : '';
}

function parseSpotifyTarget(rawInput: string): { kind: SpotifyEntityKind; id: string } | null {
  const trimmed = rawInput.trim();
  const uriMatch = trimmed.match(/^spotify:(track|playlist|album|artist):([a-zA-Z0-9]{10,40})$/i);
  if (uriMatch) {
    return {
      kind: uriMatch[1].toLowerCase() as SpotifyEntityKind,
      id: uriMatch[2],
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (!ALLOWED_SPOTIFY_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  // Handle /track/ID, /intl-en/track/ID, /embed/playlist/ID
  const segments = parsed.pathname.split('/').filter(Boolean);
  let idx = 0;
  if (segments[0]?.toLowerCase().startsWith('intl-') || segments[0]?.toLowerCase() === 'embed') {
    idx = 1;
  }
  const kind = segments[idx]?.toLowerCase();
  const id = segments[idx + 1];
  if (
    (kind === 'track' || kind === 'playlist' || kind === 'album' || kind === 'artist') &&
    id &&
    /^[a-zA-Z0-9]{10,40}$/.test(id)
  ) {
    return { kind, id };
  }
  return null;
}

async function expandShortSpotifyUrl(rawUrl: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return rawUrl;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return rawUrl;
  if (!ALLOWED_SHORT_HOSTS.has(parsed.hostname.toLowerCase())) return rawUrl;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Dreamly5Music/1.0)',
      },
    });
    return res.url || rawUrl;
  } catch {
    return rawUrl;
  } finally {
    clearTimeout(timeout);
  }
}

function pickBestCover(entity: Record<string, unknown>): string {
  const coverArt = entity.coverArt as { sources?: Array<{ url?: string }> } | undefined;
  if (Array.isArray(coverArt?.sources)) {
    const sorted = [...coverArt.sources].filter((s) => typeof s?.url === 'string');
    if (sorted.length > 0) return String(sorted[0].url);
  }
  const visual = entity.visualIdentity as { image?: Array<{ url?: string; maxWidth?: number }> } | undefined;
  if (Array.isArray(visual?.image)) {
    const sorted = [...visual.image]
      .filter((img) => typeof img?.url === 'string')
      .sort((a, b) => (b.maxWidth || 0) - (a.maxWidth || 0));
    if (sorted.length > 0) return String(sorted[0].url);
  }
  return '';
}

async function resolveSpotifyEntity(rawInput: string): Promise<ResolvedSpotifyPayload> {
  const expanded = await expandShortSpotifyUrl(rawInput);
  const target = parseSpotifyTarget(expanded);
  if (!target) {
    throw new Error('INVALID_SPOTIFY_URL');
  }

  const embedUrl = `https://open.spotify.com/embed/${target.kind}/${target.id}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);

  let html = '';
  try {
    const res = await fetch(embedUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) {
      throw new Error(`SPOTIFY_EMBED_HTTP_${res.status}`);
    }
    html = await res.text();
  } finally {
    clearTimeout(timeout);
  }

  const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nextMatch) {
    throw new Error('SPOTIFY_DATA_UNAVAILABLE');
  }

  const parsedJson = JSON.parse(nextMatch[1]) as {
    props?: { pageProps?: { state?: { data?: { entity?: Record<string, unknown> } } } };
  };
  const entity = parsedJson?.props?.pageProps?.state?.data?.entity;
  if (!entity) {
    throw new Error('SPOTIFY_ENTITY_EMPTY');
  }

  const title = cleanSpaces(entity.name || entity.title) || 'Imported Spotify Playlist';
  const coverUrl = pickBestCover(entity);
  const tracks: ResolvedSpotifyTrack[] = [];

  if (target.kind === 'track') {
    const artistsArr = Array.isArray(entity.artists)
      ? entity.artists
          .map((a) => cleanSpaces((a as { name?: string })?.name))
          .filter(Boolean)
      : [];
    const artistStr = artistsArr.join(', ') || cleanSpaces(entity.subtitle);
    const durationMs = Number(entity.duration || 0);
    const previewUrl = cleanSpaces((entity.audioPreview as { url?: string } | undefined)?.url);
    tracks.push({
      title,
      artist: artistStr,
      durationSec: durationMs > 0 ? Math.round(durationMs / 1000) : undefined,
      previewUrl: previewUrl || undefined,
    });

    return {
      kind: target.kind,
      id: target.id,
      title,
      subtitle: artistStr,
      coverUrl,
      tracks,
    };
  }

  const rawList = Array.isArray(entity.trackList) ? entity.trackList : [];
  for (const item of rawList) {
    const rec = item as {
      title?: string;
      name?: string;
      subtitle?: string;
      duration?: number;
      audioPreview?: { url?: string };
    };
    const tTitle = cleanSpaces(rec.title || rec.name);
    if (!tTitle) continue;
    const tArtist = cleanSpaces(rec.subtitle);
    const durationMs = Number(rec.duration || 0);
    tracks.push({
      title: tTitle,
      artist: tArtist,
      durationSec: durationMs > 0 ? Math.round(durationMs / 1000) : undefined,
      previewUrl: cleanSpaces(rec.audioPreview?.url) || undefined,
    });
  }

  return {
    kind: target.kind,
    id: target.id,
    title,
    subtitle: cleanSpaces(entity.subtitle),
    coverUrl,
    tracks,
  };
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.get('/api/spotify-resolve', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      res.status(400).json({ error: 'Please provide a valid Spotify playlist, album, artist, or track URL.' });
      return;
    }

    try {
      const payload = await resolveSpotifyEntity(rawUrl);
      res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to resolve Spotify link.';
      const status = message === 'INVALID_SPOTIFY_URL' ? 400 : 502;
      res.status(status).json({
        error:
          message === 'INVALID_SPOTIFY_URL'
            ? 'Unsupported link. Paste a valid open.spotify.com track, playlist, album, or artist URL.'
            : 'Could not read tracks from this Spotify link. Make sure the playlist is public, or paste track names / CSV.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Dreamly5 server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
