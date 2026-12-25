import type { CursorBitmap } from '../../shared/session-types.ts';
import type { Packet } from './packet-reader.ts';

const CURSOR_FORMATS = { monochrome: 1, color: 2, maskedColor: 4 } as const;
const BYTES_PER_PIXEL = 4;
const OPAQUE = 0xff;
/** Far above the largest Windows pointer. Millions of tiny rows would use all memory. */
const MAXIMUM_DIMENSION = 1024;

/** Returns `undefined` for a broken bitmap or an unknown format. */
export function decodeCursorBitmap({ header, payload }: Packet): CursorBitmap | undefined {
  const width = header.readInt32LE(8);
  const height = header.readInt32LE(12);
  const pitch = header.readInt32LE(16);
  const format = header.readInt32LE(28);
  const rowLength = width * BYTES_PER_PIXEL;
  const isValid =
    width > 0 &&
    height > 0 &&
    width <= MAXIMUM_DIMENSION &&
    height <= MAXIMUM_DIMENSION &&
    pitch >= rowLength &&
    payload.length >= pitch * (height - 1) + rowLength;
  if (!isValid) return undefined;

  const rows = Array.from({ length: height }, (_, row) =>
    payload.subarray(row * pitch, row * pitch + rowLength),
  );
  const pixels = Buffer.concat(rows);
  const bitmap = {
    width,
    height,
    hotspotX: header.readInt32LE(20),
    hotspotY: header.readInt32LE(24),
  };
  switch (format) {
    case CURSOR_FORMATS.color:
      return { ...bitmap, rgba: swapRedAndBlue(pixels) };
    case CURSOR_FORMATS.monochrome:
      return { ...bitmap, rgba: drawInverted(pixels, width, (color) => color === 0xffffff) };
    case CURSOR_FORMATS.maskedColor:
      return { ...bitmap, rgba: drawInverted(pixels, width, (color) => color !== 0) };
    default:
      return undefined;
  }
}

function swapRedAndBlue(pixels: Buffer): Uint8Array {
  const rgba = new Uint8Array(pixels);
  for (let offset = 0; offset < rgba.length; offset += BYTES_PER_PIXEL) {
    rgba[offset] = pixels.readUInt8(offset + 2);
    rgba[offset + 2] = pixels.readUInt8(offset);
  }
  return rgba;
}

/**
 * An approximate picture of a cursor that inverts the screen below it, which a bitmap cannot do.
 * Black pixels with a white outline are visible on any background.
 */
function drawInverted(
  pixels: Buffer,
  width: number,
  isInverting: (color: number) => boolean,
): Uint8Array {
  const height = pixels.length / BYTES_PER_PIXEL / width;
  const rgba = new Uint8Array(pixels.length);
  const isInvertingAt = (x: number, y: number) =>
    x >= 0 &&
    x < width &&
    y >= 0 &&
    y < height &&
    isInverting(pixels.readUIntLE((y * width + x) * BYTES_PER_PIXEL, 3));
  const touchesInvertingPixel = (x: number, y: number) =>
    [y - 1, y, y + 1].some((row) => [x - 1, x, x + 1].some((column) => isInvertingAt(column, row)));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * BYTES_PER_PIXEL;
      if (isInvertingAt(x, y)) rgba[offset + 3] = OPAQUE;
      else if (touchesInvertingPixel(x, y)) rgba.fill(OPAQUE, offset, offset + BYTES_PER_PIXEL);
    }
  }
  return rgba;
}
