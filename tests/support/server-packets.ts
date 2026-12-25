import {
  HEADER_LENGTH,
  JPEG_COMPRESSION,
  PACKET_TYPES,
} from '../../src/main/protocol/constants.ts';
import type { Size } from '../../src/shared/session-types.ts';

export interface TilePacketFields {
  screen: Size;
  left: number;
  top: number;
  right: number;
  bottom: number;
  jpeg: Uint8Array;
  isFragment?: boolean;
  compression?: number;
}

/** `fields` maps header offsets to signed 32-bit values. */
export function createServerPacket(
  type: number,
  fields: Record<number, number> = {},
  payload: Uint8Array = new Uint8Array(),
): Buffer {
  const header = Buffer.alloc(HEADER_LENGTH);
  header.writeUInt32LE(type, 0);
  header.writeUInt32LE(payload.length, 4);
  for (const [offset, value] of Object.entries(fields)) header.writeInt32LE(value, Number(offset));
  return Buffer.concat([header, payload]);
}

export function createTilePacket(tile: TilePacketFields): Buffer {
  const { screen, left, top, right, bottom, jpeg } = tile;
  const { isFragment = true, compression = JPEG_COMPRESSION } = tile;
  return createServerPacket(
    PACKET_TYPES.frameBuffer,
    {
      8: screen.width,
      12: screen.height,
      24: left,
      28: top,
      32: right,
      36: bottom,
      40: compression,
      64: isFragment ? 1 : 0,
    },
    jpeg,
  );
}
