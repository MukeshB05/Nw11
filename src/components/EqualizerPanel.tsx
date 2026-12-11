import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Sliders } from 'lucide-react';
import { EQ_LABELS, EQ_PRESETS } from '../lib/constants';
import { audioEngine } from '../lib/audioEngine';

interface EqualizerPanelProps {
  eqPreset: string;
  eqBands: number[];
  crossfadeSeconds: number;
  isPlaying: boolean;
  onChangePreset: (presetId: string, bands: number[]) => void;
  onChangeBand: (index: number, value: number) => void;
  onChangeCrossfade: (seconds: number) => void;
}

export function EqualizerPanel({
  eqPreset,
  eqBands,
  crossfadeSeconds,
  isPlaying,
  onChangePreset,
  onChangeBand,
  onChangeCrossfade,
}: EqualizerPanelProps) {
  const [preamp, setPreamp] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    audioEngine.setPreamp(preamp);
  }, [preamp]);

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

          for (let i = 0; i < barCount; i++) {
            const val = hasData ? freqData[i % freqData.length] / 255 : 0.08;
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

  return (
    <div className="space-y-8 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Studio Equalizer &amp; Acoustics
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Real-time 10-band Web Audio parametric contour with crossfade calibration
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
              {crossfadeSeconds === 0 ? 'Off' : `${crossfadeSeconds}s`}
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
            Smoothly blends the outgoing track into the next queued track.
          </p>
        </div>
      </div>
    </div>
  );
}
