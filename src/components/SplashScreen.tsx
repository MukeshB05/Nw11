import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Disc3, Volume2, VolumeX } from 'lucide-react';
import { BRAND_ASSETS } from '../lib/constants';
import { splashAudio } from '../lib/splashAudio';
import { BrandLogo } from './BrandLogo';

interface SplashScreenProps {
  isOpen: boolean;
  musicEnabled: boolean;
  onToggleMusicEnabled: (enabled: boolean) => void;
  onFinish: () => void;
}

const BAR_COUNT = 24;

export function SplashScreen({
  isOpen,
  musicEnabled,
  onToggleMusicEnabled,
  onFinish,
}: SplashScreenProps) {
  const [exiting, setExiting] = useState(false);
  const [markError, setMarkError] = useState(false);
  const [audioStatus, setAudioStatus] = useState<'playing' | 'blocked' | 'muted'>(
    musicEnabled ? 'blocked' : 'muted'
  );
  const [barLevels, setBarLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0.18));

  const autoCloseTimerRef = useRef<number | null>(null);
  const finishedRef = useRef(false);
  const musicEnabledRef = useRef(musicEnabled);

  useEffect(() => {
    musicEnabledRef.current = musicEnabled;
  }, [musicEnabled]);

  const dismissSplash = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
    setExiting(true);
    splashAudio.stop(true);
    window.setTimeout(() => {
      onFinish();
    }, 340);
  }, [onFinish]);

  const scheduleAutoDismiss = useCallback(
    (delayMs: number) => {
      if (autoCloseTimerRef.current !== null) {
        window.clearTimeout(autoCloseTimerRef.current);
      }
      autoCloseTimerRef.current = window.setTimeout(() => {
        dismissSplash();
      }, delayMs);
    },
    [dismissSplash]
  );

  // Start splash background music + auto-dismiss lifecycle on open
  useEffect(() => {
    if (!isOpen) return;
    finishedRef.current = false;
    setExiting(false);
    splashAudio.setOnEnded(dismissSplash);

    let active = true;
    const initialEnabled = musicEnabledRef.current;
    splashAudio.start(!initialEnabled).then((status) => {
      if (!active) return;
      setAudioStatus(status);
      scheduleAutoDismiss(status === 'playing' ? 5000 : 3400);
    });

    const handleGestureUnlock = async (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-splash-control="true"]')) return;
      if (!musicEnabledRef.current || finishedRef.current) return;
      const started = await splashAudio.unlockAndPlay();
      if (started && active) {
        setAudioStatus('playing');
        scheduleAutoDismiss(4200);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        dismissSplash();
      }
    };

    window.addEventListener('pointerdown', handleGestureUnlock, { capture: true });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      active = false;
      window.removeEventListener('pointerdown', handleGestureUnlock, { capture: true });
      window.removeEventListener('keydown', handleKeyDown);
      if (autoCloseTimerRef.current !== null) {
        window.clearTimeout(autoCloseTimerRef.current);
        autoCloseTimerRef.current = null;
      }
      splashAudio.stop(true);
    };
  }, [isOpen, dismissSplash, scheduleAutoDismiss]);

  // Real-time frequency bars synced to SplashAudioEngine AnalyserNode (subtle idle breath if muted)
  useEffect(() => {
    if (!isOpen || exiting) return;
    let rafId = 0;
    const freqData = new Uint8Array(new ArrayBuffer(32));
    const startTime = performance.now();

    const tick = (now: number) => {
      const hasAudio = splashAudio.getFrequencyData(freqData);
      const elapsed = (now - startTime) / 1000;
      const next = new Array<number>(BAR_COUNT);

      for (let i = 0; i < BAR_COUNT; i++) {
        if (hasAudio) {
          const bin = Math.min(freqData.length - 1, Math.floor((i / BAR_COUNT) * 18));
          const val = freqData[bin] / 255;
          next[i] = Math.max(0.14, Math.min(1, 0.16 + val * 0.92));
        } else {
          // Gentle deterministic harmonic wave when muted or waiting for browser audio gesture
          const wave = 0.2 + 0.16 * Math.sin(elapsed * 2.4 + i * 0.45);
          next[i] = Math.max(0.12, wave);
        }
      }
      setBarLevels(next);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, exiting]);

  if (!isOpen) return null;

  const handleToggleSound = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (audioStatus === 'playing') {
      await splashAudio.setMuted(true);
      setAudioStatus('muted');
      onToggleMusicEnabled(false);
    } else {
      onToggleMusicEnabled(true);
      const ok = await splashAudio.unlockAndPlay();
      setAudioStatus(ok ? 'playing' : 'blocked');
      if (ok) {
        scheduleAutoDismiss(4500);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Dreamly5 Music Welcome Splash Screen"
      className={`fixed inset-0 z-[100] bg-[#09090b] flex flex-col items-center justify-between px-6 py-8 sm:py-10 select-none transition-all duration-300 ${
        exiting ? 'opacity-0 scale-[1.015] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Ambient studio radial glow */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(var(--accent-rgb), 0.2) 0%, rgba(var(--accent-rgb), 0.05) 38%, transparent 70%)',
        }}
      />

      {/* Top Sound Control Row */}
      <div className="relative z-10 w-full max-w-4xl flex items-center justify-between gap-4">
        <span className="text-xs font-mono-tabular text-zinc-500 whitespace-nowrap">
          Dreamly5 Audio Engine
        </span>

        <button
          type="button"
          data-splash-control="true"
          onClick={handleToggleSound}
          className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            audioStatus === 'playing'
              ? 'border-[var(--accent-hex)]/50 bg-white/[0.08] text-white'
              : 'border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:text-white hover:bg-white/[0.08]'
          }`}
        >
          {audioStatus === 'playing' ? (
            <>
              <Volume2 size={15} className="text-[var(--accent-hex)]" />
              <span>Intro Music: On</span>
            </>
          ) : audioStatus === 'blocked' ? (
            <>
              <Volume2 size={15} className="text-[var(--accent-hex)]" />
              <span>Tap for Intro Music</span>
            </>
          ) : (
            <>
              <VolumeX size={15} className="text-zinc-400" />
              <span>Intro Music: Muted</span>
            </>
          )}
        </button>
      </div>

      {/* Center Brand Emblem + Wordmark + Live Audio Spectrum */}
      <div className="relative z-10 flex flex-col items-center text-center space-y-6 max-w-lg w-full my-auto">
        <div className="relative">
          <div
            className="w-28 h-28 sm:w-32 sm:h-32 rounded-3xl overflow-hidden ring-1 ring-white/20 shadow-2xl bg-zinc-900 flex items-center justify-center"
            style={{
              boxShadow: '0 24px 64px -12px rgba(var(--accent-rgb), 0.42)',
            }}
          >
            {!markError ? (
              <img
                src={BRAND_ASSETS.brandMark}
                alt="Dreamly5 Music Brand Emblem"
                referrerPolicy="no-referrer"
                onError={() => setMarkError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <Disc3 size={52} className="text-[var(--accent-hex)]" />
            )}
          </div>
        </div>

        {/* Wordmark Banner */}
        <div className="flex flex-col items-center space-y-2.5">
          <BrandLogo
            className="h-12 sm:h-14 w-auto max-w-[280px] object-contain"
            markSizeClass="w-11 h-11"
            textSizeClass="text-2xl sm:text-3xl"
            showTextFallbackWithMark
          />
          <p className="text-xs sm:text-sm text-zinc-400 tracking-wide">
            Lossless Audio · Spatial Soundbar · Synced Lyrics · Live TV
          </p>
        </div>

        {/* Audio-Reactive Frequency Bars (transform-only for smooth 60fps compositor rendering) */}
        <div
          className="h-9 flex items-center justify-center gap-1.5 px-4"
          aria-hidden="true"
        >
          {barLevels.map((lvl, idx) => (
            <span
              key={idx}
              className="w-1 h-8 rounded-sm bg-[var(--accent-hex)] origin-center transition-transform duration-75"
              style={{
                transform: `scaleY(${lvl.toFixed(3)})`,
                opacity: audioStatus === 'playing' ? 0.55 + lvl * 0.45 : 0.35 + lvl * 0.3,
              }}
            />
          ))}
        </div>
      </div>

      {/* Bottom Enter / Skip CTA */}
      <div className="relative z-10 w-full max-w-md flex flex-col items-center gap-3">
        <button
          type="button"
          data-splash-control="true"
          onClick={dismissSplash}
          className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-sm inline-flex items-center gap-2 hover:opacity-95 active:scale-[0.98] transition-all whitespace-nowrap shadow-lg"
        >
          <span>Enter Dreamly5</span>
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
