import { INTRO_SOUNDTRACK_URL } from './constants';

// SplashScreen intro soundtrack engine playing strictly https://dreamly7.pages.dev/intro/audio.m4a
// Connects HTMLAudioElement -> Web Audio GainNode + AnalyserNode for smooth fades & live visualizer bars.

class SplashAudioEngine {
  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private muted = false;
  private running = false;
  private stopped = false;
  private onEndedCallback: (() => void) | null = null;

  public setOnEnded(cb: (() => void) | null) {
    this.onEndedCallback = cb;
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
      this.masterGain.gain.value = 0.0001;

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
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return null;

    if (!this.audioEl) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.src = INTRO_SOUNDTRACK_URL;
      el.volume = 1;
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

      try {
        this.mediaSource = ctx.createMediaElementSource(el);
        this.mediaSource.connect(this.masterGain);
      } catch {
        // Element continues direct playback if Web Audio media attachment is restricted
      }

      this.audioEl = el;
    }

    return this.audioEl;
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

    const ctx = this.ensureContext();
    const audio = this.ensureAudioElement();
    if (!ctx || !audio || !this.masterGain) return 'blocked';

    if (initiallyMuted) {
      this.fadeGainTo(0.0001, 0.05);
      return 'muted';
    }

    try {
      if (ctx.state === 'suspended') {
        await Promise.race([
          ctx.resume(),
          new Promise<void>((resolve) => window.setTimeout(resolve, 120)),
        ]);
      }
    } catch {
      // Browser blocked autoplay before user gesture
    }

    if (this.stopped) return 'muted';
    if (ctx.state !== 'running') {
      return 'blocked';
    }

    try {
      audio.muted = false;
      audio.currentTime = 0;
      await audio.play();
      this.running = true;
      this.fadeGainTo(0.88, 0.55);
      return 'playing';
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError') {
        return 'blocked';
      }
      this.running = false;
      return 'muted';
    }
  }

  public async unlockAndPlay(): Promise<boolean> {
    this.stopped = false;
    this.muted = false;

    const ctx = this.ensureContext();
    const audio = this.ensureAudioElement();
    if (!ctx || !audio || !this.masterGain) return false;

    const resumePromise = ctx.state === 'suspended' ? ctx.resume().catch(() => {}) : Promise.resolve();

    try {
      audio.muted = false;
      const playPromise = audio.paused ? audio.play() : Promise.resolve();
      await Promise.all([resumePromise, playPromise]);
      if (ctx.state !== 'running') return false;
      this.running = true;
      this.fadeGainTo(0.88, 0.45);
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
    this.fadeGainTo(0.0001, 0.25);
    if (this.audioEl && !this.audioEl.paused) {
      window.setTimeout(() => {
        if (this.muted && this.audioEl && !this.audioEl.paused) {
          this.audioEl.pause();
        }
      }, 260);
    }
    return false;
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.running || this.muted || this.ctx?.state !== 'running') {
      return false;
    }
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  public stop(fadeOut = true) {
    this.stopped = true;
    this.running = false;
    this.onEndedCallback = null;

    const fadeMs = fadeOut ? 360 : 40;
    if (this.ctx && this.masterGain) {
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

    window.setTimeout(() => {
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
