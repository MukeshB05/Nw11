import { INTRO_SOUNDTRACK_URL } from './constants';

// SplashScreen intro soundtrack engine playing strictly https://dreamly7.pages.dev/intro/audio.m4a
// Attempts immediate unmuted playback on website open (direct HTMLAudioElement when AudioContext is suspended,
// or routed through Web Audio GainNode + AnalyserNode when AudioContext is running) and smoothly falls back
// to muted pre-buffering + instant gesture unlock if the browser enforces autoplay restrictions.

class SplashAudioEngine {
  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private muted = false;
  private running = false;
  private stopped = false;
  private fadeOutInterval: number | null = null;
  private onEndedCallback: (() => void) | null = null;

  public setOnEnded(cb: (() => void) | null) {
    this.onEndedCallback = cb;
  }

  private clearFadeOutInterval() {
    if (this.fadeOutInterval !== null) {
      window.clearInterval(this.fadeOutInterval);
      this.fadeOutInterval = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx({ latencyHint: 'playback' });
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.88;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.82;

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }

    return this.ctx;
  }

  private ensureAudioElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    this.clearFadeOutInterval();

    if (!this.audioEl) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.src = INTRO_SOUNDTRACK_URL;
      el.volume = 0.88;
      el.setAttribute('playsinline', 'true');
      el.setAttribute('webkit-playsinline', 'true');

      el.addEventListener('ended', () => {
        if (!this.stopped) {
          this.running = false;
          this.onEndedCallback?.();
        }
      });

      el.addEventListener('error', () => {
        if (!this.stopped) {
          this.running = false;
        }
      });

      this.audioEl = el;
    }

    return this.audioEl;
  }

  private attachWebAudioIfRunning(): boolean {
    if (!this.audioEl || !this.ctx || !this.masterGain) return false;
    if (this.ctx.state !== 'running') return false;
    if (this.mediaSource) return true;

    try {
      this.masterGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      this.mediaSource = this.ctx.createMediaElementSource(this.audioEl);
      this.mediaSource.connect(this.masterGain);
      this.audioEl.volume = 1;
      return true;
    } catch {
      this.mediaSource = null;
      return false;
    }
  }

  private fadeGainTo(target: number, durationSec: number) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.linearRampToValueAtTime(Math.max(0.0001, target), now + durationSec);
  }

  public async start(initiallyMuted = false): Promise<'playing' | 'blocked' | 'muted'> {
    this.stopped = false;
    this.muted = initiallyMuted;

    const audio = this.ensureAudioElement();
    const ctx = this.ensureContext();
    if (!audio) return 'blocked';

    if (initiallyMuted) {
      audio.muted = true;
      if (this.mediaSource) {
        this.fadeGainTo(0.0001, 0.05);
      }
      return 'muted';
    }

    // Attempt brief resume if the environment already permits AudioContext at load time
    if (ctx && ctx.state === 'suspended') {
      try {
        await Promise.race([
          ctx.resume(),
          new Promise<void>((resolve) => window.setTimeout(resolve, 80)),
        ]);
      } catch {
        // Suspended until user gesture; continue with direct HTMLAudioElement autoplay check
      }
    }

    if (this.stopped) return 'muted';

    const webAudioAttached = this.attachWebAudioIfRunning();

    try {
      audio.muted = false;
      audio.volume = webAudioAttached ? 1 : 0.88;
      if (audio.ended) {
        audio.currentTime = 0;
      }
      await audio.play();
      if (this.stopped) return 'muted';
      this.running = true;
      if (webAudioAttached) {
        this.fadeGainTo(0.88, 0.45);
      }
      return 'playing';
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || (err instanceof DOMException && err.name === 'NotAllowedError')) {
        // Pre-buffer silently muted so the instant any touch/click occurs it unmutes with zero delay
        try {
          audio.muted = true;
          audio.volume = webAudioAttached ? 1 : 0.88;
          await audio.play();
        } catch {
          // Ignore muted autoplay failure; unlockAndPlay will call play() synchronously on first gesture
        }
        this.running = false;
        return 'blocked';
      }
      this.running = false;
      return 'blocked';
    }
  }

  public async unlockAndPlay(): Promise<boolean> {
    this.stopped = false;
    this.muted = false;

    const audio = this.ensureAudioElement();
    const ctx = this.ensureContext();
    if (!audio) return false;

    try {
      // Trigger play() and resume() synchronously within the same user-gesture tick
      // so mobile WebViews (Facebook, Instagram, iOS Safari) and desktop browsers do not lose activation.
      const resumePromise = ctx && ctx.state === 'suspended' ? ctx.resume().catch(() => {}) : Promise.resolve();
      const webAudioAttached = Boolean(this.mediaSource);
      audio.muted = false;
      audio.volume = webAudioAttached ? 1 : 0.88;
      if (audio.ended) {
        audio.currentTime = 0;
      }
      const playPromise = audio.paused ? audio.play() : Promise.resolve();
      await Promise.all([resumePromise, playPromise]);

      if (this.stopped) return false;
      if (!this.mediaSource && ctx && ctx.state === 'running') {
        const attached = this.attachWebAudioIfRunning();
        if (attached) {
          this.fadeGainTo(0.88, 0.35);
        }
      } else if (this.mediaSource) {
        this.fadeGainTo(0.88, 0.35);
      }

      this.running = true;
      return true;
    } catch {
      this.running = false;
      return false;
    }
  }

  public async setMuted(muted: boolean): Promise<boolean> {
    this.muted = muted;
    if (!muted) {
      return this.unlockAndPlay();
    }
    this.running = false;
    if (this.mediaSource) {
      this.fadeGainTo(0.0001, 0.25);
    }
    if (this.audioEl) {
      this.audioEl.muted = true;
      if (!this.audioEl.paused) {
        window.setTimeout(() => {
          if (this.muted && this.audioEl && !this.audioEl.paused) {
            this.audioEl.pause();
          }
        }, 260);
      }
    }
    return false;
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (
      !this.analyser ||
      !this.mediaSource ||
      !this.running ||
      this.muted ||
      this.ctx?.state !== 'running'
    ) {
      return false;
    }
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  public stop(fadeOut = true) {
    this.stopped = true;
    this.running = false;
    this.onEndedCallback = null;
    this.clearFadeOutInterval();

    const fadeMs = fadeOut ? 360 : 40;
    const hadMediaSource = Boolean(this.mediaSource);
    if (hadMediaSource && this.ctx && this.masterGain) {
      try {
        this.fadeGainTo(0.0001, fadeMs / 1000);
      } catch {
        // ignore teardown ramp errors
      }
    }

    const audio = this.audioEl;
    const ctx = this.ctx;

    this.audioEl = null;
    this.mediaSource = null;
    this.ctx = null;
    this.masterGain = null;
    this.analyser = null;

    if (!hadMediaSource && audio && fadeOut && !audio.paused && !audio.muted) {
      const startVol = audio.volume;
      const steps = 8;
      const stepMs = Math.floor(fadeMs / steps);
      let currentStep = 0;
      this.fadeOutInterval = window.setInterval(() => {
        currentStep += 1;
        const ratio = Math.max(0, 1 - currentStep / steps);
        try {
          audio.volume = startVol * ratio;
        } catch {
          // ignore
        }
        if (currentStep >= steps) {
          this.clearFadeOutInterval();
        }
      }, stepMs);
    }

    window.setTimeout(() => {
      this.clearFadeOutInterval();
      if (audio) {
        try {
          audio.pause();
          audio.src = '';
        } catch {
          // ignore
        }
      }
      if (ctx && ctx.state !== 'closed') {
        ctx.close().catch(() => {});
      }
    }, fadeMs + 60);
  }
}

export const splashAudio = new SplashAudioEngine();
