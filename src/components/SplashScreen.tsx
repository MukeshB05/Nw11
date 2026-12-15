import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Disc3, FastForward, Volume2, VolumeX } from 'lucide-react';
import { BRAND_ASSETS, DEVELOPER_INFO } from '../lib/constants';
import { splashAudio } from '../lib/splashAudio';

interface SplashScreenProps {
  isOpen: boolean;
  musicEnabled: boolean;
  isSongPlaying?: boolean;
  onToggleMusicEnabled: (enabled: boolean) => void;
  onFinish: () => void;
}

type SplashPhase = 'logo' | 'welcome';

const BAR_COUNT = 24;

// Timeline milestones in milliseconds (0-3s Logo, 3-7s Welcome, 7s Fade-out, 7.8s Close)
const LOGO_PHASE_DURATION_MS = 3000;
const FADE_OUT_START_MS = 7000;
const AUTO_CLOSE_MS = 7800;
const SKIP_FADE_MS = 380;
const SPLASH_LOGO_GIF_URL = '/src/assets/images/dreamly5gif1.gif';

interface FloatingParticle {
  id: number;
  left: string;
  top: string;
  size: number;
  color: string;
  dur: string;
  delay: string;
  pxDrift: string;
  pyDrift: string;
}

interface DiamondParticle {
  id: number;
  left: string;
  top: string;
  size: number;
  color: string;
  dur: string;
  delay: string;
  dxDrift: string;
  dyDrift: string;
}

const FLOATING_PARTICLES: FloatingParticle[] = [
  { id: 0, left: '10%', top: '18%', size: 5, color: '#a855f7', dur: '5.2s', delay: '0s', pxDrift: '14px', pyDrift: '-28px' },
  { id: 1, left: '22%', top: '74%', size: 4, color: '#22d3ee', dur: '4.6s', delay: '0.4s', pxDrift: '-10px', pyDrift: '-22px' },
  { id: 2, left: '34%', top: '24%', size: 6, color: '#ec4899', dur: '5.8s', delay: '0.9s', pxDrift: '12px', pyDrift: '-18px' },
  { id: 3, left: '46%', top: '82%', size: 4, color: '#3b82f6', dur: '4.9s', delay: '0.2s', pxDrift: '-14px', pyDrift: '-26px' },
  { id: 4, left: '58%', top: '16%', size: 5, color: '#22d3ee', dur: '5.5s', delay: '1.1s', pxDrift: '10px', pyDrift: '-20px' },
  { id: 5, left: '72%', top: '76%', size: 6, color: '#a855f7', dur: '5.0s', delay: '0.6s', pxDrift: '-12px', pyDrift: '-24px' },
  { id: 6, left: '84%', top: '28%', size: 4, color: '#ec4899', dur: '4.4s', delay: '0.3s', pxDrift: '-8px', pyDrift: '-18px' },
  { id: 7, left: '90%', top: '64%', size: 5, color: '#3b82f6', dur: '5.4s', delay: '0.8s', pxDrift: '-14px', pyDrift: '-26px' },
  { id: 8, left: '16%', top: '48%', size: 3, color: '#22d3ee', dur: '4.2s', delay: '1.4s', pxDrift: '8px', pyDrift: '-16px' },
  { id: 9, left: '80%', top: '46%', size: 3, color: '#ec4899', dur: '4.7s', delay: '0.7s', pxDrift: '-10px', pyDrift: '-18px' },
  { id: 10, left: '28%', top: '60%', size: 5, color: '#3b82f6', dur: '5.6s', delay: '1.2s', pxDrift: '11px', pyDrift: '-20px' },
  { id: 11, left: '66%', top: '22%', size: 4, color: '#a855f7', dur: '4.8s', delay: '0.5s', pxDrift: '9px', pyDrift: '-24px' },
  { id: 12, left: '42%', top: '12%', size: 3, color: '#ec4899', dur: '5.1s', delay: '1.5s', pxDrift: '-6px', pyDrift: '-16px' },
  { id: 13, left: '54%', top: '88%', size: 5, color: '#22d3ee', dur: '5.3s', delay: '0.9s', pxDrift: '12px', pyDrift: '-22px' },
];

const DIAMOND_PARTICLES: DiamondParticle[] = [
  { id: 0, left: '14%', top: '22%', size: 10, color: '#22d3ee', dur: '3.2s', delay: '0.1s', dxDrift: '8px', dyDrift: '-14px' },
  { id: 1, left: '84%', top: '20%', size: 12, color: '#ec4899', dur: '3.6s', delay: '0.5s', dxDrift: '-8px', dyDrift: '-16px' },
  { id: 2, left: '18%', top: '76%', size: 9, color: '#a855f7', dur: '3.4s', delay: '0.3s', dxDrift: '6px', dyDrift: '-12px' },
  { id: 3, left: '82%', top: '74%', size: 11, color: '#3b82f6', dur: '3.8s', delay: '0.7s', dxDrift: '-6px', dyDrift: '-14px' },
  { id: 4, left: '28%', top: '34%', size: 7, color: '#ec4899', dur: '2.9s', delay: '0.9s', dxDrift: '5px', dyDrift: '-10px' },
  { id: 5, left: '72%', top: '36%', size: 8, color: '#22d3ee', dur: '3.1s', delay: '0.4s', dxDrift: '-5px', dyDrift: '-11px' },
  { id: 6, left: '24%', top: '58%', size: 8, color: '#3b82f6', dur: '3.5s', delay: '1.0s', dxDrift: '7px', dyDrift: '-12px' },
  { id: 7, left: '76%', top: '56%', size: 7, color: '#a855f7', dur: '3.0s', delay: '0.2s', dxDrift: '-7px', dyDrift: '-10px' },
  { id: 8, left: '50%', top: '12%', size: 9, color: '#22d3ee', dur: '3.3s', delay: '0.6s', dxDrift: '4px', dyDrift: '-14px' },
  { id: 9, left: '50%', top: '86%', size: 9, color: '#ec4899', dur: '3.7s', delay: '0.8s', dxDrift: '-4px', dyDrift: '-12px' },
];

export function SplashScreen({
  isOpen,
  musicEnabled,
  isSongPlaying = false,
  onToggleMusicEnabled,
  onFinish,
}: SplashScreenProps) {
  const [phase, setPhase] = useState<SplashPhase>('logo');
  const [exiting, setExiting] = useState(false);
  const [skipExiting, setSkipExiting] = useState(false);
  const [gifError, setGifError] = useState(false);
  const [markError, setMarkError] = useState(false);
  const [adminPhotoError, setAdminPhotoError] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [audioStatus, setAudioStatus] = useState<'playing' | 'muted'>(
    musicEnabled && !isSongPlaying ? 'playing' : 'muted'
  );
  const [barLevels, setBarLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0.22));

  const phaseTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);
  const finishedRef = useRef(false);
  const closingStartedRef = useRef(false);
  const musicEnabledRef = useRef(musicEnabled);
  const isSongPlayingRef = useRef(isSongPlaying);
  const onFinishRef = useRef(onFinish);
  const prefersReducedMotionRef = useRef(prefersReducedMotion);

  useEffect(() => {
    musicEnabledRef.current = musicEnabled;
  }, [musicEnabled]);

  useEffect(() => {
    isSongPlayingRef.current = isSongPlaying;
    if (isSongPlaying && isOpen) {
      splashAudio.stop(true);
      setAudioStatus('muted');
    }
  }, [isSongPlaying, isOpen]);

  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  useEffect(() => {
    prefersReducedMotionRef.current = prefersReducedMotion;
  }, [prefersReducedMotion]);

  // Respect system prefers-reduced-motion setting
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    prefersReducedMotionRef.current = mq.matches;
    setPrefersReducedMotion(mq.matches);
    const onChange = (event: MediaQueryListEvent) => {
      prefersReducedMotionRef.current = event.matches;
      setPrefersReducedMotion(event.matches);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const clearAllTimers = useCallback(() => {
    if (phaseTimerRef.current !== null) {
      window.clearTimeout(phaseTimerRef.current);
      phaseTimerRef.current = null;
    }
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (skipTimerRef.current !== null) {
      window.clearTimeout(skipTimerRef.current);
      skipTimerRef.current = null;
    }
  }, []);

  const finishOnce = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    clearAllTimers();
    splashAudio.stop(false);
    onFinishRef.current();
  }, [clearAllTimers]);

  const handleSkip = useCallback(() => {
    if (finishedRef.current || closingStartedRef.current) return;
    closingStartedRef.current = true;
    clearAllTimers();
    setSkipExiting(true);
    setExiting(true);
    splashAudio.stop(true);
    const delay = prefersReducedMotionRef.current ? 140 : SKIP_FADE_MS;
    skipTimerRef.current = window.setTimeout(() => {
      finishOnce();
    }, delay);
  }, [clearAllTimers, finishOnce]);

  // Preload splash images cleanly when opened to avoid pop-in or flicker during phase switch
  useEffect(() => {
    if (!isOpen) return;
    setGifError(false);
    setMarkError(false);
    setAdminPhotoError(false);

    const preload = (src: string, onFail: () => void) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      img.onerror = onFail;
      img.src = src;
    };

    preload(SPLASH_LOGO_GIF_URL, () => setGifError(true));
    preload(BRAND_ASSETS.brandMark, () => setMarkError(true));
    preload(DEVELOPER_INFO.logo, () => setAdminPhotoError(true));
  }, [isOpen]);

  // Exact 0-3s Logo -> 3-7s Welcome -> 7s Fade-out -> 7.8s Close timeline + intro audio
  useEffect(() => {
    if (!isOpen) return;

    finishedRef.current = false;
    closingStartedRef.current = false;
    setPhase('logo');
    setExiting(false);
    setSkipExiting(false);
    clearAllTimers();

    // Do not close splash prematurely if audio finishes or fails; strict 7.8s timeline governs exit
    splashAudio.setOnEnded(null);

    let active = true;
    let audioUnlocked = false;
    let unlocking = false;
    const shouldPlayIntro = musicEnabledRef.current && !isSongPlayingRef.current;
    setAudioStatus(shouldPlayIntro ? 'playing' : 'muted');

    splashAudio.start(!shouldPlayIntro).then((status) => {
      if (!active) return;
      if (isSongPlayingRef.current || !musicEnabledRef.current) {
        audioUnlocked = false;
        setAudioStatus('muted');
        return;
      }
      audioUnlocked = status === 'playing';
      // Keep UI indicator showing ON unless user explicitly mutes or a song is playing
      setAudioStatus('playing');
    });

    phaseTimerRef.current = window.setTimeout(() => {
      if (!active || closingStartedRef.current) return;
      setPhase('welcome');
    }, LOGO_PHASE_DURATION_MS);

    fadeTimerRef.current = window.setTimeout(() => {
      if (!active || closingStartedRef.current) return;
      closingStartedRef.current = true;
      setSkipExiting(false);
      setExiting(true);
      splashAudio.stop(true);
    }, FADE_OUT_START_MS);

    closeTimerRef.current = window.setTimeout(() => {
      if (!active) return;
      finishOnce();
    }, AUTO_CLOSE_MS);

    const attemptGestureUnlock = async (target: HTMLElement | null) => {
      if (target?.closest('[data-splash-control="true"]')) return;
      if (
        audioUnlocked ||
        unlocking ||
        !musicEnabledRef.current ||
        isSongPlayingRef.current ||
        finishedRef.current ||
        closingStartedRef.current
      ) {
        return;
      }
      unlocking = true;
      try {
        const started = await splashAudio.unlockAndPlay();
        if (started && active && !isSongPlayingRef.current) {
          audioUnlocked = true;
          setAudioStatus('playing');
        }
      } finally {
        unlocking = false;
      }
    };

    const handlePointerOrTouch = (e: Event) => {
      void attemptGestureUnlock(e.target as HTMLElement | null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleSkip();
        return;
      }
      void attemptGestureUnlock(e.target as HTMLElement | null);
    };

    window.addEventListener('pointerdown', handlePointerOrTouch, { capture: true, passive: true });
    window.addEventListener('touchstart', handlePointerOrTouch, { capture: true, passive: true });
    window.addEventListener('touchend', handlePointerOrTouch, { capture: true, passive: true });
    window.addEventListener('mousedown', handlePointerOrTouch, { capture: true, passive: true });
    window.addEventListener('click', handlePointerOrTouch, { capture: true });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      active = false;
      window.removeEventListener('pointerdown', handlePointerOrTouch, { capture: true });
      window.removeEventListener('touchstart', handlePointerOrTouch, { capture: true });
      window.removeEventListener('touchend', handlePointerOrTouch, { capture: true });
      window.removeEventListener('mousedown', handlePointerOrTouch, { capture: true });
      window.removeEventListener('click', handlePointerOrTouch, { capture: true });
      window.removeEventListener('keydown', handleKeyDown);
      clearAllTimers();
      splashAudio.setOnEnded(null);
      splashAudio.stop(true);
    };
  }, [isOpen, clearAllTimers, finishOnce, handleSkip]);

  // Smooth audio-reactive equalizer bars (paused cleanly when prefers-reduced-motion is enabled)
  useEffect(() => {
    if (!isOpen || exiting || prefersReducedMotion) return;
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
          next[i] = Math.max(0.16, Math.min(1, 0.18 + val * 0.88));
        } else {
          const wave = 0.24 + 0.18 * Math.sin(elapsed * 2.4 + i * 0.45);
          next[i] = Math.max(0.14, wave);
        }
      }
      setBarLevels(next);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, exiting, prefersReducedMotion]);

  if (!isOpen) return null;

  const handleToggleSound = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isSongPlayingRef.current) {
      await splashAudio.setMuted(true);
      setAudioStatus('muted');
      return;
    }
    if (audioStatus === 'playing') {
      await splashAudio.setMuted(true);
      setAudioStatus('muted');
      onToggleMusicEnabled(false);
    } else {
      onToggleMusicEnabled(true);
      await splashAudio.unlockAndPlay();
      setAudioStatus('playing');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Dreamly5 Music Startup Splash Screen"
      className={`fixed inset-0 z-[100] w-screen h-[100dvh] bg-black overflow-hidden flex flex-col items-center justify-between px-4 sm:px-8 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] select-none transition-opacity ease-out splash-transition-reduce ${
        skipExiting ? 'duration-[380ms]' : 'duration-[800ms]'
      } ${exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
    >
      {/* Screen-reader phase announcement */}
      <span className="sr-only" aria-live="polite">
        {phase === 'logo'
          ? 'Welcome to Dreamly5 – Your Ultimate Music & Live TV Experience. Dreamly5 brings Music, Videos and Live TV together in one place.'
          : `Created and designed by ${DEVELOPER_INFO.name}.`}
      </span>

      {/* Animated Full-Screen Purple / Cyan / Pink / Blue Holographic Gradient Backdrop */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden bg-black" aria-hidden="true">
        <div
          className="absolute -inset-[22%] opacity-65 splash-gradient-drift"
          style={{
            background:
              'radial-gradient(circle at 24% 30%, rgba(168, 85, 247, 0.34) 0%, transparent 46%), ' +
              'radial-gradient(circle at 78% 26%, rgba(34, 211, 238, 0.28) 0%, transparent 44%), ' +
              'radial-gradient(circle at 70% 78%, rgba(236, 72, 153, 0.28) 0%, transparent 46%), ' +
              'radial-gradient(circle at 28% 76%, rgba(59, 130, 246, 0.3) 0%, transparent 48%)',
          }}
        />
        {/* Crisp radial studio vignette keeping pure black edges */}
        <div
          className="absolute inset-0"
          style={{
            background: 'radial-gradient(circle at 50% 48%, transparent 25%, rgba(0, 0, 0, 0.72) 72%, #000000 100%)',
          }}
        />
      </div>

      {/* Floating Holographic Ambient Particles (Phase 1 & ambient depth) */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 pointer-events-none overflow-hidden transition-opacity duration-700 ${
          phase === 'logo' ? 'opacity-100' : 'opacity-45'
        }`}
      >
        {FLOATING_PARTICLES.map((p) => (
          <span
            key={p.id}
            className="absolute rounded-full splash-particle-float"
            style={
              {
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                backgroundColor: p.color,
                boxShadow: `0 0 ${p.size * 3}px ${p.color}`,
                '--p-dur': p.dur,
                '--p-delay': p.delay,
                '--px-drift': p.pxDrift,
                '--py-drift': p.pyDrift,
              } as CSSProperties
            }
          />
        ))}
      </div>

      {/* Diamond Particles & Scanning Light Sweep (Phase 2: Welcome Screen 3-7s) */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 pointer-events-none overflow-hidden transition-opacity duration-700 ${
          phase === 'welcome' ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {DIAMOND_PARTICLES.map((d) => (
          <span
            key={d.id}
            className="absolute splash-diamond-twinkle"
            style={
              {
                left: d.left,
                top: d.top,
                width: `${d.size}px`,
                height: `${d.size}px`,
                background: `linear-gradient(135deg, #ffffff 0%, ${d.color} 100%)`,
                clipPath: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)',
                boxShadow: `0 0 12px ${d.color}`,
                '--d-dur': d.dur,
                '--d-delay': d.delay,
                '--dx-drift': d.dxDrift,
                '--dy-drift': d.dyDrift,
              } as CSSProperties
            }
          />
        ))}

        {/* Full-frame Holographic Scanning Light Beam */}
        <div
          className="absolute inset-x-0 h-28 splash-scan-beam"
          style={{
            background:
              'linear-gradient(180deg, transparent 0%, rgba(34,211,238,0.16) 45%, rgba(236,72,153,0.22) 50%, rgba(168,85,247,0.14) 55%, transparent 100%)',
          }}
        />
      </div>

      {/* Top Studio Header & Sound Control */}
      <header className="relative z-20 w-full max-w-4xl flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{
              background: 'linear-gradient(135deg, #22d3ee, #a855f7, #ec4899)',
              boxShadow: '0 0 10px rgba(34, 211, 238, 0.85)',
            }}
          />
          <span className="text-[11px] sm:text-xs font-mono-tabular uppercase tracking-[0.2em] text-zinc-300 truncate">
            Dreamly Network
          </span>
        </div>

        <button
          type="button"
          data-splash-control="true"
          onClick={handleToggleSound}
          aria-label={
            audioStatus === 'playing' && !isSongPlaying
              ? 'Mute intro soundtrack'
              : 'Play intro soundtrack'
          }
          className={`min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
            audioStatus === 'playing' && !isSongPlaying
              ? 'border-cyan-400/50 bg-white/[0.08] text-white'
              : 'border-white/[0.15] bg-white/[0.05] text-zinc-200 hover:text-white hover:bg-white/[0.1]'
          }`}
        >
          {audioStatus === 'playing' && !isSongPlaying ? (
            <>
              <Volume2 size={15} className="text-cyan-300 shrink-0" />
              <span>Intro Music: On</span>
            </>
          ) : (
            <>
              <VolumeX size={15} className="text-zinc-400 shrink-0" />
              <span>Intro Music: Muted</span>
            </>
          )}
        </button>
      </header>

      {/* Center Transition Stage: Phase 1 (0-3s Logo) <-> Phase 2 (3-7s Welcome Screen) */}
      <main className="relative z-10 flex-1 w-full max-w-2xl flex items-center justify-center my-2">
        {/* PHASE 1: 0–3 SECONDS — Dreamly5 3D Holographic Logo Animation */}
        <section
          aria-hidden={phase !== 'logo'}
          className={`absolute inset-0 flex flex-col items-center justify-center text-center px-3 transition-all duration-700 ease-out splash-transition-reduce ${
            phase === 'logo'
              ? 'opacity-100 scale-100 translate-y-0'
              : 'opacity-0 scale-95 -translate-y-3 pointer-events-none'
          }`}
        >
          {/* 3D Holographic Rings + Emblem */}
          <div className="relative flex items-center justify-center w-52 h-52 sm:w-64 sm:h-64 md:w-72 md:h-72">
            {/* Outer Holographic Ring (Purple -> Cyan -> Pink -> Blue) */}
            <div
              className="absolute inset-0 rounded-full p-[2px] splash-holo-spin opacity-90"
              style={{
                background:
                  'conic-gradient(from 0deg, #a855f7, #22d3ee, #ec4899, #3b82f6, #a855f7)',
                WebkitMask:
                  'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px))',
                mask:
                  'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px))',
                filter: 'drop-shadow(0 0 14px rgba(168, 85, 247, 0.55))',
              }}
            />

            {/* Middle Counter-Rotating Segmented Ring */}
            <div
              className="absolute inset-4 sm:inset-5 rounded-full border border-dashed border-cyan-400/55 splash-holo-spin-reverse"
              style={{
                boxShadow:
                  'inset 0 0 24px rgba(59, 130, 246, 0.25), 0 0 24px rgba(236, 72, 153, 0.25)',
              }}
            >
              <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-cyan-300 shadow-[0_0_12px_#22d3ee]" />
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-pink-400 shadow-[0_0_12px_#ec4899]" />
            </div>

            {/* Inner Soft Specular Glow Ring */}
            <div
              className="absolute inset-9 sm:inset-10 rounded-full splash-holo-spin-fast opacity-75"
              style={{
                background:
                  'conic-gradient(from 180deg, rgba(34,211,238,0.8), transparent 35%, rgba(236,72,153,0.8) 65%, transparent 90%, rgba(168,85,247,0.8))',
                WebkitMask:
                  'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1px))',
                mask:
                  'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1px))',
              }}
            />

            {/* 3D Floating Holographic Center Crest */}
            <div className="relative splash-3d-float">
              <div
                className="relative w-28 h-28 sm:w-32 sm:h-32 md:w-36 md:h-36 rounded-3xl p-[2.5px] overflow-hidden"
                style={{
                  background:
                    'linear-gradient(135deg, #a855f7 0%, #22d3ee 34%, #ec4899 68%, #3b82f6 100%)',
                  boxShadow:
                    '0 0 42px rgba(168, 85, 247, 0.45), 0 0 72px rgba(34, 211, 238, 0.25)',
                }}
              >
                <div className="relative w-full h-full rounded-[21px] overflow-hidden bg-black flex items-center justify-center">
                  {!gifError ? (
                    <img
                      src={SPLASH_LOGO_GIF_URL}
                      alt="Dreamly5 Logo"
                      decoding="async"
                      onError={() => setGifError(true)}
                      className="w-full h-full object-contain object-center"
                    />
                  ) : !markError ? (
                    <img
                      src={BRAND_ASSETS.brandMark}
                      alt="Dreamly5 Logo"
                      referrerPolicy="no-referrer"
                      decoding="async"
                      onError={() => setMarkError(true)}
                      className="w-full h-full object-cover object-center"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-purple-950 via-black to-cyan-950">
                      <Disc3 size={52} className="text-cyan-300" />
                    </div>
                  )}

                  {/* Animated Holographic Specular Light Sweep */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 -left-1/2 w-1/2 pointer-events-none splash-light-sweep"
                    style={{
                      background:
                        'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.48) 50%, transparent 100%)',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Logo Bottom Title & Description */}
          <div className="relative mt-4 sm:mt-6 flex flex-col items-center space-y-2.5 max-w-lg w-full">
            <div className="relative inline-flex flex-col items-center overflow-hidden px-2 py-1">
              <h1
                className="font-display font-extrabold text-lg sm:text-2xl md:text-[26px] leading-snug tracking-tight text-transparent splash-holo-text drop-shadow-[0_0_22px_rgba(168,85,247,0.45)]"
                style={{
                  backgroundImage:
                    'linear-gradient(90deg, #c084fc 0%, #22d3ee 30%, #f472b6 62%, #60a5fa 85%, #c084fc 100%)',
                }}
              >
                Welcome to Dreamly5 – Your Ultimate Music &amp; Live TV Experience
              </h1>

              {/* Wordmark Light Sweep */}
              <div
                aria-hidden="true"
                className="absolute inset-y-0 -left-1/3 w-1/3 pointer-events-none splash-light-sweep"
                style={{
                  background:
                    'linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.35), transparent)',
                }}
              />
            </div>

            <p className="text-xs sm:text-sm text-zinc-300 max-w-md leading-relaxed px-2">
              Dreamly5 brings Music, Videos and Live TV together in one place.
            </p>

            {/* Live Frequency Spectrum Bars */}
            <div className="h-8 flex items-center justify-center gap-1 pt-1" aria-hidden="true">
              {barLevels.map((lvl, idx) => (
                <span
                  key={idx}
                  className="w-1 h-7 rounded-full origin-center transition-transform duration-75"
                  style={{
                    background:
                      idx % 4 === 0
                        ? '#a855f7'
                        : idx % 4 === 1
                          ? '#22d3ee'
                          : idx % 4 === 2
                            ? '#ec4899'
                            : '#3b82f6',
                    transform: `scaleY(${lvl.toFixed(3)})`,
                    opacity: audioStatus === 'playing' ? 0.65 + lvl * 0.35 : 0.4 + lvl * 0.3,
                  }}
                />
              ))}
            </div>
          </div>
        </section>

        {/* PHASE 2: 3–7 SECONDS — Admin Profile Welcome Screen */}
        <section
          aria-hidden={phase !== 'welcome'}
          className={`absolute inset-0 flex flex-col items-center justify-center text-center px-3 transition-all duration-700 ease-out splash-transition-reduce ${
            phase === 'welcome'
              ? 'opacity-100 scale-100 translate-y-0'
              : 'opacity-0 scale-105 translate-y-3 pointer-events-none'
          }`}
        >
          {/* 360° Rotating Holographic Rings + Animated Photo Border */}
          <div className="relative flex items-center justify-center w-48 h-48 sm:w-60 sm:h-60 md:w-64 md:h-64 shrink-0">
            {/* Outer 360° Holographic Orbital Ring */}
            <div
              className="absolute inset-0 rounded-full p-[2.5px] splash-holo-spin"
              style={{
                background:
                  'conic-gradient(from 0deg, #a855f7, #22d3ee, #ec4899, #3b82f6, #a855f7)',
                WebkitMask:
                  'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px))',
                mask:
                  'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 1.5px))',
                filter: 'drop-shadow(0 0 16px rgba(34, 211, 238, 0.55))',
              }}
            />

            {/* Secondary Counter-Rotating 360° Ring */}
            <div
              className="absolute inset-3.5 sm:inset-4 rounded-full p-[2px] splash-holo-spin-reverse opacity-90"
              style={{
                background:
                  'conic-gradient(from 90deg, rgba(236,72,153,0.95), transparent 28%, rgba(34,211,238,0.95) 54%, transparent 80%, rgba(168,85,247,0.95))',
                WebkitMask:
                  'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1px))',
                mask:
                  'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1px))',
              }}
            />

            {/* Inner Dashed Precision Ring */}
            <div className="absolute inset-7 sm:inset-8 rounded-full border border-dashed border-purple-400/50 splash-holo-spin-fast" />

            {/* Animated Conic Photo Border + Circular Admin Portrait */}
            <div className="relative w-28 h-28 sm:w-36 sm:h-36 md:w-40 md:h-40 rounded-full p-[3.5px] flex items-center justify-center">
              {/* Rotating Holographic Border Layer */}
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-full splash-holo-spin-fast"
                style={{
                  background:
                    'conic-gradient(from 0deg, #a855f7, #22d3ee, #ec4899, #3b82f6, #a855f7)',
                  boxShadow:
                    '0 0 36px rgba(168, 85, 247, 0.5), 0 0 56px rgba(34, 211, 238, 0.3)',
                }}
              />

              {/* Portrait Container */}
              <div className="relative w-full h-full rounded-full overflow-hidden bg-zinc-950 ring-2 ring-black flex items-center justify-center">
                {!adminPhotoError ? (
                  <img
                    src={DEVELOPER_INFO.logo}
                    alt={`${DEVELOPER_INFO.name} — Dreamly5 Music Admin`}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    onError={() => setAdminPhotoError(true)}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-purple-900 via-zinc-950 to-cyan-900">
                    <span className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight">
                      MB
                    </span>
                  </div>
                )}

                {/* Scanning Light Across Portrait Frame */}
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 h-10 pointer-events-none splash-scan-beam"
                  style={{
                    background:
                      'linear-gradient(180deg, transparent 0%, rgba(34,211,238,0.45) 50%, transparent 100%)',
                  }}
                />
              </div>
            </div>
          </div>

          {/* Bottom Attribution Only: CREATED & DESIGNED BY MUKESH */}
          <div className="mt-6 sm:mt-8 flex flex-col items-center gap-1.5 w-full max-w-xs">
            <span className="text-[11px] sm:text-xs font-mono-tabular uppercase tracking-[0.28em] text-zinc-300">
              CREATED &amp; DESIGNED BY
            </span>
            <h2
              className="font-display text-xl sm:text-2xl font-extrabold uppercase tracking-[0.32em] text-transparent splash-holo-text drop-shadow-[0_0_20px_rgba(168,85,247,0.55)]"
              style={{
                backgroundImage:
                  'linear-gradient(90deg, #c084fc 0%, #22d3ee 35%, #f472b6 70%, #60a5fa 100%)',
              }}
            >
              MUKESH
            </h2>
          </div>
        </section>
      </main>

      {/* Bottom Bar: TAP TO SKIP Action */}
      <footer className="relative z-20 w-full max-w-md flex flex-col items-center gap-2 pb-1">
        <button
          type="button"
          data-splash-control="true"
          disabled={exiting}
          onClick={handleSkip}
          className="min-h-[44px] px-7 py-2.5 rounded-xl border border-cyan-400/45 bg-white/[0.08] hover:bg-white/[0.14] text-white font-display font-semibold text-xs sm:text-sm tracking-[0.18em] uppercase inline-flex items-center gap-2.5 transition-all active:scale-[0.98] whitespace-nowrap shadow-[0_0_24px_rgba(168,85,247,0.32)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:opacity-50"
        >
          <span>TAP TO SKIP</span>
          <FastForward size={15} className="text-cyan-300 shrink-0" />
        </button>
      </footer>
    </div>
  );
}
