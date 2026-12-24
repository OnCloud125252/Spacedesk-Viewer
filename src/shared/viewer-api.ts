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
  tileDrawn: 'session:tile-drawn',
  input: 'session:input',
  toggleFullscreen: 'window:toggle-fullscreen',
  status: 'session:status',
  tile: 'session:tile',
  screenVisible: 'session:screen-visible',
  cursorPosition: 'session:cursor-position',
  cursorBitmap: 'session:cursor-bitmap',
  fullscreen: 'window:fullscreen',
} as const;

export type Unsubscribe = () => void;

export interface ViewerApi {
  getSettings(): Promise<ViewerSettings>;
  /** Resolves with the normalized settings that were stored. */
  saveSettings(settings: ViewerSettings): Promise<ViewerSettings>;
  /** Uses the stored settings. Progress and errors arrive through `onStatus`. */
  connect(host: string): Promise<void>;
  disconnect(): Promise<void>;
  /** Call exactly once for each tile, after it is drawn or dropped. The driver waits for this. */
  tileDrawn(): void;
  sendInput(event: InputEvent): void;
  toggleFullscreen(): void;
  onStatus(listener: (status: ConnectionStatus) => void): Unsubscribe;
  onTile(listener: (tile: Tile) => void): Unsubscribe;
  onScreenVisible(listener: (visible: boolean) => void): Unsubscribe;
  onCursorPosition(listener: (position: CursorPosition) => void): Unsubscribe;
  onCursorBitmap(listener: (bitmap: CursorBitmap) => void): Unsubscribe;
  onFullscreen(listener: (fullscreen: boolean) => void): Unsubscribe;
}

declare global {
  interface Window {
    viewer: ViewerApi;
  }
}
