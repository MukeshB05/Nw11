import { INTRO_SOUNDTRACK_URL } from './constants';

// SplashScreen intro soundtrack engine powered by https://dreamly7.pages.dev/intro/audio.m4a
// Connects HTMLAudioElement -> Web Audio GainNode + AnalyserNode for smooth fades & live visualizer bars,
// with automatic studio synth fallback if offline or if the remote stream cannot be loaded.

class SplashAudioEngine {
  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private loopTimer: number | null = null;
  private activeNodes: AudioNode[] = [];
  private muted = false;
  private running = false;
  private stopped = false;
  private usingFallbackSynth = false;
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
      this.ctx = new AudioCtx();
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

      el.addEventListener('ended', () => {
        if (!this.stopped) {
          this.running = false;
          this.onEndedCallback?.();
        }
      });

      el.addEventListener('error', () => {
        if (!this.stopped && !this.usingFallbackSynth && !this.muted) {
          this.startFallbackSynth();
        }
      });

      try {
        this.mediaSource = ctx.createMediaElementSource(el);
        this.mediaSource.connect(this.masterGain);
      } catch {
        // Ignore if element cannot attach to Web Audio graph
      }

      this.audioEl = el;
    }

    return this.audioEl;
  }

  private scheduleSynthPhrase() {
    if (this.stopped || !this.ctx || !this.padFilter || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime + 0.04;
    const chords: number[][] = [
      [146.83, 220.0, 277.18, 329.63, 369.99],
      [123.47, 185.0, 246.94, 293.66, 329.63],
      [98.0, 196.0, 246.94, 293.66, 369.99],
      [110.0, 220.0, 277.18, 329.63, 369.99],
    ];
    const chordDuration = 2.4;

    chords.forEach((notes, chordIdx) => {
      const chordStart = now + chordIdx * chordDuration;
      notes.forEach((freq, voiceIdx) => {
        if (!this.ctx || !this.padFilter) return;
        const osc = this.ctx.createOscillator();
        const voiceGain = this.ctx.createGain();
        osc.type = voiceIdx % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, chordStart);
        osc.detune.setValueAtTime((voiceIdx - 2) * 3.5, chordStart);

        const targetLevel = voiceIdx === 0 ? 0.14 : 0.075;
        voiceGain.gain.setValueAtTime(0.0001, chordStart);
        voiceGain.gain.linearRampToValueAtTime(targetLevel, chordStart + 0.45);
        voiceGain.gain.setValueAtTime(targetLevel, chordStart + chordDuration - 0.55);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, chordStart + chordDuration + 0.25);

        osc.connect(voiceGain);
        voiceGain.connect(this.padFilter);
        osc.start(chordStart);
        osc.stop(chordStart + chordDuration + 0.3);
        this.activeNodes.push(osc);
      });
    });

    if (this.activeNodes.length > 48) {
      this.activeNodes = this.activeNodes.slice(-24);
    }
  }

  private startFallbackSynth() {
    if (this.stopped || this.usingFallbackSynth) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;

    this.usingFallbackSynth = true;
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 1850;
    this.padFilter.connect(this.masterGain);

    this.running = true;
    this.scheduleSynthPhrase();
    this.loopTimer = window.setInterval(() => {
      if (!this.stopped && this.ctx?.state === 'running') {
        this.scheduleSynthPhrase();
      }
    }, 9500);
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
    this.usingFallbackSynth = false;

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
      this.fadeGainTo(0.85, 0.6);
      return 'playing';
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError') {
        return 'blocked';
      }
      // Network/decode issue on remote URL -> graceful synth fallback
      this.startFallbackSynth();
      this.fadeGainTo(0.24, 0.7);
      return 'playing';
    }
  }

  public async unlockAndPlay(): Promise<boolean> {
    this.stopped = false;
    this.muted = false;

    const ctx = this.ensureContext();
    const audio = this.ensureAudioElement();
    if (!ctx || !audio || !this.masterGain) return false;

    const resumePromise = ctx.state === 'suspended' ? ctx.resume().catch(() => {}) : Promise.resolve();

    if (this.usingFallbackSynth) {
      await resumePromise;
      if (ctx.state !== 'running') return false;
      this.running = true;
      this.fadeGainTo(0.24, 0.45);
      return true;
    }

    try {
      audio.muted = false;
      const playPromise = audio.paused ? audio.play() : Promise.resolve();
      await Promise.all([resumePromise, playPromise]);
      if (ctx.state !== 'running') return false;
      this.running = true;
      this.fadeGainTo(0.85, 0.45);
      return true;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError') {
        return false;
      }
      await resumePromise;
      if (ctx.state !== 'running') return false;
      this.startFallbackSynth();
      this.fadeGainTo(0.24, 0.45);
      return true;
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

    if (this.loopTimer !== null) {
      window.clearInterval(this.loopTimer);
      this.loopTimer = null;
    }

    const fadeMs = fadeOut ? 360 : 40;
    if (this.ctx && this.masterGain) {
      try {
        this.fadeGainTo(0.0001, fadeMs / 1000);
      } catch {
        // ignore teardown ramp errors
      }
    }

    const audio = this.audioEl;
    const nodes = [...this.activeNodes];
    const ctx = this.ctx;

    this.activeNodes = [];
    this.audioEl = null;
    this.mediaSource = null;
    this.ctx = null;
    this.masterGain = null;
    this.padFilter = null;
    this.analyser = null;
    this.usingFallbackSynth = false;

    window.setTimeout(() => {
      if (audio) {
        try {
          audio.pause();
          audio.src = '';
        } catch {
          // ignore
        }
      }
      for (const n of nodes) {
        try {
          if ('stop' in n && typeof (n as OscillatorNode).stop === 'function') {
            (n as OscillatorNode).stop();
          }
          n.disconnect();
        } catch {
          // already stopped
        }
      }
      if (ctx && ctx.state !== 'closed') {
        ctx.close().catch(() => {});
      }
    }, fadeMs + 60);
  }
}

export const splashAudio = new SplashAudioEngine();
