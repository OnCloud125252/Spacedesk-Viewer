import type { Size } from '../../src/shared/session-types.ts';
import { createTilePacket } from '../support/server-packets.ts';
import { type Color, encodeTwoColorJpeg } from '../support/two-color-jpeg.ts';

export type QuarterColors = readonly [
  topLeft: Color,
  topRight: Color,
  bottomLeft: Color,
  bottomRight: Color,
];

const BAND_COUNT = 4;

/** The packets of one frame in 4 horizontal bands, with a flat color in each screen quarter. */
export function createQuarterFrame(screen: Size, colors: QuarterColors): Buffer {
  const [topLeft, topRight, bottomLeft, bottomRight] = colors;
  const tiles = Array.from({ length: BAND_COUNT }, (_, band) => {
    const top = Math.round((screen.height * band) / BAND_COUNT);
    const bottom = Math.round((screen.height * (band + 1)) / BAND_COUNT);
    const [left, right] = band < BAND_COUNT / 2 ? [topLeft, topRight] : [bottomLeft, bottomRight];
    const jpeg = encodeTwoColorJpeg(screen.width, bottom - top, left, right);
    return createTilePacket({ screen, left: 0, top, right: screen.width, bottom, jpeg });
  });
  return Buffer.concat(tiles);
}
