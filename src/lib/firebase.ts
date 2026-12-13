import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  writeBatch,
  Unsubscribe,
  Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { DownloadQuality, Track, UserPlaylist, UserSettings, VideoQuality } from '../types/music';
import { DEFAULT_SETTINGS } from './constants';

const VALID_DOWNLOAD_QUALITIES: ReadonlyArray<DownloadQuality> = [
  'flac',
  'alac',
  'mp3-320',
  'mp3-256',
  'mp3-192',
  'mp3-128',
  'mp3-96',
];

const VALID_VIDEO_QUALITIES: ReadonlyArray<VideoQuality> = [
  'auto',
  '2160p',
  '1440p',
  '1080p',
  '720p',
  '480p',
  '360p',
];

function normalizeDownloadQuality(val: unknown, fallback: DownloadQuality): DownloadQuality {
  return typeof val === 'string' && VALID_DOWNLOAD_QUALITIES.includes(val as DownloadQuality)
    ? (val as DownloadQuality)
    : fallback;
}

function normalizeVideoQuality(val: unknown, fallback: VideoQuality): VideoQuality {
  return typeof val === 'string' && VALID_VIDEO_QUALITIES.includes(val as VideoQuality)
    ? (val as VideoQuality)
    : fallback;
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface GoogleAuthFeedback {
  code: string;
  message: string;
  hostname: string;
  isUnauthorizedDomain: boolean;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `item_${Date.now()}`;
}

function clampStr(val: string | undefined | null, max: number, fallback = ''): string {
  const trimmed = (val ?? '').trim();
  return (trimmed || fallback).slice(0, max);
}

function normalizeEqBands(bands: unknown): number[] {
  const arr = Array.isArray(bands) ? bands : [];
  return Array.from({ length: 10 }, (_, idx) => {
    const n = Number(arr[idx]);
    return Number.isFinite(n) ? Math.max(-12, Math.min(12, n)) : 0;
  });
}

function toMillis(ts: unknown): number {
  if (!ts) return 0;
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'number') return ts;
  return 0;
}

function trackToPayload(uid: string, track: Track) {
  const safeId = sanitizeId(track.id);
  return {
    id: safeId,
    ownerId: uid,
    title: clampStr(track.title, 200, 'Untitled Track'),
    artist: clampStr(track.artist, 200, 'Unknown Artist'),
    album: clampStr(track.album, 200, ''),
    language: clampStr(track.language, 40, 'unknown'),
    duration: Math.max(0, Math.min(86400, Math.round(Number(track.duration) || 0))),
    artwork: clampStr(track.artwork, 600, ''),
    streamUrl320: clampStr(track.streamUrls['320kbps'], 600, ''),
    streamUrl160: clampStr(track.streamUrls['160kbps'], 600, ''),
    streamUrl96: clampStr(track.streamUrls['96kbps'], 600, ''),
    streamUrl48: clampStr(track.streamUrls['48kbps'], 600, ''),
    syncedAt: serverTimestamp(),
  };
}

function docToTrack(data: Record<string, unknown>): Track {
  return {
    id: String(data.id || ''),
    title: String(data.title || 'Untitled'),
    artist: String(data.artist || 'Unknown Artist'),
    album: String(data.album || ''),
    language: String(data.language || 'english'),
    duration: Number(data.duration || 0),
    artwork: String(data.artwork || ''),
    streamUrls: {
      '320kbps': data.streamUrl320 ? String(data.streamUrl320) : undefined,
      '160kbps': data.streamUrl160 ? String(data.streamUrl160) : undefined,
      '96kbps': data.streamUrl96 ? String(data.streamUrl96) : undefined,
      '48kbps': data.streamUrl48 ? String(data.streamUrl48) : undefined,
    },
  };
}

function isStandaloneWindow(): boolean {
  try {
    return typeof window !== 'undefined' && window.self === window.top;
  } catch {
    return false;
  }
}

export function formatAuthFeedback(error: unknown): GoogleAuthFeedback {
  const errObj = error as { code?: string; message?: string };
  const code = errObj?.code || 'auth/unknown';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';

  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      hostname,
      isUnauthorizedDomain: true,
      message: `Domain "${hostname}" is not authorized in Firebase Authentication. Add "${hostname}" in Firebase Console → Authentication → Settings → Authorized domains.`,
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      code,
      hostname,
      isUnauthorizedDomain: false,
      message: 'Browser blocked the Google sign-in popup. Allow popups for this site and try again.',
    };
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      code,
      hostname,
      isUnauthorizedDomain: false,
      message: 'Google sign-in popup was closed before completing.',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code,
      hostname,
      isUnauthorizedDomain: false,
      message: 'Network error contacting Google Auth. Check your internet connection or VPN.',
    };
  }

  return {
    code,
    hostname,
    isUnauthorizedDomain: false,
    message: errObj?.message || 'Unable to connect Google Account.',
  };
}

export async function initAuthPersistenceAndRedirect(): Promise<User | null> {
  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch {
    try {
      await setPersistence(auth, browserSessionPersistence);
    } catch {
      // Ignore persistence fallback restrictions in private browsing
    }
  }

  try {
    const redirectResult = await getRedirectResult(auth);
    return redirectResult?.user || null;
  } catch (err) {
    throw err;
  }
}

export async function signInWithGoogle(): Promise<User | 'redirect'> {
  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch {
    // Ignore if browser restricts local storage persistence
  }

  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (
      isStandaloneWindow() &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, googleProvider);
      return 'redirect';
    }
    throw err;
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(cb: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, cb);
}

function mapCloudDocToSettings(data: Record<string, unknown>, fallback: UserSettings): UserSettings {
  const cf = Number(data.crossfadeSeconds);
  return {
    ...DEFAULT_SETTINGS,
    ...fallback,
    themeAccent: (data.themeAccent as UserSettings['themeAccent']) || fallback.themeAccent,
    glassAppearance: (data.glassAppearance as UserSettings['glassAppearance']) || fallback.glassAppearance,
    streamingQuality: (data.streamingQuality as UserSettings['streamingQuality']) || fallback.streamingQuality,
    downloadQuality: normalizeDownloadQuality(
      data.downloadQuality,
      fallback.downloadQuality || DEFAULT_SETTINGS.downloadQuality
    ),
    crossfadeSeconds: Number.isFinite(cf) ? Math.max(0, Math.min(12, cf)) : fallback.crossfadeSeconds,
    interfaceLanguage:
      typeof data.interfaceLanguage === 'string' && data.interfaceLanguage
        ? data.interfaceLanguage
        : fallback.interfaceLanguage,
    musicLanguages:
      Array.isArray(data.musicLanguages) && data.musicLanguages.length > 0
        ? (data.musicLanguages as UserSettings['musicLanguages'])
        : fallback.musicLanguages,
    eqPreset: typeof data.eqPreset === 'string' && data.eqPreset ? data.eqPreset : fallback.eqPreset,
    eqBands:
      Array.isArray(data.eqBands) && data.eqBands.length === 10
        ? normalizeEqBands(data.eqBands)
        : fallback.eqBands,
    notificationsEnabled:
      typeof data.notificationsEnabled === 'boolean'
        ? data.notificationsEnabled
        : fallback.notificationsEnabled,
    autoFullScreen:
      typeof data.autoFullScreen === 'boolean' ? data.autoFullScreen : fallback.autoFullScreen,
    rgbCoverBackground:
      typeof data.rgbCoverBackground === 'boolean'
        ? data.rgbCoverBackground
        : fallback.rgbCoverBackground,
    dolbyEnabled: typeof data.dolbyEnabled === 'boolean' ? data.dolbyEnabled : fallback.dolbyEnabled,
    dolbyAtmosEnabled:
      typeof data.dolbyAtmosEnabled === 'boolean'
        ? data.dolbyAtmosEnabled
        : fallback.dolbyAtmosEnabled,
    spatialAudioEnabled:
      typeof data.spatialAudioEnabled === 'boolean'
        ? data.spatialAudioEnabled
        : fallback.spatialAudioEnabled,
    gaplessEnabled:
      typeof data.gaplessEnabled === 'boolean' ? data.gaplessEnabled : fallback.gaplessEnabled,
    musicVideoModeEnabled:
      typeof data.musicVideoModeEnabled === 'boolean'
        ? data.musicVideoModeEnabled
        : (fallback.musicVideoModeEnabled ?? true),
    defaultVideoQuality: normalizeVideoQuality(
      data.defaultVideoQuality,
      fallback.defaultVideoQuality || DEFAULT_SETTINGS.defaultVideoQuality || 'auto'
    ),
  };
}

export async function ensureUserProfile(user: User, localSettings: UserSettings): Promise<UserSettings | null> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const cf = Number(localSettings.crossfadeSeconds);
    const safeCrossfade = Number.isFinite(cf) ? Math.max(0, Math.min(12, cf)) : 4;

    if (!snap.exists()) {
      await setDoc(ref, {
        uid: sanitizeId(user.uid),
        displayName: clampStr(user.displayName, 120, 'Listener'),
        email: clampStr(user.email, 200, ''),
        photoURL: clampStr(user.photoURL, 600, ''),
        themeAccent: localSettings.themeAccent,
        glassAppearance: localSettings.glassAppearance,
        streamingQuality: localSettings.streamingQuality,
        downloadQuality: normalizeDownloadQuality(
          localSettings.downloadQuality,
          DEFAULT_SETTINGS.downloadQuality
        ),
        crossfadeSeconds: safeCrossfade,
        interfaceLanguage: clampStr(localSettings.interfaceLanguage, 32, 'en'),
        musicLanguages: localSettings.musicLanguages.slice(0, 10),
        eqPreset: clampStr(localSettings.eqPreset, 40, 'flat'),
        eqBands: normalizeEqBands(localSettings.eqBands),
        notificationsEnabled: Boolean(localSettings.notificationsEnabled),
        autoFullScreen: Boolean(localSettings.autoFullScreen),
        rgbCoverBackground: Boolean(localSettings.rgbCoverBackground),
        dolbyEnabled: Boolean(localSettings.dolbyEnabled),
        dolbyAtmosEnabled: Boolean(localSettings.dolbyAtmosEnabled),
        spatialAudioEnabled: Boolean(localSettings.spatialAudioEnabled),
        gaplessEnabled: Boolean(localSettings.gaplessEnabled),
        musicVideoModeEnabled: localSettings.musicVideoModeEnabled ?? true,
        defaultVideoQuality: normalizeVideoQuality(
          localSettings.defaultVideoQuality,
          DEFAULT_SETTINGS.defaultVideoQuality || 'auto'
        ),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return localSettings;
    }
    return mapCloudDocToSettings(snap.data() as Record<string, unknown>, localSettings);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeCloudSettings(
  uid: string,
  fallbackRef: { current: UserSettings },
  onData: (settings: UserSettings) => void
): Unsubscribe {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      onData(mapCloudDocToSettings(snap.data() as Record<string, unknown>, fallbackRef.current));
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveCloudSettings(uid: string, settings: UserSettings): Promise<void> {
  const path = `users/${uid}`;
  const cf = Number(settings.crossfadeSeconds);
  const safeCrossfade = Number.isFinite(cf) ? Math.max(0, Math.min(12, cf)) : 0;

  try {
    const ref = doc(db, 'users', uid);
    await updateDoc(ref, {
      themeAccent: settings.themeAccent,
      glassAppearance: settings.glassAppearance,
      streamingQuality: settings.streamingQuality,
      downloadQuality: normalizeDownloadQuality(
        settings.downloadQuality,
        DEFAULT_SETTINGS.downloadQuality
      ),
      crossfadeSeconds: safeCrossfade,
      interfaceLanguage: clampStr(settings.interfaceLanguage, 32, 'en'),
      musicLanguages: settings.musicLanguages.slice(0, 10),
      eqPreset: clampStr(settings.eqPreset, 40, 'flat'),
      eqBands: normalizeEqBands(settings.eqBands),
      notificationsEnabled: Boolean(settings.notificationsEnabled),
      autoFullScreen: Boolean(settings.autoFullScreen),
      rgbCoverBackground: Boolean(settings.rgbCoverBackground),
      dolbyEnabled: Boolean(settings.dolbyEnabled),
      dolbyAtmosEnabled: Boolean(settings.dolbyAtmosEnabled),
      spatialAudioEnabled: Boolean(settings.spatialAudioEnabled),
      gaplessEnabled: Boolean(settings.gaplessEnabled),
      musicVideoModeEnabled: settings.musicVideoModeEnabled ?? true,
      defaultVideoQuality: normalizeVideoQuality(
        settings.defaultVideoQuality,
        DEFAULT_SETTINGS.defaultVideoQuality || 'auto'
      ),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function mergeLocalLibraryToCloud(
  uid: string,
  localFavorites: Track[],
  localRecents: Track[],
  localPlaylists: UserPlaylist[]
): Promise<number> {
  let uploadedCount = 0;

  const favPath = `users/${uid}/favorites`;
  try {
    const remoteFavSnap = await getDocs(
      query(collection(db, favPath), where('ownerId', '==', uid), limit(100))
    );
    const existingFavIds = new Set(remoteFavSnap.docs.map((d) => d.id));
    const missingFavs = localFavorites
      .filter((t) => !t.isLocal && !existingFavIds.has(sanitizeId(t.id)))
      .slice(0, 50);

    if (missingFavs.length > 0) {
      const batch = writeBatch(db);
      for (const track of missingFavs) {
        const tId = sanitizeId(track.id);
        batch.set(doc(db, favPath, tId), trackToPayload(uid, track));
        uploadedCount += 1;
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, favPath);
  }

  const recPath = `users/${uid}/recentlyPlayed`;
  try {
    const remoteRecSnap = await getDocs(
      query(collection(db, recPath), where('ownerId', '==', uid), limit(50))
    );
    const existingRecIds = new Set(remoteRecSnap.docs.map((d) => d.id));
    const missingRecs = localRecents
      .filter((t) => !t.isLocal && !existingRecIds.has(sanitizeId(t.id)))
      .slice(0, 25);

    if (missingRecs.length > 0) {
      const batch = writeBatch(db);
      for (const track of missingRecs) {
        const tId = sanitizeId(track.id);
        batch.set(doc(db, recPath, tId), trackToPayload(uid, track));
        uploadedCount += 1;
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, recPath);
  }

  const plPath = `users/${uid}/playlists`;
  try {
    const remotePlSnap = await getDocs(
      query(collection(db, plPath), where('ownerId', '==', uid), limit(40))
    );
    const existingPlIds = new Set(remotePlSnap.docs.map((d) => d.id));
    const missingPlaylists = localPlaylists
      .filter((p) => !existingPlIds.has(sanitizeId(p.id)))
      .slice(0, 20);

    for (const pl of missingPlaylists) {
      await createCloudPlaylist(uid, pl);
      uploadedCount += 1;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, plPath);
  }

  return uploadedCount;
}

export function subscribeFavorites(
  uid: string,
  onData: (tracks: Track[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/favorites`;
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return { track: docToTrack(raw), ts: toMillis(raw.syncedAt) };
        })
        .sort((a, b) => b.ts - a.ts)
        .map((item) => item.track);
      onData(sorted);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function toggleCloudFavorite(uid: string, track: Track, isLiked: boolean): Promise<void> {
  const trackId = sanitizeId(track.id);
  const path = `users/${uid}/favorites/${trackId}`;
  try {
    const ref = doc(db, 'users', uid, 'favorites', trackId);
    if (isLiked) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, trackToPayload(uid, track));
    }
  } catch (error) {
    handleFirestoreError(error, isLiked ? OperationType.DELETE : OperationType.WRITE, path);
  }
}

export function subscribeRecentlyPlayed(
  uid: string,
  onData: (tracks: Track[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/recentlyPlayed`;
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return { track: docToTrack(raw), ts: toMillis(raw.syncedAt) };
        })
        .sort((a, b) => b.ts - a.ts)
        .map((item) => item.track);
      onData(sorted);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function recordCloudRecentTrack(uid: string, track: Track): Promise<void> {
  if (track.isLocal) return;
  const trackId = sanitizeId(track.id);
  const path = `users/${uid}/recentlyPlayed/${trackId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'recentlyPlayed', trackId), trackToPayload(uid, track));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribePlaylists(
  uid: string,
  onData: (playlists: UserPlaylist[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/playlists`;
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(40));
  return onSnapshot(
    q,
    async (snap) => {
      const sortedDocs = [...snap.docs].sort(
        (a, b) => toMillis(b.data()?.updatedAt) - toMillis(a.data()?.updatedAt)
      );
      const lists: UserPlaylist[] = [];
      for (const pDoc of sortedDocs) {
        const d = pDoc.data();
        const tracksPath = `users/${uid}/playlists/${pDoc.id}/tracks`;
        let tracks: Track[] = [];
        try {
          const tSnap = await getDocs(
            query(collection(db, tracksPath), where('ownerId', '==', uid), limit(100))
          );
          tracks = tSnap.docs
            .map((t) => {
              const raw = t.data() as Record<string, unknown>;
              return { track: docToTrack(raw), ts: toMillis(raw.syncedAt) };
            })
            .sort((a, b) => a.ts - b.ts)
            .map((item) => item.track);
        } catch (err) {
          onError?.(err);
          handleFirestoreError(err, OperationType.LIST, tracksPath);
        }
        lists.push({
          id: pDoc.id,
          name: String(d.name || 'Playlist'),
          description: String(d.description || ''),
          coverUrl: String(d.coverUrl || ''),
          source: (d.source as UserPlaylist['source']) || 'custom',
          songCount: tracks.length || Number(d.songCount || 0),
          tracks,
          updatedAt: toMillis(d.updatedAt) || Date.now(),
        });
      }
      onData(lists);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createCloudPlaylist(
  uid: string,
  playlist: UserPlaylist
): Promise<void> {
  const playlistId = sanitizeId(playlist.id);
  const path = `users/${uid}/playlists/${playlistId}`;
  try {
    const batch = writeBatch(db);
    const pRef = doc(db, 'users', uid, 'playlists', playlistId);
    const syncableTracks = playlist.tracks.filter((t) => !t.isLocal).slice(0, 100);
    batch.set(pRef, {
      id: playlistId,
      ownerId: uid,
      name: clampStr(playlist.name, 120, 'New Playlist'),
      description: clampStr(playlist.description, 300, ''),
      coverUrl: clampStr(playlist.coverUrl || syncableTracks[0]?.artwork, 600, ''),
      source: playlist.source,
      songCount: syncableTracks.length,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const track of syncableTracks) {
      const tId = sanitizeId(track.id);
      const tRef = doc(db, 'users', uid, 'playlists', playlistId, 'tracks', tId);
      batch.set(tRef, trackToPayload(uid, track));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addTrackToCloudPlaylist(
  uid: string,
  playlist: UserPlaylist,
  track: Track
): Promise<void> {
  if (track.isLocal) return;
  const playlistId = sanitizeId(playlist.id);
  const trackId = sanitizeId(track.id);
  const path = `users/${uid}/playlists/${playlistId}/tracks/${trackId}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'users', uid, 'playlists', playlistId, 'tracks', trackId),
      trackToPayload(uid, track)
    );
    batch.update(doc(db, 'users', uid, 'playlists', playlistId), {
      songCount: Math.min(10000, playlist.tracks.length + 1),
      coverUrl: clampStr(playlist.coverUrl || track.artwork, 600, ''),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeTrackFromCloudPlaylist(
  uid: string,
  playlist: UserPlaylist,
  trackIdRaw: string
): Promise<void> {
  const playlistId = sanitizeId(playlist.id);
  const trackId = sanitizeId(trackIdRaw);
  const path = `users/${uid}/playlists/${playlistId}/tracks/${trackId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'playlists', playlistId, 'tracks', trackId));
    batch.update(doc(db, 'users', uid, 'playlists', playlistId), {
      songCount: Math.max(0, playlist.tracks.length - 1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCloudPlaylist(uid: string, playlistIdRaw: string): Promise<void> {
  const playlistId = sanitizeId(playlistIdRaw);
  const path = `users/${uid}/playlists/${playlistId}`;
  try {
    const tracksSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'playlists', playlistId, 'tracks'),
        where('ownerId', '==', uid),
        limit(100)
      )
    );
    const batch = writeBatch(db);
    tracksSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid, 'playlists', playlistId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
