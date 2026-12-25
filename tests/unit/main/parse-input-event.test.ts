import { describe, expect, it } from 'vitest';
import { parseInputEvent } from '../../../src/main/parse-input-event';

describe('parseInputEvent', () => {
  it.each([
    { type: 'mouse-move', deltaX: -3, deltaY: 4 },
    { type: 'mouse-button', button: 'right', pressed: true },
    { type: 'mouse-wheel', delta: -120 },
    { type: 'touch', phase: 'move', x: 10, y: 20 },
    { type: 'key', code: 'KeyA', pressed: false },
  ])('accepts $type', (event) => {
    expect(parseInputEvent(event)).toEqual(event);
  });

  it.each([
    null,
    'mouse-move',
    { type: 'other' },
    { type: 'mouse-move', deltaX: 0.5, deltaY: 0 },
    { type: 'mouse-move', deltaX: 2 ** 40, deltaY: 0 },
    { type: 'mouse-button', button: 'back', pressed: true },
    { type: 'mouse-wheel', delta: Number.NaN },
    { type: 'touch', phase: 'cancel', x: 1, y: 1 },
    { type: 'key', code: 5, pressed: true },
  ])('rejects %j', (event) => {
    expect(parseInputEvent(event)).toBeUndefined();
  });
});
