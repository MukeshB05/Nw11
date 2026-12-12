import { EQ_FREQUENCIES } from './constants';

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onEnded: () => void;
  onCrossfadeTrigger: () => void;
  onPlayStateChange: (playing: boolean) => void;
  onError: (message: string) => void;
}

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private deckA: HTMLAudioElement;
  private deckB: HTMLAudioElement;
  private activeDeck: 'A' | 'B' = 'A';
  private gainA: GainNode | null = null;
  private gainB: GainNode | null = null;
  private preampNode: GainNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private isGraphConnected = false;
  private crossfadeSeconds = 4;
  private crossfadeTriggered = false;
  private volume = 1;
  private sleepRatio = 1;
  private eqBands: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  private preampDb = 0;
  private callbacks: AudioEngineCallbacks | null = null;

  constructor() {
    this.deckA = new Audio();
    this.deckB = new Audio();
    this.deckA.crossOrigin = 'anonymous';
    this.deckB.crossOrigin = 'anonymous';
    this.deckA.preload = 'auto';
    this.deckB.preload = 'auto';
    this.deckA.setAttribute('playsinline', 'true');
    this.deckB.setAttribute('playsinline', 'true');
    this.deckA.setAttribute('webkit-playsinline', 'true');
    this.deckB.setAttribute('webkit-playsinline', 'true');

    const initialGain = this.toPerceptualGain(this.volume);
    try {
      this.deckA.volume = initialGain;
      this.deckB.volume = initialGain;
    } catch {
      // Ignore read-only element volume on iOS Safari
    }

    this.bindDeckEvents(this.deckA, 'A');
    this.bindDeckEvents(this.deckB, 'B');
  }

  public unlock() {
    this.ensureAudioGraph();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setCallbacks(cb: AudioEngineCallbacks) {
    this.callbacks = cb;
  }

  private bindDeckEvents(audio: HTMLAudioElement, deckId: 'A' | 'B') {
    const emitPosition = () => {
      if (this.activeDeck !== deckId) return;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      const cur = audio.currentTime || 0;
      this.callbacks?.onTimeUpdate(cur, dur);
    };

    audio.addEventListener('loadedmetadata', emitPosition);
    audio.addEventListener('durationchange', emitPosition);
    audio.addEventListener('seeked', emitPosition);

    audio.addEventListener('timeupdate', () => {
      if (this.activeDeck !== deckId) return;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      const cur = audio.currentTime || 0;
      this.callbacks?.onTimeUpdate(cur, dur);

      if (
        this.crossfadeSeconds > 0 &&
        dur > this.crossfadeSeconds + 4 &&
        !this.crossfadeTriggered &&
        dur - cur <= this.crossfadeSeconds &&
        !audio.paused
      ) {
        this.crossfadeTriggered = true;
        this.callbacks?.onCrossfadeTrigger();
      }
    });

    audio.addEventListener('ended', () => {
      if (this.activeDeck !== deckId) return;
      if (!this.crossfadeTriggered) {
        this.callbacks?.onEnded();
      }
    });

    audio.addEventListener('play', () => {
      if (this.activeDeck === deckId) {
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        this.callbacks?.onPlayStateChange(true);
      }
    });

    audio.addEventListener('pause', () => {
      if (this.activeDeck === deckId) this.callbacks?.onPlayStateChange(false);
    });

    audio.addEventListener('error', () => {
      if (this.activeDeck === deckId && audio.src) {
        this.callbacks?.onError('Audio stream unavailable for this track.');
      }
    });
  }

  private ensureAudioGraph() {
    if (this.isGraphConnected) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      const srcA = this.ctx.createMediaElementSource(this.deckA);
      const srcB = this.ctx.createMediaElementSource(this.deckB);

      this.gainA = this.ctx.createGain();
      this.gainB = this.ctx.createGain();
      this.gainA.gain.value = 1;
      this.gainB.gain.value = 0;

      this.preampNode = this.ctx.createGain();
      this.preampNode.gain.value = Math.pow(10, this.preampDb / 20);

      this.filters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.frequency.value = freq;
        if (idx === 0) filter.type = 'lowshelf';
        else if (idx === EQ_FREQUENCIES.length - 1) filter.type = 'highshelf';
        else {
          filter.type = 'peaking';
          filter.Q.value = 1.4;
        }
        filter.gain.value = this.eqBands[idx] || 0;
        return filter;
      });

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.82;

      this.masterGain = this.ctx.createGain();
      const gainVal = this.toPerceptualGain(this.volume * this.sleepRatio);
      this.masterGain.gain.value = gainVal;

      srcA.connect(this.gainA);
      srcB.connect(this.gainB);
      this.gainA.connect(this.preampNode);
      this.gainB.connect(this.preampNode);

      let prevNode: AudioNode = this.preampNode;
      for (const f of this.filters) {
        prevNode.connect(f);
        prevNode = f;
      }
      prevNode.connect(this.analyser);
      this.analyser.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Keep HTMLMediaElement volume at 1 when routed through Web Audio so masterGain controls volume universally
      try {
        this.deckA.volume = 1;
        this.deckB.volume = 1;
      } catch {
        // Ignore read-only element volume on iOS
      }
      this.deckA.muted = this.volume * this.sleepRatio === 0;
      this.deckB.muted = this.volume * this.sleepRatio === 0;
      this.ctx.addEventListener('statechange', () => {
        if (this.ctx?.state === 'running') {
          this.applyVolumeToOutputs();
        }
      });
      this.isGraphConnected = true;
    } catch {
      // Fallback gracefully to direct HTML5 audio if Web Audio graph is restricted
      this.isGraphConnected = false;
    }
  }

  private toPerceptualGain(vol: number): number {
    const clamped = Math.max(0, Math.min(1, vol));
    if (clamped === 0) return 0;
    return Math.pow(clamped, 1.75);
  }

  private applyVolumeToOutputs() {
    const effectiveVol = Math.max(0, Math.min(1, this.volume * this.sleepRatio));
    const gainVal = this.toPerceptualGain(effectiveVol);
    const isMuted = effectiveVol === 0;

    this.deckA.muted = isMuted;
    this.deckB.muted = isMuted;

    if (this.isGraphConnected && this.masterGain && this.ctx) {
      // Keep element volumes at unity so Web Audio masterGain is the single source of truth on all browsers/devices
      try {
        if (this.deckA.volume !== 1) this.deckA.volume = 1;
        if (this.deckB.volume !== 1) this.deckB.volume = 1;
      } catch {
        // Ignore on iOS Safari
      }

      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      if (isMuted) {
        this.masterGain.gain.setValueAtTime(0, now);
        this.masterGain.gain.value = 0;
      } else if (this.ctx.state === 'running') {
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(gainVal, now + 0.02);
      } else {
        this.masterGain.gain.setValueAtTime(gainVal, now);
        this.masterGain.gain.value = gainVal;
      }
    } else {
      try {
        this.deckA.volume = gainVal;
        this.deckB.volume = gainVal;
      } catch {
        // Ignore on iOS Safari if Web Audio was unavailable
      }
    }
  }

  public async playUrl(url: string, withCrossfade = false): Promise<void> {
    this.ensureAudioGraph();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const prevActiveDeck = this.activeDeck;
    const outgoingDeck = prevActiveDeck === 'A' ? this.deckA : this.deckB;
    const incomingId: 'A' | 'B' = withCrossfade
      ? prevActiveDeck === 'A'
        ? 'B'
        : 'A'
      : prevActiveDeck;
    const incomingDeck = incomingId === 'A' ? this.deckA : this.deckB;
    const incomingGain = incomingId === 'A' ? this.gainA : this.gainB;
    const otherGain = incomingId === 'A' ? this.gainB : this.gainA;
    const outgoingGain = prevActiveDeck === 'A' ? this.gainA : this.gainB;

    this.crossfadeTriggered = false;

    if (!withCrossfade) {
      outgoingDeck.pause();
      outgoingDeck.currentTime = 0;
      const otherDeck = incomingId === 'A' ? this.deckB : this.deckA;
      otherDeck.pause();
    }

    this.activeDeck = incomingId;
    incomingDeck.src = url;
    incomingDeck.load();

    this.applyVolumeToOutputs();

    if (this.ctx && incomingGain && otherGain && outgoingGain) {
      const now = this.ctx.currentTime;
      if (withCrossfade && this.crossfadeSeconds > 0 && incomingId !== prevActiveDeck && !outgoingDeck.paused) {
        incomingGain.gain.cancelScheduledValues(now);
        incomingGain.gain.setValueAtTime(0.001, now);
        incomingGain.gain.linearRampToValueAtTime(1, now + this.crossfadeSeconds);

        outgoingGain.gain.cancelScheduledValues(now);
        outgoingGain.gain.setValueAtTime(outgoingGain.gain.value || 1, now);
        outgoingGain.gain.linearRampToValueAtTime(0.001, now + this.crossfadeSeconds);

        setTimeout(() => {
          if (this.activeDeck === incomingId) {
            outgoingDeck.pause();
            outgoingDeck.currentTime = 0;
          }
        }, this.crossfadeSeconds * 1000 + 150);
      } else {
        incomingGain.gain.cancelScheduledValues(now);
        incomingGain.gain.setValueAtTime(1, now);
        incomingGain.gain.value = 1;
        otherGain.gain.cancelScheduledValues(now);
        otherGain.gain.setValueAtTime(0, now);
        otherGain.gain.value = 0;
      }
    }

    await incomingDeck.play();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.applyVolumeToOutputs();
  }

  public async togglePlay(shouldPlay?: boolean): Promise<boolean> {
    this.ensureAudioGraph();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const deck = this.activeDeck === 'A' ? this.deckA : this.deckB;
    const activeGain = this.activeDeck === 'A' ? this.gainA : this.gainB;
    const otherGain = this.activeDeck === 'A' ? this.gainB : this.gainA;
    const playTarget = typeof shouldPlay === 'boolean' ? shouldPlay : deck.paused;
    if (playTarget) {
      if (deck.src) {
        if (this.ctx && activeGain && otherGain) {
          const now = this.ctx.currentTime;
          activeGain.gain.cancelScheduledValues(now);
          activeGain.gain.setValueAtTime(1, now);
          activeGain.gain.value = 1;
          otherGain.gain.cancelScheduledValues(now);
          otherGain.gain.setValueAtTime(0, now);
          otherGain.gain.value = 0;
        }
        await deck.play();
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        this.applyVolumeToOutputs();
      }
      return true;
    } else {
      deck.pause();
      this.deckA.pause();
      this.deckB.pause();
      return false;
    }
  }

  public seek(seconds: number): { position: number; duration: number } {
    const deck = this.activeDeck === 'A' ? this.deckA : this.deckB;
    const dur = Number.isFinite(deck.duration) ? deck.duration : 0;
    if (dur > 0) {
      const clamped = Math.max(0, Math.min(dur, seconds));
      deck.currentTime = clamped;
      return { position: clamped, duration: dur };
    }
    return { position: 0, duration: 0 };
  }

  public seekBy(deltaSeconds: number): { position: number; duration: number } {
    const deck = this.activeDeck === 'A' ? this.deckA : this.deckB;
    const dur = Number.isFinite(deck.duration) ? deck.duration : 0;
    const cur = deck.currentTime || 0;
    return this.seek(cur + deltaSeconds);
  }

  public getPosition(): { position: number; duration: number } {
    const deck = this.activeDeck === 'A' ? this.deckA : this.deckB;
    return {
      position: deck.currentTime || 0,
      duration: Number.isFinite(deck.duration) ? deck.duration : 0,
    };
  }

  public setVolume(vol: number) {
    const safeVol = Number.isFinite(vol) ? vol : 1;
    this.volume = Math.max(0, Math.min(1, safeVol));
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.applyVolumeToOutputs();
  }

  public fadeVolumeForSleep(ratio: number) {
    this.sleepRatio = Math.max(0, Math.min(1, ratio));
    this.applyVolumeToOutputs();
  }

  public setCrossfadeSeconds(sec: number) {
    this.crossfadeSeconds = Math.max(0, Math.min(12, sec));
  }

  public setEqBands(bands: number[]) {
    this.eqBands = bands.slice(0, 10);
    if (this.ctx && this.filters.length === 10) {
      const now = this.ctx.currentTime;
      this.filters.forEach((f, idx) => {
        f.gain.setTargetAtTime(this.eqBands[idx] || 0, now, 0.03);
      });
    }
  }

  public setPreamp(db: number) {
    this.preampDb = Math.max(-12, Math.min(12, db));
    if (this.preampNode && this.ctx) {
      this.preampNode.gain.setTargetAtTime(Math.pow(10, this.preampDb / 20), this.ctx.currentTime, 0.03);
    }
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }
}

export const audioEngine = new StudioAudioEngine();

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
