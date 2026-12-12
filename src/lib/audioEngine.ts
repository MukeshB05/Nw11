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
    const tapAmps = [0.52, 0.34, 0.22];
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

  // Dolby Audio DSP Stage (dynamics leveling + presence contour)
  private dolbyDryGain: GainNode | null = null;
  private dolbyWetGain: GainNode | null = null;
  private dolbyLowShelf: BiquadFilterNode | null = null;
  private dolbyHighShelf: BiquadFilterNode | null = null;
  private dolbyCompressor: DynamicsCompressorNode | null = null;
  private dolbyOut: GainNode | null = null;

  private filters: BiquadFilterNode[] = [];

  // Spatial Audio / 3D HRTF Surround Sound Stage
  private spatialDryGain: GainNode | null = null;
  private spatialWetGain: GainNode | null = null;
  private spatialOut: GainNode | null = null;
  private spatialEngineLabel = '3D HRTF Binaural + Surround Room DSP';

  // Dolby Atmos Soundbar Stage (Object-based Front/Surround + Upward-Firing Height Drivers)
  private atmosDryGain: GainNode | null = null;
  private atmosWetGain: GainNode | null = null;
  private atmosOut: GainNode | null = null;
  private atmosEngineLabel = '3D Object Audio + Upward-Firing Height Drivers';

  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private isGraphConnected = false;

  private crossfadeSeconds = 4;
  private crossfadeTriggered = false;
  private gaplessEnabled = true;
  private gaplessTriggered = false;
  private preloadedDeck: 'A' | 'B' | null = null;
  private preloadedUrl: string | null = null;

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
      } else if (
        this.gaplessEnabled &&
        this.crossfadeSeconds === 0 &&
        dur > 2 &&
        !this.crossfadeTriggered &&
        !this.gaplessTriggered &&
        dur - cur <= 0.08 &&
        !audio.paused
      ) {
        this.gaplessTriggered = true;
        this.callbacks?.onEnded();
      }
    });

    audio.addEventListener('ended', () => {
      if (this.activeDeck !== deckId) return;
      if (!this.crossfadeTriggered && !this.gaplessTriggered) {
        this.callbacks?.onEnded();
      }
    });

    audio.addEventListener('play', () => {
      if (this.activeDeck === deckId) {
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        this.applyDolbyGains(true);
        this.applySpatialGains(true);
        this.applyAtmosGains(true);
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
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      const srcA = this.ctx.createMediaElementSource(this.deckA);
      const srcB = this.ctx.createMediaElementSource(this.deckB);

      this.gainA = this.ctx.createGain();
      this.gainB = this.ctx.createGain();
      this.gainA.gain.value = 1;
      this.gainB.gain.value = 0;

      this.preampNode = this.ctx.createGain();
      this.preampNode.gain.value = Math.pow(10, this.preampDb / 20);

      // --- Dolby Audio DSP stage ---
      this.dolbyDryGain = this.ctx.createGain();
      this.dolbyWetGain = this.ctx.createGain();
      this.dolbyDryGain.gain.value = this.dolbyEnabled ? 0 : 1;
      this.dolbyWetGain.gain.value = this.dolbyEnabled ? 1 : 0;

      this.dolbyLowShelf = this.ctx.createBiquadFilter();
      this.dolbyLowShelf.type = 'lowshelf';
      this.dolbyLowShelf.frequency.value = 90;
      this.dolbyLowShelf.gain.value = 2.4;

      this.dolbyHighShelf = this.ctx.createBiquadFilter();
      this.dolbyHighShelf.type = 'highshelf';
      this.dolbyHighShelf.frequency.value = 9500;
      this.dolbyHighShelf.gain.value = 2.6;

      this.dolbyCompressor = this.ctx.createDynamicsCompressor();
      this.dolbyCompressor.threshold.value = -18;
      this.dolbyCompressor.knee.value = 18;
      this.dolbyCompressor.ratio.value = 2.8;
      this.dolbyCompressor.attack.value = 0.006;
      this.dolbyCompressor.release.value = 0.16;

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

      // --- Spatial Audio / 3D HRTF Surround Sound Stage ---
      this.spatialDryGain = this.ctx.createGain();
      this.spatialWetGain = this.ctx.createGain();
      this.spatialDryGain.gain.value = this.spatialAudioEnabled
        ? this.dolbyAtmosEnabled
          ? 0.65
          : 0
        : 1;
      this.spatialWetGain.gain.value = this.spatialAudioEnabled
        ? this.dolbyAtmosEnabled
          ? 0.35
          : 0.9
        : 0;

      this.spatialOut = this.ctx.createGain();
      this.spatialOut.gain.value = 1;

      const spatialPresence = this.ctx.createBiquadFilter();
      spatialPresence.type = 'peaking';
      spatialPresence.frequency.value = 2800;
      spatialPresence.Q.value = 0.9;
      spatialPresence.gain.value = 1.4;

      const spatialAnchorGain = this.ctx.createGain();
      spatialAnchorGain.gain.value = 0.72;

      const sideHighpass = this.ctx.createBiquadFilter();
      sideHighpass.type = 'highpass';
      sideHighpass.frequency.value = 140;

      const splitter = this.ctx.createChannelSplitter(2);
      const sideMerger = this.ctx.createChannelMerger(2);

      const widthPosL = this.ctx.createGain();
      widthPosL.gain.value = 0.4;
      const widthInvL = this.ctx.createGain();
      widthInvL.gain.value = -0.4;

      const widthPosR = this.ctx.createGain();
      widthPosR.gain.value = 0.4;
      const widthInvR = this.ctx.createGain();
      widthInvR.gain.value = -0.4;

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
      gainLS.gain.value = 0.48;
      const gainRS = this.ctx.createGain();
      gainRS.gain.value = 0.48;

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
        roomGain.gain.value = 0.28;
      } catch {
        convolver = null;
        roomGain = null;
      }

      const spatialLimiter = this.ctx.createDynamicsCompressor();
      spatialLimiter.threshold.value = -1.5;
      spatialLimiter.knee.value = 4;
      spatialLimiter.ratio.value = 6;
      spatialLimiter.attack.value = 0.002;
      spatialLimiter.release.value = 0.1;

      // --- Dolby Atmos Soundbar Stage (3D Object-Based + Upward-Firing Overhead Drivers) ---
      this.atmosDryGain = this.ctx.createGain();
      this.atmosWetGain = this.ctx.createGain();
      this.atmosDryGain.gain.value = this.dolbyAtmosEnabled ? 0 : 1;
      this.atmosWetGain.gain.value = this.dolbyAtmosEnabled ? 0.9 : 0;
      this.atmosOut = this.ctx.createGain();
      this.atmosOut.gain.value = 1;

      // 1. Soundbar Sub-Bass + Front-Center Vocal Object Anchor
      const atmosBassShelf = this.ctx.createBiquadFilter();
      atmosBassShelf.type = 'lowshelf';
      atmosBassShelf.frequency.value = 80;
      atmosBassShelf.gain.value = 2.8;

      const atmosVocalCenter = this.ctx.createBiquadFilter();
      atmosVocalCenter.type = 'peaking';
      atmosVocalCenter.frequency.value = 2900;
      atmosVocalCenter.Q.value = 1.0;
      atmosVocalCenter.gain.value = 1.8;

      const atmosCenterGain = this.ctx.createGain();
      atmosCenterGain.gain.value = 0.68;

      // 2. Wide Lateral Instrument Stage (>160 Hz)
      const atmosSideHp = this.ctx.createBiquadFilter();
      atmosSideHp.type = 'highpass';
      atmosSideHp.frequency.value = 160;

      const atmosSplitter = this.ctx.createChannelSplitter(2);
      const atmosSideMerger = this.ctx.createChannelMerger(2);

      const atmosWidthPosL = this.ctx.createGain();
      atmosWidthPosL.gain.value = 0.44;
      const atmosWidthInvL = this.ctx.createGain();
      atmosWidthInvL.gain.value = -0.44;

      const atmosWidthPosR = this.ctx.createGain();
      atmosWidthPosR.gain.value = 0.44;
      const atmosWidthInvR = this.ctx.createGain();
      atmosWidthInvR.gain.value = -0.44;

      // 3. Upward-Firing Overhead Height Drivers (+Y ceiling bounce)
      const atmosHeightHpL = this.ctx.createBiquadFilter();
      atmosHeightHpL.type = 'highpass';
      atmosHeightHpL.frequency.value = 1350;
      const atmosHeightHpR = this.ctx.createBiquadFilter();
      atmosHeightHpR.type = 'highpass';
      atmosHeightHpR.frequency.value = 1350;

      const atmosAirShelfL = this.ctx.createBiquadFilter();
      atmosAirShelfL.type = 'highshelf';
      atmosAirShelfL.frequency.value = 10500;
      atmosAirShelfL.gain.value = 2.4;
      const atmosAirShelfR = this.ctx.createBiquadFilter();
      atmosAirShelfR.type = 'highshelf';
      atmosAirShelfR.frequency.value = 10500;
      atmosAirShelfR.gain.value = 2.4;

      const delayTopL = this.ctx.createDelay(0.05);
      delayTopL.delayTime.value = 0.009;
      const delayTopR = this.ctx.createDelay(0.05);
      delayTopR.delayTime.value = 0.014;

      const gainTopL = this.ctx.createGain();
      gainTopL.gain.value = 0.56;
      const gainTopR = this.ctx.createGain();
      gainTopR.gain.value = 0.56;

      const pannerTopL = this.createHrtfPanner(-1.65, 2.85, 0.25);
      const pannerTopR = this.createHrtfPanner(1.65, 2.85, 0.25);

      // 4. Side/Rear 3D Surround Object Drivers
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
      gainAtmosSurL.gain.value = 0.42;
      const gainAtmosSurR = this.ctx.createGain();
      gainAtmosSurR.gain.value = 0.42;

      const pannerAtmosSurL = this.createHrtfPanner(-2.7, 0.85, 1.6);
      const pannerAtmosSurR = this.createHrtfPanner(2.7, 0.85, 1.6);

      this.atmosEngineLabel =
        pannerTopL && pannerTopR
          ? '3D Object Audio + Upward-Firing Overhead HRTF Drivers'
          : '3D Object Soundbar + Overhead Dispersion DSP';

      // 5. Atmos Ceiling-Bounce Spatial Dome Convolver
      let atmosConvolver: ConvolverNode | null = null;
      let atmosRoomGain: GainNode | null = null;
      try {
        atmosConvolver = this.ctx.createConvolver();
        atmosConvolver.buffer = createSpatialImpulseResponse(this.ctx, 0.42, 0.016, 0.64);
        atmosRoomGain = this.ctx.createGain();
        atmosRoomGain.gain.value = 0.3;
      } catch {
        atmosConvolver = null;
        atmosRoomGain = null;
      }

      const atmosLimiter = this.ctx.createDynamicsCompressor();
      atmosLimiter.threshold.value = -1.5;
      atmosLimiter.knee.value = 4;
      atmosLimiter.ratio.value = 6;
      atmosLimiter.attack.value = 0.002;
      atmosLimiter.release.value = 0.1;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.82;

      this.masterGain = this.ctx.createGain();
      const gainVal = this.toPerceptualGain(this.volume * this.sleepRatio);
      this.masterGain.gain.value = gainVal;

      // Wire Decks -> Preamp -> Dolby Stage
      srcA.connect(this.gainA);
      srcB.connect(this.gainB);
      this.gainA.connect(this.preampNode);
      this.gainB.connect(this.preampNode);

      this.preampNode.connect(this.dolbyDryGain);
      this.dolbyDryGain.connect(this.dolbyOut);

      this.preampNode.connect(this.dolbyLowShelf);
      this.dolbyLowShelf.connect(this.dolbyHighShelf);
      this.dolbyHighShelf.connect(this.dolbyCompressor);
      this.dolbyCompressor.connect(this.dolbyWetGain);
      this.dolbyWetGain.connect(this.dolbyOut);

      // Wire Dolby Out -> 10-Band EQ
      let prevNode: AudioNode = this.dolbyOut;
      for (const f of this.filters) {
        prevNode.connect(f);
        prevNode = f;
      }

      // Wire EQ Out -> Spatial Dry/Wet Stage
      prevNode.connect(this.spatialDryGain);
      this.spatialDryGain.connect(this.spatialOut);

      prevNode.connect(spatialPresence);
      spatialPresence.connect(spatialAnchorGain);
      spatialAnchorGain.connect(this.spatialWetGain);

      prevNode.connect(sideHighpass);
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

      this.spatialWetGain.connect(spatialLimiter);
      spatialLimiter.connect(this.spatialOut);

      // Wire Spatial Out -> Dolby Atmos Soundbar Stage
      this.spatialOut.connect(this.atmosDryGain);
      this.atmosDryGain.connect(this.atmosOut);

      this.spatialOut.connect(atmosBassShelf);
      atmosBassShelf.connect(atmosVocalCenter);
      atmosVocalCenter.connect(atmosCenterGain);
      atmosCenterGain.connect(this.atmosWetGain);

      this.spatialOut.connect(atmosSideHp);
      atmosSideHp.connect(atmosSplitter);

      // Wide lateral instrument beds
      atmosSplitter.connect(atmosWidthPosL, 0);
      atmosWidthPosL.connect(atmosSideMerger, 0, 0);
      atmosSplitter.connect(atmosWidthInvL, 0);
      atmosWidthInvL.connect(atmosSideMerger, 0, 1);

      atmosSplitter.connect(atmosWidthPosR, 1);
      atmosWidthPosR.connect(atmosSideMerger, 0, 1);
      atmosSplitter.connect(atmosWidthInvR, 1);
      atmosWidthInvR.connect(atmosSideMerger, 0, 0);
      atmosSideMerger.connect(this.atmosWetGain);

      // Upward-firing overhead height drivers (+Y ceiling reflection)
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

      // Side/rear surround objects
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

      // Atmos ceiling dome convolver
      if (atmosConvolver && atmosRoomGain) {
        atmosSideHp.connect(atmosConvolver);
        atmosConvolver.connect(atmosRoomGain);
        atmosRoomGain.connect(this.atmosWetGain);
      }

      this.atmosWetGain.connect(atmosLimiter);
      atmosLimiter.connect(this.atmosOut);

      // Wire Atmos Out -> Analyser -> Master Gain -> Stereo Destination
      this.atmosOut.connect(this.analyser);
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
          this.applyDolbyGains(true);
          this.applySpatialGains(true);
          this.applyAtmosGains(true);
        }
      });
      this.isGraphConnected = true;
    } catch {
      // Fallback gracefully to direct HTML5 audio if Web Audio graph is restricted
      this.isGraphConnected = false;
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
    this.setCrossfadeGainPair(
      this.dolbyDryGain,
      this.dolbyWetGain,
      this.dolbyEnabled ? 0 : 1,
      this.dolbyEnabled ? 1 : 0,
      immediate
    );
  }

  private applySpatialGains(immediate = false) {
    const dryTarget = this.spatialAudioEnabled ? (this.dolbyAtmosEnabled ? 0.65 : 0) : 1;
    const wetTarget = this.spatialAudioEnabled ? (this.dolbyAtmosEnabled ? 0.35 : 0.9) : 0;
    this.setCrossfadeGainPair(this.spatialDryGain, this.spatialWetGain, dryTarget, wetTarget, immediate);
  }

  private applyAtmosGains(immediate = false) {
    this.setCrossfadeGainPair(
      this.atmosDryGain,
      this.atmosWetGain,
      this.dolbyAtmosEnabled ? 0 : 1,
      this.dolbyAtmosEnabled ? 0.9 : 0,
      immediate
    );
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

  public preloadNextUrl(url: string | null) {
    if (!url || !this.gaplessEnabled || this.crossfadeSeconds > 0) return;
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
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const prevActiveDeck = this.activeDeck;
    const outgoingDeck = prevActiveDeck === 'A' ? this.deckA : this.deckB;

    const canGaplessSwap =
      !withCrossfade &&
      this.gaplessEnabled &&
      this.preloadedDeck !== null &&
      this.preloadedDeck !== prevActiveDeck &&
      this.preloadedUrl === url &&
      (this.preloadedDeck === 'A' ? this.deckA : this.deckB).readyState >= 2;

    const incomingId: 'A' | 'B' = canGaplessSwap
      ? this.preloadedDeck!
      : withCrossfade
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

    if (!withCrossfade) {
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
    this.applyDolbyGains(true);
    this.applySpatialGains(true);
    this.applyAtmosGains(true);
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
        this.applyDolbyGains(true);
        this.applySpatialGains(true);
        this.applyAtmosGains(true);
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

  public setDolbyEnabled(enabled: boolean) {
    this.dolbyEnabled = Boolean(enabled);
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.applyDolbyGains(false);
  }

  public setDolbyAtmosEnabled(enabled: boolean) {
    this.dolbyAtmosEnabled = Boolean(enabled);
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.applySpatialGains(false);
    this.applyAtmosGains(false);
  }

  public setSpatialAudioEnabled(enabled: boolean) {
    this.spatialAudioEnabled = Boolean(enabled);
    if (this.ctx && this.ctx.state === 'suspended') {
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
