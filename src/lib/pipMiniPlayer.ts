import { Track } from '../types/music';
import { BRAND_ASSETS } from './constants';
import { formatTime } from './audioEngine';

interface PipCallbacks {
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
}

interface DocumentPiPApi {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
  window?: Window | null;
}

function getDocumentPiP(): DocumentPiPApi | null {
  if (typeof window === 'undefined') return null;
  const api = (window as unknown as { documentPictureInPicture?: DocumentPiPApi })
    .documentPictureInPicture;
  return api && typeof api.requestWindow === 'function' ? api : null;
}

export function isFloatingMiniPlayerSupported(): boolean {
  return getDocumentPiP() !== null;
}

class FloatingMiniPlayerManager {
  private pipWin: Window | null = null;
  private callbacks: PipCallbacks | null = null;
  private currentState: {
    track: Track | null;
    isPlaying: boolean;
    currentTime: number;
    duration: number;
  } = {
    track: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
  };

  public isOpen(): boolean {
    return Boolean(this.pipWin && !this.pipWin.closed);
  }

  public setCallbacks(cb: PipCallbacks) {
    this.callbacks = cb;
  }

  public async toggle(
    state: {
      track: Track | null;
      isPlaying: boolean;
      currentTime: number;
      duration: number;
    }
  ): Promise<boolean> {
    this.currentState = state;
    if (this.isOpen()) {
      this.close();
      return false;
    }

    const api = getDocumentPiP();
    if (!api) return false;

    try {
      const win = await api.requestWindow({ width: 380, height: 146 });
      this.pipWin = win;
      this.buildDom(win);
      this.render();
      win.addEventListener('pagehide', () => {
        this.pipWin = null;
      });
      return true;
    } catch {
      this.pipWin = null;
      return false;
    }
  }

  public close() {
    if (this.pipWin && !this.pipWin.closed) {
      this.pipWin.close();
    }
    this.pipWin = null;
  }

  public update(state: {
    track: Track | null;
    isPlaying: boolean;
    currentTime: number;
    duration: number;
  }) {
    this.currentState = state;
    if (this.isOpen()) {
      this.render();
    }
  }

  private buildDom(win: Window) {
    const doc = win.document;
    doc.title = 'Dreamly5 Mini Player';
    doc.body.innerHTML = '';

    const style = doc.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #09090b;
        color: #f4f4f5;
        height: 100vh;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 12px 14px 10px;
        user-select: none;
        overflow: hidden;
      }
      .top { display: flex; align-items: center; gap: 12px; min-width: 0; }
      .cover {
        width: 56px; height: 56px; border-radius: 10px; object-fit: cover;
        background: #18181b; border: 1px solid rgba(255,255,255,0.12); flex-shrink: 0;
      }
      .meta { min-width: 0; flex: 1; }
      .title { font-size: 14px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .artist { font-size: 12px; color: #a1a1aa; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
      .brand { font-size: 10px; color: #10b981; font-weight: 600; margin-top: 4px; letter-spacing: 0.04em; text-transform: uppercase; }
      .progress-wrap { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
      .time { font-size: 10px; color: #a1a1aa; font-variant-numeric: tabular-nums; width: 32px; }
      .time.right { text-align: right; }
      .bar {
        flex: 1; height: 4px; border-radius: 999px; background: rgba(255,255,255,0.14);
        cursor: pointer; position: relative; overflow: hidden;
      }
      .bar-fill { height: 100%; background: #10b981; width: 0%; transition: width 0.2s linear; }
      .controls { display: flex; align-items: center; justify-content: center; gap: 16px; margin-top: 6px; }
      button {
        border: 0; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
        color: #e4e4e7; background: rgba(255,255,255,0.08); border-radius: 999px;
        width: 34px; height: 34px; font-size: 13px; font-weight: 600;
      }
      button:hover { background: rgba(255,255,255,0.16); color: #fff; }
      button.play { background: #ffffff; color: #09090b; width: 38px; height: 38px; font-size: 14px; }
      button.play:hover { opacity: 0.92; }
    `;
    doc.head.appendChild(style);

    doc.body.innerHTML = `
      <div class="top">
        <img id="pip-cover" class="cover" referrerpolicy="no-referrer" alt="Cover" />
        <div class="meta">
          <div id="pip-title" class="title">Dreamly5 Music</div>
          <div id="pip-artist" class="artist">Select a song</div>
          <div class="brand">Dreamly5 Notification Player</div>
        </div>
      </div>
      <div class="progress-wrap">
        <span id="pip-cur" class="time">0:00</span>
        <div id="pip-bar" class="bar" title="Seek">
          <div id="pip-fill" class="bar-fill"></div>
        </div>
        <span id="pip-dur" class="time right">0:00</span>
      </div>
      <div class="controls">
        <button id="pip-prev" type="button" title="Previous">&#9664;&#9664;</button>
        <button id="pip-play" class="play" type="button" title="Play / Pause">&#9654;</button>
        <button id="pip-next" type="button" title="Next">&#9654;&#9654;</button>
      </div>
    `;

    doc.getElementById('pip-prev')?.addEventListener('click', () => this.callbacks?.onPrev());
    doc.getElementById('pip-play')?.addEventListener('click', () => this.callbacks?.onTogglePlay());
    doc.getElementById('pip-next')?.addEventListener('click', () => this.callbacks?.onNext());
    doc.getElementById('pip-bar')?.addEventListener('click', (e) => {
      const bar = doc.getElementById('pip-bar');
      if (!bar || !this.currentState.duration) return;
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      this.callbacks?.onSeek(ratio * this.currentState.duration);
    });
  }

  private render() {
    const doc = this.pipWin?.document;
    if (!doc) return;
    const { track, isPlaying, currentTime, duration } = this.currentState;
    const coverEl = doc.getElementById('pip-cover') as HTMLImageElement | null;
    const titleEl = doc.getElementById('pip-title');
    const artistEl = doc.getElementById('pip-artist');
    const playEl = doc.getElementById('pip-play');
    const curEl = doc.getElementById('pip-cur');
    const durEl = doc.getElementById('pip-dur');
    const fillEl = doc.getElementById('pip-fill');

    if (coverEl) {
      const nextSrc = track?.artworkSmall || track?.artwork || BRAND_ASSETS.logo;
      if (coverEl.src !== nextSrc) coverEl.src = nextSrc;
    }
    if (titleEl) titleEl.textContent = track?.title || 'Dreamly5 Music';
    if (artistEl) artistEl.textContent = track?.artist || 'Ready to play';
    if (playEl) playEl.innerHTML = isPlaying ? '&#10074;&#10074;' : '&#9654;';
    if (curEl) curEl.textContent = formatTime(currentTime);
    if (durEl) durEl.textContent = formatTime(duration);
    if (fillEl) {
      const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
      fillEl.style.width = `${pct}%`;
    }
  }
}

export const floatingMiniPlayer = new FloatingMiniPlayerManager();
