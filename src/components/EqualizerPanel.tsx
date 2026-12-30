import { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  CheckCircle2,
  Cpu,
  Disc3,
  Info,
  Layers,
  RotateCcw,
  Sliders,
  Speaker,
} from 'lucide-react';
import { EQ_LABELS, EQ_PRESETS } from '../lib/constants';
import { audioEngine } from '../lib/audioEngine';
import { AudioCapabilityReport, probeAudioCapabilities } from '../lib/audioCapabilities';

interface EqualizerPanelProps {
  eqPreset: string;
  eqBands: number[];
  crossfadeSeconds: number;
  isPlaying: boolean;
  dolbyEnabled: boolean;
  dolbyAtmosEnabled: boolean;
  spatialAudioEnabled: boolean;
  gaplessEnabled: boolean;
  onChangePreset: (presetId: string, bands: number[]) => void;
  onChangeBand: (index: number, value: number) => void;
  onChangeCrossfade: (seconds: number) => void;
  onToggleDolby: () => void;
  onToggleDolbyAtmos: () => void;
  onToggleSpatialAudio: () => void;
  onToggleGapless: () => void;
}

export function EqualizerPanel({
  eqPreset,
  eqBands,
  crossfadeSeconds,
  isPlaying,
  dolbyEnabled,
  dolbyAtmosEnabled,
  spatialAudioEnabled,
  gaplessEnabled,
  onChangePreset,
  onChangeBand,
  onChangeCrossfade,
  onToggleDolby,
  onToggleDolbyAtmos,
  onToggleSpatialAudio,
  onToggleGapless,
}: EqualizerPanelProps) {
  const [preamp, setPreamp] = useState(0);
  const [capabilities, setCapabilities] = useState<AudioCapabilityReport | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    audioEngine.setPreamp(preamp);
  }, [preamp]);

  useEffect(() => {
    let active = true;
    const hwInfo = audioEngine.getHardwareChannelInfo();
    probeAudioCapabilities(hwInfo.maxChannelCount > 2 ? hwInfo : undefined).then((report) => {
      if (active) setCapabilities(report);
    });
    return () => {
      active = false;
    };
  }, [spatialAudioEnabled, dolbyAtmosEnabled]);

  useEffect(() => {
    let rafId = 0;
    const freqData = new Uint8Array(new ArrayBuffer(64));

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          const hasData = isPlaying && audioEngine.getFrequencyData(freqData);
          const barCount = 40;
          const gap = 4;
          const barW = Math.max(3, Math.floor((w - (barCount - 1) * gap) / barCount));
          const accent =
            getComputedStyle(document.documentElement).getPropertyValue('--accent-hex').trim() ||
            '#10b981';
          const nowSec = performance.now() / 1000;

          for (let i = 0; i < barCount; i++) {
            const val = hasData
              ? freqData[i % freqData.length] / 255
              : isPlaying
              ? 0.22 + 0.18 * Math.abs(Math.sin(nowSec * 2.8 + i * 0.38))
              : 0.08;
            const bh = Math.max(4, val * h);
            ctx.fillStyle = accent;
            ctx.globalAlpha = 0.25 + val * 0.75;
            ctx.beginPath();
            ctx.roundRect(i * (barW + gap), h - bh, barW, bh, 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  // SVG frequency response curve points
  const curvePoints = eqBands
    .map((db, idx) => {
      const x = (idx / 9) * 560 + 20;
      const y = 50 - (db / 12) * 38;
      return `${x},${y}`;
    })
    .join(' ');

  const status = audioEngine.getProcessingStatus();

  return (
    <div className="space-y-8 max-w-5xl min-[1920px]:max-w-7xl min-[2560px]:max-w-none">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Studio Equalizer &amp; Acoustics
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Real-time 10-band Web Audio parametric contour, Dolby Atmos 3D Soundbar, Spatial Surround, and Gapless engine
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setPreamp(0);
            onChangePreset('flat', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-medium text-zinc-200 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RotateCcw size={14} />
          <span>Reset Flat</span>
        </button>
      </div>

      {/* Dolby Atmos Soundbar, Dolby Audio, Spatial Surround & Gapless Playback Controls */}
      <section className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Layers size={18} className="text-[var(--accent-hex)]" />
              <span>Dolby Atmos Soundbar, Spatial Surround &amp; Gapless</span>
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Object-based 3D audio with upward-firing overhead drivers paired with live codec detection
            </p>
          </div>
          {capabilities && (
            <span className="text-xs font-mono-tabular text-zinc-300 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.08] self-start sm:self-auto">
              {dolbyAtmosEnabled
                ? `Atmos Active · ${status.atmosEngineLabel}`
                : spatialAudioEnabled
                  ? `Spatial Active · ${status.spatialEngineLabel}`
                  : status.contextState === 'bypass'
                    ? capabilities.surroundHardwareDetected
                      ? `Direct Native · ${capabilities.activeChannelCount}.1 Ready`
                      : 'Bit-Exact Direct Pass-Through'
                    : capabilities.surroundHardwareDetected
                      ? `${capabilities.activeChannelCount}.1 / ${capabilities.maxChannelCount}ch Ready`
                      : 'Studio DSP Active'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Dolby Atmos Soundbar */}
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <Layers size={15} className="text-[var(--accent-hex)]" />
                  Dolby Atmos Sound
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={dolbyAtmosEnabled}
                  onClick={onToggleDolbyAtmos}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors min-h-[32px] ${
                    dolbyAtmosEnabled
                      ? 'bg-[var(--accent-hex)] text-zinc-950'
                      : 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.14]'
                  }`}
                >
                  {dolbyAtmosEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Simulates a Dolby Atmos soundbar with object-based sound and upward-firing overhead height drivers (+Y ceiling reflection), placing vocals, instruments, and effects around and above you instead of locking them to left/right stereo channels.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px] font-mono-tabular">
              <span className={`px-2 py-1 rounded-md border ${dolbyAtmosEnabled ? 'border-[rgba(var(--accent-rgb),0.45)] bg-[rgba(var(--accent-rgb),0.12)] text-white' : 'border-white/[0.06] bg-white/[0.02] text-zinc-500'}`}>
                Center Vocal Object
              </span>
              <span className={`px-2 py-1 rounded-md border ${dolbyAtmosEnabled ? 'border-[rgba(var(--accent-rgb),0.45)] bg-[rgba(var(--accent-rgb),0.12)] text-white' : 'border-white/[0.06] bg-white/[0.02] text-zinc-500'}`}>
                Upward Height (+Y)
              </span>
              <span className={`px-2 py-1 rounded-md border ${dolbyAtmosEnabled ? 'border-[rgba(var(--accent-rgb),0.45)] bg-[rgba(var(--accent-rgb),0.12)] text-white' : 'border-white/[0.06] bg-white/[0.02] text-zinc-500'}`}>
                Wide Instrument Bed
              </span>
              <span className={`px-2 py-1 rounded-md border ${dolbyAtmosEnabled ? 'border-[rgba(var(--accent-rgb),0.45)] bg-[rgba(var(--accent-rgb),0.12)] text-white' : 'border-white/[0.06] bg-white/[0.02] text-zinc-500'}`}>
                3D Surround Dome
              </span>
            </div>
          </div>

          {/* Spatial Audio Surround Sound */}
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <Speaker size={15} className="text-[var(--accent-hex)]" />
                  Spatial Audio
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={spatialAudioEnabled}
                  onClick={onToggleSpatialAudio}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors min-h-[32px] ${
                    spatialAudioEnabled
                      ? 'bg-[var(--accent-hex)] text-zinc-950'
                      : 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.14]'
                  }`}
                >
                  {spatialAudioEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Phase-pure front clarity paired with 3D HRTF binaural rear-surround panners, mid/side stage widening above 320 Hz, and subtle room air.
              </p>
            </div>
          </div>

          {/* Dolby Option */}
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <AudioWaveform size={15} className="text-[var(--accent-hex)]" />
                  Dolby Option
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={dolbyEnabled}
                  onClick={onToggleDolby}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors min-h-[32px] ${
                    dolbyEnabled
                      ? 'bg-[var(--accent-hex)] text-zinc-950'
                      : 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.14]'
                  }`}
                >
                  {dolbyEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Applies Dolby-style gentle leveling &amp; acoustic clarity (75 Hz warmth, 3.2 kHz vocal presence + 10.5 kHz air), plus native E-AC-3 / AC-4 / TrueHD pass-through when supported by your OS or TV/AVR.
              </p>
            </div>
          </div>

          {/* Gapless Playback */}
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <Disc3 size={15} className="text-[var(--accent-hex)]" />
                  Gapless Playback
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={gaplessEnabled}
                  onClick={onToggleGapless}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors min-h-[32px] ${
                    gaplessEnabled
                      ? 'bg-[var(--accent-hex)] text-zinc-950'
                      : 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.14]'
                  }`}
                >
                  {gaplessEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Pre-buffers the next track on the standby deck for seamless gapless transitions (active when Crossfade is set to Off / 0s).
              </p>
            </div>
          </div>
        </div>

        {/* Info Banner explaining OS / TV / AVR vs Browser Codec Pipeline */}
        <div className="rounded-xl bg-black/35 border border-white/[0.07] p-3.5 flex items-start gap-3">
          <Info size={16} className="text-[var(--accent-hex)] shrink-0 mt-0.5" />
          <p className="text-xs text-zinc-300 leading-relaxed">
            <strong className="text-white">Dolby Atmos &amp; Codec Pipeline:</strong> Dolby Atmos bitstreams (E-AC-3 JOC, AC-4 Level 4, TrueHD Atmos) are decoded natively when connected to a compatible OS, Smart TV, or Atmos soundbar/AVR via HDMI. For standard stereo streams, Dreamly5&apos;s <strong className="text-white">Dolby Atmos Sound</strong> virtualizes upward-firing height channels and 3D object placement across vocals, instruments, and effects.
          </p>
        </div>

        {/* Live Browser Codec Support Matrix */}
        <div className="space-y-2.5">
          <p className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
            <Cpu size={13} className="text-[var(--accent-hex)]" />
            <span>Live Browser &amp; Device Decoder Support Check</span>
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {capabilities ? (
              capabilities.codecs.map((codec) => (
                <div
                  key={codec.id}
                  className="rounded-xl bg-white/[0.025] border border-white/[0.07] px-3.5 py-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">{codec.label}</span>
                    <span
                      className={`text-[10px] font-mono-tabular px-2 py-0.5 rounded shrink-0 ${
                        codec.supported
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-zinc-800 text-zinc-300 border border-white/[0.08]'
                      }`}
                    >
                      {codec.supported ? 'Native' : 'OS / AVR'}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-snug">{codec.note}</p>
                </div>
              ))
            ) : (
              <div className="col-span-full text-xs text-zinc-500 py-2">
                Probing device audio codecs...
              </div>
            )}

            {/* Gapless Dual-Deck Engine Status */}
            <div className="rounded-xl bg-white/[0.025] border border-white/[0.07] px-3.5 py-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">Gapless Dual-Deck Buffer</span>
                <span className="text-[10px] font-mono-tabular px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1">
                  <CheckCircle2 size={10} />
                  {gaplessEnabled
                    ? crossfadeSeconds === 0
                      ? 'Active'
                      : 'Paused (Crossfade > 0s)'
                    : 'Off'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 leading-snug">
                Standby deck pre-loads queued gapless E-AC-3, AC-4, FLAC, MP3, and AAC tracks before track end.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Presets Strip */}
      <div className="flex flex-wrap items-center gap-2">
        {EQ_PRESETS.map((preset) => {
          const active = eqPreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChangePreset(preset.id, [...preset.bands])}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[var(--accent-hex)] text-zinc-950 font-semibold'
                  : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.09] border border-white/[0.07]'
              }`}
            >
              {preset.name}
            </button>
          );
        })}
        {eqPreset === 'custom' && (
          <span className="text-xs font-mono-tabular text-[var(--accent-hex)] px-2">
            Custom Curve
          </span>
        )}
      </div>

      {/* Main Graphic Equalizer Console */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-6">
        {/* Live Spectrum + Frequency Contour SVG */}
        <div className="relative h-24 rounded-xl bg-black/40 border border-white/[0.06] overflow-hidden p-3 flex flex-col justify-between">
          <canvas ref={canvasRef} width={600} height={64} className="absolute inset-0 w-full h-full opacity-55" />
          <svg viewBox="0 0 600 100" preserveAspectRatio="none" className="relative z-10 w-full h-full">
            <line x1="0" y1="50" x2="600" y2="50" stroke="rgba(255,255,255,0.12)" strokeDasharray="4 4" />
            <polyline
              fill="none"
              stroke="var(--accent-hex)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={curvePoints}
            />
          </svg>
        </div>

        {/* 10 Frequency Sliders */}
        <div className="grid grid-cols-5 md:grid-cols-10 gap-x-2 gap-y-4 sm:gap-3 pt-2">
          {EQ_LABELS.map((label, idx) => {
            const val = eqBands[idx] ?? 0;
            return (
              <div key={label} className="flex flex-col items-center space-y-2.5">
                <span className="text-[11px] sm:text-xs font-mono-tabular text-zinc-300">
                  {val > 0 ? `+${val}` : val}dB
                </span>
                <div className="h-32 sm:h-40 flex items-center justify-center">
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={val}
                    onChange={(e) => onChangeBand(idx, Number(e.target.value))}
                    className="studio-slider w-28 sm:w-36 -rotate-90"
                    aria-label={`${label} Hz gain`}
                  />
                </div>
                <span className="text-[10px] sm:text-[11px] font-mono-tabular text-zinc-500">{label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Preamp & Crossfade Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-white flex items-center gap-2">
              <Sliders size={15} className="text-[var(--accent-hex)]" />
              Preamp Gain
            </span>
            <span className="text-xs font-mono-tabular text-zinc-300">
              {preamp > 0 ? `+${preamp}` : preamp} dB
            </span>
          </div>
          <input
            type="range"
            min={-12}
            max={12}
            step={1}
            value={preamp}
            onChange={(e) => setPreamp(Number(e.target.value))}
            className="w-full studio-slider"
          />
          <p className="text-xs text-zinc-500">
            Compensates overall gain before the 10-band filter stage.
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-white">Crossfade Transitions</span>
            <span className="text-xs font-mono-tabular text-zinc-300">
              {crossfadeSeconds === 0 ? 'Off (Gapless)' : `${crossfadeSeconds}s`}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={12}
            step={1}
            value={crossfadeSeconds}
            onChange={(e) => onChangeCrossfade(Number(e.target.value))}
            className="w-full studio-slider"
          />
          <p className="text-xs text-zinc-500">
            Set to 0s (Off) for seamless Gapless Playback, or 1–12s for overlapping crossfade transitions.
          </p>
        </div>
      </div>
    </div>
  );
}
