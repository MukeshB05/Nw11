type SpotifyEntityKind = 'track' | 'playlist' | 'album' | 'artist';

interface ResolvedSpotifyTrack {
  title: string;
  artist: string;
  durationSec?: number;
  previewUrl?: string;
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

  try {
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Dreamly5Music/1.0)' },
    });
    return res.url || rawUrl;
  } catch {
    return rawUrl;
  }
}

function pickBestCover(entity: Record<string, unknown>): string {
  const coverArt = entity.coverArt as { sources?: Array<{ url?: string }> } | undefined;
  if (Array.isArray(coverArt?.sources) && coverArt.sources[0]?.url) {
    return String(coverArt.sources[0].url);
  }
  const visual = entity.visualIdentity as { image?: Array<{ url?: string; maxWidth?: number }> } | undefined;
  if (Array.isArray(visual?.image)) {
    const sorted = [...visual.image]
      .filter((img) => typeof img?.url === 'string')
      .sort((a, b) => (b.maxWidth || 0) - (a.maxWidth || 0));
    if (sorted[0]?.url) return String(sorted[0].url);
  }
  return '';
}

export async function onRequestGet(context: { request: Request }): Promise<Response> {
  const reqUrl = new URL(context.request.url);
  const rawUrl = (reqUrl.searchParams.get('url') || '').trim();
  if (!rawUrl || rawUrl.length > 500) {
    return Response.json(
      { error: 'Please provide a valid Spotify playlist, album, artist, or track URL.' },
      { status: 400 }
    );
  }

  try {
    const expanded = await expandShortSpotifyUrl(rawUrl);
    const target = parseSpotifyTarget(expanded);
    if (!target) {
      return Response.json(
        { error: 'Unsupported link. Paste a valid open.spotify.com track, playlist, album, or artist URL.' },
        { status: 400 }
      );
    }

    const embedRes = await fetch(`https://open.spotify.com/embed/${target.kind}/${target.id}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!embedRes.ok) {
      return Response.json(
        { error: 'Could not read tracks from this Spotify link. Make sure it is public.' },
        { status: 502 }
      );
    }

    const html = await embedRes.text();
    const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!nextMatch) {
      return Response.json({ error: 'Spotify metadata was unavailable for this link.' }, { status: 502 });
    }

    const parsedJson = JSON.parse(nextMatch[1]) as {
      props?: { pageProps?: { state?: { data?: { entity?: Record<string, unknown> } } } };
    };
    const entity = parsedJson?.props?.pageProps?.state?.data?.entity;
    if (!entity) {
      return Response.json({ error: 'Spotify entity was empty or private.' }, { status: 502 });
    }

    const title = cleanSpaces(entity.name || entity.title) || 'Imported Spotify Playlist';
    const coverUrl = pickBestCover(entity);
    const tracks: ResolvedSpotifyTrack[] = [];

    if (target.kind === 'track') {
      const artistsArr = Array.isArray(entity.artists)
        ? entity.artists.map((a) => cleanSpaces((a as { name?: string })?.name)).filter(Boolean)
        : [];
      const artistStr = artistsArr.join(', ') || cleanSpaces(entity.subtitle);
      const durationMs = Number(entity.duration || 0);
      tracks.push({
        title,
        artist: artistStr,
        durationSec: durationMs > 0 ? Math.round(durationMs / 1000) : undefined,
        previewUrl: cleanSpaces((entity.audioPreview as { url?: string } | undefined)?.url) || undefined,
      });

      return Response.json({
        kind: target.kind,
        id: target.id,
        title,
        subtitle: artistStr,
        coverUrl,
        tracks,
      });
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
      const durationMs = Number(rec.duration || 0);
      tracks.push({
        title: tTitle,
        artist: cleanSpaces(rec.subtitle),
        durationSec: durationMs > 0 ? Math.round(durationMs / 1000) : undefined,
        previewUrl: cleanSpaces(rec.audioPreview?.url) || undefined,
      });
    }

    return Response.json({
      kind: target.kind,
      id: target.id,
      title,
      subtitle: cleanSpaces(entity.subtitle),
      coverUrl,
      tracks,
    });
  } catch {
    return Response.json(
      { error: 'Could not resolve this Spotify link. Make sure it is public, or paste track names / CSV.' },
      { status: 502 }
    );
  }
}
