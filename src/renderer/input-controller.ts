import type { InputEvent, MouseButton } from '../shared/session-types';
import type { TouchMode } from '../shared/settings';
import type { Point } from './contain-fit';
import { PressedKeys } from './pressed-keys';
import { RemoteMouse } from './remote-mouse';
import { isTouch, TouchController } from './touch-controller';
import { toWindowsWheelDelta } from './wheel-delta';

const MOUSE_BUTTONS: readonly (MouseButton | undefined)[] = ['left', 'middle', 'right'];

export interface InputControllerOptions {
  surface: HTMLElement;
  send(event: InputEvent): void;
  toRemotePoint(point: Point): Point;
  getRemotePixelsPerCssPixel(): number;
  getTouchMode(): TouchMode;
  onCaptureChange(isCaptured: boolean): void;
  onCaptureRefused(): void;
}

/** Sends the mouse and keyboard during pointer capture, and touch at any time. */
export class InputController {
  readonly #options: InputControllerOptions;
  readonly #mouse: RemoteMouse;
  readonly #touch: TouchController;
  readonly #pressedKeys = new PressedKeys(navigator.platform.startsWith('Mac'));
  #isEnabled = false;

  constructor(options: InputControllerOptions) {
    this.#options = options;
    this.#mouse = new RemoteMouse(options);
    this.#touch = new TouchController({ ...options, mouse: this.#mouse });
    const { surface } = options;
    surface.addEventListener('click', (event) => {
      if (!isTouch(event)) this.startCapture();
    });
    surface.addEventListener('mousemove', (event) => {
      if (this.isCaptured) this.#mouse.move(event.movementX, event.movementY);
    });
    surface.addEventListener('mousedown', (event) => this.#handleButton(event, true));
    surface.addEventListener('mouseup', (event) => this.#handleButton(event, false));
    surface.addEventListener('wheel', (event) => this.#handleWheel(event), { passive: false });

    // The capture phase comes before any focused button could react to the key.
    window.addEventListener('keydown', (event) => this.#handleKeyDown(event), { capture: true });
    window.addEventListener('keyup', (event) => this.#handleKeyUp(event), { capture: true });
    window.addEventListener('blur', () => this.#stop());
    document.addEventListener('pointerlockchange', () => this.#handleCaptureChange());
  }

  get isCaptured(): boolean {
    return document.pointerLockElement === this.#options.surface;
  }

  setEnabled(isEnabled: boolean): void {
    if (this.#isEnabled === isEnabled) return;
    this.#isEnabled = isEnabled;
    this.#touch.setEnabled(isEnabled);
    if (!isEnabled) this.#stop();
  }

  async startCapture(): Promise<void> {
    if (!this.#isEnabled || this.isCaptured) return;
    try {
      await this.#options.surface.requestPointerLock();
    } catch {
      // Chromium refuses a new capture for about a second after the user pressed Esc.
      this.#options.onCaptureRefused();
    }
  }

  #stop(): void {
    this.#releaseEverything();
    if (this.isCaptured) document.exitPointerLock();
  }

  #releaseEverything(): void {
    this.#touch.release();
    this.#mouse.release();
    this.#sendKeyReleases(this.#pressedKeys.releaseAll());
  }

  #handleCaptureChange(): void {
    // The connection can end between the request and the start of the capture.
    if (this.isCaptured && !this.#isEnabled) {
      document.exitPointerLock();
      return;
    }
    if (!this.isCaptured) this.#releaseEverything();
    this.#options.onCaptureChange(this.isCaptured);
  }

  #handleButton(event: MouseEvent, pressed: boolean): void {
    if (!this.isCaptured) return;
    event.preventDefault();
    const button = MOUSE_BUTTONS[event.button];
    if (button) this.#mouse.setButton(button, pressed);
  }

  #handleWheel(event: WheelEvent): void {
    event.preventDefault();
    if (this.isCaptured) this.#mouse.scroll(toWindowsWheelDelta(event.deltaY, event.deltaMode));
  }

  #handleKeyDown(event: KeyboardEvent): void {
    // F11 belongs to this window at all times, and Esc always gives the mouse back.
    if (event.code === 'F11' || !this.isCaptured) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.code === 'Escape') {
      this.#stop();
      return;
    }
    if (this.#pressedKeys.press(event.code, event.repeat)) {
      this.#options.send({ type: 'key', code: event.code, pressed: true });
    }
  }

  #handleKeyUp(event: KeyboardEvent): void {
    if (!this.isCaptured) return;
    event.preventDefault();
    event.stopPropagation();
    this.#sendKeyReleases(this.#pressedKeys.release(event.code));
  }

  #sendKeyReleases(codes: string[]): void {
    for (const code of codes) this.#options.send({ type: 'key', code, pressed: false });
  }
}
