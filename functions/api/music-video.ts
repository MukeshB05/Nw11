interface MusicVideoCandidate {
  videoId: string;
  title: string;
  channel: string;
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
  durationSec?: number;
  embeddable?: boolean;
  reason?: string;
}

function cleanSpaces(val: unknown): string {
  return typeof val === 'string' ? val.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : '';
}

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
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const res = await fetch(oembedUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Dreamly5Music/1.0)' },
    });
    return res.ok;
  } catch {
    return false;
  }
}

function scoreVideoCandidate(
  cand: {
    title: string;
    channel: string;
    durationSec?: number;
    verifiedArtist?: boolean;
  },
  targetTitle: string,
  targetArtist: string,
  targetDuration?: number
): number {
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
    if (titleHits === 0) return -100;
    const ratio = titleHits / qTitleWords.length;
    score += Math.round(ratio * 45);
    if (ratio < 0.4) score -= 35;
  }

  if (qArtistWords.length > 0) {
    const artistHits = qArtistWords.filter((w) => tNorm.includes(w) || cNorm.includes(w)).length;
    if (artistHits > 0) score += 20;
  }

  if (cand.verifiedArtist) score += 18;
  if (
    cNorm.includes('vevo') ||
    cNorm.includes('t-series') ||
    cNorm.includes('sony') ||
    cNorm.includes('think music') ||
    cNorm.includes('sun tv') ||
    cNorm.includes('saregama') ||
    cNorm.includes('yrf') ||
    cNorm.includes('zee music')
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
    if (cand.durationSec < 60) score -= 50;
    if (targetDuration && targetDuration > 0) {
      const diff = Math.abs(cand.durationSec - targetDuration);
      if (diff <= 15) score += 16;
      else if (diff <= 45) score += 8;
      else if (diff > 240) score -= 25;
    }
  }

  return score;
}

export async function onRequestGet(context: { request: Request }): Promise<Response> {
  const reqUrl = new URL(context.request.url);
  const titleParam = cleanSpaces(reqUrl.searchParams.get('title')).slice(0, 160);
  const artist = cleanSpaces(reqUrl.searchParams.get('artist')).slice(0, 160);
  const songId = cleanSpaces(reqUrl.searchParams.get('songId')).slice(0, 64);
  const language = cleanSpaces(reqUrl.searchParams.get('language')).slice(0, 32);
  const parsedDur = Number(reqUrl.searchParams.get('duration'));
  let effectiveDuration =
    Number.isFinite(parsedDur) && parsedDur > 0 && parsedDur <= 7200
      ? Math.round(parsedDur)
      : undefined;

  if (!titleParam && !songId) {
    return Response.json(
      { available: false, reason: 'Track title or songId is required.' },
      { status: 400 }
    );
  }

  let effectiveTitle = titleParam;

  if (songId && /^[a-zA-Z0-9_-]{2,64}$/.test(songId)) {
    try {
      const songRes = await fetch(
        `https://dreamly5api-three.vercel.app/api/songs/${encodeURIComponent(songId)}`
      );
      if (songRes.ok) {
        const songJson = (await songRes.json()) as {
          data?: Array<Record<string, unknown>> | Record<string, unknown>;
        };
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
            return Response.json({
              available: true,
              provider: 'youtube',
              videoId: directYt,
              videoUrl: `https://www.youtube.com/watch?v=${directYt}`,
              embedUrl: `https://www.youtube.com/embed/${directYt}`,
              title: cleanSpaces(rawItem.name || rawItem.title) || effectiveTitle,
              embeddable: true,
            } satisfies MusicVideoResult);
          }
          const directMp4 =
            rawItem.videoUrl || rawItem.video_url || rawItem.musicVideoUrl || moreInfo.video_url;
          if (typeof directMp4 === 'string' && /^https:\/\/.+\.(mp4|webm|m3u8)(\?.*)?$/i.test(directMp4)) {
            return Response.json({
              available: true,
              provider: 'direct',
              videoUrl: directMp4,
              title: cleanSpaces(rawItem.name || rawItem.title) || effectiveTitle,
              embeddable: true,
            } satisfies MusicVideoResult);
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
      // Proceed to YouTube search fallback
    }
  }

  if (!effectiveTitle) {
    return Response.json({
      available: false,
      reason: 'Track title is required to locate a music video.',
    });
  }

  const regionalLangs = new Set(['tamil', 'malayalam', 'hindi', 'telugu', 'kannada']);
  const videoKeyword =
    language && regionalLangs.has(language.toLowerCase())
      ? 'official video song'
      : 'official music video';
  const searchQuery = [effectiveTitle, artist, videoKeyword].filter(Boolean).join(' ');

  try {
    const ytRes = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      }
    );
    if (!ytRes.ok) {
      return Response.json({
        available: false,
        reason: 'Music video lookup returned an upstream error.',
      });
    }

    const html = await ytRes.text();
    const match = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
    if (!match) {
      return Response.json({
        available: false,
        reason: 'No matching music video found for this song.',
      });
    }

    const parsed = JSON.parse(match[1]) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{ itemSectionRenderer?: { contents?: Array<Record<string, unknown>> } }>;
            };
          };
        };
      };
    };

    const sectionContents =
      parsed?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const candidates: MusicVideoCandidate[] = [];

    for (const section of sectionContents) {
      const items = section?.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const vr = item.videoRenderer as
          | {
              videoId?: string;
              title?: { runs?: Array<{ text?: string }> };
              ownerText?: { runs?: Array<{ text?: string }> };
              lengthText?: { simpleText?: string };
              ownerBadges?: Array<{ metadataBadgeRenderer?: { style?: string } }>;
            }
          | undefined;
        if (!vr?.videoId || !/^[a-zA-Z0-9_-]{11}$/.test(vr.videoId)) continue;
        const vTitle = cleanSpaces(vr.title?.runs?.map((r) => r.text || '').join('') || '');
        if (!vTitle) continue;
        const channel = cleanSpaces(vr.ownerText?.runs?.map((r) => r.text || '').join('') || '');
        const durSec = parseDurationLabelToSec(vr.lengthText?.simpleText);
        const verifiedArtist = Array.isArray(vr.ownerBadges)
          ? vr.ownerBadges.some((b) =>
              String(b?.metadataBadgeRenderer?.style || '').includes('VERIFIED')
            )
          : false;
        candidates.push({
          videoId: vr.videoId,
          title: vTitle,
          channel,
          durationSec: durSec,
          verifiedArtist,
          score: scoreVideoCandidate(
            { title: vTitle, channel, durationSec: durSec, verifiedArtist },
            effectiveTitle,
            artist,
            effectiveDuration
          ),
        });
        if (candidates.length >= 10) break;
      }
      if (candidates.length >= 10) break;
    }

    candidates.sort((a, b) => b.score - a.score);

    for (const cand of candidates.slice(0, 5)) {
      if (cand.score < 10) break;
      if (await checkYouTubeEmbeddable(cand.videoId)) {
        return Response.json(
          {
            available: true,
            provider: 'youtube',
            videoId: cand.videoId,
            videoUrl: `https://www.youtube.com/watch?v=${cand.videoId}`,
            embedUrl: `https://www.youtube.com/embed/${cand.videoId}`,
            title: cand.title,
            channel: cand.channel,
            durationSec: cand.durationSec,
            embeddable: true,
          } satisfies MusicVideoResult,
          { headers: { 'Cache-Control': 'public, max-age=1800' } }
        );
      }
    }

    return Response.json({
      available: false,
      reason: 'No embeddable official music video is available for this track.',
    });
  } catch {
    return Response.json({
      available: false,
      reason: 'Music video lookup is temporarily unavailable.',
    });
  }
}
