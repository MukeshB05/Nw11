import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Maximize2, Minimize2, RefreshCw, ShieldCheck, Tv } from 'lucide-react';
import { TV_BANNER_URL, TV_URL } from '../lib/constants';
import { ArtworkImage } from './ArtworkImage';

interface LiveTVViewProps {
  wakeLockStatus: 'Active' | 'Inactive';
  onWakeLockStatusChange: (status: 'Active' | 'Inactive') => void;
  onPauseMusic: () => void;
  onClose: () => void;
  autoFullScreen?: boolean;
}

export function LiveTVView({
  wakeLockStatus,
  onWakeLockStatusChange,
  onPauseMusic,
  onClose,
  autoFullScreen = false,
}: LiveTVViewProps) {
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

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

    const handleFullscreenChange = () => {
      if (isMounted) {
        setIsNativeFullscreen(Boolean(document.fullscreenElement));
      }
    };

    requestWakeLock();
    if (autoFullScreen && !document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => {});
    }
    document.addEventListener('visibilitychange', handleVisibility);
    document.addEventListener('fullscreenchange', handleFullscreenChange);

    return () => {
      isMounted = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      onWakeLockStatusChange('Inactive');
    };
  }, [onWakeLockStatusChange, onPauseMusic, autoFullScreen]);

  const toggleNativeFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        const target = containerRef.current || document.documentElement;
        await target.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback gracefully if browser restricts programmatic fullscreen inside iframe
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 bg-black flex flex-col w-screen h-[100dvh] overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      role="dialog"
      aria-modal="true"
      aria-label="Dreamly5 Live TV Full Screen"
    >
      {/* Compact Top Control Bar */}
      <header className="h-12 min-[1920px]:h-14 shrink-0 px-3 sm:px-5 min-[1920px]:px-8 min-[3200px]:px-12 bg-zinc-950/90 backdrop-blur-md border-b border-white/[0.08] flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 min-h-8 px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft size={15} />
            <span>Exit</span>
            <span className="hidden sm:inline">Live TV</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-md overflow-hidden ring-1 ring-white/15 shrink-0 hidden sm:block">
              <ArtworkImage src={TV_BANNER_URL} alt="Dreamly5 Live TV" className="w-full h-full" iconSize={14} />
            </div>
            <Tv size={15} className="text-[var(--accent-hex)] sm:hidden shrink-0" />
            <span className="font-display text-sm font-semibold text-white truncate">
              Dreamly5 Live TV
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span className="hidden md:inline-flex items-center gap-1.5 text-xs font-mono-tabular text-zinc-400 mr-1 whitespace-nowrap">
            <ShieldCheck
              size={13}
              className={wakeLockStatus === 'Active' ? 'text-[var(--accent-hex)]' : 'text-zinc-500'}
            />
            Wake Lock: {wakeLockStatus}
          </span>

          <button
            type="button"
            onClick={() => {
              if (iframeRef.current) {
                iframeRef.current.src = TV_URL;
              }
            }}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap"
            title="Reload Live TV stream"
          >
            <RefreshCw size={13} />
            <span className="hidden sm:inline">Reload</span>
          </button>

          <button
            type="button"
            onClick={toggleNativeFullscreen}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs hover:opacity-90 transition-opacity whitespace-nowrap"
            title={isNativeFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {isNativeFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span className="hidden sm:inline">
              {isNativeFullscreen ? 'Windowed' : 'Full Screen'}
            </span>
          </button>
        </div>
      </header>

      {/* Edge-to-Edge Full Viewport Live TV Frame */}
      <div className="flex-1 w-full h-full bg-black relative">
        <iframe
          ref={iframeRef}
          id="tv-frame"
          title="Live TV"
          src={TV_URL}
          allowFullScreen
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture; screen-wake-lock"
          className="w-full h-full border-0 block"
        />
      </div>
    </div>
  );
}
