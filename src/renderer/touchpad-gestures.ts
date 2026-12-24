import type { MouseButton } from '../shared/session-types';
import type { Point } from './contain-fit';

export const TAP_DURATION = 250;
export const TAP_DISTANCE = 10;
/** After a tap, a new touch within this time continues the click as a drag. */
export const TAP_DRAG_DELAY = 200;

/** Distances are in CSS pixels. */
export type TouchpadAction =
  | { type: 'move'; deltaX: number; deltaY: number }
  /** Positive values mean that the fingers moved down. */
  | { type: 'scroll'; deltaY: number }
  | { type: 'button'; button: MouseButton; pressed: boolean };

interface Finger {
  start: Point;
  /** The position up to which the movement was already handed out. */
  reported: Point;
}

/**
 * Turns fingers into mouse actions, like the touchpad of a laptop.
 *
 * A tap presses the left button at once, but releases it only in `finishClick` or with the next
 * touch. With a full click first, the drag after it would arrive on the PC as a double-click.
 */
export class TouchpadGestures {
  readonly #fingers = new Map<number, Finger>();
  #startTime = 0;
  #fingerCount = 0;
  #canBeTap = false;
  #isLeftPressed = false;

  /** While true, the owner must call `finishClick` after `TAP_DRAG_DELAY`. */
  get isClickUnfinished(): boolean {
    return this.#isLeftPressed && this.#fingers.size === 0;
  }

  down(pointerId: number, point: Point, time: number): TouchpadAction[] {
    if (this.#fingers.size === 0) {
      this.#startTime = time;
      this.#fingerCount = 0;
      this.#canBeTap = true;
    }
    this.#fingers.set(pointerId, { start: point, reported: point });
    this.#fingerCount = Math.max(this.#fingerCount, this.#fingers.size);
    return this.#fingerCount > 1 ? this.#releaseLeft() : [];
  }

  move(pointerId: number, point: Point, time: number): TouchpadAction[] {
    const finger = this.#fingers.get(pointerId);
    if (!finger) return [];
    const distance = Math.hypot(point.x - finger.start.x, point.y - finger.start.y);
    if (distance >= TAP_DISTANCE || time - this.#startTime >= TAP_DURATION) this.#canBeTap = false;
    // A finger always shakes a little: the pointer must not leave its target during a tap.
    if (this.#canBeTap) return [];

    const deltaX = point.x - finger.reported.x;
    const deltaY = point.y - finger.reported.y;
    finger.reported = point;
    // After one of two fingers is lifted, the other one must not move the pointer.
    if (this.#fingers.size !== this.#fingerCount) return [];
    if (this.#fingerCount === 1) return [{ type: 'move', deltaX, deltaY }];
    if (this.#fingerCount === 2) return [{ type: 'scroll', deltaY: deltaY / 2 }];
    return [];
  }

  up(pointerId: number, time: number): TouchpadAction[] {
    if (!this.#fingers.delete(pointerId) || this.#fingers.size > 0) return [];
    const isTap = this.#canBeTap && time - this.#startTime < TAP_DURATION;
    const actions = this.#releaseLeft();
    if (isTap && this.#fingerCount === 1) {
      this.#isLeftPressed = true;
      actions.push({ type: 'button', button: 'left', pressed: true });
    }
    if (isTap && this.#fingerCount === 2) {
      actions.push(
        { type: 'button', button: 'right', pressed: true },
        { type: 'button', button: 'right', pressed: false },
      );
    }
    return actions;
  }

  finishClick(): TouchpadAction[] {
    return this.isClickUnfinished ? this.#releaseLeft() : [];
  }

  cancel(): TouchpadAction[] {
    this.#fingers.clear();
    return this.#releaseLeft();
  }

  #releaseLeft(): TouchpadAction[] {
    if (!this.#isLeftPressed) return [];
    this.#isLeftPressed = false;
    return [{ type: 'button', button: 'left', pressed: false }];
  }
}
