import { DownloadStat, StreamingQuality, Track } from '../types/music';
import { formatArtistList, getBestStreamUrl } from './musicApi';
import { buildMp3WithCoverArt, formatBrandedTrackTitle } from './mp3Exporter';

const DB_NAME = 'dreamly5_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

export interface OfflineRecord {
  id: string;
  track: Track;
  blob: Blob;
  sizeBytes: number;
  cachedAt: number;
  quality: string;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllOfflineTracks(): Promise<OfflineRecord[]> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OfflineRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getOfflineTrackRecord(trackId: string): Promise<OfflineRecord | null> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(trackId);
      req.onsuccess = () => resolve((req.result as OfflineRecord | undefined) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function getOfflineTrackBlobUrl(trackId: string): Promise<string | null> {
  const rec = await getOfflineTrackRecord(trackId);
  return rec?.blob ? URL.createObjectURL(rec.blob) : null;
}

async function fetchBlobWithStats(
  url: string,
  track: Track,
  onStats?: (stat: DownloadStat) => void
): Promise<{ blob: Blob; speedBps: number; elapsedSec: number }> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Download failed (${response.status})`);
  }

  const headerSize = Number(response.headers.get('content-length')) || 0;
  const startMs = performance.now();

  if (!response.body?.getReader) {
    const blob = await response.blob();
    const elapsedSec = Math.max(0.05, (performance.now() - startMs) / 1000);
    const fileSizeBits = blob.size * 8;
    const speedBps = fileSizeBits / elapsedSec;
    onStats?.({
      trackId: track.id,
      track,
      phase: 'fetching',
      loadedBytes: blob.size,
      totalBytes: blob.size,
      fileSizeBits,
      speedBps,
      downloadTimeSec: speedBps > 0 ? fileSizeBits / speedBps : null,
      remainingTimeSec: 0,
      progressPct: 100,
      elapsedSec,
      hasCover: Boolean(track.artwork),
    });
    return { blob, speedBps, elapsedSec };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;
  let lastEmitMs = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loadedBytes += value.byteLength;

      const nowMs = performance.now();
      if (nowMs - lastEmitMs >= 100) {
        lastEmitMs = nowMs;
        const elapsedSec = Math.max(0.05, (nowMs - startMs) / 1000);
        const effectiveTotalBytes = headerSize > 0 ? headerSize : loadedBytes;
        const fileSizeBits = effectiveTotalBytes * 8;
        const speedBps = (loadedBytes * 8) / elapsedSec;
        const downloadTimeSec = speedBps > 0 ? fileSizeBits / speedBps : null;
        const remainingBits = Math.max(0, effectiveTotalBytes - loadedBytes) * 8;
        const remainingTimeSec = headerSize > 0 && speedBps > 0 ? remainingBits / speedBps : null;
        const progressPct =
          headerSize > 0 ? Math.min(99, Math.round((loadedBytes / headerSize) * 100)) : 50;

        onStats?.({
          trackId: track.id,
          track,
          phase: 'fetching',
          loadedBytes,
          totalBytes: effectiveTotalBytes,
          fileSizeBits,
          speedBps,
          downloadTimeSec,
          remainingTimeSec,
          progressPct,
          elapsedSec,
          hasCover: Boolean(track.artwork),
        });
      }
    }
  }

  const totalSize = loadedBytes;
  const merged = new Uint8Array(totalSize);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }

  const mime = response.headers.get('content-type') || 'audio/mp4';
  const blob = new Blob([merged], { type: mime });
  const elapsedSec = Math.max(0.05, (performance.now() - startMs) / 1000);
  const fileSizeBits = blob.size * 8;
  const speedBps = fileSizeBits / elapsedSec;

  onStats?.({
    trackId: track.id,
    track,
    phase: 'fetching',
    loadedBytes: blob.size,
    totalBytes: blob.size,
    fileSizeBits,
    speedBps,
    downloadTimeSec: speedBps > 0 ? fileSizeBits / speedBps : null,
    remainingTimeSec: 0,
    progressPct: 100,
    elapsedSec,
    hasCover: Boolean(track.artwork),
  });

  return { blob, speedBps, elapsedSec };
}

export async function saveTrackOffline(
  track: Track,
  quality: StreamingQuality,
  triggerBrowserDownload = false,
  onStats?: (stat: DownloadStat) => void
): Promise<OfflineRecord> {
  let record = await getOfflineTrackRecord(track.id);
  let measuredSpeedBps = 0;
  let measuredElapsedSec = 0;

  const normalizedTrack: Track = {
    ...track,
    artist: formatArtistList([track.artist]) || track.artist,
    albumArtist: formatArtistList([track.albumArtist || track.artist]) || track.artist,
  };

  if (!record?.blob) {
    const url = getBestStreamUrl(normalizedTrack, quality);
    if (!url) {
      throw new Error('No downloadable stream URL found for this track.');
    }

    const fetched = await fetchBlobWithStats(url, normalizedTrack, onStats);
    measuredSpeedBps = fetched.speedBps;
    measuredElapsedSec = fetched.elapsedSec;

    record = {
      id: normalizedTrack.id,
      track: normalizedTrack,
      blob: fetched.blob,
      sizeBytes: fetched.blob.size,
      cachedAt: Date.now(),
      quality: quality === 'lossless' ? '320kbps Master' : quality,
    };

    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record!);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } else {
    // Keep enriched metadata synchronized in offline cache
    record = { ...record, track: normalizedTrack };
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record!);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  if (triggerBrowserDownload) {
    const exportStartMs = performance.now();
    const rawSizeBits = record.blob.size * 8;
    if (measuredSpeedBps <= 0) {
      const conn = (navigator as unknown as { connection?: { downlink?: number } }).connection;
      const downlinkMbps = conn?.downlink && conn.downlink > 0 ? conn.downlink : 25;
      measuredSpeedBps = downlinkMbps * 1_000_000;
    }

    const exported = await buildMp3WithCoverArt(
      record.blob,
      normalizedTrack,
      quality,
      (encodePct) => {
        onStats?.({
          trackId: normalizedTrack.id,
          track: normalizedTrack,
          phase: 'encoding',
          loadedBytes: record!.blob.size,
          totalBytes: record!.blob.size,
          fileSizeBits: rawSizeBits,
          speedBps: measuredSpeedBps,
          downloadTimeSec: measuredSpeedBps > 0 ? rawSizeBits / measuredSpeedBps : null,
          remainingTimeSec: 0,
          progressPct: encodePct,
          elapsedSec: measuredElapsedSec,
          hasCover: Boolean(normalizedTrack.artwork),
        });
      },
      () => {
        onStats?.({
          trackId: normalizedTrack.id,
          track: normalizedTrack,
          phase: 'tagging',
          loadedBytes: record!.blob.size,
          totalBytes: record!.blob.size,
          fileSizeBits: rawSizeBits,
          speedBps: measuredSpeedBps,
          downloadTimeSec: measuredSpeedBps > 0 ? rawSizeBits / measuredSpeedBps : null,
          remainingTimeSec: 0,
          progressPct: 99,
          elapsedSec: measuredElapsedSec,
          hasCover: Boolean(normalizedTrack.artwork),
        });
      }
    );

    const safeArtist = formatArtistList([normalizedTrack.artist]) || normalizedTrack.artist;
    const brandedTitle = formatBrandedTrackTitle(normalizedTrack.title);
    const safeName = `${brandedTitle} - ${safeArtist}`
      .replace(/[\\/:*?"<>|]/g, '')
      .slice(0, 110);
    const fileName = `${safeName}.${exported.ext}`;

    const finalBytes = exported.blob.size;
    const finalBits = finalBytes * 8;
    const totalElapsed = measuredElapsedSec > 0
      ? measuredElapsedSec
      : Math.max(0.05, (performance.now() - exportStartMs) / 1000);
    const finalSpeedBps = measuredSpeedBps > 0 ? measuredSpeedBps : finalBits / totalElapsed;
    const calculatedDownloadTimeSec = finalSpeedBps > 0 ? finalBits / finalSpeedBps : null;

    const objectUrl = URL.createObjectURL(exported.blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);

    onStats?.({
      trackId: normalizedTrack.id,
      track: normalizedTrack,
      phase: 'complete',
      loadedBytes: finalBytes,
      totalBytes: finalBytes,
      fileSizeBits: finalBits,
      speedBps: finalSpeedBps,
      downloadTimeSec: calculatedDownloadTimeSec,
      remainingTimeSec: 0,
      progressPct: 100,
      elapsedSec: totalElapsed,
      hasCover: exported.hasCover,
      fileName,
    });
  }

  return record;
}

export async function importLocalLosslessFile(file: File): Promise<OfflineRecord> {
  const id = `local_${file.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${file.size}`;
  const cleanName = file.name.replace(/\.[^/.]+$/, '');
  const parts = cleanName.split(' - ');
  const ext = file.name.split('.').pop()?.toUpperCase() || 'LOSSLESS';
  const parsedArtist = parts.length > 1 ? formatArtistList([parts[0]]) || 'Local Studio File' : 'Local Studio File';

  const track: Track = {
    id,
    title: parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleanName,
    artist: parsedArtist,
    albumArtist: parsedArtist,
    album: `Local ${ext} Master`,
    language: 'lossless',
    duration: 0,
    artwork: '/src/assets/images/playlist_lossless_master_1797011916630.jpg',
    isLocal: true,
    localFormat: ext,
    streamUrls: {},
  };

  const record: OfflineRecord = {
    id,
    track,
    blob: file,
    sizeBytes: file.size,
    cachedAt: Date.now(),
    quality: `${ext} Lossless`,
  };

  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return record;
}

export async function removeOfflineTrack(trackId: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
