import { beforeEach, describe, expect, it } from 'vitest';
import { TouchpadGestures } from '../../../src/renderer/touchpad-gestures';

const LEFT_DOWN = { type: 'button', button: 'left', pressed: true };
const LEFT_UP = { type: 'button', button: 'left', pressed: false };
const RIGHT_DOWN = { type: 'button', button: 'right', pressed: true };
const RIGHT_UP = { type: 'button', button: 'right', pressed: false };

describe('TouchpadGestures', () => {
  let gestures: TouchpadGestures;

  beforeEach(() => {
    gestures = new TouchpadGestures();
  });

  function tap(time: number) {
    return [...gestures.down(1, { x: 50, y: 50 }, time), ...gestures.up(1, time + 80)];
  }

  it('moves the pointer with one finger, without losing the start of the drag', () => {
    gestures.down(1, { x: 0, y: 0 }, 0);
    expect(gestures.move(1, { x: 6, y: 0 }, 16)).toEqual([]);
    expect(gestures.move(1, { x: 12, y: 3 }, 32)).toEqual([
      { type: 'move', deltaX: 12, deltaY: 3 },
    ]);
    expect(gestures.move(1, { x: 10, y: 4 }, 48)).toEqual([
      { type: 'move', deltaX: -2, deltaY: 1 },
    ]);
    expect(gestures.up(1, 64)).toEqual([]);
  });

  it('allows small, slow movements once the touch is too long for a tap', () => {
    gestures.down(1, { x: 0, y: 0 }, 0);
    expect(gestures.move(1, { x: 1, y: 0 }, 300)).toEqual([{ type: 'move', deltaX: 1, deltaY: 0 }]);
    expect(gestures.up(1, 310)).toEqual([]);
  });

  it('clicks left with a tap', () => {
    expect(tap(0)).toEqual([LEFT_DOWN]);
    expect(gestures.isClickUnfinished).toBe(true);
    expect(gestures.finishClick()).toEqual([LEFT_UP]);
    expect(gestures.isClickUnfinished).toBe(false);
    expect(gestures.finishClick()).toEqual([]);
  });

  it('does not click after a long touch', () => {
    gestures.down(1, { x: 0, y: 0 }, 0);
    expect(gestures.up(1, 250)).toEqual([]);
  });

  it('sends two full clicks for a double tap', () => {
    expect([...tap(0), ...tap(150), ...gestures.finishClick()]).toEqual([
      LEFT_DOWN,
      LEFT_UP,
      LEFT_DOWN,
      LEFT_UP,
    ]);
  });

  it('holds the left button during a drag after a tap', () => {
    expect(tap(0)).toEqual([LEFT_DOWN]);
    expect(gestures.down(2, { x: 0, y: 0 }, 150)).toEqual([]);
    expect(gestures.isClickUnfinished).toBe(false);
    expect(gestures.finishClick()).toEqual([]);
    expect(gestures.move(2, { x: 30, y: 0 }, 200)).toEqual([
      { type: 'move', deltaX: 30, deltaY: 0 },
    ]);
    expect(gestures.up(2, 900)).toEqual([LEFT_UP]);
    expect(gestures.isClickUnfinished).toBe(false);
  });

  it('clicks right with a two-finger tap', () => {
    gestures.down(1, { x: 0, y: 0 }, 0);
    gestures.down(2, { x: 60, y: 0 }, 20);
    expect(gestures.up(2, 90)).toEqual([]);
    expect(gestures.up(1, 100)).toEqual([RIGHT_DOWN, RIGHT_UP]);
  });

  it('scrolls by the average movement of two fingers and does not click', () => {
    gestures.down(1, { x: 0, y: 0 }, 0);
    gestures.down(2, { x: 60, y: 0 }, 10);
    expect(gestures.move(1, { x: 0, y: 20 }, 30)).toEqual([{ type: 'scroll', deltaY: 10 }]);
    expect(gestures.move(2, { x: 60, y: 20 }, 30)).toEqual([{ type: 'scroll', deltaY: 10 }]);
    expect(gestures.up(1, 40)).toEqual([]);
    expect(gestures.move(2, { x: 90, y: 50 }, 50)).toEqual([]);
    expect(gestures.up(2, 60)).toEqual([]);
  });

  it('releases the left button when a second finger joins a drag', () => {
    tap(0);
    gestures.down(1, { x: 0, y: 0 }, 150);
    expect(gestures.down(2, { x: 60, y: 0 }, 170)).toEqual([LEFT_UP]);
  });

  it('ignores a tap with three fingers', () => {
    for (const pointerId of [1, 2, 3]) gestures.down(pointerId, { x: pointerId * 50, y: 0 }, 0);
    const actions = [1, 2, 3].flatMap((pointerId) => gestures.up(pointerId, 50));
    expect(actions).toEqual([]);
  });

  it('releases the left button on cancel and forgets the fingers', () => {
    tap(0);
    gestures.down(1, { x: 0, y: 0 }, 150);
    expect(gestures.cancel()).toEqual([LEFT_UP]);
    expect(gestures.cancel()).toEqual([]);
    expect(gestures.move(1, { x: 50, y: 0 }, 200)).toEqual([]);
    expect(gestures.up(1, 210)).toEqual([]);
  });
});
