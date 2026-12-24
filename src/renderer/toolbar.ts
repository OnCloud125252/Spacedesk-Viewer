import { requireElement } from './elements';

const REVEAL_ZONE_HEIGHT = 48;
const INTRODUCTION_DURATION = 3000;
const POINTER_DURATION = 2000;
const LEAVE_DURATION = 400;
const TOUCH_DURATION = 4000;
const KEYBOARD_DURATION = 8000;

/** Opens near the top edge and always closes itself, because it covers the remote screen. */
export class Toolbar {
  readonly #container = requireElement('#session', HTMLElement);
  readonly #bar = requireElement('#toolbar', HTMLElement);
  readonly #handle = requireElement('#toolbar-handle', HTMLButtonElement);
  #closeTimer: number | undefined;
  #isPointerNear = false;

  constructor() {
    this.#container.addEventListener('pointermove', (event) => this.#handlePointerMove(event));
    this.#container.addEventListener('pointerdown', (event) => this.#handlePointerDown(event));
    this.#handle.addEventListener('click', () => this.#open(TOUCH_DURATION));
    this.#bar.addEventListener('focusin', (event) => {
      if (event.target instanceof Element && event.target.matches(':focus-visible')) {
        this.#open(KEYBOARD_DURATION);
      }
    });
    this.#bar.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.close();
      else this.#open(KEYBOARD_DURATION);
    });
  }

  introduce(): void {
    this.#open(INTRODUCTION_DURATION);
  }

  close(): void {
    window.clearTimeout(this.#closeTimer);
    this.#isPointerNear = false;
    delete this.#bar.dataset.open;
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && this.#bar.contains(activeElement)) {
      activeElement.blur();
    }
  }

  #open(duration: number): void {
    this.#bar.dataset.open = '';
    this.#closeAfter(duration);
  }

  #closeAfter(duration: number): void {
    window.clearTimeout(this.#closeTimer);
    this.#closeTimer = window.setTimeout(() => this.close(), duration);
  }

  #handlePointerMove(event: PointerEvent): void {
    // A pressed button means a drag on the remote screen, which must not open the toolbar.
    if (event.pointerType === 'touch' || event.buttons !== 0 || document.pointerLockElement) return;
    const isNear = event.clientY <= REVEAL_ZONE_HEIGHT || this.#containsTarget(event);
    if (isNear) this.#open(POINTER_DURATION);
    else if (this.#isPointerNear) this.#closeAfter(LEAVE_DURATION);
    this.#isPointerNear = isNear;
  }

  #handlePointerDown(event: PointerEvent): void {
    if (this.#containsTarget(event)) this.#open(TOUCH_DURATION);
    else this.close();
  }

  #containsTarget(event: Event): boolean {
    return event.target instanceof Node && this.#bar.contains(event.target);
  }
}
