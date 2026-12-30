import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Disc3, FastForward, Volume2, VolumeX } from 'lucide-react';
import { DEVELOPER_INFO } from '../lib/constants';
import { splashAudio } from '../lib/splashAudio';
import { isAndroidOrGoogleTV } from '../lib/tvDevice';
import splashLogoGif from '../assets/images/dreamly5gif1.gif';
import fallbackBrandMark from '../assets/images/dreamly_brand_mark_1797011917052.jpg';

interface SplashScreenProps {
  isOpen: boolean;
  musicEnabled: boolean;
  isSongPlaying?: boolean;
  androidTvMode?: boolean;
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
const SPLASH_LOGO_GIF_URL = splashLogoGif;
const FALLBACK_BRAND_MARK_URL = fallbackBrandMark;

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
  androidTvMode = false,
  onToggleMusicEnabled,
  onFinish,
}: SplashScreenProps) {
  const isTvScreen = androidTvMode || isAndroidOrGoogleTV();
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
  const skipBtnRef = useRef<HTMLButtonElement | null>(null);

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
    preload(FALLBACK_BRAND_MARK_URL, () => setMarkError(true));
    preload(DEVELOPER_INFO.logo, () => setAdminPhotoError(true));
  }, [isOpen]);

  // Auto-focus the Skip button on Android TV / Google TV for immediate D-pad OK / Back control
  useEffect(() => {
    if (!isOpen || !isTvScreen) return;
    const id = window.setTimeout(() => {
      skipBtnRef.current?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(id);
  }, [isOpen, isTvScreen]);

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
        splashAudio.isAudiblyPlaying() ||
        !musicEnabledRef.current ||
        isSongPlayingRef.current ||
        finishedRef.current ||
        closingStartedRef.current
      ) {
        return;
      }
      const started = await splashAudio.unlockAndPlay();
      if (started && active && !isSongPlayingRef.current) {
        audioUnlocked = true;
        setAudioStatus('playing');
      }
    };

    const handlePointerOrTouch = (e: Event) => {
      void attemptGestureUnlock(e.target as HTMLElement | null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        e.key === 'BrowserBack' ||
        e.key === 'GoBack'
      ) {
        e.preventDefault();
        handleSkip();
        return;
      }
      void attemptGestureUnlock(e.target as HTMLElement | null);
    };

    window.addEventListener('pointerdown', handlePointerOrTouch, { capture: true, passive: true });
    window.addEventListener('touchend', handlePointerOrTouch, { capture: true, passive: true });
    window.addEventListener('click', handlePointerOrTouch, { capture: true });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      active = false;
      window.removeEventListener('pointerdown', handlePointerOrTouch, { capture: true });
      window.removeEventListener('touchend', handlePointerOrTouch, { capture: true });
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
    if (audioStatus === 'playing' && splashAudio.isAudiblyPlaying()) {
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
      className={`fixed inset-0 z-[100] w-screen h-[100dvh] bg-black overflow-hidden flex flex-col items-center justify-between px-5 sm:px-10 lg:px-14 min-[1920px]:px-16 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] select-none transition-opacity ease-out splash-transition-reduce ${
        isTvScreen ? 'tv-hide-cursor' : ''
      } ${skipExiting ? 'duration-[380ms]' : 'duration-[800ms]'} ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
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

        {/* Subtle horizontal studio accent line in Phase 2 (never crosses over portrait face) */}
        <div
          className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-px opacity-30"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(34,211,238,0.6) 30%, rgba(236,72,153,0.6) 70%, transparent 100%)',
          }}
        />
      </div>

      {/* Top Studio Header & Sound Control */}
      <header className="relative z-20 w-full max-w-4xl min-[1920px]:max-w-6xl min-[2560px]:max-w-none min-[3200px]:px-6 flex items-center justify-between gap-3 pt-1">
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
          className={`min-h-11 px-4 sm:px-5 py-2 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 tv-focus-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
            audioStatus === 'playing' && !isSongPlaying
              ? 'border-cyan-400/55 bg-white/[0.1] text-white'
              : 'border-white/[0.18] bg-white/[0.06] text-zinc-200 hover:text-white hover:bg-white/[0.12]'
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
      <main className="relative z-10 flex-1 w-full max-w-5xl min-[1920px]:max-w-6xl min-[2560px]:max-w-7xl flex items-center justify-center my-2 min-h-0">
        {/* PHASE 1: 0–3 SECONDS — Crisp Native-Resolution Dreamly5 Logo Showcase (optimized for 16:9 Android TV & Google TV) */}
        <section
          aria-hidden={phase !== 'logo'}
          className={`absolute inset-0 flex flex-col items-center justify-center text-center px-3 transition-opacity duration-500 ease-out splash-transition-reduce ${
            phase === 'logo'
              ? 'opacity-100'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Crisp Native 3:2 (508×337) Logo Frame — zero 3D tilt blur or light-sweep washout */}
          <div
            className="relative w-[min(86vw,320px)] sm:w-[390px] md:w-[440px] lg:w-[480px] min-[1920px]:w-[508px] min-[2560px]:w-[680px] min-[3200px]:w-[860px] max-h-[42dvh] aspect-[508/337] rounded-3xl p-[3px] shrink-0"
            style={{
              background:
                'linear-gradient(135deg, #a855f7 0%, #22d3ee 36%, #ec4899 70%, #3b82f6 100%)',
              boxShadow:
                '0 0 48px rgba(34, 211, 238, 0.28), 0 0 92px rgba(168, 85, 247, 0.24)',
            }}
          >
            <div className="relative w-full h-full rounded-[21px] overflow-hidden bg-black flex items-center justify-center">
              {!gifError ? (
                <img
                  src={SPLASH_LOGO_GIF_URL}
                  alt="Dreamly5 Logo"
                  decoding="sync"
                  onError={() => setGifError(true)}
                  className="w-full h-full object-contain object-center"
                />
              ) : !markError ? (
                <img
                  src={FALLBACK_BRAND_MARK_URL}
                  alt="Dreamly5 Logo"
                  decoding="sync"
                  onError={() => setMarkError(true)}
                  className="w-full h-full object-contain object-center bg-black"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-purple-950 via-black to-cyan-950">
                  <Disc3 size={72} className="text-cyan-300" />
                </div>
              )}
            </div>
          </div>

          {/* Crisp Logo Bottom Title & Description (razor-sharp on 1080p & 4K TVs) */}
          <div className="relative mt-5 sm:mt-7 lg:mt-8 flex flex-col items-center space-y-2.5 sm:space-y-3 max-w-3xl min-[1920px]:max-w-4xl w-full px-2">
            <h1
              className="font-display font-extrabold text-xl sm:text-2xl md:text-3xl lg:text-4xl leading-tight tracking-tight text-white"
              style={{
                textShadow: '0 2px 18px rgba(34, 211, 238, 0.35)',
              }}
            >
              Welcome to{' '}
              <span className="text-cyan-300">Dreamly5</span>
              {' '}– Your Ultimate Music &amp; Live TV Experience
            </h1>

            <p className="text-sm sm:text-base lg:text-xl text-zinc-200 max-w-2xl leading-relaxed">
              Dreamly5 brings Music, Videos and Live TV together in one place.
            </p>

            {/* Clean Frequency Spectrum Bars */}
            <div className="h-9 sm:h-10 flex items-center justify-center gap-1.5 pt-2" aria-hidden="true">
              {barLevels.map((lvl, idx) => (
                <span
                  key={idx}
                  className="w-1 sm:w-1.5 h-8 rounded-full origin-center transition-transform duration-75"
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
                    opacity: audioStatus === 'playing' ? 0.72 + lvl * 0.28 : 0.45 + lvl * 0.3,
                  }}
                />
              ))}
            </div>
          </div>
        </section>

        {/* PHASE 2: 3–7 SECONDS — Crisp Admin Profile Welcome Screen */}
        <section
          aria-hidden={phase !== 'welcome'}
          className={`absolute inset-0 flex flex-col items-center justify-center text-center px-3 transition-opacity duration-500 ease-out splash-transition-reduce ${
            phase === 'welcome'
              ? 'opacity-100'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Crisp Circular Rings (no blurry drop-shadow masks) + Large Sharp Admin Portrait */}
          <div className="relative flex items-center justify-center w-56 h-56 sm:w-64 sm:h-64 md:w-72 md:h-72 lg:w-80 lg:h-80 shrink-0">
            {/* Outer Crisp Orbital Ring */}
            <div
              className="absolute inset-0 rounded-full border-2 border-dashed border-cyan-400/55 splash-holo-spin"
            />
            {/* Secondary Counter-Rotating Ring */}
            <div
              className="absolute inset-4 sm:inset-5 rounded-full border-2 border-purple-400/45 splash-holo-spin-reverse"
            >
              <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-cyan-300" />
              <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-pink-400" />
            </div>

            {/* Sharp Conic Photo Frame + Circular Admin Portrait (no scan beam over face) */}
            <div
              className="relative w-36 h-36 sm:w-44 sm:h-44 md:w-52 md:h-52 lg:w-56 lg:h-56 min-[1920px]:w-64 min-[1920px]:h-64 rounded-full p-[4px] flex items-center justify-center"
              style={{
                background:
                  'linear-gradient(135deg, #a855f7 0%, #22d3ee 36%, #ec4899 70%, #3b82f6 100%)',
                boxShadow:
                  '0 0 40px rgba(34, 211, 238, 0.32), 0 0 72px rgba(168, 85, 247, 0.25)',
              }}
            >
              <div className="relative w-full h-full rounded-full overflow-hidden bg-zinc-950 ring-2 ring-black flex items-center justify-center">
                {!adminPhotoError ? (
                  <img
                    src={DEVELOPER_INFO.logo}
                    alt={`${DEVELOPER_INFO.name} — Dreamly5 Music Admin`}
                    referrerPolicy="no-referrer"
                    decoding="sync"
                    onError={() => setAdminPhotoError(true)}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-purple-900 via-zinc-950 to-cyan-900">
                    <span className="font-display text-4xl sm:text-5xl font-bold text-white tracking-tight">
                      MB
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Attribution Only: CREATED & DESIGNED BY MUKESH */}
          <div className="mt-7 sm:mt-9 flex flex-col items-center gap-2 w-full max-w-lg">
            <span className="text-xs sm:text-sm lg:text-base font-mono-tabular uppercase tracking-[0.28em] text-zinc-200">
              CREATED &amp; DESIGNED BY
            </span>
            <h2
              className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold uppercase tracking-[0.34em] text-white"
              style={{
                textShadow: '0 2px 20px rgba(168, 85, 247, 0.45)',
              }}
            >
              MUKESH
            </h2>
          </div>
        </section>
      </main>

      {/* Bottom Bar: TAP TO SKIP Action (auto-focused on Android TV / Google TV) */}
      <footer className="relative z-20 w-full max-w-md min-[1920px]:max-w-xl flex flex-col items-center gap-2 pb-1">
        <button
          ref={skipBtnRef}
          type="button"
          data-splash-control="true"
          disabled={exiting}
          onClick={handleSkip}
          className="tv-focus-ring min-h-12 px-8 py-3 rounded-xl border-2 border-cyan-400/65 bg-white/[0.1] hover:bg-white/[0.18] text-white font-display font-semibold text-xs sm:text-sm lg:text-base tracking-[0.18em] uppercase inline-flex items-center gap-2.5 transition-all active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/80 disabled:opacity-50"
        >
          <span>{isTvScreen ? 'PRESS OK TO SKIP' : 'TAP TO SKIP'}</span>
          <FastForward size={16} className="text-cyan-300 shrink-0" />
        </button>
      </footer>
    </div>
  );
}
