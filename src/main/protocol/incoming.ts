import type { CursorBitmap, CursorPosition, Tile } from '../../shared/session-types.ts';
import { JPEG_COMPRESSION, PACKET_TYPES } from './constants.ts';
import { decodeCursorBitmap } from './cursor-bitmap.ts';
import { type Packet, ProtocolError } from './packet-reader.ts';

/** Twice the largest size that the driver supports. A larger canvas could use all memory. */
const MAXIMUM_SCREEN_DIMENSION = 8192;

export type ServerMessage =
  | { type: 'ping'; reply: Buffer }
  /** `tile` is null when there is nothing to draw. Flow control still counts it. */
  | { type: 'tile'; tile: Tile | null; isFragment: boolean }
  | { type: 'visibility'; visible: boolean }
  | { type: 'cursor-position'; position: CursorPosition }
  | { type: 'cursor-bitmap'; bitmap: CursorBitmap }
  | { type: 'disconnect' };

/** Returns `undefined` for packets that the viewer cannot use. */
export function decodeServerPacket(packet: Packet): ServerMessage | undefined {
  const { type, header, payload } = packet;
  switch (type) {
    case PACKET_TYPES.ping:
      return { type: 'ping', reply: Buffer.concat([header, payload]) };
    case PACKET_TYPES.frameBuffer:
      return {
        type: 'tile',
        tile: decodeTile(packet),
        isFragment: header.readUInt32LE(64) === 1,
      };
    case PACKET_TYPES.visibility:
      return { type: 'visibility', visible: header.readUInt32LE(8) === 1 };
    case PACKET_TYPES.cursorPosition:
      return {
        type: 'cursor-position',
        position: {
          x: header.readInt32LE(8),
          y: header.readInt32LE(12),
          visible: header.readUInt32LE(16) !== 0,
        },
      };
    case PACKET_TYPES.cursorBitmap: {
      const bitmap = decodeCursorBitmap(packet);
      return bitmap && { type: 'cursor-bitmap', bitmap };
    }
    case PACKET_TYPES.disconnect:
      return { type: 'disconnect' };
    default:
      return undefined;
  }
}

function decodeTile({ header, payload }: Packet): Tile | null {
  if (payload.length === 0 || header.readUInt32LE(40) !== JPEG_COMPRESSION) return null;

  const screen = { width: header.readInt32LE(8), height: header.readInt32LE(12) };
  const left = header.readInt32LE(24);
  const top = header.readInt32LE(28);
  const right = header.readInt32LE(32);
  const bottom = header.readInt32LE(36);
  const isValid =
    left >= 0 &&
    top >= 0 &&
    right > left &&
    bottom > top &&
    right <= screen.width &&
    bottom <= screen.height &&
    screen.width <= MAXIMUM_SCREEN_DIMENSION &&
    screen.height <= MAXIMUM_SCREEN_DIMENSION;
  if (!isValid) {
    throw new ProtocolError(
      `Invalid tile ${left},${top},${right},${bottom} on a ${screen.width}x${screen.height} screen`,
    );
  }
  return { screen, left, top, width: right - left, height: bottom - top, jpeg: payload };
}
