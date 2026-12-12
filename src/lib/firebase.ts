import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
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
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { Track, UserPlaylist, UserSettings } from '../types/music';
import { DEFAULT_SETTINGS } from './constants';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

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

function clampStr(val: string | undefined, max: number, fallback = ''): string {
  return (val ?? fallback).slice(0, max);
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

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(cb: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, cb);
}

export async function ensureUserProfile(user: User, localSettings: UserSettings): Promise<UserSettings | null> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: sanitizeId(user.uid),
        displayName: clampStr(user.displayName || 'Listener', 120, 'Listener'),
        email: clampStr(user.email || '', 200),
        photoURL: clampStr(user.photoURL || '', 600),
        themeAccent: localSettings.themeAccent,
        glassAppearance: localSettings.glassAppearance,
        streamingQuality: localSettings.streamingQuality,
        crossfadeSeconds: Math.max(0, Math.min(12, Number(localSettings.crossfadeSeconds) || 4)),
        interfaceLanguage: clampStr(localSettings.interfaceLanguage, 32, 'en'),
        musicLanguages: localSettings.musicLanguages.slice(0, 10),
        eqPreset: clampStr(localSettings.eqPreset, 40, 'flat'),
        eqBands: localSettings.eqBands.slice(0, 10).map((n) => Number(n) || 0),
        notificationsEnabled: Boolean(localSettings.notificationsEnabled),
        autoFullScreen: Boolean(localSettings.autoFullScreen),
        rgbCoverBackground: Boolean(localSettings.rgbCoverBackground),
        dolbyEnabled: Boolean(localSettings.dolbyEnabled),
        dolbyAtmosEnabled: Boolean(localSettings.dolbyAtmosEnabled),
        spatialAudioEnabled: Boolean(localSettings.spatialAudioEnabled),
        gaplessEnabled: Boolean(localSettings.gaplessEnabled),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return localSettings;
    }
    const data = snap.data();
    return {
      ...DEFAULT_SETTINGS,
      ...localSettings,
      themeAccent: data.themeAccent || localSettings.themeAccent,
      glassAppearance: data.glassAppearance || localSettings.glassAppearance,
      streamingQuality: data.streamingQuality || localSettings.streamingQuality,
      crossfadeSeconds: typeof data.crossfadeSeconds === 'number' ? data.crossfadeSeconds : localSettings.crossfadeSeconds,
      interfaceLanguage: data.interfaceLanguage || localSettings.interfaceLanguage,
      musicLanguages: Array.isArray(data.musicLanguages) ? data.musicLanguages : localSettings.musicLanguages,
      eqPreset: data.eqPreset || localSettings.eqPreset,
      eqBands: Array.isArray(data.eqBands) && data.eqBands.length === 10 ? data.eqBands : localSettings.eqBands,
      notificationsEnabled: typeof data.notificationsEnabled === 'boolean' ? data.notificationsEnabled : localSettings.notificationsEnabled,
      autoFullScreen: typeof data.autoFullScreen === 'boolean' ? data.autoFullScreen : localSettings.autoFullScreen,
      rgbCoverBackground: typeof data.rgbCoverBackground === 'boolean' ? data.rgbCoverBackground : localSettings.rgbCoverBackground,
      dolbyEnabled: typeof data.dolbyEnabled === 'boolean' ? data.dolbyEnabled : localSettings.dolbyEnabled,
      dolbyAtmosEnabled: typeof data.dolbyAtmosEnabled === 'boolean' ? data.dolbyAtmosEnabled : localSettings.dolbyAtmosEnabled,
      spatialAudioEnabled: typeof data.spatialAudioEnabled === 'boolean' ? data.spatialAudioEnabled : localSettings.spatialAudioEnabled,
      gaplessEnabled: typeof data.gaplessEnabled === 'boolean' ? data.gaplessEnabled : localSettings.gaplessEnabled,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudSettings(uid: string, settings: UserSettings): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    await updateDoc(ref, {
      themeAccent: settings.themeAccent,
      glassAppearance: settings.glassAppearance,
      streamingQuality: settings.streamingQuality,
      crossfadeSeconds: Math.max(0, Math.min(12, Number(settings.crossfadeSeconds) || 0)),
      interfaceLanguage: clampStr(settings.interfaceLanguage, 32, 'en'),
      musicLanguages: settings.musicLanguages.slice(0, 10),
      eqPreset: clampStr(settings.eqPreset, 40, 'flat'),
      eqBands: settings.eqBands.slice(0, 10).map((n) => Number(n) || 0),
      notificationsEnabled: Boolean(settings.notificationsEnabled),
      autoFullScreen: Boolean(settings.autoFullScreen),
      rgbCoverBackground: Boolean(settings.rgbCoverBackground),
      dolbyEnabled: Boolean(settings.dolbyEnabled),
      dolbyAtmosEnabled: Boolean(settings.dolbyAtmosEnabled),
      spatialAudioEnabled: Boolean(settings.spatialAudioEnabled),
      gaplessEnabled: Boolean(settings.gaplessEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeFavorites(
  uid: string,
  onData: (tracks: Track[]) => void
): Unsubscribe {
  const path = `users/${uid}/favorites`;
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('syncedAt', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => docToTrack(d.data() as Record<string, unknown>)));
    },
    (error) => {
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
  onData: (tracks: Track[]) => void
): Unsubscribe {
  const path = `users/${uid}/recentlyPlayed`;
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('syncedAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => docToTrack(d.data() as Record<string, unknown>)));
    },
    (error) => {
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
  onData: (playlists: UserPlaylist[]) => void
): Unsubscribe {
  const path = `users/${uid}/playlists`;
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(40)
  );
  return onSnapshot(
    q,
    async (snap) => {
      const lists: UserPlaylist[] = [];
      for (const pDoc of snap.docs) {
        const d = pDoc.data();
        const tracksPath = `users/${uid}/playlists/${pDoc.id}/tracks`;
        let tracks: Track[] = [];
        try {
          const tSnap = await getDocs(
            query(collection(db, tracksPath), where('ownerId', '==', uid), limit(100))
          );
          tracks = tSnap.docs.map((t) => docToTrack(t.data() as Record<string, unknown>));
        } catch (err) {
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
        });
      }
      onData(lists);
    },
    (error) => {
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
    batch.set(pRef, {
      id: playlistId,
      ownerId: uid,
      name: clampStr(playlist.name, 120, 'New Playlist'),
      description: clampStr(playlist.description, 300, ''),
      coverUrl: clampStr(playlist.coverUrl || playlist.tracks[0]?.artwork || '', 600, ''),
      source: playlist.source,
      songCount: playlist.tracks.length,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const track of playlist.tracks.slice(0, 100)) {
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
      songCount: playlist.tracks.length + 1,
      coverUrl: clampStr(playlist.coverUrl || track.artwork || '', 600, ''),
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
