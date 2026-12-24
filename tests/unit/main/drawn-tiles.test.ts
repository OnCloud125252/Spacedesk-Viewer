import { describe, expect, it } from 'vitest';
import { DrawnTiles } from '../../../src/main/drawn-tiles.ts';
import type { Tile } from '../../../src/shared/session-types.ts';

const SCREEN = { width: 640, height: 480 };

function createTile(fields: Partial<Tile> & { bytes?: number[] } = {}): Tile {
  const { bytes = [1, 2, 3], ...rest } = fields;
  return {
    screen: SCREEN,
    left: 0,
    top: 0,
    width: 100,
    height: 100,
    jpeg: Buffer.from(bytes),
    ...rest,
  };
}

describe('DrawnTiles', () => {
  it('knows a byte-identical tile in the same rectangle', () => {
    const drawnTiles = new DrawnTiles();
    drawnTiles.add(createTile());
    expect(drawnTiles.has(createTile())).toBe(true);
    expect(drawnTiles.has(createTile({ bytes: [1, 2, 4] }))).toBe(false);
    expect(drawnTiles.has(createTile({ bytes: [1, 2] }))).toBe(false);
    expect(drawnTiles.has(createTile({ left: 100 }))).toBe(false);
    expect(drawnTiles.has(createTile({ width: 99 }))).toBe(false);
  });

  it('keeps only the last tile of a rectangle', () => {
    const drawnTiles = new DrawnTiles();
    drawnTiles.add(createTile());
    drawnTiles.add(createTile({ bytes: [9] }));
    expect(drawnTiles.has(createTile())).toBe(false);
    expect(drawnTiles.has(createTile({ bytes: [9] }))).toBe(true);
  });

  it('forgets every other rectangle that a new tile overlaps', () => {
    const drawnTiles = new DrawnTiles();
    const left = createTile();
    const right = createTile({ left: 100 });
    const below = createTile({ top: 100 });
    for (const tile of [left, right, below]) drawnTiles.add(tile);
    drawnTiles.add(createTile({ left: 50, top: 50, width: 50, height: 50, bytes: [7] }));
    expect(drawnTiles.has(left)).toBe(false);
    expect(drawnTiles.has(right)).toBe(true);
    expect(drawnTiles.has(below)).toBe(true);
  });

  it('forgets everything when the screen size changes', () => {
    const drawnTiles = new DrawnTiles();
    const tile = createTile();
    drawnTiles.add(tile);
    const resizedTile = createTile({ screen: { width: 800, height: 600 }, left: 300 });
    expect(drawnTiles.has({ ...tile, screen: resizedTile.screen })).toBe(false);
    drawnTiles.add(resizedTile);
    expect(drawnTiles.has(tile)).toBe(false);
    expect(drawnTiles.has(resizedTile)).toBe(true);
  });

  it('forgets everything on clear', () => {
    const drawnTiles = new DrawnTiles();
    drawnTiles.add(createTile());
    drawnTiles.clear();
    expect(drawnTiles.has(createTile())).toBe(false);
  });

  it('drops the oldest tiles above the maximum count', () => {
    const drawnTiles = new DrawnTiles();
    const tiles = Array.from({ length: 65 }, (_, index) => createTile({ left: index, width: 1 }));
    for (const tile of tiles) drawnTiles.add(tile);
    expect(drawnTiles.has(tiles[0] as Tile)).toBe(false);
    expect(drawnTiles.has(tiles[1] as Tile)).toBe(true);
  });

  it('drops the oldest tiles above the maximum size, and never keeps a larger tile', () => {
    const drawnTiles = new DrawnTiles();
    const megabyte = 1024 * 1024;
    const createLargeTile = (left: number, size: number) =>
      createTile({ left, width: 1, jpeg: Buffer.alloc(size, left) });
    const tiles = [0, 1, 2].map((left) => createLargeTile(left, 12 * megabyte));
    for (const tile of tiles) drawnTiles.add(tile);
    expect(tiles.map((tile) => drawnTiles.has(tile))).toEqual([false, true, true]);

    const hugeTile = createLargeTile(3, 33 * megabyte);
    drawnTiles.add(hugeTile);
    expect(drawnTiles.has(hugeTile)).toBe(false);
  });
});
