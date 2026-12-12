import { useState } from 'react';
import { Disc3 } from 'lucide-react';
import { BRAND_ASSETS } from '../lib/constants';

interface BrandLogoProps {
  className?: string;
  markSizeClass?: string;
  textSizeClass?: string;
  showTextFallbackWithMark?: boolean;
}

export function BrandLogo({
  className = 'h-9 w-auto max-w-[185px] object-contain',
  markSizeClass = 'w-9 h-9',
  textSizeClass = 'text-lg',
  showTextFallbackWithMark = true,
}: BrandLogoProps) {
  const [wordmarkError, setWordmarkError] = useState(false);
  const [markError, setMarkError] = useState(false);

  if (!wordmarkError) {
    return (
      <img
        src={BRAND_ASSETS.logo}
        alt="Dreamly5 Music"
        referrerPolicy="no-referrer"
        onError={() => setWordmarkError(true)}
        className={className}
      />
    );
  }

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0">
      {!markError ? (
        <img
          src={BRAND_ASSETS.brandMark}
          alt="Dreamly5 Music"
          referrerPolicy="no-referrer"
          onError={() => setMarkError(true)}
          className={`${markSizeClass} rounded-xl object-cover ring-1 ring-white/15 shrink-0`}
        />
      ) : (
        <span
          className={`${markSizeClass} rounded-xl bg-white/[0.08] ring-1 ring-white/15 flex items-center justify-center text-[var(--accent-hex)] shrink-0`}
        >
          <Disc3 size={20} />
        </span>
      )}
      {showTextFallbackWithMark && (
        <span className={`font-display font-bold tracking-tight text-white whitespace-nowrap ${textSizeClass}`}>
          Dreamly5<span className="text-[var(--accent-hex)]"> Music</span>
        </span>
      )}
    </span>
  );
}
