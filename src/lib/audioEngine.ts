import { EQ_FREQUENCIES } from './constants';

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onEnded: () => void;
  onCrossfadeTrigger: () => void;
  onPlayStateChange: (playing: boolean) => void;
  onError: (message: string) => void;
}

export interface AudioProcessingStatus {
  graphConnected: boolean;
  contextState: AudioContextState | 'uninitialized';
  dolbyActive: boolean;
  dolbyAtmosActive: boolean;
  spatialActive: boolean;
  spatialEngineLabel: string;
  atmosEngineLabel: string;
  gaplessActive: boolean;
}

function createSpatialImpulseResponse(
  ctx: AudioContext,
  durationSec = 0.36,
  preDelaySec = 0.014,
  damping = 0.68
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const preDelaySamples = Math.floor(sampleRate * preDelaySec);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    const span = Math.max(1, length - preDelaySamples);
    const fadeInSamples = Math.max(1, Math.floor(sampleRate * 0.015));

    for (let i = preDelaySamples; i < length; i++) {
      const t = (i - preDelaySamples) / span;
      const fadeIn = Math.min(1, (i - preDelaySamples) / fadeInSamples);
      const env = Math.pow(1 - t, 2.7) * fadeIn;
      const white = Math.random() * 2 - 1;
      lp = lp * damping + white * (1 - damping);
      data[i] = lp * env;
    }

    const tapOffsets = ch === 0 ? [0.016, 0.029, 0.047] : [0.021, 0.034, 0.053];
    const tapAmps = [0.46, 0.3, 0.2];
    tapOffsets.forEach((sec, idx) => {
      const pos = Math.floor(sec * sampleRate);
      if (pos < length) {
        data[pos] += tapAmps[idx] * (idx % 2 === 0 ? 1 : -0.8);
      }
    });
  }

  return buffer;
}

function setPannerPosition(panner: PannerNode, x: number, y: number, z: number) {
  if ('positionX' in panner && panner.positionX) {
    panner.positionX.value = x;
    panner.positionY.value = y;
    panner.positionZ.value = z;
  } else {
    (panner as unknown as { setPosition: (px: number, py: number, pz: number) => void }).setPosition(
      x,
      y,
      z
    );
  }
}

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private deckA: HTMLAudioElement;
  private deckB: HTMLAudioElement;
  private activeDeck: 'A' | 'B' = 'A';
  private gainA: GainNode | null = null;
  private gainB: GainNode | null = null;
  private preampNode: GainNode | null = null;

  // Dolby Audio DSP Stage (lazy-connected wet path so inactive = zero compression/CPU)
  private dolbyDryGain: GainNode | null = null;
  private dolbyWetGain: GainNode | null = null;
  private dolbyLowShelf: BiquadFilterNode | null = null;
  private dolbyOut: GainNode | null = null;
  private dolbyWetConnected = false;
  private dolbyDisconnectTimer: number | null = null;

  private filters: BiquadFilterNode[] = [];
  private eqOutNode: AudioNode | null = null;

  // Spatial Audio / 3D HRTF Surround Sound Stage (lazy-connected wet path)
  private spatialDryGain: GainNode | null = null;
  private spatialWetGain: GainNode | null = null;
  private spatialWetEntry: GainNode | null = null;
  private spatialOut: GainNode | null = null;
  private spatialWetConnected = false;
  private spatialDisconnectTimer: number | null = null;
  private spatialEngineLabel = '3D HRTF Binaural + Surround Room DSP';

  // Dolby Atmos Soundbar Stage (lazy-connected wet path)
  private atmosDryGain: GainNode | null = null;
  private atmosWetGain: GainNode | null = null;
  private atmosWetEntry: GainNode | null = null;
  private atmosOut: GainNode | null = null;
  private atmosWetConnected = false;
  private atmosDisconnectTimer: number | null = null;
  private atmosEngineLabel = '3D Object Audio + Upward-Firing Height Drivers';

  private analyser: AnalyserNode | null = null;
  private safetyLimiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private isGraphConnected = false;

  private crossfadeSeconds = 4;
  private crossfadeTriggered = false;
  private gaplessEnabled = true;
  private gaplessTriggered = false;
  private preloadedDeck: 'A' | 'B' | null = null;
  private preloadedUrl: string | null = null;
  private switchingDecks = false;
  private desiredPlaying = false;
  private stallWatchdog: number | null = null;

  private dolbyEnabled = false;
  private dolbyAtmosEnabled = false;
  private spatialAudioEnabled = false;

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
    this.bindLifecycleListeners();
  }

  private bindLifecycleListeners() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const recover = () => this.resumeContextIfPlaying();
    document.addEventListener('visibilitychange', recover);
    window.addEventListener('pageshow', recover);
    window.addEventListener('focus', recover);
  }

  public handleAppVisibilityChange() {
    this.resumeContextIfPlaying();
  }

  private resumeContextIfPlaying() {
    const activeEl = this.activeDeck === 'A' ? this.deckA : this.deckB;
    if (!this.ctx) return;
    if ((this.desiredPlaying || !activeEl.paused) && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
  }

  private clearStallWatchdog() {
    if (this.stallWatchdog !== null) {
      window.clearTimeout(this.stallWatchdog);
      this.stallWatchdog = null;
    }
  }

  public unlock() {
    this.ensureAudioGraph();
    if (this.ctx && this.ctx.state !== 'running') {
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

      const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const allowCrossfade = !isHidden && this.crossfadeSeconds > 0;

      if (
        allowCrossfade &&
        dur > this.crossfadeSeconds + 4 &&
        !this.crossfadeTriggered &&
        dur - cur <= this.crossfadeSeconds &&
        !audio.paused
      ) {
        this.crossfadeTriggered = true;
        this.callbacks?.onCrossfadeTrigger();
      } else if (
        this.gaplessEnabled &&
        (!allowCrossfade || this.crossfadeSeconds === 0) &&
        dur > 2 &&
        !this.crossfadeTriggered &&
        !this.gaplessTriggered &&
        dur - cur <= 0.12 &&
        !audio.paused
      ) {
        this.gaplessTriggered = true;
        this.callbacks?.onEnded();
      }
    });

    audio.addEventListener('ended', () => {
      if (this.activeDeck !== deckId) return;
      this.clearStallWatchdog();
      this.desiredPlaying = false;
      if (!this.crossfadeTriggered && !this.gaplessTriggered) {
        this.callbacks?.onEnded();
      }
    });

    audio.addEventListener('play', () => {
      if (this.activeDeck === deckId) {
        this.desiredPlaying = true;
        if (this.ctx && this.ctx.state !== 'running') {
          this.ctx.resume().catch(() => {});
        }
        this.applyVolumeToOutputs();
        this.applyDolbyGains(true);
        this.applySpatialGains(true);
        this.applyAtmosGains(true);
        this.callbacks?.onPlayStateChange(true);
      }
    });

    audio.addEventListener('playing', () => {
      if (this.activeDeck === deckId) {
        this.clearStallWatchdog();
        this.desiredPlaying = true;
        if (this.ctx && this.ctx.state !== 'running') {
          this.ctx.resume().catch(() => {});
        }
        this.callbacks?.onPlayStateChange(true);
      }
    });

    audio.addEventListener('waiting', () => {
      if (this.activeDeck !== deckId || !this.desiredPlaying || audio.paused) return;
      this.clearStallWatchdog();
      const stalledAt = audio.currentTime;
      this.stallWatchdog = window.setTimeout(() => {
        if (
          this.activeDeck === deckId &&
          this.desiredPlaying &&
          !audio.paused &&
          audio.readyState < 3 &&
          Math.abs(audio.currentTime - stalledAt) < 0.05 &&
          audio.src
        ) {
          audio.play().catch(() => {});
        }
      }, 4500);
    });

    audio.addEventListener('pause', () => {
      if (this.activeDeck === deckId && !this.switchingDecks) {
        this.clearStallWatchdog();
        this.desiredPlaying = false;
        this.callbacks?.onPlayStateChange(false);
      }
    });

    audio.addEventListener('error', () => {
      if (this.activeDeck === deckId && audio.src) {
        this.clearStallWatchdog();
        this.callbacks?.onError('Audio stream unavailable for this track.');
      }
    });
  }

  private createHrtfPanner(x: number, y: number, z: number): PannerNode | null {
    if (!this.ctx) return null;
    try {
      const panner = this.ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 1;
      panner.rolloffFactor = 0.5;
      setPannerPosition(panner, x, y, z);
      return panner;
    } catch {
      return null;
    }
  }

  private ensureAudioGraph() {
    if (this.isGraphConnected) {
      if (this.ctx && this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      // Use 'playback' buffer sizing to avoid CPU underruns/crackling during Android background execution
      this.ctx = new AudioCtx({ latencyHint: 'playback' });

      const srcA = this.ctx.createMediaElementSource(this.deckA);
      const srcB = this.ctx.createMediaElementSource(this.deckB);

      this.gainA = this.ctx.createGain();
      this.gainB = this.ctx.createGain();
      this.gainA.gain.value = 1;
      this.gainB.gain.value = 0;

      this.preampNode = this.ctx.createGain();
      this.preampNode.gain.value = Math.pow(10, this.preampDb / 20);

      // --- Dolby Audio DSP stage (gentle mastering contour + makeup gain, lazy-connected) ---
      this.dolbyDryGain = this.ctx.createGain();
      this.dolbyWetGain = this.ctx.createGain();
      this.dolbyDryGain.gain.value = this.dolbyEnabled ? 0 : 1;
      this.dolbyWetGain.gain.value = this.dolbyEnabled ? 1 : 0;

      this.dolbyLowShelf = this.ctx.createBiquadFilter();
      this.dolbyLowShelf.type = 'lowshelf';
      this.dolbyLowShelf.frequency.value = 85;
      this.dolbyLowShelf.gain.value = 1.8;

      const dolbyHighShelf = this.ctx.createBiquadFilter();
      dolbyHighShelf.type = 'highshelf';
      dolbyHighShelf.frequency.value = 10000;
      dolbyHighShelf.gain.value = 2.0;

      const dolbyCompressor = this.ctx.createDynamicsCompressor();
      dolbyCompressor.threshold.value = -14;
      dolbyCompressor.knee.value = 20;
      dolbyCompressor.ratio.value = 1.6;
      dolbyCompressor.attack.value = 0.015;
      dolbyCompressor.release.value = 0.24;

      const dolbyMakeup = this.ctx.createGain();
      dolbyMakeup.gain.value = 1.12;

      this.dolbyOut = this.ctx.createGain();
      this.dolbyOut.gain.value = 1;

      // --- 10-Band Parametric EQ ---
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

      // --- Spatial Audio / 3D HRTF Surround Sound Stage (lazy-connected) ---
      this.spatialDryGain = this.ctx.createGain();
      this.spatialWetGain = this.ctx.createGain();
      this.spatialWetEntry = this.ctx.createGain();
      this.spatialWetEntry.gain.value = 1;

      this.spatialDryGain.gain.value = this.spatialAudioEnabled
        ? this.dolbyAtmosEnabled
          ? 0.65
          : 0
        : 1;
      this.spatialWetGain.gain.value = this.spatialAudioEnabled
        ? this.dolbyAtmosEnabled
          ? 0.35
          : 0.82
        : 0;

      this.spatialOut = this.ctx.createGain();
      this.spatialOut.gain.value = 1;

      const spatialPresence = this.ctx.createBiquadFilter();
      spatialPresence.type = 'peaking';
      spatialPresence.frequency.value = 2800;
      spatialPresence.Q.value = 0.9;
      spatialPresence.gain.value = 1.2;

      const spatialAnchorGain = this.ctx.createGain();
      spatialAnchorGain.gain.value = 0.62;

      const sideHighpass = this.ctx.createBiquadFilter();
      sideHighpass.type = 'highpass';
      sideHighpass.frequency.value = 140;

      const splitter = this.ctx.createChannelSplitter(2);
      const sideMerger = this.ctx.createChannelMerger(2);

      const widthPosL = this.ctx.createGain();
      widthPosL.gain.value = 0.34;
      const widthInvL = this.ctx.createGain();
      widthInvL.gain.value = -0.34;

      const widthPosR = this.ctx.createGain();
      widthPosR.gain.value = 0.34;
      const widthInvR = this.ctx.createGain();
      widthInvR.gain.value = -0.34;

      const delayLS = this.ctx.createDelay(0.06);
      delayLS.delayTime.value = 0.016;
      const delayRS = this.ctx.createDelay(0.06);
      delayRS.delayTime.value = 0.023;

      const lpLS = this.ctx.createBiquadFilter();
      lpLS.type = 'lowpass';
      lpLS.frequency.value = 5200;
      const lpRS = this.ctx.createBiquadFilter();
      lpRS.type = 'lowpass';
      lpRS.frequency.value = 5200;

      const gainLS = this.ctx.createGain();
      gainLS.gain.value = 0.4;
      const gainRS = this.ctx.createGain();
      gainRS.gain.value = 0.4;

      const pannerLS = this.createHrtfPanner(-2.4, 0.45, 1.7);
      const pannerRS = this.createHrtfPanner(2.4, 0.45, 1.7);
      this.spatialEngineLabel =
        pannerLS && pannerRS
          ? '3D HRTF Binaural + Surround Room DSP'
          : 'Mid/Side Surround + Room Ambience DSP';

      let convolver: ConvolverNode | null = null;
      let roomGain: GainNode | null = null;
      try {
        convolver = this.ctx.createConvolver();
        convolver.buffer = createSpatialImpulseResponse(this.ctx, 0.36, 0.014, 0.68);
        roomGain = this.ctx.createGain();
        roomGain.gain.value = 0.24;
      } catch {
        convolver = null;
        roomGain = null;
      }

      // --- Dolby Atmos Soundbar Stage (lazy-connected) ---
      this.atmosDryGain = this.ctx.createGain();
      this.atmosWetGain = this.ctx.createGain();
      this.atmosWetEntry = this.ctx.createGain();
      this.atmosWetEntry.gain.value = 1;

      this.atmosDryGain.gain.value = this.dolbyAtmosEnabled ? 0 : 1;
      this.atmosWetGain.gain.value = this.dolbyAtmosEnabled ? 0.8 : 0;
      this.atmosOut = this.ctx.createGain();
      this.atmosOut.gain.value = 1;

      const atmosBassShelf = this.ctx.createBiquadFilter();
      atmosBassShelf.type = 'lowshelf';
      atmosBassShelf.frequency.value = 80;
      atmosBassShelf.gain.value = 2.2;

      const atmosVocalCenter = this.ctx.createBiquadFilter();
      atmosVocalCenter.type = 'peaking';
      atmosVocalCenter.frequency.value = 2900;
      atmosVocalCenter.Q.value = 1.0;
      atmosVocalCenter.gain.value = 1.4;

      const atmosCenterGain = this.ctx.createGain();
      atmosCenterGain.gain.value = 0.58;

      const atmosSideHp = this.ctx.createBiquadFilter();
      atmosSideHp.type = 'highpass';
      atmosSideHp.frequency.value = 160;

      const atmosSplitter = this.ctx.createChannelSplitter(2);
      const atmosSideMerger = this.ctx.createChannelMerger(2);

      const atmosWidthPosL = this.ctx.createGain();
      atmosWidthPosL.gain.value = 0.36;
      const atmosWidthInvL = this.ctx.createGain();
      atmosWidthInvL.gain.value = -0.36;

      const atmosWidthPosR = this.ctx.createGain();
      atmosWidthPosR.gain.value = 0.36;
      const atmosWidthInvR = this.ctx.createGain();
      atmosWidthInvR.gain.value = -0.36;

      const atmosHeightHpL = this.ctx.createBiquadFilter();
      atmosHeightHpL.type = 'highpass';
      atmosHeightHpL.frequency.value = 1350;
      const atmosHeightHpR = this.ctx.createBiquadFilter();
      atmosHeightHpR.type = 'highpass';
      atmosHeightHpR.frequency.value = 1350;

      const atmosAirShelfL = this.ctx.createBiquadFilter();
      atmosAirShelfL.type = 'highshelf';
      atmosAirShelfL.frequency.value = 10500;
      atmosAirShelfL.gain.value = 2.0;
      const atmosAirShelfR = this.ctx.createBiquadFilter();
      atmosAirShelfR.type = 'highshelf';
      atmosAirShelfR.frequency.value = 10500;
      atmosAirShelfR.gain.value = 2.0;

      const delayTopL = this.ctx.createDelay(0.05);
      delayTopL.delayTime.value = 0.009;
      const delayTopR = this.ctx.createDelay(0.05);
      delayTopR.delayTime.value = 0.014;

      const gainTopL = this.ctx.createGain();
      gainTopL.gain.value = 0.44;
      const gainTopR = this.ctx.createGain();
      gainTopR.gain.value = 0.44;

      const pannerTopL = this.createHrtfPanner(-1.65, 2.85, 0.25);
      const pannerTopR = this.createHrtfPanner(1.65, 2.85, 0.25);

      const delayAtmosSurL = this.ctx.createDelay(0.06);
      delayAtmosSurL.delayTime.value = 0.018;
      const delayAtmosSurR = this.ctx.createDelay(0.06);
      delayAtmosSurR.delayTime.value = 0.025;

      const lpAtmosSurL = this.ctx.createBiquadFilter();
      lpAtmosSurL.type = 'lowpass';
      lpAtmosSurL.frequency.value = 5800;
      const lpAtmosSurR = this.ctx.createBiquadFilter();
      lpAtmosSurR.type = 'lowpass';
      lpAtmosSurR.frequency.value = 5800;

      const gainAtmosSurL = this.ctx.createGain();
      gainAtmosSurL.gain.value = 0.34;
      const gainAtmosSurR = this.ctx.createGain();
      gainAtmosSurR.gain.value = 0.34;

      const pannerAtmosSurL = this.createHrtfPanner(-2.7, 0.85, 1.6);
      const pannerAtmosSurR = this.createHrtfPanner(2.7, 0.85, 1.6);

      this.atmosEngineLabel =
        pannerTopL && pannerTopR
          ? '3D Object Audio + Upward-Firing Overhead HRTF Drivers'
          : '3D Object Soundbar + Overhead Dispersion DSP';

      let atmosConvolver: ConvolverNode | null = null;
      let atmosRoomGain: GainNode | null = null;
      try {
        atmosConvolver = this.ctx.createConvolver();
        atmosConvolver.buffer = createSpatialImpulseResponse(this.ctx, 0.42, 0.016, 0.64);
        atmosRoomGain = this.ctx.createGain();
        atmosRoomGain.gain.value = 0.24;
      } catch {
        atmosConvolver = null;
        atmosRoomGain = null;
      }

      // Transparent master peak safety limiter (prevents clipping > -0.5 dBFS without squashing dynamic music)
      this.safetyLimiter = this.ctx.createDynamicsCompressor();
      this.safetyLimiter.threshold.value = -0.5;
      this.safetyLimiter.knee.value = 3;
      this.safetyLimiter.ratio.value = 20;
      this.safetyLimiter.attack.value = 0.001;
      this.safetyLimiter.release.value = 0.08;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.82;

      this.masterGain = this.ctx.createGain();
      const gainVal = this.toPerceptualGain(this.volume * this.sleepRatio);
      this.masterGain.gain.value = gainVal;

      // Wire Decks -> Preamp -> Dolby Dry
      srcA.connect(this.gainA);
      srcB.connect(this.gainB);
      this.gainA.connect(this.preampNode);
      this.gainB.connect(this.preampNode);

      this.preampNode.connect(this.dolbyDryGain);
      this.dolbyDryGain.connect(this.dolbyOut);

      // Build Dolby wet internals (only connected from preampNode when dolbyEnabled = true)
      this.dolbyLowShelf.connect(dolbyHighShelf);
      dolbyHighShelf.connect(dolbyCompressor);
      dolbyCompressor.connect(dolbyMakeup);
      dolbyMakeup.connect(this.dolbyWetGain);
      this.dolbyWetGain.connect(this.dolbyOut);

      // Wire Dolby Out -> 10-Band EQ -> Spatial Dry
      let prevNode: AudioNode = this.dolbyOut;
      for (const f of this.filters) {
        prevNode.connect(f);
        prevNode = f;
      }
      this.eqOutNode = prevNode;

      this.eqOutNode.connect(this.spatialDryGain);
      this.spatialDryGain.connect(this.spatialOut);

      // Build Spatial wet internals (only connected from eqOutNode when spatialAudioEnabled = true)
      this.spatialWetEntry.connect(spatialPresence);
      spatialPresence.connect(spatialAnchorGain);
      spatialAnchorGain.connect(this.spatialWetGain);

      this.spatialWetEntry.connect(sideHighpass);
      sideHighpass.connect(splitter);

      splitter.connect(widthPosL, 0);
      widthPosL.connect(sideMerger, 0, 0);
      splitter.connect(widthInvL, 0);
      widthInvL.connect(sideMerger, 0, 1);

      splitter.connect(widthPosR, 1);
      widthPosR.connect(sideMerger, 0, 1);
      splitter.connect(widthInvR, 1);
      widthInvR.connect(sideMerger, 0, 0);
      sideMerger.connect(this.spatialWetGain);

      splitter.connect(delayLS, 0);
      delayLS.connect(lpLS);
      if (pannerLS) {
        lpLS.connect(pannerLS);
        pannerLS.connect(gainLS);
      } else {
        lpLS.connect(gainLS);
      }
      gainLS.connect(this.spatialWetGain);

      splitter.connect(delayRS, 1);
      delayRS.connect(lpRS);
      if (pannerRS) {
        lpRS.connect(pannerRS);
        pannerRS.connect(gainRS);
      } else {
        lpRS.connect(gainRS);
      }
      gainRS.connect(this.spatialWetGain);

      if (convolver && roomGain) {
        sideHighpass.connect(convolver);
        convolver.connect(roomGain);
        roomGain.connect(this.spatialWetGain);
      }

      this.spatialWetGain.connect(this.spatialOut);

      // Wire Spatial Out -> Atmos Dry
      this.spatialOut.connect(this.atmosDryGain);
      this.atmosDryGain.connect(this.atmosOut);

      // Build Atmos wet internals (only connected from spatialOut when dolbyAtmosEnabled = true)
      this.atmosWetEntry.connect(atmosBassShelf);
      atmosBassShelf.connect(atmosVocalCenter);
      atmosVocalCenter.connect(atmosCenterGain);
      atmosCenterGain.connect(this.atmosWetGain);

      this.atmosWetEntry.connect(atmosSideHp);
      atmosSideHp.connect(atmosSplitter);

      atmosSplitter.connect(atmosWidthPosL, 0);
      atmosWidthPosL.connect(atmosSideMerger, 0, 0);
      atmosSplitter.connect(atmosWidthInvL, 0);
      atmosWidthInvL.connect(atmosSideMerger, 0, 1);

      atmosSplitter.connect(atmosWidthPosR, 1);
      atmosWidthPosR.connect(atmosSideMerger, 0, 1);
      atmosSplitter.connect(atmosWidthInvR, 1);
      atmosWidthInvR.connect(atmosSideMerger, 0, 0);
      atmosSideMerger.connect(this.atmosWetGain);

      atmosSplitter.connect(atmosHeightHpL, 0);
      atmosHeightHpL.connect(atmosAirShelfL);
      atmosAirShelfL.connect(delayTopL);
      if (pannerTopL) {
        delayTopL.connect(pannerTopL);
        pannerTopL.connect(gainTopL);
      } else {
        delayTopL.connect(gainTopL);
      }
      gainTopL.connect(this.atmosWetGain);

      atmosSplitter.connect(atmosHeightHpR, 1);
      atmosHeightHpR.connect(atmosAirShelfR);
      atmosAirShelfR.connect(delayTopR);
      if (pannerTopR) {
        delayTopR.connect(pannerTopR);
        pannerTopR.connect(gainTopR);
      } else {
        delayTopR.connect(gainTopR);
      }
      gainTopR.connect(this.atmosWetGain);

      atmosSplitter.connect(delayAtmosSurL, 0);
      delayAtmosSurL.connect(lpAtmosSurL);
      if (pannerAtmosSurL) {
        lpAtmosSurL.connect(pannerAtmosSurL);
        pannerAtmosSurL.connect(gainAtmosSurL);
      } else {
        lpAtmosSurL.connect(gainAtmosSurL);
      }
      gainAtmosSurL.connect(this.atmosWetGain);

      atmosSplitter.connect(delayAtmosSurR, 1);
      delayAtmosSurR.connect(lpAtmosSurR);
      if (pannerAtmosSurR) {
        lpAtmosSurR.connect(pannerAtmosSurR);
        pannerAtmosSurR.connect(gainAtmosSurR);
      } else {
        lpAtmosSurR.connect(gainAtmosSurR);
      }
      gainAtmosSurR.connect(this.atmosWetGain);

      if (atmosConvolver && atmosRoomGain) {
        atmosSideHp.connect(atmosConvolver);
        atmosConvolver.connect(atmosRoomGain);
        atmosRoomGain.connect(this.atmosWetGain);
      }

      this.atmosWetGain.connect(this.atmosOut);

      // Wire Atmos Out -> Analyser -> Transparent Peak Limiter -> Master Gain -> Destination
      this.atmosOut.connect(this.analyser);
      this.analyser.connect(this.safetyLimiter);
      this.safetyLimiter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Connect active DSP subgraphs only if enabled
      this.syncDspBranchConnections(true);

      // Keep HTMLMediaElement volume at 1 & unmuted so Android keeps MediaSession Audio Focus active
      try {
        this.deckA.volume = 1;
        this.deckB.volume = 1;
      } catch {
        // Ignore read-only element volume on iOS
      }
      this.deckA.muted = false;
      this.deckB.muted = false;

      this.ctx.addEventListener('statechange', () => {
        if (!this.ctx) return;
        if (this.ctx.state === 'running') {
          this.applyVolumeToOutputs();
          this.applyDolbyGains(true);
          this.applySpatialGains(true);
          this.applyAtmosGains(true);
        } else {
          // Recover automatically if Chrome/Android suspended/interrupted AudioContext during active playback
          const activeEl = this.activeDeck === 'A' ? this.deckA : this.deckB;
          if (this.desiredPlaying && !activeEl.paused) {
            this.ctx.resume().catch(() => {});
          }
        }
      });

      this.isGraphConnected = true;
    } catch {
      // Fallback gracefully to direct HTML5 audio if Web Audio graph is restricted
      this.isGraphConnected = false;
    }
  }

  private syncDspBranchConnections(immediate = false) {
    if (!this.ctx) return;

    // 1. Dolby branch
    if (this.preampNode && this.dolbyLowShelf) {
      if (this.dolbyDisconnectTimer !== null) {
        window.clearTimeout(this.dolbyDisconnectTimer);
        this.dolbyDisconnectTimer = null;
      }
      if (this.dolbyEnabled) {
        if (!this.dolbyWetConnected) {
          this.preampNode.connect(this.dolbyLowShelf);
          this.dolbyWetConnected = true;
        }
      } else if (this.dolbyWetConnected) {
        const disconnectDolby = () => {
          if (!this.dolbyEnabled && this.preampNode && this.dolbyLowShelf && this.dolbyWetConnected) {
            try {
              this.preampNode.disconnect(this.dolbyLowShelf);
            } catch {
              // ignore
            }
            this.dolbyWetConnected = false;
          }
        };
        if (immediate) disconnectDolby();
        else this.dolbyDisconnectTimer = window.setTimeout(disconnectDolby, 80);
      }
    }

    // 2. Spatial branch
    if (this.eqOutNode && this.spatialWetEntry) {
      if (this.spatialDisconnectTimer !== null) {
        window.clearTimeout(this.spatialDisconnectTimer);
        this.spatialDisconnectTimer = null;
      }
      if (this.spatialAudioEnabled) {
        if (!this.spatialWetConnected) {
          this.eqOutNode.connect(this.spatialWetEntry);
          this.spatialWetConnected = true;
        }
      } else if (this.spatialWetConnected) {
        const disconnectSpatial = () => {
          if (!this.spatialAudioEnabled && this.eqOutNode && this.spatialWetEntry && this.spatialWetConnected) {
            try {
              this.eqOutNode.disconnect(this.spatialWetEntry);
            } catch {
              // ignore
            }
            this.spatialWetConnected = false;
          }
        };
        if (immediate) disconnectSpatial();
        else this.spatialDisconnectTimer = window.setTimeout(disconnectSpatial, 80);
      }
    }

    // 3. Atmos branch
    if (this.spatialOut && this.atmosWetEntry) {
      if (this.atmosDisconnectTimer !== null) {
        window.clearTimeout(this.atmosDisconnectTimer);
        this.atmosDisconnectTimer = null;
      }
      if (this.dolbyAtmosEnabled) {
        if (!this.atmosWetConnected) {
          this.spatialOut.connect(this.atmosWetEntry);
          this.atmosWetConnected = true;
        }
      } else if (this.atmosWetConnected) {
        const disconnectAtmos = () => {
          if (!this.dolbyAtmosEnabled && this.spatialOut && this.atmosWetEntry && this.atmosWetConnected) {
            try {
              this.spatialOut.disconnect(this.atmosWetEntry);
            } catch {
              // ignore
            }
            this.atmosWetConnected = false;
          }
        };
        if (immediate) disconnectAtmos();
        else this.atmosDisconnectTimer = window.setTimeout(disconnectAtmos, 80);
      }
    }
  }

  private setCrossfadeGainPair(
    dryNode: GainNode | null,
    wetNode: GainNode | null,
    dryTarget: number,
    wetTarget: number,
    immediate: boolean
  ) {
    if (!this.ctx || !dryNode || !wetNode) return;
    const now = this.ctx.currentTime;
    dryNode.gain.cancelScheduledValues(now);
    wetNode.gain.cancelScheduledValues(now);

    if (immediate || this.ctx.state !== 'running') {
      dryNode.gain.setValueAtTime(dryTarget, now);
      dryNode.gain.value = dryTarget;
      wetNode.gain.setValueAtTime(wetTarget, now);
      wetNode.gain.value = wetTarget;
    } else {
      dryNode.gain.setValueAtTime(dryNode.gain.value, now);
      wetNode.gain.setValueAtTime(wetNode.gain.value, now);
      dryNode.gain.linearRampToValueAtTime(dryTarget, now + 0.04);
      wetNode.gain.linearRampToValueAtTime(wetTarget, now + 0.04);
    }
  }

  private applyDolbyGains(immediate = false) {
    this.syncDspBranchConnections(immediate);
    this.setCrossfadeGainPair(
      this.dolbyDryGain,
      this.dolbyWetGain,
      this.dolbyEnabled ? 0 : 1,
      this.dolbyEnabled ? 1 : 0,
      immediate
    );
  }

  private applySpatialGains(immediate = false) {
    this.syncDspBranchConnections(immediate);
    const dryTarget = this.spatialAudioEnabled ? (this.dolbyAtmosEnabled ? 0.65 : 0) : 1;
    const wetTarget = this.spatialAudioEnabled ? (this.dolbyAtmosEnabled ? 0.35 : 0.82) : 0;
    this.setCrossfadeGainPair(this.spatialDryGain, this.spatialWetGain, dryTarget, wetTarget, immediate);
  }

  private applyAtmosGains(immediate = false) {
    this.syncDspBranchConnections(immediate);
    this.setCrossfadeGainPair(
      this.atmosDryGain,
      this.atmosWetGain,
      this.dolbyAtmosEnabled ? 0 : 1,
      this.dolbyAtmosEnabled ? 0.8 : 0,
      immediate
    );
  }

  private toPerceptualGain(vol: number): number {
    const clamped = Math.max(0, Math.min(1, vol));
    if (clamped === 0) return 0;
    if (clamped === 1) return 1;
    // Gentle linear-leaning curve prevents unexpected volume reduction on mid-high levels
    return Math.pow(clamped, 1.15);
  }

  private applyVolumeToOutputs() {
    const effectiveVol = Math.max(0, Math.min(1, this.volume * this.sleepRatio));
    const gainVal = this.toPerceptualGain(effectiveVol);
    const isZero = effectiveVol === 0;

    if (this.isGraphConnected && this.masterGain && this.ctx) {
      // Never set element.muted = true or lower element.volume when Web Audio masterGain is active;
      // muting the HTMLMediaElement can drop Android background Audio Focus!
      this.deckA.muted = false;
      this.deckB.muted = false;
      try {
        if (this.deckA.volume !== 1) this.deckA.volume = 1;
        if (this.deckB.volume !== 1) this.deckB.volume = 1;
      } catch {
        // Ignore on iOS Safari
      }

      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      if (isZero) {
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
      this.deckA.muted = isZero;
      this.deckB.muted = isZero;
      try {
        this.deckA.volume = gainVal;
        this.deckB.volume = gainVal;
      } catch {
        // Ignore on iOS Safari if Web Audio was unavailable
      }
    }
  }

  public preloadNextUrl(url: string | null) {
    if (!url || !this.gaplessEnabled || this.crossfadeSeconds > 0) return;
    // Skip dual-deck standby preloading while hidden in background so track change stays on unlocked deck
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    const standbyId: 'A' | 'B' = this.activeDeck === 'A' ? 'B' : 'A';
    const standbyDeck = standbyId === 'A' ? this.deckA : this.deckB;
    const standbyGain = standbyId === 'A' ? this.gainA : this.gainB;

    if (!standbyDeck.paused) return;
    if (this.preloadedDeck === standbyId && this.preloadedUrl === url) return;

    try {
      if (standbyGain && this.ctx) {
        standbyGain.gain.setValueAtTime(0, this.ctx.currentTime);
      }
      standbyDeck.src = url;
      standbyDeck.preload = 'auto';
      standbyDeck.load();
      this.preloadedDeck = standbyId;
      this.preloadedUrl = url;
    } catch {
      this.preloadedDeck = null;
      this.preloadedUrl = null;
    }
  }

  public async playUrl(url: string, withCrossfade = false): Promise<void> {
    this.ensureAudioGraph();
    if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }

    const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const useCrossfade = withCrossfade && !isHidden && this.crossfadeSeconds > 0;

    const prevActiveDeck = this.activeDeck;
    const outgoingDeck = prevActiveDeck === 'A' ? this.deckA : this.deckB;

    // In background, always stay on the currently unlocked HTMLAudioElement so Android never blocks deck swaps
    const canGaplessSwap =
      !isHidden &&
      !useCrossfade &&
      this.gaplessEnabled &&
      this.preloadedDeck !== null &&
      this.preloadedDeck !== prevActiveDeck &&
      this.preloadedUrl === url &&
      (this.preloadedDeck === 'A' ? this.deckA : this.deckB).readyState >= 2;

    const incomingId: 'A' | 'B' = canGaplessSwap
      ? this.preloadedDeck!
      : useCrossfade
        ? prevActiveDeck === 'A'
          ? 'B'
          : 'A'
        : prevActiveDeck;

    const incomingDeck = incomingId === 'A' ? this.deckA : this.deckB;
    const incomingGain = incomingId === 'A' ? this.gainA : this.gainB;
    const otherGain = incomingId === 'A' ? this.gainB : this.gainA;
    const outgoingGain = prevActiveDeck === 'A' ? this.gainA : this.gainB;

    this.crossfadeTriggered = false;
    this.gaplessTriggered = false;
    this.clearStallWatchdog();
    this.desiredPlaying = true;
    this.switchingDecks = true;

    try {
      if (!useCrossfade) {
        outgoingDeck.pause();
        outgoingDeck.currentTime = 0;
        const otherDeck = incomingId === 'A' ? this.deckB : this.deckA;
        otherDeck.pause();
      }

      this.activeDeck = incomingId;

      if (canGaplessSwap) {
        if (incomingDeck.currentTime > 0.05) {
          incomingDeck.currentTime = 0;
        }
        this.preloadedDeck = null;
        this.preloadedUrl = null;
      } else {
        if (this.preloadedDeck === incomingId) {
          this.preloadedDeck = null;
          this.preloadedUrl = null;
        }
        incomingDeck.src = url;
        incomingDeck.load();
      }

      this.applyVolumeToOutputs();
      this.applyDolbyGains(true);
      this.applySpatialGains(true);
      this.applyAtmosGains(true);

      if (this.ctx && incomingGain && otherGain && outgoingGain) {
        const now = this.ctx.currentTime;
        if (useCrossfade && incomingId !== prevActiveDeck && !outgoingDeck.paused) {
          incomingGain.gain.cancelScheduledValues(now);
          incomingGain.gain.setValueAtTime(0.001, now);
          incomingGain.gain.linearRampToValueAtTime(1, now + this.crossfadeSeconds);

          outgoingGain.gain.cancelScheduledValues(now);
          outgoingGain.gain.setValueAtTime(outgoingGain.gain.value || 1, now);
          outgoingGain.gain.linearRampToValueAtTime(0.001, now + this.crossfadeSeconds);

          window.setTimeout(() => {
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

      try {
        await incomingDeck.play();
      } catch (err) {
        // If cold standby deck was blocked by background autoplay restriction, fall back to already-unlocked deck
        if (incomingId !== prevActiveDeck) {
          outgoingDeck.pause();
          outgoingDeck.currentTime = 0;
          this.activeDeck = prevActiveDeck;
          outgoingDeck.src = url;
          outgoingDeck.load();
          if (this.ctx && outgoingGain && otherGain) {
            const now = this.ctx.currentTime;
            outgoingGain.gain.cancelScheduledValues(now);
            outgoingGain.gain.setValueAtTime(1, now);
            outgoingGain.gain.value = 1;
            const standbyGain = prevActiveDeck === 'A' ? this.gainB : this.gainA;
            if (standbyGain) {
              standbyGain.gain.cancelScheduledValues(now);
              standbyGain.gain.setValueAtTime(0, now);
              standbyGain.gain.value = 0;
            }
          }
          await outgoingDeck.play();
        } else {
          throw err;
        }
      }
    } finally {
      this.switchingDecks = false;
    }

    if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    this.applyVolumeToOutputs();
    this.applyDolbyGains(true);
    this.applySpatialGains(true);
    this.applyAtmosGains(true);
  }

  public async togglePlay(shouldPlay?: boolean): Promise<boolean> {
    this.ensureAudioGraph();
    if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    const deck = this.activeDeck === 'A' ? this.deckA : this.deckB;
    const activeGain = this.activeDeck === 'A' ? this.gainA : this.gainB;
    const otherGain = this.activeDeck === 'A' ? this.gainB : this.gainA;
    const playTarget = typeof shouldPlay === 'boolean' ? shouldPlay : deck.paused;
    if (playTarget) {
      if (deck.src) {
        this.desiredPlaying = true;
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
        if (this.ctx && this.ctx.state !== 'running') {
          this.ctx.resume().catch(() => {});
        }
        this.applyVolumeToOutputs();
        this.applyDolbyGains(true);
        this.applySpatialGains(true);
        this.applyAtmosGains(true);
      }
      return true;
    } else {
      this.desiredPlaying = false;
      this.clearStallWatchdog();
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
      this.gaplessTriggered = false;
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
    if (this.ctx && this.ctx.state !== 'running') {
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

  public setDolbyEnabled(enabled: boolean) {
    this.dolbyEnabled = Boolean(enabled);
    if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    this.applyDolbyGains(false);
  }

  public setDolbyAtmosEnabled(enabled: boolean) {
    this.dolbyAtmosEnabled = Boolean(enabled);
    if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    this.applySpatialGains(false);
    this.applyAtmosGains(false);
  }

  public setSpatialAudioEnabled(enabled: boolean) {
    this.spatialAudioEnabled = Boolean(enabled);
    if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    this.applySpatialGains(false);
  }

  public setGaplessEnabled(enabled: boolean) {
    this.gaplessEnabled = Boolean(enabled);
    if (!this.gaplessEnabled) {
      this.preloadedDeck = null;
      this.preloadedUrl = null;
    }
  }

  public getHardwareChannelInfo(): { channelCount: number; maxChannelCount: number } {
    if (!this.ctx) {
      return { channelCount: 2, maxChannelCount: 2 };
    }
    return {
      channelCount: this.ctx.destination.channelCount || 2,
      maxChannelCount: Math.max(2, this.ctx.destination.maxChannelCount || 2),
    };
  }

  public getProcessingStatus(): AudioProcessingStatus {
    return {
      graphConnected: this.isGraphConnected,
      contextState: this.ctx ? this.ctx.state : 'uninitialized',
      dolbyActive: this.dolbyEnabled,
      dolbyAtmosActive: this.dolbyAtmosEnabled,
      spatialActive: this.spatialAudioEnabled,
      spatialEngineLabel: this.spatialEngineLabel,
      atmosEngineLabel: this.atmosEngineLabel,
      gaplessActive: this.gaplessEnabled && this.crossfadeSeconds === 0,
    };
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
