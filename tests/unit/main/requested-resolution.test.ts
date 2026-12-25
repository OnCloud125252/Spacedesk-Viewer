import { describe, expect, it } from 'vitest';
import { chooseResolution } from '../../../src/main/requested-resolution';

const custom = { resolutionMode: 'custom', customWidth: 1500, customHeight: 1000 } as const;
const display = { ...custom, resolutionMode: 'display' } as const;

describe('chooseResolution', () => {
  it('uses the physical pixels of the display', () => {
    const screen = { size: { width: 1512, height: 982 }, scaleFactor: 2 };
    expect(chooseResolution(display, screen)).toEqual({ width: 3024, height: 1964 });
  });

  it('shrinks large displays to the driver limit and keeps the aspect ratio', () => {
    const screen = { size: { width: 3008, height: 1692 }, scaleFactor: 2 };
    expect(chooseResolution(display, screen)).toEqual({ width: 3840, height: 2160 });
  });

  it('rounds fractional scaling to even sizes', () => {
    const screen = { size: { width: 1097, height: 617 }, scaleFactor: 1.75 };
    expect(chooseResolution(display, screen)).toEqual({ width: 1920, height: 1080 });
  });

  it('rounds an odd custom size to an even one', () => {
    const screen = { size: { width: 800, height: 600 }, scaleFactor: 1 };
    const odd = { ...custom, customWidth: 1501, customHeight: 999 };
    expect(chooseResolution(odd, screen)).toEqual({ width: 1502, height: 1000 });
  });

  it('uses an even custom size as it is', () => {
    const screen = { size: { width: 800, height: 600 }, scaleFactor: 1 };
    expect(chooseResolution(custom, screen)).toEqual({ width: 1500, height: 1000 });
  });
});
