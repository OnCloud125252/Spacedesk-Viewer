export interface Size {
  width: number;
  height: number;
}

export interface Tile {
  /** Full size of the remote screen, which can change during a session. */
  screen: Size;
  left: number;
  top: number;
  width: number;
  height: number;
  jpeg: Uint8Array;
}

export interface CursorPosition {
  x: number;
  y: number;
  visible: boolean;
}

export interface CursorBitmap {
  width: number;
  height: number;
  hotspotX: number;
  hotspotY: number;
  /** Straight-alpha RGBA pixels, `width * height * 4` bytes. */
  rgba: Uint8Array;
}

export type FailureReason =
  | 'invalid-host'
  | 'host-not-found'
  | 'refused'
  | 'unreachable'
  | 'timeout'
  | 'rejected'
  | 'connection-lost'
  | 'protocol-error';

export type ConnectionStatus =
  | { state: 'idle' }
  | { state: 'connecting'; host: string }
  | { state: 'connected'; host: string }
  | { state: 'reconnecting'; host: string; attempt: number; maximumAttempts: number }
  | { state: 'failed'; host: string; reason: FailureReason };

export type MouseButton = 'left' | 'middle' | 'right';
export type TouchPhase = 'down' | 'move' | 'up';

export type InputEvent =
  | { type: 'mouse-move'; deltaX: number; deltaY: number }
  | { type: 'mouse-button'; button: MouseButton; pressed: boolean }
  /** Positive values scroll up. One wheel notch is 120, as in Windows. */
  | { type: 'mouse-wheel'; delta: number }
  /** `x` and `y` are pixels on the remote screen. */
  | { type: 'touch'; phase: TouchPhase; x: number; y: number }
  /** `code` is a `KeyboardEvent.code` value, such as `KeyA`. */
  | { type: 'key'; code: string; pressed: boolean };
