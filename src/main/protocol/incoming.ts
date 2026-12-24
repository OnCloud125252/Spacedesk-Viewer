import type { CursorBitmap, CursorPosition, Tile } from '../../shared/session-types.ts';
import { JPEG_COMPRESSION, PACKET_TYPES } from './constants.ts';
import { type Packet, ProtocolError } from './packet-reader.ts';

const COLOR_CURSOR = 2;
const BYTES_PER_PIXEL = 4;

export type ServerMessage =
  | { type: 'ping'; reply: Buffer }
  /** `tile` is null when there is nothing to draw. Flow control still counts it. */
  | { type: 'tile'; tile: Tile | null; isFragment: boolean }
  | { type: 'visibility'; visible: boolean }
  | { type: 'cursor-position'; position: CursorPosition }
  /** `bitmap` is null for cursor formats that the viewer cannot show. */
  | { type: 'cursor-bitmap'; bitmap: CursorBitmap | null }
  | { type: 'disconnect' };

/** Returns `undefined` for packet types that the viewer does not use. */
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
    case PACKET_TYPES.cursorBitmap:
      return { type: 'cursor-bitmap', bitmap: decodeCursorBitmap(packet) };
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
  const isInsideScreen =
    left >= 0 &&
    top >= 0 &&
    right > left &&
    bottom > top &&
    right <= screen.width &&
    bottom <= screen.height;
  if (!isInsideScreen) {
    throw new ProtocolError(
      `Tile ${left},${top},${right},${bottom} does not fit a ${screen.width}x${screen.height} screen`,
    );
  }
  return { screen, left, top, width: right - left, height: bottom - top, jpeg: payload };
}

function decodeCursorBitmap({ header, payload }: Packet): CursorBitmap | null {
  const width = header.readInt32LE(8);
  const height = header.readInt32LE(12);
  const pitch = header.readInt32LE(16);
  // The other formats invert the pixels below the cursor, which a plain bitmap cannot express.
  if (header.readInt32LE(28) !== COLOR_CURSOR) return null;

  const rowLength = width * BYTES_PER_PIXEL;
  const isComplete =
    width > 0 &&
    height > 0 &&
    pitch >= rowLength &&
    payload.length >= pitch * (height - 1) + rowLength;
  if (!isComplete) return null;

  const rgba = new Uint8Array(rowLength * height);
  for (let row = 0; row < height; row++) {
    const source = payload.subarray(row * pitch, row * pitch + rowLength);
    rgba.set(source, row * rowLength);
  }
  for (let offset = 0; offset < rgba.length; offset += BYTES_PER_PIXEL) {
    const blue = rgba[offset] as number;
    rgba[offset] = rgba[offset + 2] as number;
    rgba[offset + 2] = blue;
  }
  return {
    width,
    height,
    hotspotX: header.readInt32LE(20),
    hotspotY: header.readInt32LE(24),
    rgba,
  };
}
