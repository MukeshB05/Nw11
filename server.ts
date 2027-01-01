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
  officialChannel: boolean;
  rightsHolderMatch: boolean;
  viewCount: number;
  viewCountLabel?: string;
  is4K: boolean;
  videoTag?: string;
  videoTypeTier: number; // 2 = real video/4k/1080p/hd remastered/full song, 1 = lyric, 0 = audio
  metadataTier: number;  // 2 = strong title+album/artist/label/copyright match, 1 = solid title match, 0 = weak
  isExcluded: boolean;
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
  viewCount?: number;
  viewCountLabel?: string;
  is4K?: boolean;
  videoTag?: string;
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

function parseViewCount(raw: unknown): number {
  if (typeof raw !== 'string') return 0;
  const text = raw.toLowerCase().replace(/views?|watching|streamed|premiered/g, '').trim();
  if (!text || text.includes('no view')) return 0;

  // Compact forms like "12.4m", "450k", "1.2b"
  const compact = text.match(/(\d+(?:\.\d+)?)\s*([kmb])\b/);
  if (compact) {
    const num = Number(compact[1]);
    const mult = compact[2] === 'b' ? 1_000_000_000 : compact[2] === 'm' ? 1_000_000 : 1_000;
    return Number.isFinite(num) ? Math.round(num * mult) : 0;
  }

  // Exact forms like "245,678,901"
  const digits = text.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const parsed = Number(digits);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function formatViewCountLabel(views: number): string | undefined {
  if (!Number.isFinite(views) || views <= 0) return undefined;
  if (views >= 1_000_000_000) return `${(views / 1_000_000_000).toFixed(views >= 10_000_000_000 ? 0 : 1)}B views`;
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(views >= 10_000_000 ? 0 : 1)}M views`;
  if (views >= 1_000) return `${(views / 1_000).toFixed(views >= 10_000 ? 0 : 1)}K views`;
  return `${Math.round(views)} views`;
}

function cleanAlbumForQuery(raw: string): string {
  return cleanSpaces(
    raw
      .replace(/\(original motion picture soundtrack\)/gi, '')
      .replace(/\(from\s+["']?[^)"']+["']?\)/gi, '')
      .replace(/\b(original motion picture soundtrack|soundtrack|ost|single|unknown album|local library)\b/gi, '')
      .replace(/\s*[-–|]\s*$/, '')
  );
}

function extractFourDigitYear(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const m = raw.match(/\b(19|20)\d{2}\b/);
  return m ? m[0] : '';
}

function cleanRightsHolder(raw: string): string {
  return cleanSpaces(
    raw
      .replace(/[©℗]/g, ' ')
      .replace(/\([cp]\)/gi, ' ')
      .replace(/\b(19|20)\d{2}\b/g, ' ')
      .replace(
        /\b(all rights reserved|under exclusive license to|marketed by|distributed by|released by|a division of|pvt\.?\s*ltd\.?|private\s+limited|limited|ltd\.?|pvt\.?|inc\.?|llc\.?|corp\.?|llp\.?|co\.?)\b/gi,
        ' '
      )
      .replace(/[^\p{L}\p{N}\s&-]/gu, ' ')
  );
}

const GENERIC_LABEL_TOKENS = new Set([
  'music',
  'records',
  'record',
  'entertainment',
  'entertainments',
  'films',
  'film',
  'audio',
  'audios',
  'videos',
  'video',
  'media',
  'studio',
  'studios',
  'india',
  'south',
  'network',
  'productions',
  'production',
  'company',
  'pictures',
  'digital',
  'official',
  'songs',
  'song',
  'the',
  'and',
  'international',
]);

function extractDistinctiveTokens(raw: string): string[] {
  return extractWords(cleanRightsHolder(raw)).filter((w) => !GENERIC_LABEL_TOKENS.has(w));
}

function extractWords(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function detectVideoTags(titleNorm: string): {
  is8K: boolean;
  is4K: boolean;
  is1080p: boolean;
  isHDVideoSong: boolean;
  has8KSong: boolean;
  isRemastered: boolean;
  hasVideoOfficial: boolean;
  hasMusicVideoSongs: boolean;
  hasMusicSong: boolean;
  hasVideoSong: boolean;
  hasFullSong: boolean;
  hasBareVideo: boolean;
  isLyricOnly: boolean;
  isAudioOnly: boolean;
  videoTag?: string;
} {
  const is8K = /\b(8k|4320p)\b/i.test(titleNorm);
  const hasPure4K = /\b(4k|uhd|2160p|ultra\s*hd)\b/i.test(titleNorm);
  const is4K = is8K || hasPure4K;
  const is1080p = /\b(1080p?|full\s*hd|fhd)\b/i.test(titleNorm);
  const isRemastered = /\b(hd\s+remastered|4k\s+remastered|8k\s+remastered|remastered)\b/i.test(titleNorm);
  const hasVideoOfficial =
    /\b(official\s+(?:music\s+|8k\s+|4k\s+|1080p?\s+|full\s+|hd\s+)?video(?:\s+songs?)?|video\s+official|official\s+(?:8k|4k))\b/i.test(
      titleNorm
    );
  const hasMusicVideoSongs = /\b(music\s+video(?:\s+songs?)?)\b/i.test(titleNorm);
  const hasMusicSong = /\b(music\s+songs?)\b/i.test(titleNorm);
  const has8KSong = /\b8k(?:\s*\/\s*4k)?\s+(?:full\s+|video\s+)?songs?\b/i.test(titleNorm);
  const hasVideoSong =
    /\b((?:8k(?:\s*\/\s*4k)?\s+|4k\s+|1080p?\s+|full\s+|hd\s+)?video\s+songs?(?:\s+8k|\s+4k|\s+1080p?|\s+hd)?|full\s+video(?:\s+songs?)?)\b/i.test(
      titleNorm
    );
  const isHDVideoSong =
    /\b(hd\s+(?:full\s+)?video\s+songs?|video\s+songs?\s*(?:\||-|\u2013)?\s*hd(?:\s+video)?)\b/i.test(titleNorm) ||
    (/\b(hd|full\s*hd)\b/i.test(titleNorm) && hasVideoSong && !is4K && !is1080p && !isRemastered);
  const hasFullSong = /\b(full\s+(?:video\s+|8k\s+|4k\s+|1080p?\s+|hd\s+)?song)\b/i.test(titleNorm);
  const hasBareVideo = /\bvideo\b/i.test(titleNorm);

  const isLyricOnly =
    /\b(lyric(?:al)?|lyrics)\b/i.test(titleNorm) &&
    !/\b(video\s+songs?|official\s+video|music\s+video|full\s+video)\b/i.test(titleNorm);
  const isAudioOnly =
    (/\b(official\s+audio|audio\s+only|full\s+audio|lyrical\s+audio|jukebox)\b/i.test(titleNorm) ||
      /\(\s*audio\s*\)|\[\s*audio\s*\]|\|\s*audio\b/i.test(titleNorm)) &&
    !hasVideoSong &&
    !hasVideoOfficial &&
    !hasMusicVideoSongs;

  let videoTag: string | undefined;
  if (is8K && (hasVideoSong || hasVideoOfficial || hasMusicVideoSongs)) {
    videoTag = hasPure4K ? '8K/4K Video Song' : '8K Video Song';
  } else if (is8K && (has8KSong || hasFullSong)) {
    videoTag = '8K Song';
  } else if (is8K) {
    videoTag = '8K Video';
  } else if (isRemastered && (hasVideoSong || hasVideoOfficial || hasMusicVideoSongs)) {
    videoTag = hasPure4K ? '4K Video Song | Remastered' : 'Video Song | HD Remastered';
  } else if (hasPure4K && hasVideoOfficial) {
    videoTag = 'Official 4K Video Song';
  } else if (hasPure4K && (hasVideoSong || hasMusicVideoSongs)) {
    videoTag = '4K Video Song';
  } else if (hasPure4K && hasFullSong) {
    videoTag = '4K Full Song';
  } else if (hasPure4K) {
    videoTag = '4K Video';
  } else if (is1080p && (hasVideoSong || hasVideoOfficial)) {
    videoTag = '1080p Video Song';
  } else if (is1080p) {
    videoTag = '1080p Video';
  } else if (isRemastered) {
    videoTag = 'HD Remastered';
  } else if (isHDVideoSong) {
    videoTag = 'HD Video Song';
  } else if (hasVideoOfficial && hasFullSong) {
    videoTag = 'Full Video Song';
  } else if (hasVideoOfficial) {
    videoTag = 'Official Video Song';
  } else if (hasFullSong && !isAudioOnly && !isLyricOnly) {
    videoTag = 'Full Video Song';
  } else if (hasMusicVideoSongs) {
    videoTag = /\bmusic\s+video\s+songs?\b/i.test(titleNorm) ? 'Music Video Song' : 'Music Video';
  } else if (hasVideoSong) {
    videoTag = 'Video Song';
  } else if (hasMusicSong && !isAudioOnly && !isLyricOnly) {
    videoTag = 'Music Song';
  } else if (hasBareVideo && !isAudioOnly && !isLyricOnly) {
    videoTag = 'Video';
  }

  return {
    is8K,
    is4K,
    is1080p,
    isHDVideoSong,
    has8KSong,
    isRemastered,
    hasVideoOfficial,
    hasMusicVideoSongs,
    hasMusicSong,
    hasVideoSong,
    hasFullSong,
    hasBareVideo,
    isLyricOnly,
    isAudioOnly,
    videoTag,
  };
}

async function fetchYouTubeOembed(
  videoId: string
): Promise<{ ok: boolean; authorName?: string; authorUrl?: string }> {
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
    if (!res.ok) return { ok: false };
    const json = (await res.json()) as { author_name?: string; author_url?: string };
    return {
      ok: true,
      authorName: typeof json?.author_name === 'string' ? json.author_name : undefined,
      authorUrl: typeof json?.author_url === 'string' ? json.author_url : undefined,
    };
  } catch {
    return { ok: false };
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
    description?: string;
    viewCount: number;
    durationSec?: number;
    verifiedArtist?: boolean;
  },
  target: {
    title: string;
    album: string;
    artist: string;
    label: string;
    copyright: string;
    year: string;
    durationSec?: number;
    language?: string;
  }
): {
  score: number;
  officialChannel: boolean;
  rightsHolderMatch: boolean;
  resolvedChannelId?: string;
  resolvedHandle?: string;
  is4K: boolean;
  videoTag?: string;
  videoTypeTier: number;
  metadataTier: number;
  isExcluded: boolean;
} {
  const tNorm = cand.title.toLowerCase();
  const cNorm = cand.channel.toLowerCase();
  const dNorm = (cand.description || '').toLowerCase();
  const combinedText = `${tNorm} ${cNorm} ${dNorm}`;
  const channelText = `${cNorm} ${(cand.channelHandle || '').toLowerCase()}`;
  const targetTitleLower = target.title.toLowerCase();

  const qTitleWords = extractWords(target.title);
  const qAlbumWords = extractWords(target.album);
  const qArtistWords = extractWords(target.artist);
  const qLabelTokens = extractDistinctiveTokens(target.label);
  const qCopyrightTokens = extractDistinctiveTokens(target.copyright);
  const titleTokens = new Set(extractWords(tNorm));
  const combinedTokens = new Set(extractWords(combinedText));
  const channelTokens = new Set(extractWords(channelText));
  const tags = detectVideoTags(tNorm);

  let score = 0;

  let titleRatio = 0;
  if (qTitleWords.length > 0) {
    const titleHits = qTitleWords.filter((w) => titleTokens.has(w)).length;
    if (titleHits === 0) {
      return {
        score: -100,
        officialChannel: false,
        rightsHolderMatch: false,
        resolvedChannelId: cand.channelId,
        resolvedHandle: cand.channelHandle,
        is4K: tags.is4K,
        videoTag: tags.videoTag,
        videoTypeTier: 0,
        metadataTier: 0,
        isExcluded: true,
      };
    }
    titleRatio = titleHits / qTitleWords.length;
    score += Math.round(titleRatio * 48);
    if (titleRatio === 1 && targetTitleLower.length >= 3 && tNorm.includes(targetTitleLower)) {
      score += 18;
      // Bonus for "Title + tag" start pattern or "tag/Album - Title" ("Last Title") end pattern
      const cleanT = tNorm.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
      const cleanTarget = targetTitleLower.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
      if (cleanT.startsWith(cleanTarget) || cleanT.endsWith(cleanTarget)) {
        score += 10;
      }
    } else if (titleRatio < 0.5) {
      score -= 35;
    }
  } else {
    titleRatio = 1;
  }

  let albumMatched = false;
  if (qAlbumWords.length > 0) {
    const albumHits = qAlbumWords.filter((w) => combinedTokens.has(w)).length;
    const albumRatio = albumHits / qAlbumWords.length;
    if (albumRatio >= 0.5) {
      albumMatched = true;
      score += 22;
    } else if (albumHits > 0) {
      score += 10;
    }
  }

  let artistMatched = false;
  if (qArtistWords.length > 0) {
    const artistHits = qArtistWords.filter((w) => combinedTokens.has(w)).length;
    if (artistHits > 0) {
      artistMatched = true;
      score += artistHits >= 2 ? 22 : 16;
    }
  }

  // Label match (channel/handle/title/description)
  let labelMatched = false;
  let labelChannelMatch = false;
  if (qLabelTokens.length > 0) {
    const chHits = qLabelTokens.filter((w) => channelTokens.has(w) || channelText.includes(w)).length;
    const allHits = qLabelTokens.filter((w) => combinedTokens.has(w)).length;
    if (chHits > 0 && chHits / qLabelTokens.length >= 0.5) {
      labelMatched = true;
      labelChannelMatch = true;
      score += 28;
    } else if (allHits > 0 && allHits / qLabelTokens.length >= 0.5) {
      labelMatched = true;
      score += 14;
    }
  }

  // Copyright rights-holder match (channel/handle/title/description)
  let copyrightMatched = false;
  let copyrightChannelMatch = false;
  if (qCopyrightTokens.length > 0) {
    const chHits = qCopyrightTokens.filter((w) => channelTokens.has(w) || channelText.includes(w)).length;
    const allHits = qCopyrightTokens.filter((w) => combinedTokens.has(w)).length;
    if (chHits > 0 && chHits / qCopyrightTokens.length >= 0.5) {
      copyrightMatched = true;
      copyrightChannelMatch = true;
      score += 24;
    } else if (allHits > 0 && allHits / qCopyrightTokens.length >= 0.5) {
      copyrightMatched = true;
      score += 10;
    }
  }

  const rightsHolderMatch = labelChannelMatch || copyrightChannelMatch;

  if (target.year && combinedText.includes(target.year)) {
    score += 12;
  }

  if (cand.verifiedArtist) score += 14;

  const officialMatch = findOfficialVideoChannel({
    channelId: cand.channelId,
    channelHandle: cand.channelHandle,
    channelName: cand.channel,
  });
  const officialChannel = Boolean(officialMatch);

  if (officialMatch) {
    score += officialMatch.matchedBy === 'id' ? 55 : officialMatch.matchedBy === 'handle' ? 42 : 32;
    if (isOfficialChannelForLanguage(officialMatch.channel, target.language)) {
      score += 14;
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
    score += 14;
  }

  // Video format priority: Music Song, Music Video, Music Video songs, 8K Video Song, 8K Song,
  // 4K Video Song, Video Official, Video Song, Video, Video Song 4K, 1080p, 1080 Video Song,
  // HD Video Song, Full Video Song, Video Song | HD Remastered
  if (tags.hasVideoOfficial) score += 30;
  if (tags.hasVideoSong) score += 26;
  if (tags.hasMusicVideoSongs) score += 24;
  if (tags.hasFullSong) score += 20;
  if (tags.hasMusicSong) score += 12;
  if (tags.hasBareVideo && !tags.hasVideoOfficial && !tags.hasVideoSong && !tags.hasMusicVideoSongs) score += 10;
  if (tags.is8K) score += 28;
  else if (tags.is4K) score += 24;
  if (tags.has8KSong) score += 16;
  if (tags.is1080p) score += 14;
  if (tags.isHDVideoSong) score += 18;
  if (tags.isRemastered) score += 18;

  let videoTypeTier = 2;
  if (tags.isAudioOnly) {
    videoTypeTier = 0;
    score -= 35;
  } else if (tags.isLyricOnly) {
    videoTypeTier = 1;
    score -= 10;
  }

  const avoidTags = [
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
    'reverb',
    '8d audio',
    'ringtone',
    'teaser',
    'trailer',
    'promo',
    'making of',
    'behind the scenes',
    'interview',
    'jukebox',
    'full album',
    'mashup',
    'troll',
  ];
  let isExcluded = false;
  for (const tag of avoidTags) {
    if (tNorm.includes(tag) && !targetTitleLower.includes(tag)) {
      score -= 45;
      isExcluded = true;
    }
  }

  if (cand.durationSec !== undefined) {
    if (cand.durationSec < 60 || cand.durationSec > 900) {
      score -= 55;
      isExcluded = true;
    } else if (target.durationSec && target.durationSec > 0) {
      const diff = Math.abs(cand.durationSec - target.durationSec);
      if (diff <= 15) score += 16;
      else if (diff <= 45) score += 8;
      else if (diff > 240) score -= 25;
    }
  }

  // Strong title + album/artist/label/copyright check prevents unrelated viral songs from winning on views
  const metadataTier =
    titleRatio >= 0.75 &&
    (artistMatched || albumMatched || labelMatched || copyrightMatched || qArtistWords.length === 0)
      ? 2
      : titleRatio >= 0.5
      ? 1
      : 0;

  return {
    score,
    officialChannel,
    rightsHolderMatch,
    resolvedChannelId: officialMatch?.channel.channelId || cand.channelId,
    resolvedHandle: officialMatch?.channel.handle || cand.channelHandle,
    is4K: tags.is4K,
    videoTag: tags.videoTag,
    videoTypeTier,
    metadataTier,
    isExcluded,
  };
}

interface RawYtVideoRenderer {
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
  viewCountText?: { simpleText?: string; runs?: Array<{ text?: string }> };
  shortViewCountText?: { simpleText?: string; runs?: Array<{ text?: string }> };
  lengthText?: { simpleText?: string };
  ownerBadges?: Array<{ metadataBadgeRenderer?: { style?: string } }>;
  detailedMetadataSnippets?: Array<{ snippetText?: { runs?: Array<{ text?: string }> } }>;
}

async function fetchYouTubeVideoRenderers(searchQuery: string): Promise<RawYtVideoRenderer[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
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
    if (!ytRes.ok) return [];
    html = await ytRes.text();
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }

  const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
  if (!match) return [];

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(match[1]) as Record<string, unknown>;
  } catch {
    return [];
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

  const renderers: RawYtVideoRenderer[] = [];
  for (const section of sectionContents) {
    const items = section?.itemSectionRenderer?.contents || [];
    for (const item of items) {
      const vr = item.videoRenderer as RawYtVideoRenderer | undefined;
      if (!vr?.videoId || !/^[a-zA-Z0-9_-]{11}$/.test(vr.videoId)) continue;
      renderers.push(vr);
      if (renderers.length >= 24) return renderers;
    }
  }
  return renderers;
}

function compareCandidates(a: MusicVideoCandidate, b: MusicVideoCandidate): number {
  // 1. Exclude shorts, promos, jukeboxes, status videos, covers, reactions, etc.
  if (a.isExcluded !== b.isExcluded) return a.isExcluded ? 1 : -1;
  // 2. Strong Title + Album/Artist/Label/Copyright match prevents wrong-song matches
  if (a.metadataTier !== b.metadataTier) return b.metadataTier - a.metadataTier;
  // 3. Verified officialVideoChannels (UC... IDs) ALWAYS play first among real matches
  if (a.officialChannel !== b.officialChannel) return a.officialChannel ? -1 : 1;
  // 4. Track Label / Copyright owner channel beats random re-uploads when not in 67-channel list
  if (a.rightsHolderMatch !== b.rightsHolderMatch) return a.rightsHolderMatch ? -1 : 1;
  // 5. Real Video / 4K / 1080p / HD Remastered / Full Video Song / Video Song / Music Video / Music Song (2) > Lyric (1) > Audio (0)
  if (a.videoTypeTier !== b.videoTypeTier) return b.videoTypeTier - a.videoTypeTier;
  // 6. Highest view count FIRST ("Matching high views video")
  if (a.viewCount !== b.viewCount) return b.viewCount - a.viewCount;
  // 7. Tie-break on full metadata + 4K + 1080p + HD Remastered + Video Official + Label + Copyright + Year + Last Title
  return b.score - a.score;
}

async function resolveMusicVideo(params: {
  songId?: string;
  title: string;
  album?: string;
  artist: string;
  label?: string;
  copyright?: string;
  year?: string;
  durationSec?: number;
  language?: string;
  officialOnly?: boolean;
}): Promise<MusicVideoResult> {
  let effectiveTitle = cleanSpaces(params.title);
  let effectiveAlbum = cleanAlbumForQuery(params.album || '');
  let effectiveArtist = cleanSpaces(params.artist);
  let effectiveLabel = cleanSpaces(params.label || '');
  let effectiveCopyright = cleanSpaces(params.copyright || '');
  let effectiveYear = extractFourDigitYear(params.year);
  let effectiveDuration = params.durationSec;

  // 1. Check dreamly5api-three.vercel.app/api song record for canonical metadata (and direct video URL/ID if present)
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
          const albumObj = (rawItem.album || {}) as Record<string, unknown>;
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
          if (directYt) {
            const oembed = await fetchYouTubeOembed(directYt);
            if (oembed.ok) {
              const handleFromUrl = oembed.authorUrl
                ? normalizeYouTubeHandle(oembed.authorUrl.replace(/^https?:\/\/[^/]+\//i, ''))
                : undefined;
              const officialMatch = findOfficialVideoChannel({
                channelHandle: handleFromUrl,
                channelName: oembed.authorName,
              });
              if (!params.officialOnly || officialMatch) {
                return {
                  available: true,
                  provider: 'youtube',
                  videoId: directYt,
                  videoUrl: `https://www.youtube.com/watch?v=${directYt}`,
                  embedUrl: `https://www.youtube.com/embed/${directYt}`,
                  title: cleanSpaces(rawItem.name || rawItem.title) || effectiveTitle,
                  channel: oembed.authorName || officialMatch?.channel.name,
                  channelId: officialMatch?.channel.channelId,
                  channelHandle: officialMatch?.channel.handle || handleFromUrl,
                  officialChannel: Boolean(officialMatch),
                  embeddable: true,
                };
              }
            }
          }
          const directMp4 = rawItem.videoUrl || rawItem.video_url || rawItem.musicVideoUrl || moreInfo.video_url;
          if (!params.officialOnly && typeof directMp4 === 'string' && /^https:\/\/.+\.(mp4|webm|m3u8)(\?.*)?$/i.test(directMp4)) {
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
          if (!effectiveAlbum) {
            effectiveAlbum = cleanAlbumForQuery(
              cleanSpaces(typeof albumObj.name === 'string' ? albumObj.name : rawItem.album || moreInfo.album)
            );
          }
          if (!effectiveYear) {
            effectiveYear = extractFourDigitYear(
              String(rawItem.year || rawItem.releaseDate || moreInfo.year || moreInfo.release_date || '')
            );
          }
          if (!effectiveLabel) {
            effectiveLabel = cleanSpaces(rawItem.label || moreInfo.label);
          }
          if (!effectiveCopyright) {
            effectiveCopyright = cleanSpaces(rawItem.copyright || moreInfo.copyright_text);
          }
          if (!effectiveDuration && Number(rawItem.duration) > 0) {
            effectiveDuration = Math.round(Number(rawItem.duration));
          }
        }
      }
    } catch {
      // Continue to YouTube official video search
    } finally {
      clearTimeout(timer);
    }
  }

  if (!effectiveTitle) {
    return { available: false, reason: 'Track title is required to locate a music video.' };
  }

  const albumForQuery =
    effectiveAlbum && effectiveAlbum.toLowerCase() !== effectiveTitle.toLowerCase() ? effectiveAlbum : '';

  const regionalLangs = new Set(['tamil', 'malayalam', 'hindi', 'telugu', 'kannada']);
  const videoKeyword =
    params.language && regionalLangs.has(params.language.toLowerCase())
      ? 'official video song'
      : 'official music video';

  const primaryQuery = [effectiveTitle, albumForQuery, effectiveArtist, effectiveYear, videoKeyword]
    .filter(Boolean)
    .join(' ');

  const seenIds = new Set<string>();
  const candidates: MusicVideoCandidate[] = [];

  const collectCandidates = (renderers: RawYtVideoRenderer[]) => {
    for (const vr of renderers) {
      if (!vr.videoId || seenIds.has(vr.videoId)) continue;
      seenIds.add(vr.videoId);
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
      const rawViews =
        vr.viewCountText?.simpleText ||
        vr.viewCountText?.runs?.map((r) => r.text || '').join('') ||
        vr.shortViewCountText?.simpleText ||
        vr.shortViewCountText?.runs?.map((r) => r.text || '').join('') ||
        '';
      const viewCount = parseViewCount(rawViews);
      const viewCountLabel = formatViewCountLabel(viewCount);
      const description = cleanSpaces(
        vr.detailedMetadataSnippets?.[0]?.snippetText?.runs?.map((r) => r.text || '').join('') || ''
      );
      const durSec = parseDurationLabelToSec(vr.lengthText?.simpleText);
      const verifiedArtist = Array.isArray(vr.ownerBadges)
        ? vr.ownerBadges.some((b) =>
            String(b?.metadataBadgeRenderer?.style || '').includes('VERIFIED')
          )
        : false;
      const scored = scoreVideoCandidate(
        { title: vTitle, channel, channelId, channelHandle, description, viewCount, durationSec: durSec, verifiedArtist },
        {
          title: effectiveTitle,
          album: effectiveAlbum,
          artist: effectiveArtist,
          label: effectiveLabel,
          copyright: effectiveCopyright,
          year: effectiveYear,
          durationSec: effectiveDuration,
          language: params.language,
        }
      );
      candidates.push({
        videoId: vr.videoId,
        title: vTitle,
        channel,
        channelId: scored.resolvedChannelId,
        channelHandle: scored.resolvedHandle,
        officialChannel: scored.officialChannel,
        rightsHolderMatch: scored.rightsHolderMatch,
        viewCount,
        viewCountLabel,
        is4K: scored.is4K,
        videoTag: scored.videoTag,
        videoTypeTier: scored.videoTypeTier,
        metadataTier: scored.metadataTier,
        isExcluded: scored.isExcluded,
        durationSec: durSec,
        verifiedArtist,
        score: scored.score,
      });
    }
  };

  // Search 1: Title + Album + Artist + Year + official video song
  const primaryRenderers = await fetchYouTubeVideoRenderers(primaryQuery);
  collectCandidates(primaryRenderers);

  const hasEligibleOfficialVideo = candidates.some(
    (c) => !c.isExcluded && c.officialChannel && c.metadataTier >= 1 && c.videoTypeTier >= 2
  );

  // Search 2: Broader official 4K full video song query if Search 1 found no eligible official video
  if (!hasEligibleOfficialVideo) {
    const fallbackQuery = [effectiveTitle, albumForQuery || effectiveArtist, '4k full video song']
      .filter(Boolean)
      .join(' ');
    if (fallbackQuery.toLowerCase() !== primaryQuery.toLowerCase()) {
      const secondaryRenderers = await fetchYouTubeVideoRenderers(fallbackQuery);
      collectCandidates(secondaryRenderers);
    }
  }

  if (candidates.length === 0) {
    return { available: false, reason: 'No matching music video found for this song.' };
  }

  candidates.sort(compareCandidates);

  // Verify top candidates are embeddable via YouTube oEmbed (official channels + highest views first)
  for (const cand of candidates.slice(0, 10)) {
    if (cand.isExcluded || cand.score < 10) continue;
    if (params.officialOnly && !cand.officialChannel) continue;
    const oembed = await fetchYouTubeOembed(cand.videoId);
    if (oembed.ok) {
      return {
        available: true,
        provider: 'youtube',
        videoId: cand.videoId,
        videoUrl: `https://www.youtube.com/watch?v=${cand.videoId}`,
        embedUrl: `https://www.youtube.com/embed/${cand.videoId}`,
        title: cand.title,
        channel: cand.channel || oembed.authorName,
        channelId: cand.channelId,
        channelHandle: cand.channelHandle,
        officialChannel: cand.officialChannel,
        viewCount: cand.viewCount,
        viewCountLabel: cand.viewCountLabel,
        is4K: cand.is4K,
        videoTag: cand.videoTag,
        durationSec: cand.durationSec,
        embeddable: true,
      };
    }
  }

  return {
    available: false,
    reason: params.officialOnly
      ? 'No embeddable video found on verified official channels for this track.'
      : 'No embeddable official music video is available for this track.',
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
    const album = cleanSpaces(req.query.album).slice(0, 160);
    const artist = cleanSpaces(req.query.artist).slice(0, 160);
    const label = cleanSpaces(req.query.label).slice(0, 120);
    const copyright = cleanSpaces(req.query.copyright).slice(0, 160);
    const year = extractFourDigitYear(cleanSpaces(req.query.year).slice(0, 16));
    const songId = cleanSpaces(req.query.songId).slice(0, 64);
    const language = cleanSpaces(req.query.language).slice(0, 32);
    const officialOnly = req.query.officialOnly === '1' || req.query.officialOnly === 'true';
    const parsedDur = Number(req.query.duration);
    const durationSec =
      Number.isFinite(parsedDur) && parsedDur > 0 && parsedDur <= 7200
        ? Math.round(parsedDur)
        : undefined;

    if (!title && !songId) {
      res.status(400).json({ available: false, reason: 'Track title or songId is required.' });
      return;
    }

    const cacheKey = `${songId}|${title.toLowerCase()}|${album.toLowerCase()}|${artist.toLowerCase()}|${label.toLowerCase()}|${copyright.toLowerCase()}|${year}|${language.toLowerCase()}|${officialOnly ? '1' : '0'}`;
    const cached = musicVideoCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.json(cached.data);
      return;
    }

    try {
      const result = await resolveMusicVideo({
        songId,
        title,
        album,
        artist,
        label,
        copyright,
        year,
        durationSec,
        language,
        officialOnly,
      });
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
