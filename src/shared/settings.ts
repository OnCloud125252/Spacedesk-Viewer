export type ResolutionMode = 'display' | 'custom';
export type TouchMode = 'touchscreen' | 'touchpad';
export type FrameRate = 30 | 60;

export interface ViewerSettings {
  host: string;
  resolutionMode: ResolutionMode;
  customWidth: number;
  customHeight: number;
  quality: number;
  frameRate: FrameRate;
  inputEnabled: boolean;
  touchMode: TouchMode;
  fullscreenOnConnect: boolean;
  autoReconnect: boolean;
  preventSleep: boolean;
}

export const MIN_WIDTH = 640;
export const MIN_HEIGHT = 480;
// The spacedesk manual documents 4096×2160 as the largest supported resolution.
export const MAX_WIDTH = 4096;
export const MAX_HEIGHT = 2160;
export const MIN_QUALITY = 10;
export const MAX_QUALITY = 100;

export const DEFAULT_SETTINGS: ViewerSettings = {
  host: '',
  resolutionMode: 'display',
  customWidth: 1920,
  customHeight: 1080,
  quality: 70,
  frameRate: 60,
  inputEnabled: true,
  // The touchpad works with every tested driver. Driver 2.1.34 and later ignore touchscreen input.
  touchMode: 'touchpad',
  fullscreenOnConnect: false,
  autoReconnect: true,
  preventSleep: true,
};

function toInteger(value: unknown, minimum: number, maximum: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

function toBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

// Settings come from a user-editable file and from the sandboxed renderer, so neither is trusted.
export function normalizeSettings(input: unknown): ViewerSettings {
  const source = (typeof input === 'object' && input !== null ? input : {}) as Record<
    string,
    unknown
  >;
  const defaults = DEFAULT_SETTINGS;
  return {
    host: typeof source.host === 'string' ? source.host.trim() : defaults.host,
    resolutionMode: source.resolutionMode === 'custom' ? 'custom' : 'display',
    customWidth: toInteger(source.customWidth, MIN_WIDTH, MAX_WIDTH, defaults.customWidth),
    customHeight: toInteger(source.customHeight, MIN_HEIGHT, MAX_HEIGHT, defaults.customHeight),
    quality: toInteger(source.quality, MIN_QUALITY, MAX_QUALITY, defaults.quality),
    frameRate: source.frameRate === 30 ? 30 : 60,
    inputEnabled: toBoolean(source.inputEnabled, defaults.inputEnabled),
    touchMode: source.touchMode === 'touchscreen' ? 'touchscreen' : 'touchpad',
    fullscreenOnConnect: toBoolean(source.fullscreenOnConnect, defaults.fullscreenOnConnect),
    autoReconnect: toBoolean(source.autoReconnect, defaults.autoReconnect),
    preventSleep: toBoolean(source.preventSleep, defaults.preventSleep),
  };
}
