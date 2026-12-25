import { describe, expect, it } from 'vitest';
import { PressedInput } from '../../../src/main/pressed-input.ts';
import type { InputEvent } from '../../../src/shared/session-types.ts';

const button = (pressed: boolean): InputEvent => ({
  type: 'mouse-button',
  button: 'left',
  pressed,
});
const key = (code: string, pressed: boolean): InputEvent => ({ type: 'key', code, pressed });
const touch = (phase: 'down' | 'move' | 'up', x: number): InputEvent => ({
  type: 'touch',
  phase,
  x,
  y: 5,
});

function apply(events: InputEvent[]): { input: PressedInput; results: boolean[] } {
  const input = new PressedInput();
  return { input, results: events.map((event) => input.apply(event)) };
}

describe('PressedInput', () => {
  it('releases the last press first, and only once', () => {
    const { input } = apply([key('ControlLeft', true), key('KeyA', true), button(true)]);
    expect(input.takeReleases()).toEqual([
      button(false),
      key('KeyA', false),
      key('ControlLeft', false),
    ]);
    expect(input.takeReleases()).toEqual([]);
  });

  it('releases a touch at its last position', () => {
    const { input } = apply([touch('down', 1), touch('move', 2)]);
    expect(input.takeReleases()).toEqual([touch('up', 2)]);
  });

  it('forgets what was released', () => {
    const { input, results } = apply([
      ...[button(true), key('KeyA', true), key('KeyA', true), touch('down', 1)],
      ...[button(false), key('KeyA', false), touch('up', 1)],
    ]);
    expect(results).not.toContain(false);
    expect(input.takeReleases()).toEqual([]);
  });

  it('refuses releases and touch movements without a press', () => {
    const { input, results } = apply([
      button(false),
      key('KeyA', false),
      touch('move', 1),
      touch('up', 1),
    ]);
    expect(results).toEqual([false, false, false, false]);
    expect(input.takeReleases()).toEqual([]);
  });

  it('accepts mouse movement and wheel events without tracking them', () => {
    const { input, results } = apply([
      { type: 'mouse-move', deltaX: 1, deltaY: 1 },
      { type: 'mouse-wheel', delta: 120 },
    ]);
    expect(results).toEqual([true, true]);
    expect(input.takeReleases()).toEqual([]);
  });
});
