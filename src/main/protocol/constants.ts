export const DRIVER_PORT = 28252;
export const HEADER_LENGTH = 128;
export const MAXIMUM_PAYLOAD_LENGTH = 64 * 1024 * 1024;
export const FRAGMENTS_PER_ACKNOWLEDGEMENT = 4;
export const JPEG_COMPRESSION = 3;

export const PACKET_TYPES = {
  identification: 0,
  ping: 1,
  frameBuffer: 2,
  visibility: 3,
  cursorPosition: 4,
  cursorBitmap: 5,
  powerSuspend: 6,
  flowControlAcknowledgement: 7,
  disconnect: 8,
  rotation: 9,
  mouse: 10,
  keyboard: 11,
  touch: 12,
} as const;

export const MOUSE_FLAGS = {
  move: 0x1,
  leftDown: 0x2,
  leftUp: 0x4,
  rightDown: 0x8,
  rightUp: 0x10,
  middleDown: 0x20,
  middleUp: 0x40,
  wheel: 0x800,
} as const;

export const KEYBOARD_FLAGS = {
  extendedKey: 0x1,
  keyUp: 0x2,
  scanCode: 0x8,
} as const;

export const TOUCH_FLAGS = {
  absolute: 0x1,
  down: 0x2,
  up: 0x4,
} as const;

// The driver reads this field as an Android key code, not as a Windows virtual key. It uses the
// scan code only when the key code is unknown to it, and it drops the key when the field is 0.
export const UNKNOWN_KEY_CODE = 0xff;
