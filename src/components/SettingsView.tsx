import { useState } from 'react';
import { User } from 'firebase/auth';
import { Cloud, LogOut, Speaker, Bell, Palette, Globe, Check, Code2, ExternalLink, MapPin, Calendar, RefreshCw, AlertTriangle, Copy, Volume2, Download, Film, MonitorPlay, Tv, Bluetooth, Wifi, WifiOff, Unlink } from 'lucide-react';
import {
  GlassAppearance,
  RegionalLanguage,
  ThemeAccent,
  UserSettings,
} from '../types/music';
import {
  DEFAULT_VIDEO_QUALITY_OPTIONS,
  DEVELOPER_INFO,
  DOWNLOAD_QUALITY_OPTIONS,
  INTERFACE_LANGUAGES,
  MUSIC_API_BASE_URL,
  REGIONAL_LANGUAGES,
  STREAMING_QUALITY_OPTIONS,
  THEME_ACCENTS,
} from '../lib/constants';
import { FIREBASE_PROJECT_ID, GoogleAuthFeedback } from '../lib/firebase';
import {
  BrowserNetworkSnapshot,
  TvDevicePreferences,
  disconnectActiveBluetoothDevice,
  isAndroidOrGoogleTV,
  isWebBluetoothSupported,
  readBrowserNetworkInfo,
  requestRealBluetoothPairing,
} from '../lib/tvDevice';

function formatAutomaticLastUpdated(): string {
  try {
    const raw = typeof __APP_LAST_UPDATED__ === 'string' ? __APP_LAST_UPDATED__ : new Date().toISOString();
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return new Date().toLocaleDateString();
  }
}

interface SettingsViewProps {
  user: User | null;
  settings: UserSettings;
  syncStatus: string;
  authError?: GoogleAuthFeedback | null;
  syncing?: boolean;
  tvPrefs: TvDevicePreferences;
  onUpdateTvPrefs: (partial: Partial<TvDevicePreferences>) => void;
  onLaunchTvPlayer?: () => void;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow?: () => void;
  onRequestNotifications: () => void;
  onPreviewSplash?: () => void;
}

export function SettingsView({
  user,
  settings,
  syncStatus,
  authError,
  syncing = false,
  tvPrefs,
  onUpdateTvPrefs,
  onLaunchTvPlayer,
  onUpdateSettings,
  onSignIn,
  onSignOut,
  onSyncNow,
  onRequestNotifications,
  onPreviewSplash,
}: SettingsViewProps) {
  const [devLogoFailed, setDevLogoFailed] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [btStatus, setBtStatus] = useState<string>('');
  const [btPairing, setBtPairing] = useState(false);
  const [pairedNameInput, setPairedNameInput] = useState(tvPrefs.pairedDeviceName);
  const [btNameInput, setBtNameInput] = useState(tvPrefs.bluetoothDeviceName);
  const [wifiNameInput, setWifiNameInput] = useState(tvPrefs.wifiNetworkName);
  const [netSnapshot, setNetSnapshot] = useState<BrowserNetworkSnapshot>(() =>
    readBrowserNetworkInfo()
  );
  const [netTesting, setNetTesting] = useState(false);
  const [netTestMessage, setNetTestMessage] = useState('');
  const lastUpdatedDisplay = formatAutomaticLastUpdated();
  const detectedTv = isAndroidOrGoogleTV();
  const btSupported = isWebBluetoothSupported();

  const handlePairBluetooth = async () => {
    setBtPairing(true);
    setBtStatus('');
    try {
      const result = await requestRealBluetoothPairing(() => {
        onUpdateTvPrefs({ bluetoothConnected: false });
        setBtStatus('Bluetooth device disconnected.');
      });
      setBtStatus(result.message);
      if (result.ok && result.deviceName) {
        setBtNameInput(result.deviceName);
        onUpdateTvPrefs({
          bluetoothDeviceName: result.deviceName,
          bluetoothConnected: Boolean(result.connected),
        });
      }
    } finally {
      setBtPairing(false);
    }
  };

  const handleDisconnectBluetooth = () => {
    disconnectActiveBluetoothDevice();
    setBtNameInput('');
    setBtStatus('Bluetooth device removed from this browser.');
    onUpdateTvPrefs({ bluetoothDeviceName: '', bluetoothConnected: false });
  };

  const handleTestWifiConnection = async () => {
    setNetTesting(true);
    setNetTestMessage('');
    const snap = readBrowserNetworkInfo();
    setNetSnapshot(snap);
    if (!snap.online) {
      setNetTestMessage('Device is currently offline. Check your Wi-Fi or Ethernet connection.');
      setNetTesting(false);
      return;
    }
    const start = performance.now();
    try {
      const res = await fetch(`${MUSIC_API_BASE_URL}/home`, {
        method: 'GET',
        cache: 'no-store',
      });
      const latency = Math.round(performance.now() - start);
      if (res.ok) {
        setNetTestMessage(`Connected (${snap.type}) — Dreamly5 server responded in ${latency} ms.`);
      } else {
        setNetTestMessage(`Network reachable, server returned HTTP ${res.status}.`);
      }
    } catch {
      setNetTestMessage('Unable to reach Dreamly5 server. Check Wi-Fi or firewall settings.');
    } finally {
      setNetTesting(false);
    }
  };

  const toggleMusicLanguage = (lang: RegionalLanguage) => {
    const exists = settings.musicLanguages.includes(lang);
    const next = exists
      ? settings.musicLanguages.filter((l) => l !== lang)
      : [...settings.musicLanguages, lang];
    if (next.length > 0) {
      onUpdateSettings({ musicLanguages: next });
    }
  };

  return (
    <div className="space-y-8 max-w-4xl min-[1920px]:max-w-6xl min-[2560px]:max-w-none">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">Settings</h1>
        <p className="text-sm text-zinc-400 mt-1">
          Configure cloud sync, regional languages, glass theme, audio fidelity, and playback.
        </p>
      </div>

      {/* 1. Cross-Device Sync */}
      <section className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2.5 text-white font-display font-semibold text-lg">
          <Cloud size={19} className="text-[var(--accent-hex)]" />
          <h2>Cross-Device Sync</h2>
        </div>

        {user ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
            <div className="flex items-center gap-3.5">
              {user.photoURL && (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Account'}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full ring-1 ring-white/20 object-cover"
                />
              )}
              <div>
                <p className="text-sm font-semibold text-white">{user.displayName}</p>
                <p className="text-xs text-zinc-400">
                  {user.email} · {syncStatus}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              {onSyncNow && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={onSyncNow}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-white whitespace-nowrap disabled:opacity-60"
                >
                  <RefreshCw size={14} className={syncing ? 'animate-spin text-[var(--accent-hex)]' : 'text-[var(--accent-hex)]'} />
                  <span>{syncing ? 'Syncing...' : 'Sync Now'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-zinc-200 whitespace-nowrap"
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 pt-1">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-sm text-zinc-400">
                Sign in with Google to sync playlists, favorites, recently played history, and equalizer settings across devices.
              </p>
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2.5 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs hover:opacity-90 whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                Connect Google Account
              </button>
            </div>

            {authError && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle size={16} className="text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs font-semibold text-amber-200">
                      Google Sign-In Notice ({authError.code})
                    </p>
                    <p className="text-xs text-zinc-300 leading-relaxed">{authError.message}</p>
                  </div>
                </div>

                {authError.isUnauthorizedDomain && authError.hostname && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(authError.hostname);
                          setCopiedDomain(true);
                          setTimeout(() => setCopiedDomain(false), 2000);
                        } catch {
                          // ignore clipboard errors
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-mono-tabular text-white"
                    >
                      <Copy size={12} />
                      <span>{copiedDomain ? 'Copied!' : `Copy "${authError.hostname}"`}</span>
                    </button>

                    <a
                      href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 text-xs font-medium text-amber-200"
                    >
                      <span>Open Firebase Authorized Domains</span>
                      <ExternalLink size={12} />
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Interface & Music Languages */}
      <section className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2.5 text-white font-display font-semibold text-lg">
          <Globe size={19} className="text-[var(--accent-hex)]" />
          <h2>Interface &amp; Music Languages</h2>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-zinc-400 block">Interface Language</label>
          <select
            value={settings.interfaceLanguage}
            onChange={(e) => onUpdateSettings({ interfaceLanguage: e.target.value })}
            className="w-full sm:w-72 h-10 px-3 rounded-xl bg-zinc-900 border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[var(--accent-hex)]"
          >
            {INTERFACE_LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-medium text-zinc-400">
            Preferred Regional Music Collections &amp; New Release Alerts
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {REGIONAL_LANGUAGES.map((lang) => {
              const selected = settings.musicLanguages.includes(lang.id);
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => toggleMusicLanguage(lang.id)}
                  className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-left transition-colors ${
                    selected
                      ? 'border-[var(--accent-hex)] bg-white/[0.08] text-white'
                      : 'border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="text-sm font-medium">{lang.label}</span>
                  <span className="text-xs text-zinc-500">{lang.native}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Themes & Glass Appearance */}
      <section className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2.5 text-white font-display font-semibold text-lg">
          <Palette size={19} className="text-[var(--accent-hex)]" />
          <h2>Themes &amp; Glass Appearance</h2>
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-medium text-zinc-400">Studio Accent</p>
          <div className="flex flex-wrap gap-2.5">
            {(Object.keys(THEME_ACCENTS) as ThemeAccent[]).map((key) => {
              const t = THEME_ACCENTS[key];
              const active = settings.themeAccent === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onUpdateSettings({ themeAccent: key })}
                  className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-xs font-medium transition-colors ${
                    active
                      ? 'border-white/40 bg-white/[0.1] text-white'
                      : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-white'
                  }`}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0"
                    style={{ backgroundColor: t.hex }}
                  />
                  <span>{t.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-medium text-zinc-400">Glass Surface Mode</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                { id: 'obsidian', title: 'Obsidian Glass', desc: 'Balanced translucent blur' },
                { id: 'frosted', title: 'Frosted Studio', desc: 'Deep 28px atmospheric blur' },
                { id: 'pure-black', title: 'Pure OLED Black', desc: 'Zero-glare deep matte black' },
              ] as { id: GlassAppearance; title: string; desc: string }[]
            ).map((opt) => {
              const active = settings.glassAppearance === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ glassAppearance: opt.id })}
                  className={`p-3.5 rounded-xl border text-left transition-colors ${
                    active
                      ? 'border-[var(--accent-hex)] bg-white/[0.08]'
                      : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
                  }`}
                >
                  <p className="text-sm font-semibold text-white">{opt.title}</p>
                  <p className="text-xs text-zinc-400 mt-0.5">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Full Player Dynamic RGB Cover Background Toggle */}
        <div className="pt-4 border-t border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-white">Full Player RGB Cover Background</p>
            <p className="text-xs text-zinc-400">
              Automatically extract RGB colors from the playing song&apos;s cover image for the Full Player backdrop and glow.
            </p>
          </div>
          <div
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/[0.08] self-start sm:self-auto shrink-0"
            role="group"
            aria-label="Full Player RGB Cover Background"
          >
            <button
              type="button"
              onClick={() => onUpdateSettings({ rgbCoverBackground: true })}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-[36px] ${
                settings.rgbCoverBackground
                  ? 'bg-[var(--accent-hex)] text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              On
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ rgbCoverBackground: false })}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-[36px] ${
                !settings.rgbCoverBackground
                  ? 'bg-white/[0.16] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Off
            </button>
          </div>
        </div>
      </section>

      {/* 4. Streaming Quality */}
      <section className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2.5 text-white font-display font-semibold text-lg">
          <Speaker size={19} className="text-[var(--accent-hex)]" />
          <h2>Streaming Quality</h2>
        </div>

        <div className="space-y-2">
          {STREAMING_QUALITY_OPTIONS.map((q) => {
            const active = settings.streamingQuality === q.id;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => onUpdateSettings({ streamingQuality: q.id })}
                className={`w-full flex items-center justify-between gap-4 p-3.5 rounded-xl border text-left transition-colors ${
                  active
                    ? 'border-[var(--accent-hex)] bg-white/[0.08]'
                    : 'border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.05]'
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-white">{q.label}</p>
                  <p className="text-xs text-zinc-400 mt-0.5">{q.subtitle}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-mono-tabular text-zinc-400 hidden sm:inline">
                    {q.bitrateLabel}
                  </span>
                  {active && <Check size={16} className="text-[var(--accent-hex)]" />}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4b. Download Quality (Lossless FLAC & ALAC + Multiple MP3 Quality) */}
      <section className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-white font-display font-semibold text-lg">
            <Download size={19} className="text-[var(--accent-hex)]" />
            <h2>Download Quality</h2>
          </div>
          <span className="text-xs font-mono-tabular text-[var(--accent-hex)]">
            {DOWNLOAD_QUALITY_OPTIONS.find((d) => d.id === settings.downloadQuality)?.formatBadge || 'MP3 320k'}
          </span>
        </div>

        {/* Lossless & Master (Separate FLAC & ALAC Downloads) */}
        <div className="space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Lossless &amp; Master (Separate FLAC &amp; ALAC Downloads)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {DOWNLOAD_QUALITY_OPTIONS.filter((o) => o.category === 'lossless').map((q) => {
              const active = settings.downloadQuality === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onUpdateSettings({ downloadQuality: q.id })}
                  className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border text-left transition-colors ${
                    active
                      ? 'border-[var(--accent-hex)] bg-white/[0.08]'
                      : 'border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">{q.label}</p>
                    <p className="text-xs text-zinc-400 mt-0.5">{q.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono-tabular text-zinc-300">{q.formatBadge}</span>
                    {active && <Check size={16} className="text-[var(--accent-hex)]" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* MP3 Multiple Quality */}
        <div className="space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            MP3 — Multiple Quality Options
          </p>
          <div className="space-y-2">
            {DOWNLOAD_QUALITY_OPTIONS.filter((o) => o.category === 'mp3').map((q) => {
              const active = settings.downloadQuality === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onUpdateSettings({ downloadQuality: q.id })}
                  className={`w-full flex items-center justify-between gap-4 p-3.5 rounded-xl border text-left transition-colors ${
                    active
                      ? 'border-[var(--accent-hex)] bg-white/[0.08]'
                      : 'border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.05]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-white">{q.label}</p>
                    <p className="text-xs text-zinc-400 mt-0.5">{q.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono-tabular text-zinc-400 hidden sm:inline">
                      {q.formatBadge}
                    </span>
                    {active && <Check size={16} className="text-[var(--accent-hex)]" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. Music Video Mode, Full Screen & Notifications */}
      <section className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-white font-display font-semibold text-base">
              <Film size={17} className="text-[var(--accent-hex)]" />
              <h2>Music Video Mode</h2>
            </div>
            <p className="text-xs text-zinc-400">
              Enable the AUDIO | VIDEO toggle inside the player to switch seamlessly between album artwork and official widescreen music videos with automatic audio fallback.
            </p>
          </div>

          <div
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/[0.08] self-start sm:self-auto shrink-0"
            role="group"
            aria-label="Music Video Mode"
          >
            <button
              type="button"
              onClick={() => onUpdateSettings({ musicVideoModeEnabled: true })}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-[36px] ${
                (settings.musicVideoModeEnabled ?? true)
                  ? 'bg-[var(--accent-hex)] text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              ON
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ musicVideoModeEnabled: false })}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-[36px] ${
                !(settings.musicVideoModeEnabled ?? true)
                  ? 'bg-white/[0.16] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              OFF
            </button>
          </div>
        </div>

        {/* Default Video Quality */}
        <div className="space-y-3 pb-5 border-b border-white/[0.07]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-white font-display font-semibold text-base">
                <MonitorPlay size={17} className="text-[var(--accent-hex)]" />
                <h2>Default Video Quality</h2>
              </div>
              <p className="text-xs text-zinc-400">
                Choose the default playback resolution for Music Video Mode. Available qualities depend on each video source.
              </p>
            </div>
            <span className="text-xs font-mono-tabular text-[var(--accent-hex)] shrink-0">
              {DEFAULT_VIDEO_QUALITY_OPTIONS.find((v) => v.id === (settings.defaultVideoQuality || 'auto'))?.shortLabel || 'Auto'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {DEFAULT_VIDEO_QUALITY_OPTIONS.map((q) => {
              const active = (settings.defaultVideoQuality || 'auto') === q.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onUpdateSettings({ defaultVideoQuality: q.id })}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors min-h-[48px] ${
                    active
                      ? 'border-[var(--accent-hex)] bg-white/[0.08]'
                      : 'border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-white truncate">{q.label}</p>
                    <p className="text-[11px] text-zinc-400 truncate mt-0.5">{q.subtitle}</p>
                  </div>
                  {active && <Check size={15} className="text-[var(--accent-hex)] shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
          <div className="space-y-1">
            <h2 className="text-white font-display font-semibold text-base">
              Automatic Full Screen Mode
            </h2>
            <p className="text-xs text-zinc-400">
              Automatically expand into full-screen lyrics &amp; player view when starting playback, and enter browser full-screen on Live TV across mobile, tablet, and desktop.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onUpdateSettings({ autoFullScreen: !settings.autoFullScreen })}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto ${
              settings.autoFullScreen
                ? 'bg-[var(--accent-hex)] text-zinc-950'
                : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.14]'
            }`}
          >
            {settings.autoFullScreen ? 'Auto Full Screen: On' : 'Auto Full Screen: Off'}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-white font-display font-semibold text-base">
              <Bell size={17} className="text-[var(--accent-hex)]" />
              <h2>New Track &amp; Album Release Alerts</h2>
            </div>
            <p className="text-xs text-zinc-400">
              Receive notifications when new songs, playlists, or albums drop in your selected regional languages.
            </p>
          </div>

          <button
            type="button"
            onClick={onRequestNotifications}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto ${
              settings.notificationsEnabled
                ? 'bg-[var(--accent-hex)] text-zinc-950'
                : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.14]'
            }`}
          >
            {settings.notificationsEnabled ? 'Alerts Active' : 'Enable Alerts'}
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-white font-display font-semibold text-base">
              <Volume2 size={17} className="text-[var(--accent-hex)]" />
              <h2>Splash Screen &amp; Intro Music</h2>
            </div>
            <p className="text-xs text-zinc-400">
              Play Dreamly5&apos;s ambient intro soundtrack alongside the startup brand emblem and audio spectrum.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
            {onPreviewSplash && (
              <button
                type="button"
                onClick={onPreviewSplash}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 transition-colors whitespace-nowrap"
              >
                Preview Intro
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ splashMusicEnabled: !(settings.splashMusicEnabled ?? true) })
              }
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                (settings.splashMusicEnabled ?? true)
                  ? 'bg-[var(--accent-hex)] text-zinc-950'
                  : 'bg-white/[0.08] text-zinc-200 hover:bg-white/[0.14]'
              }`}
            >
              {(settings.splashMusicEnabled ?? true) ? 'Intro Music: On' : 'Intro Music: Off'}
            </button>
          </div>
        </div>
      </section>

      {/* 5b. Android TV / Google TV Mode, Bluetooth & Wi-Fi Networks */}
      <section className="glass-panel rounded-2xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 text-white font-display font-semibold text-lg">
              <Tv size={20} className="text-[var(--accent-hex)]" />
              <h2>Android TV &amp; Google TV Mode</h2>
            </div>
            <p className="text-xs text-zinc-400">
              Switch to the dedicated 16:9 television player with large HD album cover on the left, auto-scrolling synchronized lyrics on the right, D-pad remote focus borders, and hidden mouse cursor.
              {detectedTv ? ' Android / Google TV device detected.' : ''}
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto shrink-0">
            {tvPrefs.androidTvMode && onLaunchTvPlayer && (
              <button
                type="button"
                onClick={onLaunchTvPlayer}
                className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold text-white whitespace-nowrap min-h-9"
              >
                Open TV Player
              </button>
            )}
            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/[0.08]"
              role="group"
              aria-label="Android TV Mode"
            >
              <button
                type="button"
                onClick={() =>
                  onUpdateTvPrefs({ androidTvMode: true, hasExplicitMode: true })
                }
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-9 ${
                  tvPrefs.androidTvMode
                    ? 'bg-[var(--accent-hex)] text-zinc-950'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                ON
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateTvPrefs({ androidTvMode: false, hasExplicitMode: true })
                }
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap min-h-9 ${
                  !tvPrefs.androidTvMode
                    ? 'bg-white/[0.16] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                OFF
              </button>
            </div>
          </div>
        </div>

        {/* Paired TV / Device Name */}
        <div className="space-y-2 pb-5 border-b border-white/[0.07]">
          <label className="text-xs font-semibold uppercase tracking-wider text-zinc-400 block">
            Paired TV / Device Name
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={pairedNameInput}
              onChange={(e) => setPairedNameInput(e.target.value)}
              placeholder="e.g. Living Room Google TV"
              maxLength={80}
              className="flex-1 h-10 px-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
            />
            <button
              type="button"
              onClick={() =>
                onUpdateTvPrefs({ pairedDeviceName: pairedNameInput.trim() })
              }
              className="px-4 h-10 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs hover:opacity-90 whitespace-nowrap shrink-0"
            >
              Save Device Name
            </button>
          </div>
        </div>

        {/* Bluetooth Audio & Device Pairing */}
        <div className="space-y-3 pb-5 border-b border-white/[0.07]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-white font-display font-semibold text-base">
                <Bluetooth
                  size={17}
                  className={tvPrefs.bluetoothConnected ? 'text-sky-400' : 'text-[var(--accent-hex)]'}
                />
                <h3>Bluetooth Audio &amp; Pairing</h3>
              </div>
              <p className="text-xs text-zinc-400">
                {tvPrefs.bluetoothDeviceName
                  ? `${tvPrefs.bluetoothConnected ? 'Connected to' : 'Paired device'}: ${tvPrefs.bluetoothDeviceName}`
                  : btSupported
                  ? 'No Bluetooth audio device paired yet.'
                  : 'Browser Bluetooth scanning is unavailable here; you can save your TV speaker or soundbar name below.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={btPairing}
                onClick={handlePairBluetooth}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-semibold text-white whitespace-nowrap disabled:opacity-60"
              >
                <Bluetooth size={14} className="text-sky-400" />
                <span>{btPairing ? 'Scanning...' : 'Connect / Pair Bluetooth'}</span>
              </button>
              {tvPrefs.bluetoothDeviceName && (
                <button
                  type="button"
                  onClick={handleDisconnectBluetooth}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-300 whitespace-nowrap"
                >
                  <Unlink size={13} />
                  <span>Forget</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={btNameInput}
              onChange={(e) => setBtNameInput(e.target.value)}
              placeholder="Paired Bluetooth speaker or soundbar name"
              maxLength={80}
              className="flex-1 h-10 px-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
            />
            <button
              type="button"
              onClick={() => {
                const cleaned = btNameInput.trim();
                onUpdateTvPrefs({
                  bluetoothDeviceName: cleaned,
                  bluetoothConnected: Boolean(cleaned && tvPrefs.bluetoothConnected),
                });
                setBtStatus(cleaned ? `Saved paired Bluetooth device "${cleaned}".` : 'Cleared Bluetooth device name.');
              }}
              className="px-4 h-10 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              Save Pair Name
            </button>
          </div>

          {btStatus && (
            <p className="text-xs text-sky-300">{btStatus}</p>
          )}
        </div>

        {/* Wi-Fi & Network Connection */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-white font-display font-semibold text-base">
                {netSnapshot.online ? (
                  <Wifi size={17} className="text-[var(--accent-hex)]" />
                ) : (
                  <WifiOff size={17} className="text-amber-400" />
                )}
                <h3>Wi-Fi &amp; Network Connection</h3>
              </div>
              <p className="text-xs text-zinc-400 font-mono-tabular">
                {netSnapshot.online ? 'Connected' : 'Offline'} · {netSnapshot.type}
                {netSnapshot.effectiveType ? ` (${netSnapshot.effectiveType})` : ''}
                {netSnapshot.downlinkMbps !== null ? ` · ${netSnapshot.downlinkMbps} Mbps` : ''}
                {netSnapshot.rttMs !== null ? ` · ${netSnapshot.rttMs} ms` : ''}
              </p>
            </div>

            <button
              type="button"
              disabled={netTesting}
              onClick={handleTestWifiConnection}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-semibold text-white whitespace-nowrap self-start sm:self-auto disabled:opacity-60"
            >
              <RefreshCw size={14} className={netTesting ? 'animate-spin text-[var(--accent-hex)]' : 'text-[var(--accent-hex)]'} />
              <span>{netTesting ? 'Testing...' : 'Test Connection'}</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={wifiNameInput}
              onChange={(e) => setWifiNameInput(e.target.value)}
              placeholder="Wi-Fi network label (e.g. Home Fiber 5G)"
              maxLength={80}
              className="flex-1 h-10 px-3.5 rounded-xl bg-white/[0.05] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)]"
            />
            <button
              type="button"
              onClick={() => {
                const cleaned = wifiNameInput.trim();
                onUpdateTvPrefs({ wifiNetworkName: cleaned });
                setNetTestMessage(cleaned ? `Saved Wi-Fi network label "${cleaned}".` : 'Cleared Wi-Fi network label.');
              }}
              className="px-4 h-10 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-semibold text-white whitespace-nowrap shrink-0"
            >
              Save Wi-Fi Name
            </button>
          </div>

          {netTestMessage && (
            <p className="text-xs text-zinc-300">{netTestMessage}</p>
          )}
        </div>
      </section>

      {/* 6. Developer Option */}
      <section className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2.5 text-white font-display font-semibold text-lg">
          <Code2 size={19} className="text-[var(--accent-hex)]" />
          <h2>Developer Option</h2>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5 pt-1">
          <div className="flex items-center gap-4 min-w-0">
            {devLogoFailed ? (
              <div className="w-16 h-16 rounded-2xl bg-white/[0.06] ring-1 ring-white/15 flex items-center justify-center text-[var(--accent-hex)] shrink-0">
                <Code2 size={28} />
              </div>
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-white/[0.04] ring-1 ring-white/15 overflow-hidden flex items-center justify-center shrink-0">
                <img
                  src={DEVELOPER_INFO.logo}
                  alt={DEVELOPER_INFO.name}
                  referrerPolicy="no-referrer"
                  onError={() => setDevLogoFailed(true)}
                  className="w-full h-full object-contain"
                />
              </div>
            )}

            <div className="min-w-0 space-y-1">
              <p className="font-display text-lg font-bold text-white truncate">
                {DEVELOPER_INFO.name}
              </p>
              <p className="text-xs sm:text-sm text-zinc-300 flex items-center gap-1.5">
                <MapPin size={14} className="text-[var(--accent-hex)] shrink-0" />
                <span>{DEVELOPER_INFO.location}</span>
              </p>
              <p className="text-xs text-zinc-400 flex items-center gap-1.5 font-mono-tabular">
                <Calendar size={13} className="text-zinc-400 shrink-0" />
                <span>Website Last Updated: {lastUpdatedDisplay}</span>
              </p>
            </div>
          </div>

          <a
            href={DEVELOPER_INFO.website}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-hex)] text-zinc-950 font-semibold text-xs hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 self-start sm:self-center min-h-[42px]"
          >
            <span>Visit Website</span>
            <ExternalLink size={14} />
          </a>
        </div>
      </section>
    </div>
  );
}
