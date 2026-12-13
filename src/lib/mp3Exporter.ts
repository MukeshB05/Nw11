import { Mp3Encoder } from '@breezystack/lamejs';
import { ID3Writer } from 'browser-id3-writer';
import { DownloadQuality, StreamingQuality, Track } from '../types/music';
import { BRAND_ASSETS } from './constants';
import { fetchDynamicArtwork, formatArtistList } from './musicApi';

const ID3_COVER_FRONT = 0x03;

export interface CoverImageAsset {
  buffer: ArrayBuffer;
  mime: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
}

export function formatBrandedTrackTitle(title: string | undefined | null): string {
  const base = (title || 'Untitled').trim() || 'Untitled';
  if (/\bDreamly5\b/i.test(base)) return base;
  return `${base} - Dreamly5`;
}

function floatToInt16Chunk(
  floatData: Float32Array,
  start: number,
  end: number
): Int16Array {
  const len = end - start;
  const out = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const s = Math.max(-1, Math.min(1, floatData[start + i]));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

export async function fetchCoverImageAsset(track: Track): Promise<CoverImageAsset | null> {
  const candidates: string[] = [];
  if (track.artwork) candidates.push(track.artwork);
  if (track.artworkSmall && track.artworkSmall !== track.artwork) {
    candidates.push(track.artworkSmall);
  }

  if (candidates.length === 0 && !track.isLocal) {
    const dynamic = await fetchDynamicArtwork(track.title, track.artist);
    if (dynamic) candidates.push(dynamic);
  }
  candidates.push(BRAND_ASSETS.playlistNights);

  for (const url of candidates) {
    try {
      const res = await fetch(url, { referrerPolicy: 'no-referrer' });
      if (!res.ok) continue;
      const blob = await res.blob();
      const mime = blob.type.toLowerCase();

      if (mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png') {
        const buffer = await blob.arrayBuffer();
        let width = 500;
        let height = 500;
        try {
          const bmp = await createImageBitmap(blob);
          width = bmp.width || 500;
          height = bmp.height || 500;
          bmp.close();
        } catch {
          // keep default dimensions
        }
        return {
          buffer,
          mime: mime === 'image/png' ? 'image/png' : 'image/jpeg',
          width,
          height,
        };
      }

      const bmp = await createImageBitmap(blob);
      const size = Math.min(600, Math.max(bmp.width, bmp.height) || 500);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bmp, 0, 0, size, size);
        bmp.close();
        const jpegBlob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.92)
        );
        if (jpegBlob) {
          return {
            buffer: await jpegBlob.arrayBuffer(),
            mime: 'image/jpeg',
            width: size,
            height: size,
          };
        }
      } else {
        bmp.close();
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function getMp3KbpsFromQuality(quality: DownloadQuality | StreamingQuality): number {
  switch (quality) {
    case 'mp3-320':
    case 'lossless':
    case '320kbps':
      return 320;
    case 'mp3-256':
      return 256;
    case 'mp3-192':
    case '160kbps':
      return 192;
    case 'mp3-128':
    case '96kbps':
      return 128;
    case 'mp3-96':
    case '48kbps':
      return 96;
    default:
      return 320;
  }
}

export async function buildMp3WithCoverArt(
  audioBlob: Blob,
  track: Track,
  quality: DownloadQuality | StreamingQuality,
  onEncodeProgress?: (pct: number) => void,
  onTaggingStart?: () => void
): Promise<{ blob: Blob; ext: 'mp3' | 'm4a'; hasCover: boolean }> {
  const coverPromise = fetchCoverImageAsset(track);

  let AudioCtx: typeof AudioContext | undefined;
  try {
    AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  } catch {
    AudioCtx = undefined;
  }

  if (!AudioCtx) {
    return {
      blob: audioBlob,
      ext: audioBlob.type.includes('mp4') ? 'm4a' : 'mp3',
      hasCover: false,
    };
  }

  const ctx = new AudioCtx();
  try {
    const rawBuffer = await audioBlob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(rawBuffer);

    const channels = Math.min(2, audioBuffer.numberOfChannels || 1);
    const sampleRate = audioBuffer.sampleRate || 44100;
    const kbps = getMp3KbpsFromQuality(quality);
    const encoder = new Mp3Encoder(channels, sampleRate, kbps);

    const leftChannel = audioBuffer.getChannelData(0);
    const rightChannel = channels > 1 ? audioBuffer.getChannelData(1) : undefined;
    const totalSamples = audioBuffer.length;
    const chunkSize = 1152 * 40;
    const mp3Chunks: Uint8Array[] = [];
    let totalByteLen = 0;

    for (let offset = 0; offset < totalSamples; offset += chunkSize) {
      const end = Math.min(totalSamples, offset + chunkSize);
      const leftInt16 = floatToInt16Chunk(leftChannel, offset, end);
      const encoded = rightChannel
        ? encoder.encodeBuffer(leftInt16, floatToInt16Chunk(rightChannel, offset, end))
        : encoder.encodeBuffer(leftInt16);

      if (encoded.length > 0) {
        mp3Chunks.push(encoded);
        totalByteLen += encoded.length;
      }

      if (onEncodeProgress && totalSamples > 0) {
        onEncodeProgress(Math.min(99, Math.round((end / totalSamples) * 100)));
      }

      await new Promise((r) => setTimeout(r, 0));
    }

    const tail = encoder.flush();
    if (tail.length > 0) {
      mp3Chunks.push(tail);
      totalByteLen += tail.length;
    }

    onEncodeProgress?.(100);
    onTaggingStart?.();

    const mp3Buffer = new Uint8Array(totalByteLen);
    let writeOffset = 0;
    for (const chunk of mp3Chunks) {
      mp3Buffer.set(chunk, writeOffset);
      writeOffset += chunk.length;
    }

    const writer = new ID3Writer(mp3Buffer.buffer);
    writer.setFrame('TIT2', formatBrandedTrackTitle(track.title));

    const fullArtist = formatArtistList([track.artist]) || track.artist || 'Unknown Artist';
    writer.setFrame('TPE1', [fullArtist]);

    const fullAlbumArtist = formatArtistList([track.albumArtist || '']) || fullArtist;
    writer.setFrame('TPE2', fullAlbumArtist);
    writer.setFrame('TALB', track.album || track.title || 'Single');

    const yearMatch = (track.year || track.releaseDate || '').match(/(19|20)\d{2}/);
    if (yearMatch) {
      const yr = parseInt(yearMatch[0], 10);
      if (Number.isFinite(yr) && yr >= 1900 && yr <= 2100) {
        writer.setFrame('TYER', yr);
      }
    }

    if (track.copyright?.trim()) {
      writer.setFrame('TCOP', track.copyright.trim());
    }
    if (track.label?.trim()) {
      writer.setFrame('TPUB', track.label.trim());
    }

    const coverAsset = await coverPromise;
    let hasCover = false;
    if (coverAsset && coverAsset.buffer.byteLength > 0) {
      writer.setFrame('APIC', {
        type: ID3_COVER_FRONT,
        data: coverAsset.buffer,
        description: 'Cover',
      });
      hasCover = true;
    }

    writer.addTag();
    return {
      blob: writer.getBlob(),
      ext: 'mp3',
      hasCover,
    };
  } catch {
    return {
      blob: audioBlob,
      ext: audioBlob.type.includes('mp4') ? 'm4a' : 'mp3',
      hasCover: false,
    };
  } finally {
    ctx.close().catch(() => {});
  }
}
