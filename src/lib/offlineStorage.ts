import { StreamingQuality, Track } from '../types/music';
import { getBestStreamUrl } from './musicApi';
import { buildMp3WithCoverArt } from './mp3Exporter';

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

export async function saveTrackOffline(
  track: Track,
  quality: StreamingQuality,
  triggerBrowserDownload = false
): Promise<OfflineRecord> {
  let record = await getOfflineTrackRecord(track.id);

  if (!record?.blob) {
    const url = getBestStreamUrl(track, quality);
    if (!url) {
      throw new Error('No downloadable stream URL found for this track.');
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Download failed (${response.status})`);
    }
    const blob = await response.blob();
    record = {
      id: track.id,
      track,
      blob,
      sizeBytes: blob.size,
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
  }

  if (triggerBrowserDownload) {
    const exported = await buildMp3WithCoverArt(record.blob, track, quality);
    const safeName = `${track.title} - ${track.artist}`.replace(/[\\/:*?"<>|]/g, '').slice(0, 80);
    const objectUrl = URL.createObjectURL(exported.blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = `${safeName}.${exported.ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
  }

  return record;
}

export async function importLocalLosslessFile(file: File): Promise<OfflineRecord> {
  const id = `local_${file.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${file.size}`;
  const cleanName = file.name.replace(/\.[^/.]+$/, '');
  const parts = cleanName.split(' - ');
  const ext = file.name.split('.').pop()?.toUpperCase() || 'LOSSLESS';

  const track: Track = {
    id,
    title: parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleanName,
    artist: parts.length > 1 ? parts[0].trim() : 'Local Studio File',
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
