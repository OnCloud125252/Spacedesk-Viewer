import { expect, it } from 'vitest';
import { FractionAccumulator } from '../../../src/renderer/fraction-accumulator';

it('keeps the fraction for later', () => {
  const accumulator = new FractionAccumulator();
  accumulator.add(1.75);
  expect(accumulator.takeInteger()).toBe(1);
  accumulator.add(0.25);
  expect(accumulator.takeInteger()).toBe(1);
  expect(accumulator.takeInteger()).toBe(0);
});

it('handles negative amounts and never gives negative zero', () => {
  const accumulator = new FractionAccumulator();
  accumulator.add(-0.5);
  expect(accumulator.takeInteger()).toBe(0);
  accumulator.add(-0.75);
  expect(accumulator.takeInteger()).toBe(-1);
});

it('loses nothing over many small steps', () => {
  const accumulator = new FractionAccumulator();
  let total = 0;
  for (let step = 0; step < 1000; step++) {
    accumulator.add(0.375);
    total += accumulator.takeInteger();
  }
  expect(total).toBe(375);
});

it('forgets the fraction after a reset', () => {
  const accumulator = new FractionAccumulator();
  accumulator.add(0.75);
  accumulator.reset();
  accumulator.add(0.5);
  expect(accumulator.takeInteger()).toBe(0);
});
