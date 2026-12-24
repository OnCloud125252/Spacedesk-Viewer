import { expect, it } from 'vitest';
import { toWindowsWheelDelta } from '../../../src/renderer/wheel-delta';

it.each([
  ['pixels', 100, 0],
  ['lines', 3, 1],
  ['pages', 1, 2],
])('converts one notch down in %s to -120', (_unit, deltaY, deltaMode) => {
  expect(toWindowsWheelDelta(deltaY, deltaMode)).toBe(-120);
});

it('gives a positive value for up', () => {
  expect(toWindowsWheelDelta(-100, 0)).toBe(120);
});

it('keeps the fractions of a trackpad', () => {
  expect(toWindowsWheelDelta(0.5, 0)).toBeCloseTo(-0.6);
});
