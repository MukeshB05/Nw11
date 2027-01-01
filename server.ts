import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  findOfficialVideoChannel,
  getOfficialChannelsByLanguage,
  isOfficialChannelForLanguage,
  normalizeYouTubeHandle,
} from './src/lib/officialVideoChannels.ts';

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

interface MusicVideoCandidate {
  videoId: string;
  title: string;
  channel: string;
  channelId?: string;
  channelHandle?: string;
  officialChannel?: boolean;
  durationSec?: number;
  verifiedArtist?: boolean;
  score: number;
}

interface MusicVideoResult {
  available: boolean;
  provider?: 'youtube' | 'direct';
  videoId?: string;
  videoUrl?: string;
  embedUrl?: string;
  title?: string;
  channel?: string;
  channelId?: string;
  channelHandle?: string;
  officialChannel?: boolean;
  durationSec?: number;
  embeddable?: boolean;
  reason?: string;
}

const musicVideoCache = new Map<string, { expiresAt: number; data: MusicVideoResult }>();

function parseDurationLabelToSec(label: unknown): number | undefined {
  if (typeof label !== 'string') return undefined;
  const parts = label
    .trim()
    .split(':')
    .map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return undefined;
}

function extractYtIdFromString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const seg = u.pathname.split('/').filter(Boolean)[0];
      return seg && /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      const idx = parts.findIndex((p) => p === 'embed' || p === 'v' || p === 'shorts');
      if (idx >= 0 && parts[idx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[idx + 1])) {
        return parts[idx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function checkYouTubeEmbeddable(videoId: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Dreamly5Music/1.0)' },
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function scoreVideoCandidate(
  cand: {
    title: string;
    channel: string;
    channelId?: string;
    channelHandle?: string;
    durationSec?: number;
    verifiedArtist?: boolean;
  },
  targetTitle: string,
  targetArtist: string,
  targetDuration?: number,
  targetLanguage?: string
): { score: number; officialChannel: boolean; resolvedChannelId?: string; resolvedHandle?: string } {
  const tNorm = cand.title.toLowerCase();
  const cNorm = cand.channel.toLowerCase();
  const qTitleWords = targetTitle
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const qArtistWords = targetArtist
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  let score = 0;

  if (qTitleWords.length > 0) {
    const titleHits = qTitleWords.filter((w) => tNorm.includes(w)).length;
    if (titleHits === 0) {
      return {
        score: -100,
        officialChannel: false,
        resolvedChannelId: cand.channelId,
        resolvedHandle: cand.channelHandle,
      };
    }
    const ratio = titleHits / qTitleWords.length;
    score += Math.round(ratio * 45);
    if (ratio < 0.4) score -= 35;
  }

  if (qArtistWords.length > 0) {
    const artistHits = qArtistWords.filter((w) => tNorm.includes(w) || cNorm.includes(w)).length;
    if (artistHits > 0) score += 20;
  }

  if (cand.verifiedArtist) score += 18;

  const officialMatch = findOfficialVideoChannel({
    channelId: cand.channelId,
    channelHandle: cand.channelHandle,
    channelName: cand.channel,
  });
  if (officialMatch) {
    score += officialMatch.matchedBy === 'id' ? 55 : officialMatch.matchedBy === 'handle' ? 42 : 32;
    if (isOfficialChannelForLanguage(officialMatch.channel, targetLanguage)) {
      score += 18;
    }
  } else if (
    cNorm.includes('vevo') ||
    cNorm.includes('t-series') ||
    cNorm.includes('sony') ||
    cNorm.includes('think music') ||
    cNorm.includes('sun tv') ||
    cNorm.includes('saregama') ||
    cNorm.includes('yrf') ||
    cNorm.includes('zee music') ||
    cNorm.includes('lahari') ||
    cNorm.includes('aditya music') ||
    cNorm.includes('manorama') ||
    cNorm.includes('goodwill')
  ) {
    score += 18;
  }

  if (
    tNorm.includes('official music video') ||
    tNorm.includes('official video') ||
    tNorm.includes('video song') ||
    tNorm.includes('full video')
  ) {
    score += 32;
  } else if (tNorm.includes('music video')) {
    score += 20;
  } else if (tNorm.includes('lyric video') || tNorm.includes('lyrical')) {
    score += 4;
  }

  const avoidTags = [
    'official audio',
    'audio only',
    '#shorts',
    'shorts',
    'whatsapp status',
    'status video',
    'reaction',
    'karaoke',
    'instrumental',
    'cover by',
    'choreography',
    'dance cover',
    'slowed',
    'sped up',
    '8d audio',
    'ringtone',
    'teaser',
    'trailer',
    'making of',
  ];
  for (const tag of avoidTags) {
    if (tNorm.includes(tag) && !targetTitle.toLowerCase().includes(tag)) {
      score -= 35;
    }
  }

  if (cand.durationSec !== undefined) {
    if (cand.durationSec < 60) score -= 50; // skip promos/shorts
    if (targetDuration && targetDuration > 0) {
      const diff = Math.abs(cand.durationSec - targetDuration);
      if (diff <= 15) score += 16;
      else if (diff <= 45) score += 8;
      else if (diff > 240) score -= 25;
    }
  }

  return {
    score,
    officialChannel: Boolean(officialMatch),
    resolvedChannelId: officialMatch?.channel.channelId || cand.channelId,
    resolvedHandle: officialMatch?.channel.handle || cand.channelHandle,
  };
}

async function resolveMusicVideo(params: {
  songId?: string;
  title: string;
  artist: string;
  durationSec?: number;
  language?: string;
}): Promise<MusicVideoResult> {
  let effectiveTitle = cleanSpaces(params.title);
  let effectiveArtist = cleanSpaces(params.artist);
  let effectiveDuration = params.durationSec;

  // 1. Check dreamly5api-three.vercel.app/api song record for native video ID/URL or canonical metadata
  if (params.songId && /^[a-zA-Z0-9_-]{2,64}$/.test(params.songId)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const songRes = await fetch(
        `https://dreamly5api-three.vercel.app/api/songs/${encodeURIComponent(params.songId)}`,
        { signal: controller.signal }
      );
      if (songRes.ok) {
        const songJson = (await songRes.json()) as { data?: Array<Record<string, unknown>> | Record<string, unknown> };
        const rawItem = Array.isArray(songJson?.data) ? songJson.data[0] : songJson?.data;
        if (rawItem) {
          const moreInfo = (rawItem.more_info || {}) as Record<string, unknown>;
          const directYt = extractYtIdFromString(
            rawItem.videoId ||
              rawItem.youtubeId ||
              rawItem.youtube_id ||
              rawItem.videoUrl ||
              rawItem.video_url ||
              rawItem.musicVideoUrl ||
              moreInfo.youtube_id ||
              moreInfo.video_id ||
              moreInfo.video_url
          );
          if (directYt && (await checkYouTubeEmbeddable(directYt))) {
            return {
              available: true,
              provider: 'youtube',
              videoId: directYt,
              videoUrl: `https://www.youtube.com/watch?v=${directYt}`,
              embedUrl: `https://www.youtube.com/embed/${directYt}`,
              title: cleanSpaces(rawItem.name || rawItem.title) || effectiveTitle,
              embeddable: true,
            };
          }
          const directMp4 = rawItem.videoUrl || rawItem.video_url || rawItem.musicVideoUrl || moreInfo.video_url;
          if (typeof directMp4 === 'string' && /^https:\/\/.+\.(mp4|webm|m3u8)(\?.*)?$/i.test(directMp4)) {
            return {
              available: true,
              provider: 'direct',
              videoUrl: directMp4,
              title: cleanSpaces(rawItem.name || rawItem.title) || effectiveTitle,
              embeddable: true,
            };
          }
          if (!effectiveTitle) {
            effectiveTitle = cleanSpaces(rawItem.name || rawItem.title);
          }
          if (!effectiveDuration && Number(rawItem.duration) > 0) {
            effectiveDuration = Math.round(Number(rawItem.duration));
          }
        }
      }
    } catch {
      // Continue to YouTube official video match
    } finally {
      clearTimeout(timer);
    }
  }

  if (!effectiveTitle) {
    return { available: false, reason: 'Track title is required to locate a music video.' };
  }

  // 2. Search YouTube for the official music video matching track & artist
  const regionalLangs = new Set(['tamil', 'malayalam', 'hindi', 'telugu', 'kannada']);
  const videoKeyword =
    params.language && regionalLangs.has(params.language.toLowerCase())
      ? 'official video song'
      : 'official music video';
  const searchQuery = [effectiveTitle, effectiveArtist, videoKeyword].filter(Boolean).join(' ');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let html = '';
  try {
    const ytRes = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      }
    );
    if (!ytRes.ok) {
      return { available: false, reason: 'Music video lookup returned an upstream error.' };
    }
    html = await ytRes.text();
  } catch {
    return { available: false, reason: 'Timed out while finding an official music video.' };
  } finally {
    clearTimeout(timer);
  }

  const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
  if (!match) {
    return { available: false, reason: 'No matching music video found for this song.' };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(match[1]) as Record<string, unknown>;
  } catch {
    return { available: false, reason: 'Unable to parse music video search results.' };
  }

  const sectionContents =
    (
      parsed as {
        contents?: {
          twoColumnSearchResultsRenderer?: {
            primaryContents?: {
              sectionListRenderer?: {
                contents?: Array<{ itemSectionRenderer?: { contents?: Array<Record<string, unknown>> } }>;
              };
            };
          };
        };
      }
    )?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];

  const candidates: MusicVideoCandidate[] = [];
  for (const section of sectionContents) {
    const items = section?.itemSectionRenderer?.contents || [];
    for (const item of items) {
      const vr = item.videoRenderer as
        | {
            videoId?: string;
            title?: { runs?: Array<{ text?: string }> };
            ownerText?: {
              runs?: Array<{
                text?: string;
                navigationEndpoint?: {
                  browseEndpoint?: {
                    browseId?: string;
                    canonicalBaseUrl?: string;
                  };
                };
              }>;
            };
            longBylineText?: {
              runs?: Array<{
                text?: string;
                navigationEndpoint?: {
                  browseEndpoint?: {
                    browseId?: string;
                    canonicalBaseUrl?: string;
                  };
                };
              }>;
            };
            lengthText?: { simpleText?: string };
            ownerBadges?: Array<{ metadataBadgeRenderer?: { style?: string } }>;
          }
        | undefined;
      if (!vr?.videoId || !/^[a-zA-Z0-9_-]{11}$/.test(vr.videoId)) continue;
      const vTitle = cleanSpaces(vr.title?.runs?.map((r) => r.text || '').join('') || '');
      if (!vTitle) continue;
      const ownerRun = vr.ownerText?.runs?.[0] || vr.longBylineText?.runs?.[0];
      const channel = cleanSpaces(
        (vr.ownerText?.runs || vr.longBylineText?.runs || []).map((r) => r.text || '').join('')
      );
      const rawBrowseId = ownerRun?.navigationEndpoint?.browseEndpoint?.browseId;
      const channelId =
        typeof rawBrowseId === 'string' && /^UC[a-zA-Z0-9_-]{22}$/.test(rawBrowseId)
          ? rawBrowseId
          : undefined;
      const channelHandle = normalizeYouTubeHandle(
        ownerRun?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl
      );
      const durSec = parseDurationLabelToSec(vr.lengthText?.simpleText);
      const verifiedArtist = Array.isArray(vr.ownerBadges)
        ? vr.ownerBadges.some((b) =>
            String(b?.metadataBadgeRenderer?.style || '').includes('VERIFIED')
          )
        : false;
      const scored = scoreVideoCandidate(
        { title: vTitle, channel, channelId, channelHandle, durationSec: durSec, verifiedArtist },
        effectiveTitle,
        effectiveArtist,
        effectiveDuration,
        params.language
      );
      candidates.push({
        videoId: vr.videoId,
        title: vTitle,
        channel,
        channelId: scored.resolvedChannelId,
        channelHandle: scored.resolvedHandle,
        officialChannel: scored.officialChannel,
        durationSec: durSec,
        verifiedArtist,
        score: scored.score,
      });
      if (candidates.length >= 16) break;
    }
    if (candidates.length >= 16) break;
  }

  candidates.sort((a, b) => b.score - a.score);

  // Verify top candidates are embeddable via YouTube oEmbed
  for (const cand of candidates.slice(0, 6)) {
    if (cand.score < 10) break;
    const ok = await checkYouTubeEmbeddable(cand.videoId);
    if (ok) {
      return {
        available: true,
        provider: 'youtube',
        videoId: cand.videoId,
        videoUrl: `https://www.youtube.com/watch?v=${cand.videoId}`,
        embedUrl: `https://www.youtube.com/embed/${cand.videoId}`,
        title: cand.title,
        channel: cand.channel,
        channelId: cand.channelId,
        channelHandle: cand.channelHandle,
        officialChannel: cand.officialChannel,
        durationSec: cand.durationSec,
        embeddable: true,
      };
    }
  }

  return {
    available: false,
    reason: 'No embeddable official music video is available for this track.',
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

  app.get('/api/music-video/channels', (req: Request, res: Response) => {
    const language = cleanSpaces(req.query.language).toLowerCase().slice(0, 32);
    const channels = getOfficialChannelsByLanguage(language || undefined);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({
      count: channels.length,
      language: language || 'all',
      channels,
    });
  });

  app.get('/api/music-video', async (req: Request, res: Response) => {
    const title = cleanSpaces(req.query.title).slice(0, 160);
    const artist = cleanSpaces(req.query.artist).slice(0, 160);
    const songId = cleanSpaces(req.query.songId).slice(0, 64);
    const language = cleanSpaces(req.query.language).slice(0, 32);
    const parsedDur = Number(req.query.duration);
    const durationSec =
      Number.isFinite(parsedDur) && parsedDur > 0 && parsedDur <= 7200
        ? Math.round(parsedDur)
        : undefined;

    if (!title && !songId) {
      res.status(400).json({ available: false, reason: 'Track title or songId is required.' });
      return;
    }

    const cacheKey = `${songId}|${title.toLowerCase()}|${artist.toLowerCase()}|${language.toLowerCase()}`;
    const cached = musicVideoCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.json(cached.data);
      return;
    }

    try {
      const result = await resolveMusicVideo({ songId, title, artist, durationSec, language });
      if (musicVideoCache.size > 300) {
        const firstKey = musicVideoCache.keys().next().value;
        if (firstKey) musicVideoCache.delete(firstKey);
      }
      musicVideoCache.set(cacheKey, {
        expiresAt: Date.now() + (result.available ? 3600_000 : 300_000),
        data: result,
      });
      res.setHeader('Cache-Control', result.available ? 'public, max-age=1800' : 'no-store');
      res.json(result);
    } catch {
      res.json({ available: false, reason: 'Music video lookup is temporarily unavailable.' });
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
