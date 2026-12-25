import { describe, expect, it } from 'vitest';
import { decodeServerPacket } from '../../../src/main/protocol/incoming.ts';
import {
  type Packet,
  PacketReader,
  ProtocolError,
} from '../../../src/main/protocol/packet-reader.ts';
import { createServerPacket, createTilePacket } from '../../support/server-packets.ts';

function decode(bytes: Buffer) {
  const reader = new PacketReader();
  reader.append(bytes);
  return decodeServerPacket(reader.read() as Packet);
}

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const TILE = {
  screen: { width: 1920, height: 1080 },
  left: 16,
  top: 32,
  right: 1920,
  bottom: 1080,
  jpeg: JPEG,
};

describe('decodeServerPacket', () => {
  it('echoes a ping byte for byte', () => {
    const ping = createServerPacket(1, { 8: 123, 124: -1 }, Buffer.from('data'));
    expect(decode(ping)).toEqual({ type: 'ping', reply: ping });
  });

  it.each([true, false])('decodes a tile with isFragment %s', (isFragment) => {
    expect(decode(createTilePacket({ ...TILE, isFragment }))).toEqual({
      type: 'tile',
      isFragment,
      tile: { screen: TILE.screen, left: 16, top: 32, width: 1904, height: 1048, jpeg: JPEG },
    });
  });

  it.each([
    ['another compression', { compression: 1 }],
    ['no data', { jpeg: new Uint8Array() }],
    ['no data and no area', { jpeg: new Uint8Array(), right: 16 }],
  ])('returns no tile for %s', (_name, change) => {
    expect(decode(createTilePacket({ ...TILE, ...change }))).toEqual({
      type: 'tile',
      isFragment: true,
      tile: null,
    });
  });

  it.each([
    ['a negative left edge', { left: -1 }],
    ['a negative top edge', { top: -1 }],
    ['no width', { right: 16 }],
    ['no height', { bottom: 32 }],
    ['a right edge outside the screen', { right: 1921 }],
    ['a bottom edge outside the screen', { bottom: 1081 }],
    ['an empty screen', { screen: { width: 0, height: 0 } }],
    ['a screen that is too wide', { screen: { width: 8193, height: 1080 } }],
    ['a screen that is too high', { screen: { width: 1920, height: 8193 } }],
  ])('rejects a tile with %s', (_name, change) => {
    expect(() => decode(createTilePacket({ ...TILE, ...change }))).toThrow(ProtocolError);
  });

  it.each([
    [1, true],
    [0, false],
  ])('decodes visibility %i', (value, visible) => {
    expect(decode(createServerPacket(3, { 8: value }))).toEqual({ type: 'visibility', visible });
  });

  it('decodes a cursor position', () => {
    expect(decode(createServerPacket(4, { 8: -5, 12: 700, 16: 1 }))).toEqual({
      type: 'cursor-position',
      position: { x: -5, y: 700, visible: true },
    });
  });

  it('converts a color cursor to RGBA and skips the row padding', () => {
    // 1x2 pixels with a pitch of 6 bytes. The padding is 0xEE.
    const pixels = Buffer.from([1, 2, 3, 4, 0xee, 0xee, 5, 6, 7, 8]);
    const packet = createServerPacket(5, { 8: 1, 12: 2, 16: 6, 20: 3, 24: 4, 28: 2 }, pixels);
    expect(decode(packet)).toEqual({
      type: 'cursor-bitmap',
      bitmap: {
        width: 1,
        height: 2,
        hotspotX: 3,
        hotspotY: 4,
        rgba: new Uint8Array([3, 2, 1, 4, 7, 6, 5, 8]),
      },
    });
  });

  const NOTHING = [0, 0, 0, 0];
  const BLACK = [0, 0, 0, 255];
  const WHITE = [255, 255, 255, 255];

  it.each([
    ['monochrome', 1, [0xff, 0xff, 0xff, 0], [0xff, 0xff, 0xfe, 0xff]],
    ['masked color', 4, [0, 0, 1, 0], [0, 0, 0, 0xff]],
  ])(
    'approximates a %s cursor in black with a white outline',
    (_name, format, inverting, empty) => {
      // 4x3 pixels with a pitch of 20 bytes. Only the left pixel of the middle row inverts.
      const padding = [0xee, 0xee, 0xee, 0xee];
      const emptyRow = [...empty, ...empty, ...empty, ...empty, ...padding];
      const middleRow = [...inverting, ...empty, ...empty, ...empty, ...padding];
      const pixels = Buffer.from([...emptyRow, ...middleRow, ...emptyRow]);
      const packet = createServerPacket(
        5,
        { 8: 4, 12: 3, 16: 20, 20: 1, 24: 2, 28: format },
        pixels,
      );
      const outlineRow = [...WHITE, ...WHITE, ...NOTHING, ...NOTHING];
      expect(decode(packet)).toEqual({
        type: 'cursor-bitmap',
        bitmap: {
          width: 4,
          height: 3,
          hotspotX: 1,
          hotspotY: 2,
          rgba: new Uint8Array([
            ...outlineRow,
            ...[...BLACK, ...WHITE, ...NOTHING, ...NOTHING],
            ...outlineRow,
          ]),
        },
      });
    },
  );

  it.each([
    ['an unknown format', { 28: 3 }],
    ['missing rows', { 12: 3 }],
    ['too narrow a pitch', { 16: 3 }],
    ['a negative size', { 8: -1 }],
  ])('ignores a cursor with %s', (_name, change) => {
    const fields = { 8: 1, 12: 2, 16: 4, 28: 2, ...change };
    expect(decode(createServerPacket(5, fields, Buffer.alloc(8)))).toBeUndefined();
  });

  it('ignores a cursor that is too large, although its data is complete', () => {
    const height = 1025;
    const fields = { 8: 1, 12: height, 16: 4, 28: 2 };
    expect(decode(createServerPacket(5, fields, Buffer.alloc(4 * height)))).toBeUndefined();
  });

  it('decodes a disconnect', () => {
    expect(decode(createServerPacket(8))).toEqual({ type: 'disconnect' });
  });

  it.each([0, 6, 7, 9, 10, 99])('ignores packet type %i', (type) => {
    expect(decode(createServerPacket(type))).toBeUndefined();
  });
});
