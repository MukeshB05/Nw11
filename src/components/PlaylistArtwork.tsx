import React from 'react';
import { Track } from '../types/music';
import { BRAND_ASSETS } from '../lib/constants';
import { ArtworkImage } from './ArtworkImage';

interface PlaylistArtworkProps {
  name: string;
  coverUrl?: string;
  customCoverDataUrl?: string;
  coverMode?: 'auto-collage' | 'single' | 'custom';
  tracks?: Track[];
  extraCovers?: string[];
  className?: string;
  iconSize?: number;
}

export function collectDistinctCovers(tracks: Track[] = [], extraCovers: string[] = []): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const url of [...extraCovers, ...tracks.map((t) => t.artwork || t.artworkSmall || '')]) {
    const clean = (url || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
    if (result.length >= 4) break;
  }

  return result;
}

export function PlaylistArtwork({
  name,
  coverUrl,
  customCoverDataUrl,
  coverMode,
  tracks = [],
  extraCovers = [],
  className = '',
  iconSize = 24,
}: PlaylistArtworkProps) {
  if (customCoverDataUrl && (coverMode === 'custom' || !coverMode)) {
    return (
      <img
        src={customCoverDataUrl}
        alt={name}
        className={`object-cover ${className}`}
      />
    );
  }

  const collageCovers = collectDistinctCovers(tracks, extraCovers);
  const useCollage =
    coverMode === 'auto-collage'
      ? collageCovers.length >= 2
      : coverMode !== 'single' &&
        collageCovers.length >= 2 &&
        (!coverUrl ||
          coverUrl === BRAND_ASSETS.playlistNights ||
          coverUrl === tracks[0]?.artwork ||
          collageCovers.includes(coverUrl));

  if (useCollage) {
    const tiles = [...collageCovers];
    while (tiles.length < 4) {
      tiles.push(collageCovers[tiles.length % collageCovers.length]);
    }
    return (
      <div
        className={`grid grid-cols-2 grid-rows-2 gap-px bg-black/50 overflow-hidden ${className}`}
        aria-label={`${name} multi-cover artwork`}
      >
        {tiles.slice(0, 4).map((src, idx) => (
          <ArtworkImage
            key={`${src}_${idx}`}
            src={src}
            alt={`${name} cover ${idx + 1}`}
            className="w-full h-full"
            iconSize={Math.max(12, Math.round(iconSize * 0.65))}
          />
        ))}
      </div>
    );
  }

  const singleSrc = coverUrl || collageCovers[0] || BRAND_ASSETS.playlistNights;
  return (
    <ArtworkImage
      src={singleSrc}
      alt={name}
      className={className}
      iconSize={iconSize}
    />
  );
}
