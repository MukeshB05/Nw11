export const TV_PREFS_STORAGE_KEY = 'dreamly5_tv_device_prefs_v1';

export interface TvDevicePreferences {
  androidTvMode: boolean;
  hasExplicitMode: boolean;
  pairedDeviceName: string;
  bluetoothDeviceName: string;
  bluetoothConnected: boolean;
  wifiNetworkName: string;
}

export interface BrowserNetworkSnapshot {
  online: boolean;
  type: string;
  effectiveType: string;
  downlinkMbps: number | null;
  rttMs: number | null;
}

interface NetworkInformationLike {
  type?: string;
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
}

interface BluetoothDeviceLike {
  id?: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<unknown>;
    disconnect: () => void;
  };
  addEventListener?: (type: string, listener: () => void) => void;
}

interface NavigatorWithCapabilities extends Navigator {
  connection?: NetworkInformationLike;
  mozConnection?: NetworkInformationLike;
  webkitConnection?: NetworkInformationLike;
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<BluetoothDeviceLike>;
  };
}

/**
 * Detects Android TV, Google TV, Fire TV, Chromecast, Bravia, and common Smart TV browsers.
 */
export function isAndroidOrGoogleTV(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Android\s*TV|GoogleTV|Google TV|AFT[A-Z0-9]|BRAVIA|SHIELD Android TV|CrKey|SmartTV|SMART-TV|Tizen|Web0S|WebOS|NetCast|Roku|MiBOX|MiTV|PhilipsTV|Viera|Xbox|PlayStation/i.test(
    ua
  );
}

/**
 * Returns whether the Web Bluetooth API is available in the current browser context.
 */
export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as NavigatorWithCapabilities;
  return Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
}

export function getDefaultTvPreferences(): TvDevicePreferences {
  const detectedTv = isAndroidOrGoogleTV();
  return {
    androidTvMode: detectedTv,
    hasExplicitMode: false,
    pairedDeviceName: detectedTv ? 'Android / Google TV' : '',
    bluetoothDeviceName: '',
    bluetoothConnected: false,
    wifiNetworkName: '',
  };
}

export function loadTvPreferences(): TvDevicePreferences {
  const defaults = getDefaultTvPreferences();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(TV_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<TvDevicePreferences>;
    const hasExplicitMode = Boolean(parsed.hasExplicitMode);
    return {
      androidTvMode: hasExplicitMode
        ? Boolean(parsed.androidTvMode)
        : defaults.androidTvMode,
      hasExplicitMode,
      pairedDeviceName:
        typeof parsed.pairedDeviceName === 'string'
          ? parsed.pairedDeviceName.slice(0, 80)
          : defaults.pairedDeviceName,
      bluetoothDeviceName:
        typeof parsed.bluetoothDeviceName === 'string'
          ? parsed.bluetoothDeviceName.slice(0, 80)
          : '',
      bluetoothConnected: Boolean(parsed.bluetoothConnected && parsed.bluetoothDeviceName),
      wifiNetworkName:
        typeof parsed.wifiNetworkName === 'string'
          ? parsed.wifiNetworkName.slice(0, 80)
          : '',
    };
  } catch {
    return defaults;
  }
}

export function saveTvPreferences(prefs: TvDevicePreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TV_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

let activeBluetoothDevice: BluetoothDeviceLike | null = null;

export interface BluetoothPairResult {
  ok: boolean;
  deviceName?: string;
  connected?: boolean;
  message: string;
}

/**
 * Initiates a real Web Bluetooth pairing prompt when supported by the browser.
 */
export async function requestRealBluetoothPairing(
  onDisconnected?: () => void
): Promise<BluetoothPairResult> {
  if (!isWebBluetoothSupported()) {
    return {
      ok: false,
      message:
        'Direct Bluetooth scanning is not supported in this browser. Enter your paired speaker or TV name below to save it for this device.',
    };
  }

  try {
    const nav = navigator as NavigatorWithCapabilities;
    const device = await nav.bluetooth!.requestDevice({
      acceptAllDevices: true,
      optionalServices: ['generic_access'],
    });

    activeBluetoothDevice = device;
    let connected = false;

    if (device.gatt) {
      try {
        await device.gatt.connect();
        connected = Boolean(device.gatt.connected);
      } catch {
        // Device paired via browser picker; some audio sinks refuse GATT connections from web origins
        connected = false;
      }
    }

    if (device.addEventListener && onDisconnected) {
      device.addEventListener('gattserverdisconnected', onDisconnected);
    }

    const name = device.name?.trim() || 'Bluetooth Audio Device';
    return {
      ok: true,
      deviceName: name,
      connected,
      message: connected
        ? `Connected to ${name}`
        : `Paired with ${name} (manage audio routing in TV system Bluetooth settings)`,
    };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'NotFoundError'
        ? 'Bluetooth pairing cancelled or no device selected.'
        : 'Unable to pair Bluetooth device in this browser.';
    return { ok: false, message };
  }
}

export function disconnectActiveBluetoothDevice(): void {
  try {
    if (activeBluetoothDevice?.gatt?.connected) {
      activeBluetoothDevice.gatt.disconnect();
    }
  } catch {
    // Ignore disconnect errors
  } finally {
    activeBluetoothDevice = null;
  }
}

/**
 * Reads live browser online state and Network Information API metrics (zero mock values).
 */
export function readBrowserNetworkInfo(): BrowserNetworkSnapshot {
  if (typeof navigator === 'undefined') {
    return {
      online: true,
      type: 'unknown',
      effectiveType: 'unknown',
      downlinkMbps: null,
      rttMs: null,
    };
  }

  const nav = navigator as NavigatorWithCapabilities;
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection;

  const rawType = typeof conn?.type === 'string' && conn.type ? conn.type : '';
  const typeLabel =
    rawType === 'wifi'
      ? 'Wi-Fi'
      : rawType === 'ethernet'
      ? 'Ethernet'
      : rawType === 'cellular'
      ? 'Cellular'
      : rawType === 'bluetooth'
      ? 'Bluetooth'
      : rawType
      ? rawType.charAt(0).toUpperCase() + rawType.slice(1)
      : nav.onLine
      ? 'Connected Network'
      : 'Offline';

  return {
    online: nav.onLine,
    type: typeLabel,
    effectiveType: typeof conn?.effectiveType === 'string' ? conn.effectiveType.toUpperCase() : '',
    downlinkMbps:
      typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink)
        ? conn.downlink
        : null,
    rttMs: typeof conn?.rtt === 'number' && Number.isFinite(conn.rtt) ? conn.rtt : null,
  };
}
