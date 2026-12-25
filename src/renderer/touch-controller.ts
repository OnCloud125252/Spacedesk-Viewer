import type { InputEvent, TouchPhase } from '../shared/session-types';
import type { TouchMode } from '../shared/settings';
import type { Point } from './contain-fit';
import type { RemoteMouse } from './remote-mouse';
import { TAP_DRAG_DELAY, type TouchpadAction, TouchpadGestures } from './touchpad-gestures';
import { toWindowsWheelDelta } from './wheel-delta';

const PIXEL_MODE = 0;

export interface TouchControllerOptions {
  surface: HTMLElement;
  mouse: RemoteMouse;
  send(event: InputEvent): void;
  toRemotePoint(point: Point): Point;
  getRemotePixelsPerCssPixel(): number;
  getTouchMode(): TouchMode;
}

export function isTouch(event: PointerEvent): boolean {
  return event.pointerType === 'touch' || event.pointerType === 'pen';
}

/** Sends one finger as a remote touch, or uses the picture as a touchpad for the remote mouse. */
export class TouchController {
  readonly #options: TouchControllerOptions;
  readonly #gestures = new TouchpadGestures();
  #activeTouch: { pointerId: number; position: Point } | undefined;
  #clickTimer: number | undefined;
  #isEnabled = false;

  constructor(options: TouchControllerOptions) {
    this.#options = options;
    const { surface } = options;
    surface.addEventListener('pointerdown', (event) => this.#handleDown(event));
    surface.addEventListener('pointermove', (event) => this.#handleMove(event));
    surface.addEventListener('pointerup', (event) => this.#handleUp(event));
    surface.addEventListener('pointercancel', (event) => {
      if (isTouch(event)) this.release();
    });
  }

  setEnabled(isEnabled: boolean): void {
    this.#isEnabled = isEnabled;
    if (!isEnabled) this.release();
  }

  release(): void {
    this.#applyGesture(this.#gestures.cancel());
    // The last known position: a cancel event has no usable coordinates.
    if (this.#activeTouch) this.#sendTouch('up', this.#activeTouch.position);
    this.#activeTouch = undefined;
  }

  get #isTouchpad(): boolean {
    return this.#options.getTouchMode() === 'touchpad';
  }

  #handleDown(event: PointerEvent): void {
    if (!isTouch(event) || !this.#isEnabled) return;
    event.preventDefault();
    if (this.#isTouchpad) {
      const point = { x: event.clientX, y: event.clientY };
      this.#applyGesture(this.#gestures.down(event.pointerId, point, event.timeStamp));
    } else {
      if (this.#activeTouch) return;
      this.#activeTouch = { pointerId: event.pointerId, position: this.#toRemotePoint(event) };
      this.#sendTouch('down', this.#activeTouch.position);
    }
    this.#options.surface.setPointerCapture(event.pointerId);
  }

  #handleMove(event: PointerEvent): void {
    if (!isTouch(event) || !this.#isEnabled) return;
    if (this.#isTouchpad) {
      const point = { x: event.clientX, y: event.clientY };
      this.#applyGesture(this.#gestures.move(event.pointerId, point, event.timeStamp));
    } else if (this.#activeTouch?.pointerId === event.pointerId) {
      this.#activeTouch.position = this.#toRemotePoint(event);
      this.#sendTouch('move', this.#activeTouch.position);
    }
  }

  #handleUp(event: PointerEvent): void {
    if (!isTouch(event) || !this.#isEnabled) return;
    if (this.#isTouchpad) {
      this.#applyGesture(this.#gestures.up(event.pointerId, event.timeStamp));
    } else if (this.#activeTouch?.pointerId === event.pointerId) {
      this.#activeTouch = undefined;
      this.#sendTouch('up', this.#toRemotePoint(event));
    }
  }

  #applyGesture(actions: TouchpadAction[]): void {
    for (const action of actions) this.#applyAction(action);
    window.clearTimeout(this.#clickTimer);
    if (!this.#gestures.isClickUnfinished) return;
    this.#clickTimer = window.setTimeout(
      () => this.#applyGesture(this.#gestures.finishClick()),
      TAP_DRAG_DELAY,
    );
  }

  #applyAction(action: TouchpadAction): void {
    const { mouse, getRemotePixelsPerCssPixel } = this.#options;
    switch (action.type) {
      case 'move':
        mouse.move(action.deltaX, action.deltaY);
        break;
      case 'scroll': {
        // Fingers that move down pull the content down, which is a wheel turn up.
        const wheelDistance = -action.deltaY * getRemotePixelsPerCssPixel();
        mouse.scroll(toWindowsWheelDelta(wheelDistance, PIXEL_MODE));
        break;
      }
      case 'button':
        mouse.setButton(action.button, action.pressed);
        break;
    }
  }

  #toRemotePoint(event: PointerEvent): Point {
    return this.#options.toRemotePoint({ x: event.clientX, y: event.clientY });
  }

  #sendTouch(phase: TouchPhase, { x, y }: Point): void {
    this.#options.send({ type: 'touch', phase, x, y });
  }
}
