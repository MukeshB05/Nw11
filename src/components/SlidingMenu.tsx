import React from 'react';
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
  User as UserIcon,
} from 'lucide-react';
import { SectionId } from '../types/music';
import { BRAND_ASSETS } from '../lib/constants';

interface SlidingMenuProps {
  isOpen: boolean;
  onClose: () => void;
  activeSection: SectionId;
  onSelectSection: (section: SectionId) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (e: React.FormEvent) => void;
  userDisplayName?: string | null;
  userPhotoUrl?: string | null;
  offlineCount: number;
  wakeLockActive: boolean;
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
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  userDisplayName,
  userPhotoUrl,
  offlineCount,
  wakeLockActive,
}: SlidingMenuProps) {
  const handleNav = (id: SectionId) => {
    onSelectSection(id);
    onClose();
  };

  return (
    <>
      {/* Backdrop for mobile / sliding drawer */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm lg:hidden transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed top-0 left-0 bottom-0 z-50 w-72 glass-panel border-r border-white/[0.08] flex flex-col transition-transform duration-200 ease-out lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-label="Primary Navigation"
      >
        {/* Top Brand Logo + Search Bar inside Sliding Menu */}
        <div className="p-4 space-y-4 border-b border-white/[0.07]">
          <div className="flex items-center justify-between">
            <button
              onClick={() => handleNav('home')}
              className="flex items-center gap-3 text-left group focus-visible:outline-none"
            >
              <img
                src={BRAND_ASSETS.logo}
                alt="Dreamly5 Logo"
                className="w-9 h-9 rounded-xl object-cover ring-1 ring-white/15 group-hover:scale-105 transition-transform"
              />
              <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
                Dreamly5
              </span>
            </button>
            <button
              onClick={onClose}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06]"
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
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          <div className="space-y-1">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNav(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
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
                  onClick={() => handleNav(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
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
        </nav>

        {/* Bottom Cloud Sync Profile Summary */}
        <div className="p-3 border-t border-white/[0.07]">
          <button
            onClick={() => handleNav('settings')}
            className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/[0.05] transition-colors text-left"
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
