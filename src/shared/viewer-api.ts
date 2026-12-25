import type {
  ConnectionStatus,
  CursorBitmap,
  CursorPosition,
  InputEvent,
  Tile,
} from './session-types';
import type { ViewerSettings } from './settings';

export const IPC_CHANNELS = {
  getSettings: 'settings:get',
  saveSettings: 'settings:save',
  connect: 'session:connect',
  disconnect: 'session:disconnect',
  tilesDone: 'session:tiles-done',
  requestFullFrame: 'session:request-full-frame',
  input: 'session:input',
  canDrawVideoFrames: 'window:can-draw-video-frames',
  toggleFullscreen: 'window:toggle-fullscreen',
  status: 'session:status',
  tiles: 'session:tiles',
  screenVisible: 'session:screen-visible',
  cursorPosition: 'session:cursor-position',
  cursorBitmap: 'session:cursor-bitmap',
  fullscreen: 'window:fullscreen',
} as const;

export interface ViewerApi {
  getSettings(): Promise<ViewerSettings>;
  /** Resolves with the normalized settings that were stored. */
  saveSettings(settings: ViewerSettings): Promise<ViewerSettings>;
  /** Uses the stored settings. Progress and errors arrive through `onStatus`. */
  connect(host: string): Promise<void>;
  disconnect(): Promise<void>;
  /** True when the GPU draws the 2D canvas. Ask for each connection and after a context loss. */
  canDrawVideoFrames(): Promise<boolean>;
  /**
   * Call exactly once for each `onTiles` call, in the same order, after each tile is drawn or
   * dropped. The driver waits for this. `allDrawn` is false when a tile is not on the canvas.
   */
  tilesDone(allDrawn: boolean): void;
  /** Call when the canvas lost its content. The driver sends the whole screen again. */
  requestFullFrame(): void;
  sendInput(event: InputEvent): void;
  toggleFullscreen(): void;
  onStatus(listener: (status: ConnectionStatus) => void): void;
  /** Tiles in arrival order. Draw them in this order. */
  onTiles(listener: (tiles: Tile[]) => void): void;
  onScreenVisible(listener: (visible: boolean) => void): void;
  onCursorPosition(listener: (position: CursorPosition) => void): void;
  onCursorBitmap(listener: (bitmap: CursorBitmap) => void): void;
  onFullscreen(listener: (fullscreen: boolean) => void): void;
}

declare global {
  interface Window {
    viewer: ViewerApi;
  }
}
