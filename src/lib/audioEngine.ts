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
  contextState: AudioContextState | 'uninitialized' | 'bypass';
  dolbyActive: boolean;
  dolbyAtmosActive: boolean;
  spatialActive: boolean;
  spatialEngineLabel: string;
  atmosEngineLabel: string;
  gaplessActive: boolean;
}

type DeckKey = 'nativeA' | 'nativeB' | 'dspA' | 'dspB';

function createSpatialImpulseResponse(
  ctx: AudioContext,
  durationSec = 0.3,
  preDelaySec = 0.028,
  damping = 0.72
): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const preDelaySamples = Math.floor(sampleRate * preDelaySec);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    const span = Math.max(1, length - preDelaySamples);
    const fadeInSamples = Math.max(1, Math.floor(sampleRate * 0.018));

    for (let i = preDelaySamples; i < length; i++) {
      const t = (i - preDelaySamples) / span;
      const fadeIn = Math.min(1, (i - preDelaySamples) / fadeInSamples);
      const env = Math.pow(1 - t, 3.0) * fadeIn;
      const white = Math.random() * 2 - 1;
      lp = lp * damping + white * (1 - damping);
      data[i] = lp * env;
    }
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

  // Native pass-through decks (NEVER attached to createMediaElementSource -> crystal-clear hardware audio)
  private nativeA: HTMLAudioElement;
  private nativeB: HTMLAudioElement;

  // Web Audio DSP decks (attached lazily only when EQ / Dolby / Spatial / Atmos are active)
  private dspA: HTMLAudioElement;
  private dspB: HTMLAudioElement;

  private activeDeckKey: DeckKey = 'nativeA';
  private currentUrl: string | null = null;

  private gainDspA: GainNode | null = null;
  private gainDspB: GainNode | null = null;
  private preampNode: GainNode | null = null;

  // Dolby Audio DSP Stage (lazy-connected wet path)
  private dolbyDryGain: GainNode | null = null;
  private dolbyWetGain: GainNode | null = null;
  private dolbyLowShelf: BiquadFilterNode | null = null;
  private dolbyOut: GainNode | null = null;
  private dolbyWetConnected = false;
  private dolbyDisconnectTimer: number | null = null;

  private filters: BiquadFilterNode[] = [];
  private eqOutNode: AudioNode | null = null;

  // Spatial Audio / 3D HRTF Surround Sound Stage (phase-pure Mid/Side + subtle air, zero comb-filtering)
  private spatialDryGain: GainNode | null = null;
  private spatialWetGain: GainNode | null = null;
  private spatialWetEntry: GainNode | null = null;
  private spatialOut: GainNode | null = null;
  private spatialWetConnected = false;
  private spatialDisconnectTimer: number | null = null;
  private spatialEngineLabel = 'Phase-Clean 3D HRTF + Mid/Side Surround';

  // Dolby Atmos Soundbar Stage (phase-pure center vocal + high-band overhead HRTF drivers)
  private atmosDryGain: GainNode | null = null;
  private atmosWetGain: GainNode | null = null;
  private atmosWetEntry: GainNode | null = null;
  private atmosOut: GainNode | null = null;
  private atmosWetConnected = false;
  private atmosDisconnectTimer: number | null = null;
  private atmosEngineLabel = 'Phase-Pure 3D Object + Overhead HRTF Height';

  private analyser: AnalyserNode | null = null;
  private safetyLimiter: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private isGraphConnected = false;

  private crossfadeSeconds = 4;
  private crossfadeTriggered = false;
  private gaplessEnabled = true;
  private gaplessTriggered = false;
  private repeatOne = false;
  private preloadedDeckKey: DeckKey | null = null;
  private preloadedUrl: string | null = null;
  private switchingDecks = false;
  private desiredPlaying = false;
  private stallWatchdog: number | null = null;
  private nativeCrossfadeTimer: number | null = null;
  private handoffTimer: number | null = null;

  private dolbyEnabled = false;
  private dolbyAtmosEnabled = false;
  private spatialAudioEnabled = false;

  private volume = 1;
  private sleepRatio = 1;
  private eqBands: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  private preampDb = 0;
  private callbacks: AudioEngineCallbacks | null = null;

  constructor() {
    this.nativeA = this.createDeckElement(false);
    this.nativeB = this.createDeckElement(false);
    this.dspA = this.createDeckElement(true);
    this.dspB = this.createDeckElement(true);

    this.bindDeckEvents(this.nativeA, 'nativeA');
    this.bindDeckEvents(this.nativeB, 'nativeB');
    this.bindDeckEvents(this.dspA, 'dspA');
    this.bindDeckEvents(this.dspB, 'dspB');
    this.bindLifecycleListeners();
  }

  private createDeckElement(withCors: boolean): HTMLAudioElement {
    const audio = new Audio();
    if (withCors) {
      audio.crossOrigin = 'anonymous';
    }
    audio.preload = 'auto';
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    try {
      audio.volume = this.toPerceptualGain(this.volume);
    } catch {
      // Ignore read-only element volume on iOS Safari
    }
    return audio;
  }

  private getDeck(key: DeckKey): HTMLAudioElement {
    switch (key) {
      case 'nativeA':
        return this.nativeA;
      case 'nativeB':
        return this.nativeB;
      case 'dspA':
        return this.dspA;
      case 'dspB':
        return this.dspB;
    }
  }

  private getAllDecks(): HTMLAudioElement[] {
    return [this.nativeA, this.nativeB, this.dspA, this.dspB];
  }

  private isDspDeckKey(key: DeckKey): boolean {
    return key === 'dspA' || key === 'dspB';
  }

  private needsWebAudioDsp(): boolean {
    if (this.dolbyEnabled || this.dolbyAtmosEnabled || this.spatialAudioEnabled) return true;
    if (Math.abs(this.preampDb) >= 0.05) return true;
    return this.eqBands.some((b) => Math.abs(b) >= 0.05);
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
    if (!this.ctx || !this.isDspDeckKey(this.activeDeckKey)) return;
    const activeEl = this.getDeck(this.activeDeckKey);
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

  private clearNativeCrossfadeTimer() {
    if (this.nativeCrossfadeTimer !== null) {
      window.clearInterval(this.nativeCrossfadeTimer);
      this.nativeCrossfadeTimer = null;
    }
  }

  public unlock() {
    if (this.needsWebAudioDsp()) {
      this.ensureAudioGraph();
      if (this.ctx && this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }
    }
  }

  public setCallbacks(cb: AudioEngineCallbacks) {
    this.callbacks = cb;
  }

  private bindDeckEvents(audio: HTMLAudioElement, deckKey: DeckKey) {
    const emitPosition = () => {
      if (this.activeDeckKey !== deckKey) return;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      const cur = audio.currentTime || 0;
      this.callbacks?.onTimeUpdate(cur, dur);
    };

    audio.addEventListener('loadedmetadata', emitPosition);
    audio.addEventListener('durationchange', emitPosition);
    audio.addEventListener('seeked', emitPosition);

    audio.addEventListener('timeupdate', () => {
      if (this.activeDeckKey !== deckKey) return;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      const cur = audio.currentTime || 0;
      this.callbacks?.onTimeUpdate(cur, dur);

      const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const allowCrossfade = !isHidden && !this.repeatOne && this.crossfadeSeconds > 0;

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
      if (this.activeDeckKey !== deckKey) return;
      this.clearStallWatchdog();
      this.desiredPlaying = false;
      if (!this.crossfadeTriggered && !this.gaplessTriggered) {
        this.callbacks?.onEnded();
      }
    });

    audio.addEventListener('play', () => {
      if (this.activeDeckKey === deckKey) {
        this.desiredPlaying = true;
        if (this.isDspDeckKey(deckKey) && this.ctx && this.ctx.state !== 'running') {
          this.ctx.resume().catch(() => {});
        }
        this.applyVolumeToOutputs();
        if (this.isDspDeckKey(deckKey)) {
          this.applyDolbyGains(true);
          this.applySpatialGains(true);
          this.applyAtmosGains(true);
        }
        this.callbacks?.onPlayStateChange(true);
      }
    });

    audio.addEventListener('playing', () => {
      if (this.activeDeckKey === deckKey) {
        this.clearStallWatchdog();
        this.desiredPlaying = true;
        if (this.isDspDeckKey(deckKey) && this.ctx && this.ctx.state !== 'running') {
          this.ctx.resume().catch(() => {});
        }
        this.callbacks?.onPlayStateChange(true);
      }
    });

    audio.addEventListener('waiting', () => {
      if (this.activeDeckKey !== deckKey || !this.desiredPlaying || audio.paused) return;
      this.clearStallWatchdog();
      const stalledAt = audio.currentTime;
      this.stallWatchdog = window.setTimeout(() => {
        if (
          this.activeDeckKey === deckKey &&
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
      if (this.activeDeckKey === deckKey && !this.switchingDecks) {
        this.clearStallWatchdog();
        this.desiredPlaying = false;
        this.callbacks?.onPlayStateChange(false);
      }
    });

    audio.addEventListener('error', () => {
      if (this.activeDeckKey === deckKey && audio.src && !this.switchingDecks) {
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
      this.ctx = new AudioCtx({ latencyHint: 'playback' });

      const srcA = this.ctx.createMediaElementSource(this.dspA);
      const srcB = this.ctx.createMediaElementSource(this.dspB);

      this.gainDspA = this.ctx.createGain();
      this.gainDspB = this.ctx.createGain();
      this.gainDspA.gain.value = 1;
      this.gainDspB.gain.value = 0;

      this.preampNode = this.ctx.createGain();
      this.preampNode.gain.value = Math.pow(10, this.preampDb / 20);

      // --- Dolby Audio DSP stage (crisp acoustic contour + gentle leveling, lazy-connected) ---
      this.dolbyDryGain = this.ctx.createGain();
      this.dolbyWetGain = this.ctx.createGain();
      this.dolbyDryGain.gain.value = this.dolbyEnabled ? 0 : 1;
      this.dolbyWetGain.gain.value = this.dolbyEnabled ? 1 : 0;

      this.dolbyLowShelf = this.ctx.createBiquadFilter();
      this.dolbyLowShelf.type = 'lowshelf';
      this.dolbyLowShelf.frequency.value = 75;
      this.dolbyLowShelf.gain.value = 1.2;

      const dolbyPresence = this.ctx.createBiquadFilter();
      dolbyPresence.type = 'peaking';
      dolbyPresence.frequency.value = 3200;
      dolbyPresence.Q.value = 0.85;
      dolbyPresence.gain.value = 1.1;

      const dolbyHighShelf = this.ctx.createBiquadFilter();
      dolbyHighShelf.type = 'highshelf';
      dolbyHighShelf.frequency.value = 10500;
      dolbyHighShelf.gain.value = 1.6;

      const dolbyCompressor = this.ctx.createDynamicsCompressor();
      dolbyCompressor.threshold.value = -16;
      dolbyCompressor.knee.value = 20;
      dolbyCompressor.ratio.value = 1.35;
      dolbyCompressor.attack.value = 0.015;
      dolbyCompressor.release.value = 0.24;

      const dolbyMakeup = this.ctx.createGain();
      dolbyMakeup.gain.value = 1.06;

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
          filter.Q.value = 1.15;
        }
        filter.gain.value = this.eqBands[idx] || 0;
        return filter;
      });

      // --- Spatial Audio (phase-pure 0ms front clarity + Mid/Side surround separation, zero comb-filter delays) ---
      this.spatialDryGain = this.ctx.createGain();
      this.spatialWetGain = this.ctx.createGain();
      this.spatialWetEntry = this.ctx.createGain();
      this.spatialWetEntry.gain.value = 1;

      this.spatialDryGain.gain.value = this.spatialAudioEnabled ? 0.86 : 1;
      this.spatialWetGain.gain.value = this.spatialAudioEnabled ? (this.dolbyAtmosEnabled ? 0.25 : 0.45) : 0;

      this.spatialOut = this.ctx.createGain();
      this.spatialOut.gain.value = 1;

      const sideHighpass = this.ctx.createBiquadFilter();
      sideHighpass.type = 'highpass';
      sideHighpass.frequency.value = 320;

      const splitter = this.ctx.createChannelSplitter(2);
      const sideMerger = this.ctx.createChannelMerger(2);

      // Pure Mid/Side L-R difference widening (no delayed comb-filter summing into vocals!)
      const widthPosL = this.ctx.createGain();
      widthPosL.gain.value = 0.28;
      const widthInvL = this.ctx.createGain();
      widthInvL.gain.value = -0.28;

      const widthPosR = this.ctx.createGain();
      widthPosR.gain.value = 0.28;
      const widthInvR = this.ctx.createGain();
      widthInvR.gain.value = -0.28;

      const pannerLS = this.createHrtfPanner(-2.4, 0.35, 1.6);
      const pannerRS = this.createHrtfPanner(2.4, 0.35, 1.6);
      const sideGainL = this.ctx.createGain();
      sideGainL.gain.value = 0.22;
      const sideGainR = this.ctx.createGain();
      sideGainR.gain.value = 0.22;

      this.spatialEngineLabel =
        pannerLS && pannerRS
          ? 'Phase-Pure 3D HRTF + Mid/Side Surround'
          : 'Phase-Pure Mid/Side Surround Stage';

      let convolver: ConvolverNode | null = null;
      let roomGain: GainNode | null = null;
      const roomHp = this.ctx.createBiquadFilter();
      roomHp.type = 'highpass';
      roomHp.frequency.value = 480;
      try {
        convolver = this.ctx.createConvolver();
        convolver.buffer = createSpatialImpulseResponse(this.ctx, 0.28, 0.028, 0.72);
        roomGain = this.ctx.createGain();
        roomGain.gain.value = 0.1;
      } catch {
        convolver = null;
        roomGain = null;
      }

      // --- Dolby Atmos Soundbar (phase-pure front vocal bed + >4.2 kHz overhead HRTF shimmer) ---
      this.atmosDryGain = this.ctx.createGain();
      this.atmosWetGain = this.ctx.createGain();
      this.atmosWetEntry = this.ctx.createGain();
      this.atmosWetEntry.gain.value = 1;

      this.atmosDryGain.gain.value = this.dolbyAtmosEnabled ? 0.84 : 1;
      this.atmosWetGain.gain.value = this.dolbyAtmosEnabled ? 0.42 : 0;
      this.atmosOut = this.ctx.createGain();
      this.atmosOut.gain.value = 1;

      const atmosBassShelf = this.ctx.createBiquadFilter();
      atmosBassShelf.type = 'lowshelf';
      atmosBassShelf.frequency.value = 65;
      atmosBassShelf.gain.value = 1.4;

      const atmosBassGain = this.ctx.createGain();
      atmosBassGain.gain.value = 0.22;

      const atmosSideHp = this.ctx.createBiquadFilter();
      atmosSideHp.type = 'highpass';
      atmosSideHp.frequency.value = 280;

      const atmosSplitter = this.ctx.createChannelSplitter(2);
      const atmosSideMerger = this.ctx.createChannelMerger(2);

      const atmosWidthPosL = this.ctx.createGain();
      atmosWidthPosL.gain.value = 0.26;
      const atmosWidthInvL = this.ctx.createGain();
      atmosWidthInvL.gain.value = -0.26;

      const atmosWidthPosR = this.ctx.createGain();
      atmosWidthPosR.gain.value = 0.26;
      const atmosWidthInvR = this.ctx.createGain();
      atmosWidthInvR.gain.value = -0.26;

      // Overhead height drivers strictly above 4.2 kHz so mid-band vocals stay 100% crisp
      const atmosHeightHpL = this.ctx.createBiquadFilter();
      atmosHeightHpL.type = 'highpass';
      atmosHeightHpL.frequency.value = 4200;
      const atmosHeightHpR = this.ctx.createBiquadFilter();
      atmosHeightHpR.type = 'highpass';
      atmosHeightHpR.frequency.value = 4200;

      const gainTopL = this.ctx.createGain();
      gainTopL.gain.value = 0.24;
      const gainTopR = this.ctx.createGain();
      gainTopR.gain.value = 0.24;

      const pannerTopL = this.createHrtfPanner(-1.6, 2.8, 0.25);
      const pannerTopR = this.createHrtfPanner(1.6, 2.8, 0.25);

      this.atmosEngineLabel =
        pannerTopL && pannerTopR
          ? 'Phase-Pure 3D Object + Overhead HRTF Drivers'
          : 'Phase-Pure 3D Soundbar + Height Air DSP';

      let atmosConvolver: ConvolverNode | null = null;
      let atmosRoomGain: GainNode | null = null;
      const atmosRoomHp = this.ctx.createBiquadFilter();
      atmosRoomHp.type = 'highpass';
      atmosRoomHp.frequency.value = 550;
      try {
        atmosConvolver = this.ctx.createConvolver();
        atmosConvolver.buffer = createSpatialImpulseResponse(this.ctx, 0.32, 0.032, 0.7);
        atmosRoomGain = this.ctx.createGain();
        atmosRoomGain.gain.value = 0.1;
      } catch {
        atmosConvolver = null;
        atmosRoomGain = null;
      }

      // Transparent master peak safety limiter (-0.3 dBFS)
      this.safetyLimiter = this.ctx.createDynamicsCompressor();
      this.safetyLimiter.threshold.value = -0.3;
      this.safetyLimiter.knee.value = 2;
      this.safetyLimiter.ratio.value = 20;
      this.safetyLimiter.attack.value = 0.001;
      this.safetyLimiter.release.value = 0.06;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.82;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.toPerceptualGain(this.volume * this.sleepRatio);

      // Wire Decks -> Preamp -> Dolby Dry
      srcA.connect(this.gainDspA);
      srcB.connect(this.gainDspB);
      this.gainDspA.connect(this.preampNode);
      this.gainDspB.connect(this.preampNode);

      this.preampNode.connect(this.dolbyDryGain);
      this.dolbyDryGain.connect(this.dolbyOut);

      // Dolby wet internals (lazy-connected)
      this.dolbyLowShelf.connect(dolbyPresence);
      dolbyPresence.connect(dolbyHighShelf);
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

      // Spatial wet internals (lazy-connected)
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

      if (pannerLS && pannerRS) {
        splitter.connect(pannerLS, 0);
        pannerLS.connect(sideGainL);
        sideGainL.connect(this.spatialWetGain);

        splitter.connect(pannerRS, 1);
        pannerRS.connect(sideGainR);
        sideGainR.connect(this.spatialWetGain);
      }

      if (convolver && roomGain) {
        this.spatialWetEntry.connect(roomHp);
        roomHp.connect(convolver);
        convolver.connect(roomGain);
        roomGain.connect(this.spatialWetGain);
      }

      this.spatialWetGain.connect(this.spatialOut);

      // Wire Spatial Out -> Atmos Dry
      this.spatialOut.connect(this.atmosDryGain);
      this.atmosDryGain.connect(this.atmosOut);

      // Atmos wet internals (lazy-connected)
      this.atmosWetEntry.connect(atmosBassShelf);
      atmosBassShelf.connect(atmosBassGain);
      atmosBassGain.connect(this.atmosWetGain);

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
      if (pannerTopL) {
        atmosHeightHpL.connect(pannerTopL);
        pannerTopL.connect(gainTopL);
      } else {
        atmosHeightHpL.connect(gainTopL);
      }
      gainTopL.connect(this.atmosWetGain);

      atmosSplitter.connect(atmosHeightHpR, 1);
      if (pannerTopR) {
        atmosHeightHpR.connect(pannerTopR);
        pannerTopR.connect(gainTopR);
      } else {
        atmosHeightHpR.connect(gainTopR);
      }
      gainTopR.connect(this.atmosWetGain);

      if (atmosConvolver && atmosRoomGain) {
        this.atmosWetEntry.connect(atmosRoomHp);
        atmosRoomHp.connect(atmosConvolver);
        atmosConvolver.connect(atmosRoomGain);
        atmosRoomGain.connect(this.atmosWetGain);
      }

      this.atmosWetGain.connect(this.atmosOut);

      // Wire Atmos Out -> Analyser -> Safety Limiter -> Master Gain -> Destination
      this.atmosOut.connect(this.analyser);
      this.analyser.connect(this.safetyLimiter);
      this.safetyLimiter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.syncDspBranchConnections(true);

      try {
        this.dspA.volume = 1;
        this.dspB.volume = 1;
      } catch {
        // Ignore read-only element volume on iOS
      }
      this.dspA.muted = false;
      this.dspB.muted = false;

      this.ctx.addEventListener('statechange', () => {
        if (!this.ctx) return;
        if (this.ctx.state === 'running') {
          this.applyVolumeToOutputs();
          this.applyDolbyGains(true);
          this.applySpatialGains(true);
          this.applyAtmosGains(true);
        } else if (this.isDspDeckKey(this.activeDeckKey)) {
          const activeEl = this.getDeck(this.activeDeckKey);
          if (this.desiredPlaying && !activeEl.paused) {
            this.ctx.resume().catch(() => {});
          }
        }
      });

      this.isGraphConnected = true;
    } catch {
      this.isGraphConnected = false;
    }
  }

  private syncDspBranchConnections(immediate = false) {
    if (!this.ctx) return;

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
    const dryTarget = this.spatialAudioEnabled ? 0.86 : 1;
    const wetTarget = this.spatialAudioEnabled ? (this.dolbyAtmosEnabled ? 0.25 : 0.45) : 0;
    this.setCrossfadeGainPair(this.spatialDryGain, this.spatialWetGain, dryTarget, wetTarget, immediate);
  }

  private applyAtmosGains(immediate = false) {
    this.syncDspBranchConnections(immediate);
    this.setCrossfadeGainPair(
      this.atmosDryGain,
      this.atmosWetGain,
      this.dolbyAtmosEnabled ? 0.84 : 1,
      this.dolbyAtmosEnabled ? 0.42 : 0,
      immediate
    );
  }

  private toPerceptualGain(vol: number): number {
    const clamped = Math.max(0, Math.min(1, vol));
    if (clamped === 0) return 0;
    if (clamped === 1) return 1;
    return Math.pow(clamped, 1.15);
  }

  private applyVolumeToOutputs() {
    const effectiveVol = Math.max(0, Math.min(1, this.volume * this.sleepRatio));
    const gainVal = this.toPerceptualGain(effectiveVol);
    const isZero = effectiveVol === 0;

    // Native decks control volume directly (never muted unless zero)
    this.nativeA.muted = isZero;
    this.nativeB.muted = isZero;
    if (this.nativeCrossfadeTimer === null) {
      try {
        this.nativeA.volume = gainVal;
        this.nativeB.volume = gainVal;
      } catch {
        // Ignore read-only volume on iOS
      }
    }

    if (this.isGraphConnected && this.masterGain && this.ctx) {
      this.dspA.muted = false;
      this.dspB.muted = false;
      try {
        if (this.dspA.volume !== 1) this.dspA.volume = 1;
        if (this.dspB.volume !== 1) this.dspB.volume = 1;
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
    }
  }

  private scheduleModeHandoffCheck() {
    if (this.handoffTimer !== null) {
      window.clearTimeout(this.handoffTimer);
    }
    this.handoffTimer = window.setTimeout(() => {
      this.handoffTimer = null;
      this.syncActiveDeckModeIfNeeded();
    }, 120);
  }

  private async syncActiveDeckModeIfNeeded() {
    if (!this.currentUrl) return;
    const wantDsp = this.needsWebAudioDsp();
    const currentlyDsp = this.isDspDeckKey(this.activeDeckKey);
    if (wantDsp === currentlyDsp) return;

    const currentEl = this.getDeck(this.activeDeckKey);
    const wasPlaying = !currentEl.paused;
    const position = currentEl.currentTime || 0;

    if (wantDsp) {
      this.ensureAudioGraph();
      if (!this.isGraphConnected) return;
    }

    const targetKey: DeckKey = wantDsp ? 'dspA' : 'nativeA';
    const targetEl = this.getDeck(targetKey);

    this.switchingDecks = true;
    try {
      this.clearNativeCrossfadeTimer();
      for (const d of this.getAllDecks()) {
        if (d !== targetEl) {
          d.pause();
        }
      }
      if (this.preloadedDeckKey === targetKey || (this.preloadedDeckKey && this.isDspDeckKey(this.preloadedDeckKey) !== wantDsp)) {
        this.preloadedDeckKey = null;
        this.preloadedUrl = null;
      }
      this.activeDeckKey = targetKey;

      targetEl.src = this.currentUrl;
      targetEl.load();

      const seekToPosition = () => {
        if (position > 0.05 && Number.isFinite(targetEl.duration) && position < targetEl.duration) {
          try {
            targetEl.currentTime = position;
          } catch {
            // ignore
          }
        }
      };

      if (targetEl.readyState >= 1) {
        seekToPosition();
      } else {
        targetEl.addEventListener('loadedmetadata', seekToPosition, { once: true });
      }

      if (wantDsp && this.ctx && this.gainDspA && this.gainDspB) {
        const now = this.ctx.currentTime;
        this.gainDspA.gain.cancelScheduledValues(now);
        this.gainDspA.gain.setValueAtTime(1, now);
        this.gainDspA.gain.value = 1;
        this.gainDspB.gain.cancelScheduledValues(now);
        this.gainDspB.gain.setValueAtTime(0, now);
        this.gainDspB.gain.value = 0;
      }

      this.applyVolumeToOutputs();
      if (wantDsp) {
        this.applyDolbyGains(true);
        this.applySpatialGains(true);
        this.applyAtmosGains(true);
      }

      if (wasPlaying) {
        try {
          await targetEl.play();
        } catch {
          // If DSP deck fails (e.g. strict CORS stream), revert cleanly to native pass-through
          if (wantDsp) {
            this.activeDeckKey = 'nativeA';
            this.nativeA.src = this.currentUrl;
            this.nativeA.load();
            if (position > 0.05) {
              this.nativeA.addEventListener(
                'loadedmetadata',
                () => {
                  try {
                    this.nativeA.currentTime = position;
                  } catch {
                    // ignore
                  }
                },
                { once: true }
              );
            }
            await this.nativeA.play().catch(() => {});
          }
        }
      }
    } finally {
      this.switchingDecks = false;
    }
  }

  public preloadNextUrl(url: string | null) {
    if (!url || !this.gaplessEnabled || this.crossfadeSeconds > 0) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    const wantDsp = this.needsWebAudioDsp() && this.isGraphConnected;
    const standbyKey: DeckKey = wantDsp
      ? this.activeDeckKey === 'dspA'
        ? 'dspB'
        : 'dspA'
      : this.activeDeckKey === 'nativeA'
      ? 'nativeB'
      : 'nativeA';

    const standbyDeck = this.getDeck(standbyKey);
    if (!standbyDeck.paused) return;
    if (this.preloadedDeckKey === standbyKey && this.preloadedUrl === url) return;

    try {
      if (wantDsp && this.ctx) {
        const standbyGain = standbyKey === 'dspA' ? this.gainDspA : this.gainDspB;
        if (standbyGain) standbyGain.gain.setValueAtTime(0, this.ctx.currentTime);
      }
      standbyDeck.src = url;
      standbyDeck.preload = 'auto';
      standbyDeck.load();
      this.preloadedDeckKey = standbyKey;
      this.preloadedUrl = url;
    } catch {
      this.preloadedDeckKey = null;
      this.preloadedUrl = null;
    }
  }

  public async playUrl(url: string, withCrossfade = false): Promise<void> {
    this.currentUrl = url;
    const wantDsp = this.needsWebAudioDsp();
    if (wantDsp) {
      this.ensureAudioGraph();
      if (this.ctx && this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }
    }
    const useDsp = wantDsp && this.isGraphConnected;

    const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const useCrossfade = withCrossfade && !isHidden && this.crossfadeSeconds > 0;

    const prevKey = this.activeDeckKey;
    const outgoingDeck = this.getDeck(prevKey);

    const canGaplessSwap =
      !isHidden &&
      !useCrossfade &&
      this.gaplessEnabled &&
      this.preloadedDeckKey !== null &&
      this.preloadedDeckKey !== prevKey &&
      this.isDspDeckKey(this.preloadedDeckKey) === useDsp &&
      this.preloadedUrl === url &&
      this.getDeck(this.preloadedDeckKey).readyState >= 2;

    let incomingKey: DeckKey;
    if (canGaplessSwap && this.preloadedDeckKey) {
      incomingKey = this.preloadedDeckKey;
    } else if (useDsp) {
      if (useCrossfade && prevKey === 'dspA') incomingKey = 'dspB';
      else incomingKey = 'dspA';
    } else {
      if (useCrossfade && prevKey === 'nativeA') incomingKey = 'nativeB';
      else incomingKey = 'nativeA';
    }

    const incomingDeck = this.getDeck(incomingKey);

    this.crossfadeTriggered = false;
    this.gaplessTriggered = false;
    this.clearStallWatchdog();
    this.clearNativeCrossfadeTimer();
    this.desiredPlaying = true;
    this.switchingDecks = true;

    try {
      if (!useCrossfade || this.isDspDeckKey(prevKey) !== useDsp) {
        for (const d of this.getAllDecks()) {
          if (d !== incomingDeck) {
            d.pause();
            d.currentTime = 0;
          }
        }
      }

      this.activeDeckKey = incomingKey;

      if (canGaplessSwap) {
        if (incomingDeck.currentTime > 0.05) {
          incomingDeck.currentTime = 0;
        }
        this.preloadedDeckKey = null;
        this.preloadedUrl = null;
      } else {
        if (this.preloadedDeckKey === incomingKey) {
          this.preloadedDeckKey = null;
          this.preloadedUrl = null;
        }
        incomingDeck.src = url;
        incomingDeck.load();
      }

      this.applyVolumeToOutputs();

      if (useDsp && this.ctx && this.gainDspA && this.gainDspB) {
        this.applyDolbyGains(true);
        this.applySpatialGains(true);
        this.applyAtmosGains(true);

        const incomingGain = incomingKey === 'dspA' ? this.gainDspA : this.gainDspB;
        const otherGain = incomingKey === 'dspA' ? this.gainDspB : this.gainDspA;
        const now = this.ctx.currentTime;

        if (useCrossfade && incomingKey !== prevKey && !outgoingDeck.paused && this.isDspDeckKey(prevKey)) {
          incomingGain.gain.cancelScheduledValues(now);
          incomingGain.gain.setValueAtTime(0.001, now);
          incomingGain.gain.linearRampToValueAtTime(1, now + this.crossfadeSeconds);

          otherGain.gain.cancelScheduledValues(now);
          otherGain.gain.setValueAtTime(otherGain.gain.value || 1, now);
          otherGain.gain.linearRampToValueAtTime(0.001, now + this.crossfadeSeconds);

          window.setTimeout(() => {
            if (this.activeDeckKey === incomingKey) {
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
      } else if (!useDsp && useCrossfade && incomingKey !== prevKey && !outgoingDeck.paused && !this.isDspDeckKey(prevKey)) {
        // Smooth native volume crossfade without touching Web Audio
        try {
          incomingDeck.volume = 0.01;
        } catch {
          // ignore
        }
        const startMs = performance.now();
        const totalMs = this.crossfadeSeconds * 1000;
        this.nativeCrossfadeTimer = window.setInterval(() => {
          const p = Math.min(1, (performance.now() - startMs) / totalMs);
          const targetGain = this.toPerceptualGain(Math.max(0, Math.min(1, this.volume * this.sleepRatio)));
          try {
            incomingDeck.volume = targetGain * p;
            outgoingDeck.volume = targetGain * (1 - p);
          } catch {
            // ignore
          }
          if (p >= 1) {
            this.clearNativeCrossfadeTimer();
            if (this.activeDeckKey === incomingKey) {
              outgoingDeck.pause();
              outgoingDeck.currentTime = 0;
              this.applyVolumeToOutputs();
            }
          }
        }, 50);
      }

      try {
        await incomingDeck.play();
      } catch (err) {
        if (incomingKey !== prevKey) {
          outgoingDeck.pause();
          outgoingDeck.currentTime = 0;
          const fallbackKey: DeckKey = this.isDspDeckKey(prevKey) && !useDsp ? 'nativeA' : prevKey;
          const fallbackDeck = this.getDeck(fallbackKey);
          this.activeDeckKey = fallbackKey;
          fallbackDeck.src = url;
          fallbackDeck.load();
          this.applyVolumeToOutputs();
          await fallbackDeck.play();
        } else if (useDsp) {
          // Fallback to native deck if CORS/WebAudio fails on specific stream
          this.activeDeckKey = 'nativeA';
          this.nativeA.src = url;
          this.nativeA.load();
          this.applyVolumeToOutputs();
          await this.nativeA.play();
        } else {
          throw err;
        }
      }
    } finally {
      this.switchingDecks = false;
    }

    if (this.isDspDeckKey(this.activeDeckKey) && this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    this.applyVolumeToOutputs();
  }

  public async togglePlay(shouldPlay?: boolean): Promise<boolean> {
    if (this.needsWebAudioDsp()) {
      this.ensureAudioGraph();
      if (this.ctx && this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }
    }
    const deck = this.getDeck(this.activeDeckKey);
    const playTarget = typeof shouldPlay === 'boolean' ? shouldPlay : deck.paused;

    if (playTarget) {
      if (deck.src) {
        this.desiredPlaying = true;
        if (this.isDspDeckKey(this.activeDeckKey) && this.ctx && this.gainDspA && this.gainDspB) {
          const activeGain = this.activeDeckKey === 'dspA' ? this.gainDspA : this.gainDspB;
          const otherGain = this.activeDeckKey === 'dspA' ? this.gainDspB : this.gainDspA;
          const now = this.ctx.currentTime;
          activeGain.gain.cancelScheduledValues(now);
          activeGain.gain.setValueAtTime(1, now);
          activeGain.gain.value = 1;
          otherGain.gain.cancelScheduledValues(now);
          otherGain.gain.setValueAtTime(0, now);
          otherGain.gain.value = 0;
        }
        await deck.play();
        if (this.isDspDeckKey(this.activeDeckKey) && this.ctx && this.ctx.state !== 'running') {
          this.ctx.resume().catch(() => {});
        }
        this.applyVolumeToOutputs();
      }
      return true;
    } else {
      this.desiredPlaying = false;
      this.clearStallWatchdog();
      this.clearNativeCrossfadeTimer();
      for (const d of this.getAllDecks()) {
        d.pause();
      }
      return false;
    }
  }

  public seek(seconds: number): { position: number; duration: number } {
    const deck = this.getDeck(this.activeDeckKey);
    const dur = Number.isFinite(deck.duration) ? deck.duration : 0;
    if (dur > 0) {
      const clamped = Math.max(0, Math.min(dur, seconds));
      deck.currentTime = clamped;
      this.gaplessTriggered = false;
      this.crossfadeTriggered = false;
      return { position: clamped, duration: dur };
    }
    return { position: 0, duration: 0 };
  }

  public seekBy(deltaSeconds: number): { position: number; duration: number } {
    const deck = this.getDeck(this.activeDeckKey);
    const dur = Number.isFinite(deck.duration) ? deck.duration : 0;
    const cur = deck.currentTime || 0;
    return this.seek(cur + deltaSeconds);
  }

  public async restartCurrentTrack(): Promise<boolean> {
    const deck = this.getDeck(this.activeDeckKey);
    if (!deck.src) return false;
    this.crossfadeTriggered = false;
    this.gaplessTriggered = false;
    this.clearStallWatchdog();
    this.clearNativeCrossfadeTimer();
    this.desiredPlaying = true;
    try {
      deck.currentTime = 0;
      if (this.isDspDeckKey(this.activeDeckKey) && this.ctx && this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
      }
      await deck.play();
      this.applyVolumeToOutputs();
      return true;
    } catch {
      return false;
    }
  }

  public preparePausedUrl(url: string): void {
    this.currentUrl = url;
    const wantDsp = this.needsWebAudioDsp();
    const targetKey: DeckKey = wantDsp && this.isGraphConnected ? 'dspA' : 'nativeA';
    const deck = this.getDeck(targetKey);

    this.crossfadeTriggered = false;
    this.gaplessTriggered = false;
    this.clearStallWatchdog();
    this.clearNativeCrossfadeTimer();
    this.desiredPlaying = false;
    this.switchingDecks = true;
    try {
      for (const d of this.getAllDecks()) {
        d.pause();
        d.currentTime = 0;
      }
      this.activeDeckKey = targetKey;
      deck.src = url;
      deck.preload = 'auto';
      deck.load();
    } finally {
      this.switchingDecks = false;
    }
  }

  public async syncPositionAndPlay(seconds: number, shouldPlay: boolean): Promise<void> {
    const deck = this.getDeck(this.activeDeckKey);
    const clampedTarget = Math.max(0, Number.isFinite(seconds) ? seconds : 0);

    const applySeek = () => {
      const dur = Number.isFinite(deck.duration) ? deck.duration : 0;
      if (dur > 0) {
        deck.currentTime = Math.max(0, Math.min(Math.max(0, dur - 0.25), clampedTarget));
      }
      this.gaplessTriggered = false;
      this.crossfadeTriggered = false;
    };

    if (deck.readyState >= 1 && Number.isFinite(deck.duration) && deck.duration > 0) {
      applySeek();
    } else if (deck.src) {
      deck.addEventListener('loadedmetadata', applySeek, { once: true });
    }

    if (shouldPlay) {
      await this.togglePlay(true);
    } else {
      await this.togglePlay(false);
    }
  }

  public getPosition(): { position: number; duration: number } {
    const deck = this.getDeck(this.activeDeckKey);
    return {
      position: deck.currentTime || 0,
      duration: Number.isFinite(deck.duration) ? deck.duration : 0,
    };
  }

  public setVolume(vol: number) {
    const safeVol = Number.isFinite(vol) ? vol : 1;
    this.volume = Math.max(0, Math.min(1, safeVol));
    if (this.isDspDeckKey(this.activeDeckKey) && this.ctx && this.ctx.state !== 'running') {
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

  public setRepeatOne(enabled: boolean) {
    this.repeatOne = Boolean(enabled);
  }

  public setDolbyEnabled(enabled: boolean) {
    this.dolbyEnabled = Boolean(enabled);
    if (this.dolbyEnabled) {
      this.ensureAudioGraph();
    }
    if (this.isGraphConnected) {
      this.applyDolbyGains(false);
    }
    this.scheduleModeHandoffCheck();
  }

  public setDolbyAtmosEnabled(enabled: boolean) {
    this.dolbyAtmosEnabled = Boolean(enabled);
    if (this.dolbyAtmosEnabled) {
      this.ensureAudioGraph();
    }
    if (this.isGraphConnected) {
      this.applySpatialGains(false);
      this.applyAtmosGains(false);
    }
    this.scheduleModeHandoffCheck();
  }

  public setSpatialAudioEnabled(enabled: boolean) {
    this.spatialAudioEnabled = Boolean(enabled);
    if (this.spatialAudioEnabled) {
      this.ensureAudioGraph();
    }
    if (this.isGraphConnected) {
      this.applySpatialGains(false);
    }
    this.scheduleModeHandoffCheck();
  }

  public setGaplessEnabled(enabled: boolean) {
    this.gaplessEnabled = Boolean(enabled);
    if (!this.gaplessEnabled) {
      this.preloadedDeckKey = null;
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
    const usingDsp = this.isDspDeckKey(this.activeDeckKey);
    return {
      graphConnected: usingDsp && this.isGraphConnected,
      contextState: usingDsp ? (this.ctx ? this.ctx.state : 'uninitialized') : 'bypass',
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
    if (this.eqBands.some((b) => Math.abs(b) >= 0.05)) {
      this.ensureAudioGraph();
    }
    if (this.ctx && this.filters.length === 10) {
      const now = this.ctx.currentTime;
      this.filters.forEach((f, idx) => {
        f.gain.setTargetAtTime(this.eqBands[idx] || 0, now, 0.03);
      });
    }
    this.scheduleModeHandoffCheck();
  }

  public setPreamp(db: number) {
    this.preampDb = Math.max(-12, Math.min(12, db));
    if (Math.abs(this.preampDb) >= 0.05) {
      this.ensureAudioGraph();
    }
    if (this.preampNode && this.ctx) {
      this.preampNode.gain.setTargetAtTime(Math.pow(10, this.preampDb / 20), this.ctx.currentTime, 0.03);
    }
    this.scheduleModeHandoffCheck();
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isDspDeckKey(this.activeDeckKey) || this.ctx?.state !== 'running') {
      return false;
    }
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
