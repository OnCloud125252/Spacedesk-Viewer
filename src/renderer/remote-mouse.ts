import type { InputEvent, MouseButton } from '../shared/session-types';
import { FractionAccumulator } from './fraction-accumulator';

export interface RemoteMouseOptions {
  send(event: InputEvent): void;
  getRemotePixelsPerCssPixel(): number;
}

/** Sends at most one movement for each animation frame, and never leaves a button pressed. */
export class RemoteMouse {
  readonly #options: RemoteMouseOptions;
  readonly #movementX = new FractionAccumulator();
  readonly #movementY = new FractionAccumulator();
  readonly #wheel = new FractionAccumulator();
  readonly #pressedButtons = new Set<MouseButton>();
  #isMovementScheduled = false;

  constructor(options: RemoteMouseOptions) {
    this.#options = options;
  }

  /** Takes a distance in CSS pixels. */
  move(deltaX: number, deltaY: number): void {
    const scale = this.#options.getRemotePixelsPerCssPixel();
    this.#movementX.add(deltaX * scale);
    this.#movementY.add(deltaY * scale);
    if (this.#isMovementScheduled) return;
    this.#isMovementScheduled = true;
    requestAnimationFrame(() => {
      this.#isMovementScheduled = false;
      this.#flushMovement();
    });
  }

  setButton(button: MouseButton, pressed: boolean): void {
    if (this.#pressedButtons.has(button) === pressed) return;
    if (pressed) this.#pressedButtons.add(button);
    else this.#pressedButtons.delete(button);
    this.#flushMovement();
    this.#options.send({ type: 'mouse-button', button, pressed });
  }

  /** Takes Windows wheel units, which can be fractions. */
  scroll(windowsDelta: number): void {
    this.#wheel.add(windowsDelta);
    const delta = this.#wheel.takeInteger();
    if (delta === 0) return;
    this.#flushMovement();
    this.#options.send({ type: 'mouse-wheel', delta });
  }

  release(): void {
    this.#flushMovement();
    for (const button of [...this.#pressedButtons]) this.setButton(button, false);
    this.#movementX.reset();
    this.#movementY.reset();
    this.#wheel.reset();
  }

  #flushMovement(): void {
    const deltaX = this.#movementX.takeInteger();
    const deltaY = this.#movementY.takeInteger();
    if (deltaX !== 0 || deltaY !== 0) this.#options.send({ type: 'mouse-move', deltaX, deltaY });
  }
}
