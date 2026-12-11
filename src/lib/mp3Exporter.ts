import { Mp3Encoder } from '@breezystack/lamejs';
import { ID3Writer } from 'browser-id3-writer';
import { StreamingQuality, Track } from '../types/music';
import { BRAND_ASSETS } from './constants';
import { fetchDynamicArtwork } from './musicApi';

const ID3_COVER_FRONT = 0x03;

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

async function fetchCoverImageBuffer(track: Track): Promise<ArrayBuffer | null> {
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

      // Standard ID3v2.3 APIC expects JPEG or PNG; transcode WebP/AVIF via canvas to JPEG
      if (mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png') {
        return await blob.arrayBuffer();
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
          return await jpegBlob.arrayBuffer();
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

function getTargetKbps(quality: StreamingQuality): number {
  switch (quality) {
    case 'lossless':
    case '320kbps':
      return 320;
    case '160kbps':
      return 192;
    case '96kbps':
      return 128;
    case '48kbps':
      return 96;
    default:
      return 320;
  }
}

export async function buildMp3WithCoverArt(
  audioBlob: Blob,
  track: Track,
  quality: StreamingQuality
): Promise<{ blob: Blob; ext: 'mp3' | 'm4a'; hasCover: boolean }> {
  const coverPromise = fetchCoverImageBuffer(track);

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
    const kbps = getTargetKbps(quality);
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

      // Yield briefly to keep UI animations & audio playback smooth
      await new Promise((r) => setTimeout(r, 0));
    }

    const tail = encoder.flush();
    if (tail.length > 0) {
      mp3Chunks.push(tail);
      totalByteLen += tail.length;
    }

    const mp3Buffer = new Uint8Array(totalByteLen);
    let writeOffset = 0;
    for (const chunk of mp3Chunks) {
      mp3Buffer.set(chunk, writeOffset);
      writeOffset += chunk.length;
    }

    const writer = new ID3Writer(mp3Buffer.buffer);
    writer.setFrame('TIT2', track.title || 'Untitled');
    const artists = track.artist
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (artists.length > 0) {
      writer.setFrame('TPE1', artists);
    }
    if (track.album) {
      writer.setFrame('TALB', track.album);
    }
    if (track.year) {
      const yr = parseInt(track.year, 10);
      if (Number.isFinite(yr) && yr >= 1900 && yr <= 2100) {
        writer.setFrame('TYER', yr);
      }
    }

    const coverBuffer = await coverPromise;
    let hasCover = false;
    if (coverBuffer && coverBuffer.byteLength > 0) {
      writer.setFrame('APIC', {
        type: ID3_COVER_FRONT,
        data: coverBuffer,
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
