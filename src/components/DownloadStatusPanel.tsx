import { CheckCircle2, Disc3, Download, Loader2, X, AlertCircle } from 'lucide-react';
import { DownloadStat } from '../types/music';
import { formatBrandedTrackTitle } from '../lib/mp3Exporter';
import { ArtworkImage } from './ArtworkImage';

interface DownloadStatusPanelProps {
  stat: DownloadStat | null;
  onDismiss: () => void;
}

function formatBits(bits: number): string {
  if (!Number.isFinite(bits) || bits <= 0) return '0 bits';
  return `${Math.round(bits).toLocaleString()} bits`;
}

function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return 'Measuring...';
  if (bps >= 1_000_000) {
    return `${(bps / 1_000_000).toFixed(2)} Mbps (${Math.round(bps).toLocaleString()} bps)`;
  }
  return `${(bps / 1_000).toFixed(1)} kbps (${Math.round(bps).toLocaleString()} bps)`;
}

function formatSeconds(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec < 0) return 'Calculating...';
  if (sec < 60) return `${sec.toFixed(2)}s`;
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1);
  return `${m}m ${s}s`;
}

export function DownloadStatusPanel({ stat, onDismiss }: DownloadStatusPanelProps) {
  if (!stat) return null;

  const {
    track,
    phase,
    totalBytes,
    fileSizeBits,
    speedBps,
    downloadTimeSec,
    remainingTimeSec,
    progressPct,
    formatLabel,
    qualityLabel,
  } = stat;

  const fmt = formatLabel || 'MP3';
  const phaseLabel =
    phase === 'fetching'
      ? `Downloading Audio (${qualityLabel || fmt})`
      : phase === 'encoding'
      ? `Encoding ${qualityLabel || fmt}`
      : phase === 'tagging'
      ? `Embedding ${fmt} Metadata & Cover`
      : phase === 'complete'
      ? `${qualityLabel || fmt} Download Complete`
      : 'Download Failed';

  const mbSize = totalBytes > 0 ? (totalBytes / (1024 * 1024)).toFixed(2) : '0.00';

  return (
    <div
      className="fixed bottom-24 right-3 sm:right-5 z-40 w-[calc(100vw-1.5rem)] sm:w-[410px] glass-elevated rounded-2xl p-4 shadow-2xl border border-white/[0.12] space-y-3"
      role="status"
      aria-live="polite"
    >
      {/* Header */}
      <div className="flex items-start gap-3">
        <ArtworkImage
          src={track.artworkSmall || track.artwork}
          alt={track.title}
          className="w-11 h-11 rounded-xl ring-1 ring-white/15 shrink-0"
          iconSize={18}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-hex)]">
              {phase === 'complete' ? (
                <CheckCircle2 size={14} />
              ) : phase === 'error' ? (
                <AlertCircle size={14} className="text-rose-400" />
              ) : (
                <Loader2 size={14} className="animate-spin" />
              )}
              <span className={phase === 'error' ? 'text-rose-400' : ''}>{phaseLabel}</span>
            </span>
            <span className="text-xs font-mono-tabular text-zinc-300">{progressPct}%</span>
          </div>
          <p className="text-sm font-semibold text-white truncate mt-0.5">{track.title}</p>
          <p className="text-xs text-zinc-400 truncate">{track.artist}</p>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] shrink-0"
          aria-label="Close download stats"
        >
          <X size={15} />
        </button>
      </div>

      {/* Progress Bar */}
      <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
        <div
          className={`h-full transition-[width] duration-150 ${
            phase === 'error' ? 'bg-rose-500' : 'bg-[var(--accent-hex)]'
          }`}
          style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
        />
      </div>

      {phase === 'error' ? (
        <p className="text-xs text-rose-300">{stat.errorMessage || 'Unable to download track.'}</p>
      ) : (
        <>
          {/* Live Download Speed & Time Formula Stats */}
          <div className="rounded-xl bg-black/35 border border-white/[0.06] p-2.5 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">File Size</span>
              <span className="font-mono-tabular text-zinc-200 text-right">
                {mbSize} MB · {formatBits(fileSizeBits)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">Speed</span>
              <span className="font-mono-tabular text-zinc-200 text-right">
                {formatSpeed(speedBps)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
              <span className="text-zinc-400">Download Time (bits ÷ bps)</span>
              <span className="font-mono-tabular font-semibold text-[var(--accent-hex)] text-right">
                {formatSeconds(downloadTimeSec)}
                {phase === 'fetching' && remainingTimeSec !== null && remainingTimeSec > 0
                  ? ` · ETA ${formatSeconds(remainingTimeSec)}`
                  : ''}
              </span>
            </div>
          </div>

          {/* Embedded MP3 ID3 Metadata Summary */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-zinc-400 pt-0.5">
            <p className="truncate">
              <span className="text-zinc-500">Title:</span>{' '}
              <span className="text-zinc-200">{formatBrandedTrackTitle(track.title)}</span>
            </p>
            <p className="truncate">
              <span className="text-zinc-500">Artist:</span>{' '}
              <span className="text-zinc-200">{track.artist}</span>
            </p>
            <p className="truncate">
              <span className="text-zinc-500">Album Artist:</span>{' '}
              <span className="text-zinc-200">{track.albumArtist || track.artist}</span>
            </p>
            <p className="truncate">
              <span className="text-zinc-500">Album:</span>{' '}
              <span className="text-zinc-200">{track.album || 'Single'}</span>
            </p>
            <p className="truncate">
              <span className="text-zinc-500">Year:</span>{' '}
              <span className="text-zinc-200 font-mono-tabular">{track.year || '—'}</span>
            </p>
            <p className="truncate flex items-center gap-1">
              <Disc3 size={11} className="text-zinc-500 shrink-0" />
              <span className="text-zinc-500">Cover:</span>{' '}
              <span className="text-zinc-200">{stat.hasCover ? 'Embedded' : 'Artwork'}</span>
            </p>
            <p className="truncate">
              <span className="text-zinc-500">Label:</span>{' '}
              <span className="text-zinc-200">{track.label || '—'}</span>
            </p>
            <p className="truncate">
              <span className="text-zinc-500">Copyright:</span>{' '}
              <span className="text-zinc-200">{track.copyright || '—'}</span>
            </p>
          </div>
        </>
      )}

      {phase === 'complete' && stat.fileName && (
        <p className="text-[11px] text-zinc-400 flex items-center gap-1.5 truncate pt-0.5 border-t border-white/[0.06]">
          <Download size={12} className="text-[var(--accent-hex)] shrink-0" />
          <span className="truncate">Saved: {stat.fileName}</span>
        </p>
      )}
    </div>
  );
}
