import React, { useState } from 'react';
import {
  Home,
  Compass,
  Sparkles,
  ListMusic,
  UploadCloud,
  HardDriveDownload,
  History,
  Tv,
  Sliders,
  Settings,
  Search,
  X,
  Plus,
  ChevronDown,
  ChevronRight,
  User as UserIcon,
  AudioWaveform,
  Speaker,
  Layers,
} from 'lucide-react';
import { RegionalLanguage, SectionId } from '../types/music';
import { BRAND_ASSETS, REGIONAL_LANGUAGES } from '../lib/constants';

interface SlidingMenuProps {
  isOpen: boolean;
  onClose: () => void;
  activeSection: SectionId;
  onSelectSection: (section: SectionId) => void;
  playlistLanguage: RegionalLanguage | 'all';
  onSelectPlaylistLanguage: (lang: RegionalLanguage | 'all') => void;
  onOpenCreatePlaylist: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (e: React.FormEvent) => void;
  userDisplayName?: string | null;
  userPhotoUrl?: string | null;
  offlineCount: number;
  wakeLockActive: boolean;
  dolbyEnabled: boolean;
  dolbyAtmosEnabled: boolean;
  spatialAudioEnabled: boolean;
  onToggleDolby: () => void;
  onToggleDolbyAtmos: () => void;
  onToggleSpatialAudio: () => void;
}

const PRIMARY_NAV: { id: SectionId; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'discover', label: 'Discover', icon: Compass },
  { id: 'new-releases', label: 'New Releases', icon: Sparkles },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'spotify-import', label: 'Spotify import', icon: UploadCloud },
  { id: 'offline', label: 'Offline & Lossless', icon: HardDriveDownload },
  { id: 'recently-played', label: 'Recently Played', icon: History },
];

const STUDIO_NAV: { id: SectionId; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: 'live-tv', label: 'Live TV', icon: Tv },
  { id: 'equalizer', label: 'Equalizer', icon: Sliders },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function SlidingMenu({
  isOpen,
  onClose,
  activeSection,
  onSelectSection,
  playlistLanguage,
  onSelectPlaylistLanguage,
  onOpenCreatePlaylist,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  userDisplayName,
  userPhotoUrl,
  offlineCount,
  wakeLockActive,
  dolbyEnabled,
  dolbyAtmosEnabled,
  spatialAudioEnabled,
  onToggleDolby,
  onToggleDolbyAtmos,
  onToggleSpatialAudio,
}: SlidingMenuProps) {
  const [playlistsExpanded, setPlaylistsExpanded] = useState(true);

  const handleNav = (id: SectionId) => {
    if (id === 'playlists') {
      onSelectPlaylistLanguage('all');
    }
    onSelectSection(id);
    onClose();
  };

  const handleSelectLangPlaylist = (lang: RegionalLanguage) => {
    onSelectPlaylistLanguage(lang);
    onSelectSection('playlists');
    onClose();
  };

  const handleCreatePlaylistClick = () => {
    onSelectSection('playlists');
    onOpenCreatePlaylist();
    onClose();
  };

  return (
    <>
      {/* Backdrop for mobile / sliding drawer */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm lg:hidden transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed top-0 left-0 bottom-0 z-50 w-72 max-w-[85vw] glass-panel border-r border-white/[0.08] flex flex-col transition-transform duration-200 ease-out lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-label="Primary Navigation"
      >
        {/* Top Brand Logo + Search Bar inside Sliding Menu */}
        <div className="p-4 space-y-3.5 border-b border-white/[0.07] shrink-0">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleNav('home')}
              className="flex items-center text-left group focus-visible:outline-none min-w-0"
              aria-label="Dreamly5 Home"
            >
              <img
                src={BRAND_ASSETS.logo}
                alt="Dreamly5 Music"
                referrerPolicy="no-referrer"
                className="h-9 sm:h-10 w-auto max-w-[185px] object-contain group-hover:opacity-90 transition-opacity"
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/[0.08]"
              aria-label="Close navigation menu"
            >
              <X size={18} />
            </button>
          </div>

          <form onSubmit={onSearchSubmit} className="relative">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search songs, albums, artists..."
              className="w-full h-10 pl-9 pr-3 rounded-xl bg-white/[0.05] border border-white/[0.08] text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[var(--accent-hex)] transition-colors"
            />
          </form>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto overscroll-contain px-3 py-3.5 space-y-5">
          <div className="space-y-1">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const isPlaylists = item.id === 'playlists';
              const active = isPlaylists
                ? activeSection === 'playlists' && playlistLanguage === 'all'
                : activeSection === item.id;

              if (isPlaylists) {
                return (
                  <div key={item.id} className="space-y-1">
                    <div
                      className={`w-full flex items-center rounded-xl transition-colors ${
                        activeSection === 'playlists'
                          ? 'bg-white/[0.08] text-white'
                          : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleNav('playlists')}
                        className="flex-1 min-h-[42px] flex items-center gap-3 px-3 py-2 text-sm font-medium text-left min-w-0"
                      >
                        <span className={activeSection === 'playlists' ? 'text-[var(--accent-hex)]' : 'text-zinc-400'}>
                          <Icon size={18} />
                        </span>
                        <span className="truncate">{item.label}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlaylistsExpanded((v) => !v)}
                        aria-expanded={playlistsExpanded}
                        aria-label="Toggle playlist languages"
                        className="min-h-[42px] min-w-[38px] flex items-center justify-center rounded-r-xl text-zinc-400 hover:text-white"
                      >
                        {playlistsExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </button>
                    </div>

                    {playlistsExpanded && (
                      <div className="ml-4 pl-3 border-l border-white/[0.08] space-y-1 py-1">
                        <button
                          type="button"
                          onClick={handleCreatePlaylistClick}
                          className="w-full min-h-[38px] flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--accent-hex)] bg-[rgba(var(--accent-rgb),0.12)] hover:bg-[rgba(var(--accent-rgb),0.2)] transition-colors whitespace-nowrap"
                        >
                          <Plus size={14} />
                          <span>Create Playlist</span>
                        </button>

                        {REGIONAL_LANGUAGES.map((lang) => {
                          const langActive =
                            activeSection === 'playlists' && playlistLanguage === lang.id;
                          return (
                            <button
                              key={lang.id}
                              type="button"
                              onClick={() => handleSelectLangPlaylist(lang.id)}
                              className={`w-full min-h-[36px] flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors whitespace-nowrap ${
                                langActive
                                  ? 'bg-white/[0.1] text-white font-semibold'
                                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                              }`}
                            >
                              <span className="truncate">{lang.label}</span>
                              <span className="text-[11px] text-zinc-500">{lang.native}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`w-full min-h-[42px] flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className={active ? 'text-[var(--accent-hex)]' : 'text-zinc-400'}>
                      <Icon size={18} />
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'offline' && offlineCount > 0 && (
                    <span className="text-xs font-mono-tabular text-zinc-400">{offlineCount}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-white/[0.07] space-y-1">
            {STUDIO_NAV.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`w-full min-h-[42px] flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className={active ? 'text-[var(--accent-hex)]' : 'text-zinc-400'}>
                      <Icon size={18} />
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'live-tv' && wakeLockActive && (
                    <span className="text-[11px] font-mono-tabular text-[var(--accent-hex)]">
                      Active
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Dolby Audio & Spatial Surround Quick Controls */}
          <div className="pt-3 border-t border-white/[0.07] space-y-1.5">
            <p className="px-3 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Audio Enhancement
            </p>

            <button
              type="button"
              role="switch"
              aria-checked={dolbyAtmosEnabled}
              onClick={onToggleDolbyAtmos}
              className={`w-full min-h-[42px] flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                dolbyAtmosEnabled
                  ? 'bg-white/[0.09] text-white'
                  : 'text-zinc-300 hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className={dolbyAtmosEnabled ? 'text-[var(--accent-hex)]' : 'text-zinc-400'}>
                  <Layers size={17} />
                </span>
                <span className="truncate">Dolby Atmos Sound</span>
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold font-mono-tabular shrink-0 ${
                  dolbyAtmosEnabled
                    ? 'bg-[var(--accent-hex)] text-zinc-950'
                    : 'bg-white/[0.08] text-zinc-400'
                }`}
              >
                {dolbyAtmosEnabled ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={dolbyEnabled}
              onClick={onToggleDolby}
              className={`w-full min-h-[42px] flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                dolbyEnabled
                  ? 'bg-white/[0.09] text-white'
                  : 'text-zinc-300 hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className={dolbyEnabled ? 'text-[var(--accent-hex)]' : 'text-zinc-400'}>
                  <AudioWaveform size={17} />
                </span>
                <span className="truncate">Dolby Option</span>
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold font-mono-tabular shrink-0 ${
                  dolbyEnabled
                    ? 'bg-[var(--accent-hex)] text-zinc-950'
                    : 'bg-white/[0.08] text-zinc-400'
                }`}
              >
                {dolbyEnabled ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={spatialAudioEnabled}
              onClick={onToggleSpatialAudio}
              className={`w-full min-h-[42px] flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                spatialAudioEnabled
                  ? 'bg-white/[0.09] text-white'
                  : 'text-zinc-300 hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className={spatialAudioEnabled ? 'text-[var(--accent-hex)]' : 'text-zinc-400'}>
                  <Speaker size={17} />
                </span>
                <span className="truncate">Spatial Audio</span>
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold font-mono-tabular shrink-0 ${
                  spatialAudioEnabled
                    ? 'bg-[var(--accent-hex)] text-zinc-950'
                    : 'bg-white/[0.08] text-zinc-400'
                }`}
              >
                {spatialAudioEnabled ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>
        </nav>

        {/* Bottom Cloud Sync Profile Summary */}
        <div className="p-3 border-t border-white/[0.07] shrink-0">
          <button
            type="button"
            onClick={() => handleNav('settings')}
            className="w-full min-h-[44px] flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.05] transition-colors text-left"
          >
            {userPhotoUrl ? (
              <img
                src={userPhotoUrl}
                alt={userDisplayName || 'User'}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover ring-1 ring-white/15 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-white/[0.08] flex items-center justify-center text-zinc-300 shrink-0">
                <UserIcon size={15} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-zinc-100 truncate">
                {userDisplayName || 'Sign in to Cloud Sync'}
              </p>
              <p className="text-[11px] text-zinc-500 truncate">
                {userDisplayName ? 'Playlists & settings synced' : 'Local storage mode'}
              </p>
            </div>
          </button>
        </div>
      </aside>
    </>
  );
}
