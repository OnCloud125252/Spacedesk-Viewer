import type { Size, Tile } from '../shared/session-types.ts';

// A frame has 4 fragments, so this holds the rectangles of many frames, and it keeps the overlap
// check of each sent tile short during animations, when every rectangle is new.
const MAXIMUM_TILE_COUNT = 64;
// The kept tiles cannot be freed, so this bounds the memory. It still holds several full frames
// of a usual desktop at the largest screen size.
const MAXIMUM_BYTE_COUNT = 32 * 1024 * 1024;

function toKey({ left, top, width, height }: Tile): string {
  return `${left},${top},${width},${height}`;
}

function isSameSize(first: Size, second: Size): boolean {
  return first.width === second.width && first.height === second.height;
}

function overlaps(first: Tile, second: Tile): boolean {
  return (
    first.left < second.left + second.width &&
    second.left < first.left + first.width &&
    first.top < second.top + second.height &&
    second.top < first.top + first.height
  );
}

/** Knows which JPEG bytes are on the canvas, so that an identical repeat is not drawn again. */
export class DrawnTiles {
  /** Keyed by rectangle, oldest first. All tiles belong to `#screen`. */
  readonly #tiles = new Map<string, Tile>();
  #byteCount = 0;
  #screen: Size | undefined;

  /** True when the last tile that was sent for this rectangle has exactly these bytes. */
  has(tile: Tile): boolean {
    const drawnTile = this.#tiles.get(toKey(tile));
    return (
      drawnTile !== undefined &&
      isSameSize(drawnTile.screen, tile.screen) &&
      drawnTile.jpeg.length === tile.jpeg.length &&
      Buffer.compare(drawnTile.jpeg, tile.jpeg) === 0
    );
  }

  /** Call for each tile that is sent to the canvas, in arrival order. */
  add(tile: Tile): void {
    if (!this.#screen || !isSameSize(this.#screen, tile.screen)) {
      this.clear();
      this.#screen = tile.screen;
    }
    // The new tile paints over each overlapping tile, so their bytes are no longer on the canvas.
    for (const [drawnKey, drawnTile] of this.#tiles) {
      if (overlaps(drawnTile, tile)) this.#delete(drawnKey, drawnTile);
    }
    this.#tiles.set(toKey(tile), tile);
    this.#byteCount += tile.jpeg.length;
    for (const [oldestKey, oldestTile] of this.#tiles) {
      if (this.#tiles.size <= MAXIMUM_TILE_COUNT && this.#byteCount <= MAXIMUM_BYTE_COUNT) break;
      this.#delete(oldestKey, oldestTile);
    }
  }

  clear(): void {
    this.#tiles.clear();
    this.#byteCount = 0;
    this.#screen = undefined;
  }

  #delete(key: string, tile: Tile): void {
    this.#tiles.delete(key);
    this.#byteCount -= tile.jpeg.length;
  }
}
