import { HardDriveDownload, RefreshCw, Wifi, WifiOff, X } from 'lucide-react';

export type NetworkIssueState = 'online' | 'offline' | 'unstable' | 'restored';

interface NetworkNotificationProps {
  status: NetworkIssueState;
  offlineCount: number;
  isOnOfflineSection: boolean;
  retrying: boolean;
  offlineRequestPrompt: {
    open: boolean;
    reason?: string;
  };
  onOpenOfflineLibrary: () => void;
  onRetryConnection: () => void;
  onDismissBanner: () => void;
  onCloseOfflinePrompt: () => void;
}

export function NetworkNotification({
  status,
  offlineCount,
  isOnOfflineSection,
  retrying,
  offlineRequestPrompt,
  onOpenOfflineLibrary,
  onRetryConnection,
  onDismissBanner,
  onCloseOfflinePrompt,
}: NetworkNotificationProps) {
  const showBanner = status === 'offline' || status === 'unstable' || status === 'restored';

  return (
    <>
      {/* Top Non-Intrusive Website Network Status & Offline Notification Banner */}
      {showBanner && (
        <div
          role={status === 'restored' ? 'status' : 'alert'}
          aria-live="polite"
          className="px-3 sm:px-6 lg:px-8 min-[1920px]:px-10 min-[3200px]:px-14 pt-3"
        >
          <div
            className={`max-w-7xl min-[1920px]:max-w-[1580px] min-[2560px]:max-w-none mx-auto rounded-2xl p-4 sm:p-5 border shadow-xl transition-all ${
              status === 'restored'
                ? 'glass-elevated border-emerald-500/35 bg-emerald-950/30'
                : status === 'offline'
                  ? 'glass-elevated border-rose-500/35 bg-rose-950/25'
                  : 'glass-elevated border-amber-500/35 bg-amber-950/25'
            }`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                    status === 'restored'
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                      : status === 'offline'
                        ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                        : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                  }`}
                >
                  {status === 'restored' ? <Wifi size={19} /> : <WifiOff size={19} />}
                </div>

                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-white">
                    {status === 'restored'
                      ? 'Back Online — Connection Restored'
                      : status === 'offline'
                        ? "You're Offline — Network Connection Unavailable"
                        : 'Network Issue Detected — Server Unreachable'}
                  </p>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    {status === 'restored'
                      ? 'Internet connection restored. Online music streaming, search, and Live TV are available again.'
                      : status === 'offline'
                        ? isOnOfflineSection
                          ? 'Offline mode active. Downloaded tracks cached in browser storage plus local FLAC, WAV, and Master audio files remain ready to play.'
                          : 'Online streaming, search, and Live TV require an internet connection. Open your Offline & Lossless Library to listen without internet.'
                        : 'Having trouble reaching Dreamly5 servers. Check your internet connection, retry, or open your Offline & Lossless Library.'}
                  </p>
                  {status !== 'restored' && !isOnOfflineSection && (
                    <p className="text-[11px] text-zinc-400">
                      <span className="text-zinc-200 font-medium">Offline &amp; Lossless Library:</span>{' '}
                      Downloaded tracks cached in browser storage plus local FLAC, WAV, and Master audio files
                      {offlineCount > 0 ? ` (${offlineCount} ready)` : ''}.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {status !== 'restored' && !isOnOfflineSection && (
                  <button
                    type="button"
                    onClick={onOpenOfflineLibrary}
                    className="min-h-11 px-4 py-2 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs inline-flex items-center gap-2 hover:opacity-95 transition-opacity whitespace-nowrap"
                  >
                    <HardDriveDownload size={15} />
                    <span>Open Offline &amp; Lossless Library</span>
                  </button>
                )}

                {status !== 'restored' && (
                  <button
                    type="button"
                    disabled={retrying}
                    onClick={onRetryConnection}
                    className="min-h-11 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw size={14} className={retrying ? 'animate-spin' : ''} />
                    <span>{retrying ? 'Checking...' : 'Retry'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onDismissBanner}
                  aria-label="Dismiss network notification"
                  className="min-h-11 min-w-11 flex items-center justify-center rounded-xl bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 hover:text-white transition-colors"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Offline Request Prompt Modal (triggered when requesting online playback/content while offline) */}
      {offlineRequestPrompt.open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="offline-request-title"
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={onCloseOfflinePrompt}
        >
          <div
            className="w-full max-w-md glass-elevated rounded-2xl p-6 space-y-5 border border-white/[0.12] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                  <WifiOff size={20} />
                </div>
                <div>
                  <h2 id="offline-request-title" className="font-display text-lg font-bold text-white">
                    Network Unavailable — You&apos;re Offline
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Dreamly5 Offline Request
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onCloseOfflinePrompt}
                aria-label="Close offline prompt"
                className="min-h-11 min-w-11 -mr-2 -mt-2 flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.08]"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-sm text-zinc-200 leading-relaxed">
              {offlineRequestPrompt.reason ||
                'This online track or feature cannot load without an internet connection.'}
            </p>

            <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">
                  Offline &amp; Lossless Library
                </span>
                <span className="text-xs font-mono-tabular text-[var(--accent-hex)]">
                  {offlineCount} {offlineCount === 1 ? 'track' : 'tracks'} cached
                </span>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Downloaded tracks cached in browser storage plus local FLAC, WAV, and Master audio files.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onCloseOfflinePrompt();
                  onOpenOfflineLibrary();
                }}
                className="flex-1 min-h-11 px-4 py-2.5 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 transition-opacity"
              >
                <HardDriveDownload size={16} />
                <span>Open Offline &amp; Lossless Library</span>
              </button>

              <button
                type="button"
                onClick={onCloseOfflinePrompt}
                className="min-h-11 px-4 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs sm:text-sm font-medium text-zinc-200 transition-colors"
              >
                Stay Here
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
