import { Track } from '../types/music';
import { BRAND_ASSETS } from './constants';

export interface MediaSessionActionCallbacks {
  onPlay: () => void;
  onPause: () => void;
  onPreviousTrack: () => void;
  onNextTrack: () => void;
  onSeekTo: (seekTime: number) => void;
  onSeekBackward: (offsetSec: number) => void;
  onSeekForward: (offsetSec: number) => void;
  onStop: () => void;
}

function inferImageMime(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes('.png')) return 'image/png';
  if (lower.includes('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function toHttpsUrl(url: string): string {
  return url.replace(/^http:\/\//i, 'https://');
}

function buildArtworkList(track: Track): MediaImage[] {
  const art: MediaImage[] = [];
  const primary = track.artwork ? toHttpsUrl(track.artwork.trim()) : '';
  const small = track.artworkSmall ? toHttpsUrl(track.artworkSmall.trim()) : '';

  if (small && !small.startsWith('blob:')) {
    const type = inferImageMime(small);
    art.push({ src: small, sizes: '150x150', type });
  }

  if (primary && !primary.startsWith('blob:')) {
    const type = inferImageMime(primary);
    const art192 = primary.replace(/-500x500\./, '-150x150.');
    if (art192 !== primary && !small) {
      art.push({ src: art192, sizes: '150x150', type });
    }
    art.push({ src: primary, sizes: '500x500', type });
    art.push({ src: primary, sizes: '512x512', type });
  }

  if (art.length === 0) {
    art.push(
      { src: BRAND_ASSETS.logo, sizes: '192x192', type: 'image/png' },
      { src: BRAND_ASSETS.logo, sizes: '512x512', type: 'image/png' }
    );
  }

  return art;
}

export function isMediaSessionSupported(): boolean {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator;
}

export function syncMediaSessionMetadata(track: Track | null): void {
  if (!isMediaSessionSupported()) return;
  try {
    if (!track) {
      navigator.mediaSession.metadata = null;
      return;
    }
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || 'Dreamly5 Music',
      artist: track.artist || 'Dreamly5',
      album: track.album || 'Dreamly5 Music',
      artwork: buildArtworkList(track),
    });
  } catch {
    // Ignore unsupported MediaMetadata errors on older browsers
  }
}

export function syncMediaSessionPlaybackState(isPlaying: boolean, hasTrack: boolean): void {
  if (!isMediaSessionSupported()) return;
  try {
    navigator.mediaSession.playbackState = !hasTrack
      ? 'none'
      : isPlaying
      ? 'playing'
      : 'paused';
  } catch {
    // Ignore read-only playbackState errors
  }
}

let lastPositionSyncMs = 0;

export function syncMediaSessionPosition(
  positionSec: number,
  durationSec: number,
  force = false
): void {
  if (!isMediaSessionSupported() || typeof navigator.mediaSession.setPositionState !== 'function') {
    return;
  }
  if (!Number.isFinite(durationSec) || durationSec <= 0 || !Number.isFinite(positionSec)) {
    return;
  }

  const now = Date.now();
  if (!force && now - lastPositionSyncMs < 950) {
    return;
  }
  lastPositionSyncMs = now;

  try {
    const safePos = Math.max(0, Math.min(durationSec, positionSec));
    navigator.mediaSession.setPositionState({
      duration: durationSec,
      playbackRate: 1,
      position: safePos,
    });
  } catch {
    // Ignore invalid position state errors
  }
}

export function registerMediaSessionHandlers(callbacks: MediaSessionActionCallbacks): () => void {
  if (!isMediaSessionSupported()) return () => {};

  const ms = navigator.mediaSession;
  const setHandler = (
    action: MediaSessionAction,
    handler: MediaSessionActionHandler | null
  ) => {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      // Some browsers throw for unsupported actions (e.g. 'stop')
    }
  };

  setHandler('play', () => callbacks.onPlay());
  setHandler('pause', () => callbacks.onPause());
  setHandler('previoustrack', () => callbacks.onPreviousTrack());
  setHandler('nexttrack', () => callbacks.onNextTrack());
  setHandler('seekto', (details) => {
    if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
      callbacks.onSeekTo(details.seekTime);
    }
  });
  setHandler('seekbackward', (details) => {
    callbacks.onSeekBackward(details.seekOffset || 10);
  });
  setHandler('seekforward', (details) => {
    callbacks.onSeekForward(details.seekOffset || 10);
  });
  setHandler('stop', () => callbacks.onStop());

  return () => {
    const actions: MediaSessionAction[] = [
      'play',
      'pause',
      'previoustrack',
      'nexttrack',
      'seekto',
      'seekbackward',
      'seekforward',
      'stop',
    ];
    actions.forEach((a) => setHandler(a, null));
  };
}
