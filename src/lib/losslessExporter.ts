import { Track } from '../types/music';
import { CoverImageAsset, fetchCoverImageAsset, formatBrandedTrackTitle } from './mp3Exporter';
import { formatArtistList } from './musicApi';

const DEFAULT_BLOCK_SIZE = 4096;

function floatToInt16Array(floatData: Float32Array): Int16Array {
  const out = new Int16Array(floatData.length);
  for (let i = 0; i < floatData.length; i++) {
    const s = Math.max(-1, Math.min(1, floatData[i]));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

class MsbBitWriter {
  private bytes: number[] = [];
  private cur = 0;
  private bits = 0;

  writeBits(val: number, count: number) {
    for (let i = count - 1; i >= 0; i--) {
      this.cur = (this.cur << 1) | ((val >>> i) & 1);
      this.bits++;
      if (this.bits === 8) {
        this.bytes.push(this.cur & 0xff);
        this.cur = 0;
        this.bits = 0;
      }
    }
  }

  writeSigned(val: number, count: number) {
    const mask = (1 << count) - 1;
    this.writeBits(val & mask, count);
  }

  writeUnary(zeros: number) {
    for (let i = 0; i < zeros; i++) {
      this.writeBits(0, 1);
    }
    this.writeBits(1, 1);
  }

  flush(): Uint8Array {
    if (this.bits > 0) {
      this.cur <<= 8 - this.bits;
      this.bytes.push(this.cur & 0xff);
      this.cur = 0;
      this.bits = 0;
    }
    return new Uint8Array(this.bytes);
  }
}

function u16be(v: number): Uint8Array {
  return new Uint8Array([(v >>> 8) & 0xff, v & 0xff]);
}

function u32be(v: number): Uint8Array {
  return new Uint8Array([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
}

function u32le(v: number): Uint8Array {
  return new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);
}

function concatUint8(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

const textEncoder = new TextEncoder();

function crc8Flac(bytes: number[]): number {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
}

function crc16Flac(bytes: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x8005) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function encodeFlacUtf8Number(n: number): number[] {
  if (n < 0x80) return [n];
  if (n < 0x800) return [0xc0 | (n >>> 6), 0x80 | (n & 0x3f)];
  if (n < 0x10000) return [0xe0 | (n >>> 12), 0x80 | ((n >>> 6) & 0x3f), 0x80 | (n & 0x3f)];
  if (n < 0x200000) {
    return [
      0xf0 | (n >>> 18),
      0x80 | ((n >>> 12) & 0x3f),
      0x80 | ((n >>> 6) & 0x3f),
      0x80 | (n & 0x3f),
    ];
  }
  if (n < 0x4000000) {
    return [
      0xf8 | (n >>> 24),
      0x80 | ((n >>> 18) & 0x3f),
      0x80 | ((n >>> 12) & 0x3f),
      0x80 | ((n >>> 6) & 0x3f),
      0x80 | (n & 0x3f),
    ];
  }
  return [
    0xfc | Math.floor(n / 0x40000000),
    0x80 | ((n >>> 24) & 0x3f),
    0x80 | ((n >>> 18) & 0x3f),
    0x80 | ((n >>> 12) & 0x3f),
    0x80 | ((n >>> 6) & 0x3f),
    0x80 | (n & 0x3f),
  ];
}

function getFlacSampleRateCode(sampleRate: number): { code: number; extraBytes: number[] } {
  switch (sampleRate) {
    case 88200:
      return { code: 0x01, extraBytes: [] };
    case 176400:
      return { code: 0x02, extraBytes: [] };
    case 192000:
      return { code: 0x03, extraBytes: [] };
    case 8000:
      return { code: 0x04, extraBytes: [] };
    case 16000:
      return { code: 0x05, extraBytes: [] };
    case 22050:
      return { code: 0x06, extraBytes: [] };
    case 24000:
      return { code: 0x07, extraBytes: [] };
    case 32000:
      return { code: 0x08, extraBytes: [] };
    case 44100:
      return { code: 0x09, extraBytes: [] };
    case 48000:
      return { code: 0x0a, extraBytes: [] };
    case 96000:
      return { code: 0x0b, extraBytes: [] };
    default:
      return { code: 0x00, extraBytes: [] };
  }
}

function writeFlacSubframe(bw: MsbBitWriter, samples: Int16Array, start: number, n: number) {
  const first = samples[start];
  let allEq = true;
  for (let i = 1; i < n; i++) {
    if (samples[start + i] !== first) {
      allEq = false;
      break;
    }
  }

  if (allEq) {
    bw.writeBits(0, 1);
    bw.writeBits(0, 6); // CONSTANT
    bw.writeBits(0, 1);
    bw.writeSigned(first, 16);
    return;
  }

  if (n > 8) {
    const residuals = new Int32Array(n - 1);
    let absSum = 0;
    let maxAbs = 0;
    for (let i = 1; i < n; i++) {
      const r = samples[start + i] - samples[start + i - 1];
      residuals[i - 1] = r;
      const ar = r < 0 ? -r : r;
      absSum += ar;
      if (ar > maxAbs) maxAbs = ar;
    }

    const avg = absSum / (n - 1);
    let k = 0;
    while (1 << k < avg && k < 14) k++;
    while (k < 14 && ((maxAbs << 1) >>> k) > 256) k++;

    let estBits = 8 + 16 + 6 + 4;
    let safeForRice = true;
    for (let i = 0; i < residuals.length; i++) {
      const r = residuals[i];
      const mapped = r >= 0 ? r << 1 : (-r << 1) - 1;
      const q = mapped >>> k;
      if (q > 512) {
        safeForRice = false;
        break;
      }
      estBits += q + 1 + k;
    }

    if (safeForRice && estBits < 8 + n * 16) {
      bw.writeBits(0, 1);
      bw.writeBits(9, 6); // FIXED order 1 (001001)
      bw.writeBits(0, 1);
      bw.writeSigned(first, 16);
      bw.writeBits(0, 2); // Rice 4-bit
      bw.writeBits(0, 4); // Partition order 0
      bw.writeBits(k, 4);
      for (let i = 0; i < residuals.length; i++) {
        const r = residuals[i];
        const mapped = r >= 0 ? r << 1 : (-r << 1) - 1;
        const q = mapped >>> k;
        const rem = mapped & ((1 << k) - 1);
        bw.writeUnary(q);
        if (k > 0) bw.writeBits(rem, k);
      }
      return;
    }
  }

  // Bit-exact Verbatim fallback
  bw.writeBits(0, 1);
  bw.writeBits(1, 6); // VERBATIM
  bw.writeBits(0, 1);
  for (let i = 0; i < n; i++) {
    bw.writeSigned(samples[start + i], 16);
  }
}

function buildFlacMetadataHeader(isLast: boolean, blockType: number, length: number): Uint8Array {
  return new Uint8Array([
    (isLast ? 0x80 : 0x00) | (blockType & 0x7f),
    (length >>> 16) & 0xff,
    (length >>> 8) & 0xff,
    length & 0xff,
  ]);
}

function buildFlacVorbisCommentBlock(track: Track): Uint8Array {
  const fullArtist = formatArtistList([track.artist]) || track.artist || 'Unknown Artist';
  const fullAlbumArtist = formatArtistList([track.albumArtist || '']) || fullArtist;
  const vendor = textEncoder.encode('Dreamly5 FLAC Lossless');

  const comments: string[] = [
    `TITLE=${formatBrandedTrackTitle(track.title)}`,
    `ARTIST=${fullArtist}`,
    `ALBUMARTIST=${fullAlbumArtist}`,
    `ALBUM=${track.album || track.title || 'Single'}`,
    'ENCODER=Dreamly5 Lossless Engine',
  ];

  const yearMatch = (track.year || track.releaseDate || '').match(/(19|20)\d{2}/);
  if (yearMatch) comments.push(`DATE=${yearMatch[0]}`);
  if (track.copyright?.trim()) comments.push(`COPYRIGHT=${track.copyright.trim()}`);
  if (track.label?.trim()) comments.push(`ORGANIZATION=${track.label.trim()}`);

  const parts: Uint8Array[] = [u32le(vendor.length), vendor, u32le(comments.length)];
  for (const c of comments) {
    const encoded = textEncoder.encode(c);
    parts.push(u32le(encoded.length), encoded);
  }
  return concatUint8(parts);
}

function buildFlacPictureBlock(cover: CoverImageAsset): Uint8Array {
  const mimeBytes = textEncoder.encode(cover.mime);
  const descBytes = textEncoder.encode('Cover');
  const imgBytes = new Uint8Array(cover.buffer);
  return concatUint8([
    u32be(3), // Front cover
    u32be(mimeBytes.length),
    mimeBytes,
    u32be(descBytes.length),
    descBytes,
    u32be(cover.width || 500),
    u32be(cover.height || 500),
    u32be(24),
    u32be(0),
    u32be(imgBytes.length),
    imgBytes,
  ]);
}

function fourCC(type: string): Uint8Array {
  const out = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    out[i] = i < type.length ? type.charCodeAt(i) & 0xff : 0x20;
  }
  return out;
}

function buildMp4Atom(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concatUint8(parts);
  const hdr = concatUint8([u32be(body.length + 8), fourCC(type)]);
  return concatUint8([hdr, body]);
}

function buildMp4FullAtom(type: string, versionFlags: number, ...parts: Uint8Array[]): Uint8Array {
  return buildMp4Atom(type, u32be(versionFlags), ...parts);
}

function buildItunesTextAtom(tag: string, value: string): Uint8Array {
  const textBytes = textEncoder.encode(value);
  const dataAtom = buildMp4Atom('data', u32be(1), u32be(0), textBytes);
  return buildMp4Atom(tag, dataAtom);
}

function buildItunesCoverAtom(cover: CoverImageAsset): Uint8Array {
  const typeFlag = cover.mime === 'image/png' ? 14 : 13;
  const imgBytes = new Uint8Array(cover.buffer);
  const dataAtom = buildMp4Atom('data', u32be(typeFlag), u32be(0), imgBytes);
  return buildMp4Atom('covr', dataAtom);
}

function encodeAlacFrame(
  left: Int16Array,
  right: Int16Array | undefined,
  start: number,
  count: number
): Uint8Array {
  const bw = new MsbBitWriter();
  const isStereo = Boolean(right);
  bw.writeBits(isStereo ? 1 : 0, 3); // ID_CPE = 1, ID_SCE = 0
  bw.writeBits(0, 4); // instance tag
  bw.writeBits(0, 12); // unused
  const hasSize = count !== DEFAULT_BLOCK_SIZE ? 1 : 0;
  bw.writeBits(hasSize, 1);
  bw.writeBits(0, 2); // uncompressed bytes = 0
  bw.writeBits(1, 1); // isNotCompressed = 1 (bit-exact lossless verbatim)
  if (hasSize) {
    bw.writeBits((count >>> 16) & 0xffff, 16);
    bw.writeBits(count & 0xffff, 16);
  }
  for (let i = 0; i < count; i++) {
    bw.writeSigned(left[start + i], 16);
    if (right) bw.writeSigned(right[start + i], 16);
  }
  bw.writeBits(7, 3); // ID_END
  return bw.flush();
}

export async function buildLosslessWithCoverArt(
  audioBlob: Blob,
  track: Track,
  format: 'flac' | 'alac',
  onEncodeProgress?: (pct: number) => void,
  onTaggingStart?: () => void
): Promise<{ blob: Blob; ext: 'flac' | 'm4a'; hasCover: boolean }> {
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
    throw new Error('AudioContext decoding is unavailable in this browser.');
  }

  const ctx = new AudioCtx();
  try {
    const rawBuffer = await audioBlob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(rawBuffer);
    const channels = Math.min(2, audioBuffer.numberOfChannels || 1);
    const sampleRate = audioBuffer.sampleRate || 44100;
    const totalSamples = audioBuffer.length;

    const leftPcm = floatToInt16Array(audioBuffer.getChannelData(0));
    const rightPcm =
      channels > 1 ? floatToInt16Array(audioBuffer.getChannelData(1)) : undefined;

    if (format === 'flac') {
      const chunks: Uint8Array[] = [];
      let frameIdx = 0;
      const { code: srCode, extraBytes: srExtra } = getFlacSampleRateCode(sampleRate);
      const channelAssignment = channels === 2 ? 1 : 0;

      for (let off = 0; off < totalSamples; off += DEFAULT_BLOCK_SIZE) {
        const n = Math.min(DEFAULT_BLOCK_SIZE, totalSamples - off);
        const blockCode = n === DEFAULT_BLOCK_SIZE ? 0x0c : 0x07;
        const hdr: number[] = [
          0xff,
          0xf8,
          (blockCode << 4) | srCode,
          (channelAssignment << 4) | (4 << 1), // 16-bit
          ...encodeFlacUtf8Number(frameIdx),
        ];
        if (blockCode === 0x07) {
          hdr.push(((n - 1) >>> 8) & 0xff, (n - 1) & 0xff);
        }
        if (srExtra.length > 0) {
          hdr.push(...srExtra);
        }
        hdr.push(crc8Flac(hdr));

        const bw = new MsbBitWriter();
        writeFlacSubframe(bw, leftPcm, off, n);
        if (rightPcm) writeFlacSubframe(bw, rightPcm, off, n);
        const subBytes = bw.flush();

        const frameNoCrc = concatUint8([new Uint8Array(hdr), subBytes]);
        const c16 = crc16Flac(frameNoCrc);
        chunks.push(frameNoCrc, u16be(c16));
        frameIdx++;

        if (frameIdx % 25 === 0) {
          onEncodeProgress?.(Math.min(99, Math.round(((off + n) / totalSamples) * 100)));
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      onEncodeProgress?.(100);
      onTaggingStart?.();

      const coverAsset = await coverPromise;
      const hasCover = Boolean(coverAsset && coverAsset.buffer.byteLength > 0);

      // Build STREAMINFO (34 bytes)
      const streamInfo = new Uint8Array(34);
      const siView = new DataView(streamInfo.buffer);
      siView.setUint16(0, DEFAULT_BLOCK_SIZE, false);
      siView.setUint16(2, DEFAULT_BLOCK_SIZE, false);
      const packed =
        (BigInt(sampleRate) << 44n) |
        (BigInt(channels - 1) << 41n) |
        (BigInt(16 - 1) << 36n) |
        BigInt(totalSamples);
      siView.setBigUint64(10, packed, false);

      const vorbisBlock = buildFlacVorbisCommentBlock(track);
      const headerParts: Uint8Array[] = [
        textEncoder.encode('fLaC'),
        buildFlacMetadataHeader(false, 0, streamInfo.length),
        streamInfo,
        buildFlacMetadataHeader(!hasCover, 4, vorbisBlock.length),
        vorbisBlock,
      ];

      if (hasCover && coverAsset) {
        const picBlock = buildFlacPictureBlock(coverAsset);
        headerParts.push(buildFlacMetadataHeader(true, 6, picBlock.length), picBlock);
      }

      const blobParts: BlobPart[] = [...headerParts, ...chunks].map(
        (u) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer
      );
      return {
        blob: new Blob(blobParts, { type: 'audio/flac' }),
        ext: 'flac',
        hasCover,
      };
    }

    // --- ALAC (.m4a) Lossless Encoding ---
    const packets: Uint8Array[] = [];
    const sampleCounts: number[] = [];
    let maxFrameBytes = 0;
    let totalMdatBytes = 0;

    for (let off = 0, idx = 0; off < totalSamples; off += DEFAULT_BLOCK_SIZE, idx++) {
      const n = Math.min(DEFAULT_BLOCK_SIZE, totalSamples - off);
      const pkt = encodeAlacFrame(leftPcm, rightPcm, off, n);
      packets.push(pkt);
      sampleCounts.push(n);
      if (pkt.length > maxFrameBytes) maxFrameBytes = pkt.length;
      totalMdatBytes += pkt.length;

      if (idx % 25 === 0) {
        onEncodeProgress?.(Math.min(99, Math.round(((off + n) / totalSamples) * 100)));
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    onEncodeProgress?.(100);
    onTaggingStart?.();

    const coverAsset = await coverPromise;
    const hasCover = Boolean(coverAsset && coverAsset.buffer.byteLength > 0);
    const avgBitRate = totalSamples > 0 ? Math.round((totalMdatBytes * 8 * sampleRate) / totalSamples) : 0;

    const alacMagic = buildMp4FullAtom(
      'alac',
      0,
      u32be(DEFAULT_BLOCK_SIZE),
      new Uint8Array([0, 16, 40, 10, 14, channels]),
      u16be(255),
      u32be(maxFrameBytes),
      u32be(avgBitRate),
      u32be(sampleRate)
    );

    const stsdEntryHeader = concatUint8([
      u32be(36 + alacMagic.length),
      textEncoder.encode('alac'),
      new Uint8Array(6),
      u16be(1),
      new Uint8Array(8),
      u16be(channels),
      u16be(16),
      new Uint8Array(4),
      u32be((sampleRate << 16) >>> 0),
      alacMagic,
    ]);

    const stsd = buildMp4FullAtom('stsd', 0, u32be(1), stsdEntryHeader);
    const lastCount = sampleCounts[sampleCounts.length - 1] ?? DEFAULT_BLOCK_SIZE;
    const sttsParts: Uint8Array[] =
      sampleCounts.length === 1
        ? [u32be(1), u32be(1), u32be(lastCount)]
        : lastCount === DEFAULT_BLOCK_SIZE
        ? [u32be(1), u32be(sampleCounts.length), u32be(DEFAULT_BLOCK_SIZE)]
        : [
            u32be(2),
            u32be(sampleCounts.length - 1),
            u32be(DEFAULT_BLOCK_SIZE),
            u32be(1),
            u32be(lastCount),
          ];
    const stts = buildMp4FullAtom('stts', 0, ...sttsParts);
    const stsc = buildMp4FullAtom('stsc', 0, u32be(1), u32be(1), u32be(packets.length), u32be(1));
    const stsz = buildMp4FullAtom(
      'stsz',
      0,
      u32be(0),
      u32be(packets.length),
      ...packets.map((p) => u32be(p.length))
    );

    const fullArtist = formatArtistList([track.artist]) || track.artist || 'Unknown Artist';
    const fullAlbumArtist = formatArtistList([track.albumArtist || '']) || fullArtist;
    const ilstChildren: Uint8Array[] = [
      buildItunesTextAtom('\u00a9nam', formatBrandedTrackTitle(track.title)),
      buildItunesTextAtom('\u00a9ART', fullArtist),
      buildItunesTextAtom('aART', fullAlbumArtist),
      buildItunesTextAtom('\u00a9alb', track.album || track.title || 'Single'),
      buildItunesTextAtom('\u00a9too', 'Dreamly5 ALAC Lossless'),
    ];
    const yearMatch = (track.year || track.releaseDate || '').match(/(19|20)\d{2}/);
    if (yearMatch) ilstChildren.push(buildItunesTextAtom('\u00a9day', yearMatch[0]));
    if (track.copyright?.trim()) ilstChildren.push(buildItunesTextAtom('cprt', track.copyright.trim()));
    if (hasCover && coverAsset) ilstChildren.push(buildItunesCoverAtom(coverAsset));

    const ilst = buildMp4Atom('ilst', ...ilstChildren);
    const metaHdlr = buildMp4FullAtom(
      'hdlr',
      0,
      new Uint8Array(4),
      textEncoder.encode('mdir'),
      textEncoder.encode('appl'),
      new Uint8Array(9)
    );
    const metaAtom = buildMp4FullAtom('meta', 0, metaHdlr, ilst);
    const udta = buildMp4Atom('udta', metaAtom);

    const buildMoov = (chunkOffset: number) => {
      const stco = buildMp4FullAtom('stco', 0, u32be(1), u32be(chunkOffset));
      const stbl = buildMp4Atom('stbl', stsd, stts, stsc, stsz, stco);
      const dinf = buildMp4Atom('dinf', buildMp4FullAtom('dref', 0, u32be(1), buildMp4FullAtom('url ', 1)));
      const minf = buildMp4Atom('minf', buildMp4FullAtom('smhd', 0, new Uint8Array(4)), dinf, stbl);
      const mdhd = buildMp4FullAtom(
        'mdhd',
        0,
        u32be(0),
        u32be(0),
        u32be(sampleRate),
        u32be(totalSamples),
        u16be(0x55c4),
        u16be(0)
      );
      const hdlr = buildMp4FullAtom(
        'hdlr',
        0,
        new Uint8Array(4),
        textEncoder.encode('soun'),
        new Uint8Array(12),
        textEncoder.encode('SoundHandler\0')
      );
      const mdia = buildMp4Atom('mdia', mdhd, hdlr, minf);
      const tkhd = buildMp4FullAtom(
        'tkhd',
        7,
        u32be(0),
        u32be(0),
        u32be(1),
        u32be(0),
        u32be(totalSamples),
        new Uint8Array(8),
        u16be(0),
        u16be(0),
        u16be(0x0100),
        u16be(0),
        u32be(0x00010000),
        u32be(0),
        u32be(0),
        u32be(0),
        u32be(0x00010000),
        u32be(0),
        u32be(0),
        u32be(0),
        u32be(0x40000000),
        u32be(0),
        u32be(0)
      );
      const trak = buildMp4Atom('trak', tkhd, mdia);
      const mvhd = buildMp4FullAtom(
        'mvhd',
        0,
        u32be(0),
        u32be(0),
        u32be(sampleRate),
        u32be(totalSamples),
        u32be(0x00010000),
        u16be(0x0100),
        new Uint8Array(10),
        u32be(0x00010000),
        u32be(0),
        u32be(0),
        u32be(0),
        u32be(0x00010000),
        u32be(0),
        u32be(0),
        u32be(0),
        u32be(0x40000000),
        new Uint8Array(24),
        u32be(2)
      );
      return buildMp4Atom('moov', mvhd, trak, udta);
    };

    const ftyp = buildMp4Atom(
      'ftyp',
      textEncoder.encode('M4A '),
      u32be(0),
      textEncoder.encode('M4A '),
      textEncoder.encode('mp42'),
      textEncoder.encode('isom'),
      new Uint8Array(4)
    );
    const dummyMoov = buildMoov(0);
    const mdatDataOffset = ftyp.length + dummyMoov.length + 8;
    const realMoov = buildMoov(mdatDataOffset);
    const mdatHeader = concatUint8([u32be(totalMdatBytes + 8), textEncoder.encode('mdat')]);

    const blobParts: BlobPart[] = [ftyp, realMoov, mdatHeader, ...packets].map(
      (u) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer
    );
    return {
      blob: new Blob(blobParts, { type: 'audio/mp4' }),
      ext: 'm4a',
      hasCover,
    };
  } finally {
    ctx.close().catch(() => {});
  }
}
