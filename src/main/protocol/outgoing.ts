import type { InputEvent, MouseButton, Size } from '../../shared/session-types.ts';
import {
  HEADER_LENGTH,
  KEYBOARD_FLAGS,
  MOUSE_FLAGS,
  PACKET_TYPES,
  TOUCH_FLAGS,
  UNKNOWN_KEY_CODE,
} from './constants.ts';
import { KEY_MAPPINGS } from './key-codes.ts';

const BUTTON_FLAGS: Record<MouseButton, { down: number; up: number }> = {
  left: { down: MOUSE_FLAGS.leftDown, up: MOUSE_FLAGS.leftUp },
  right: { down: MOUSE_FLAGS.rightDown, up: MOUSE_FLAGS.rightUp },
  middle: { down: MOUSE_FLAGS.middleDown, up: MOUSE_FLAGS.middleUp },
};

const TOUCH_PHASE_FLAGS = { down: TOUCH_FLAGS.down, move: 0, up: TOUCH_FLAGS.up };

function createHeader(type: number): Buffer {
  const header = Buffer.alloc(HEADER_LENGTH);
  header.writeUInt32LE(type, 0);
  return header;
}

export function encodeFlowControlAcknowledgement(): Buffer {
  return createHeader(PACKET_TYPES.flowControlAcknowledgement);
}

export function encodeDisconnect(): Buffer {
  return createHeader(PACKET_TYPES.disconnect);
}

/** Returns `undefined` for keys that have no mapping. */
export function encodeInput(event: InputEvent, screen: Size): Buffer | undefined {
  switch (event.type) {
    case 'mouse-move':
      return encodeMouse({ deltaX: event.deltaX, deltaY: event.deltaY, flags: MOUSE_FLAGS.move });
    case 'mouse-button': {
      const { down, up } = BUTTON_FLAGS[event.button];
      return encodeMouse({ flags: event.pressed ? down : up });
    }
    case 'mouse-wheel':
      return encodeMouse({ wheelDelta: event.delta, flags: MOUSE_FLAGS.wheel });
    case 'touch':
      return encodeTouch(event, screen);
    case 'key':
      return encodeKey(event.code, event.pressed);
  }
}

function encodeMouse(mouse: {
  deltaX?: number;
  deltaY?: number;
  wheelDelta?: number;
  flags: number;
}): Buffer {
  const packet = createHeader(PACKET_TYPES.mouse);
  packet.writeInt32LE(mouse.deltaX ?? 0, 8);
  packet.writeInt32LE(mouse.deltaY ?? 0, 12);
  packet.writeInt32LE(mouse.wheelDelta ?? 0, 16);
  packet.writeUInt32LE(mouse.flags, 20);
  return packet;
}

function encodeTouch(event: Extract<InputEvent, { type: 'touch' }>, screen: Size): Buffer {
  const packet = createHeader(PACKET_TYPES.touch);
  packet.writeInt32LE(event.x, 8);
  packet.writeInt32LE(event.y, 12);
  packet.writeInt32LE(screen.width, 16);
  packet.writeInt32LE(screen.height, 20);
  packet.writeUInt32LE(TOUCH_FLAGS.absolute | TOUCH_PHASE_FLAGS[event.phase], 24);
  packet.writeUInt32LE(Date.now() >>> 0, 28);
  return packet;
}

function encodeKey(code: string, pressed: boolean): Buffer | undefined {
  const mapping = KEY_MAPPINGS.get(code);
  if (!mapping) return undefined;
  const packet = createHeader(PACKET_TYPES.keyboard);
  packet.writeUInt32LE(UNKNOWN_KEY_CODE, 8);
  packet.writeUInt32LE(mapping.scanCode, 12);
  packet.writeUInt32LE(
    KEYBOARD_FLAGS.scanCode |
      (pressed ? 0 : KEYBOARD_FLAGS.keyUp) |
      (mapping.extended ? KEYBOARD_FLAGS.extendedKey : 0),
    16,
  );
  return packet;
}
