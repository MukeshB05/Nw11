import { useEffect, useRef } from 'react';
import { Tv, ShieldCheck, RefreshCw } from 'lucide-react';
import { TV_BANNER_URL, TV_URL } from '../lib/constants';
import { ArtworkImage } from './ArtworkImage';

interface LiveTVViewProps {
  wakeLockStatus: 'Active' | 'Inactive';
  onWakeLockStatusChange: (status: 'Active' | 'Inactive') => void;
  onPauseMusic: () => void;
}

export function LiveTVView({
  wakeLockStatus,
  onWakeLockStatusChange,
  onPauseMusic,
}: LiveTVViewProps) {
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    // Pause background music when Live TV opens
    onPauseMusic();

    let isMounted = true;

    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          const sentinel = await navigator.wakeLock.request('screen');
          if (!isMounted) {
            await sentinel.release();
            return;
          }
          wakeLockRef.current = sentinel;
          onWakeLockStatusChange('Active');
          sentinel.addEventListener('release', () => {
            if (isMounted) onWakeLockStatusChange('Inactive');
          });
        }
      } catch {
        if (isMounted) onWakeLockStatusChange('Inactive');
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && isMounted) {
        requestWakeLock();
      }
    };

    requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      isMounted = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      onWakeLockStatusChange('Inactive');
    };
  }, [onWakeLockStatusChange, onPauseMusic]);

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Live TV Header Banner */}
      <div className="relative rounded-2xl overflow-hidden border border-white/[0.08] glass-panel">
        <div className="grid grid-cols-1 md:grid-cols-12 items-center">
          <div className="md:col-span-7 p-6 space-y-3">
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Tv size={15} className="text-[var(--accent-hex)]" />
              <span>Dreamly5 Live Broadcast</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular flex items-center gap-1.5">
                <ShieldCheck size={13} className={wakeLockStatus === 'Active' ? 'text-[var(--accent-hex)]' : 'text-zinc-500'} />
                Screen Wake Lock: {wakeLockStatus}
              </span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
              Dreamly5 Live TV
            </h1>
            <p className="text-sm text-zinc-400 max-w-xl">
              Stream live music channels and regional television feeds. Screen Wake Lock stays active exclusively while Live TV is open.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  if (iframeRef.current) {
                    iframeRef.current.src = TV_URL;
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white transition-colors"
              >
                <RefreshCw size={14} />
                <span>Reload Stream</span>
              </button>
            </div>
          </div>

          <div className="md:col-span-5 h-44 md:h-52 relative">
            <ArtworkImage
              src={TV_BANNER_URL}
              alt="Dreamly5 Live TV"
              className="w-full h-full object-cover"
              iconSize={40}
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#09090b]/80 via-transparent to-transparent md:block hidden" />
          </div>
        </div>
      </div>

      {/* Live TV Embedded Frame */}
      <div className="rounded-2xl overflow-hidden border border-white/[0.1] bg-black shadow-2xl aspect-video w-full">
        <iframe
          ref={iframeRef}
          id="tv-frame"
          title="Live TV"
          src={TV_URL}
          allowFullScreen
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture; screen-wake-lock"
          className="w-full h-full border-0"
        />
      </div>
    </div>
  );
}
