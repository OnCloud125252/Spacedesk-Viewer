import { requireElement } from './elements';

const REVEAL_ZONE_HEIGHT = 48;
const INTRODUCTION_DURATION = 3000;
const POINTER_DURATION = 2000;
const LEAVE_DURATION = 400;
const TOUCH_DURATION = 4000;

/** Opens near the top edge and closes itself when unused, because it covers the remote screen. */
export class Toolbar {
  readonly #container = requireElement('#session', HTMLElement);
  readonly #bar = requireElement('#toolbar', HTMLElement);
  readonly #handle = requireElement('#toolbar-handle', HTMLButtonElement);
  #closeTimer: number | undefined;
  #isPointerNear = false;
  #isPointerOver = false;

  constructor() {
    this.#container.addEventListener('pointermove', (event) => this.#handlePointerMove(event));
    this.#container.addEventListener('pointerdown', (event) => this.#handlePointerDown(event));
    this.#handle.addEventListener('click', () => this.#open(TOUCH_DURATION));
    // The toolbar can open under a pointer that rests, which causes no movement event.
    this.#bar.addEventListener('pointerenter', (event) => {
      this.#isPointerOver = event.pointerType !== 'touch';
    });
    this.#bar.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'touch') return;
      this.#isPointerOver = false;
      this.#closeAfter(POINTER_DURATION);
    });
    this.#bar.addEventListener('focusin', () => {
      if (this.#hasKeyboardFocus) this.#open(POINTER_DURATION);
    });
    this.#bar.addEventListener('focusout', () => this.#closeAfter(POINTER_DURATION));
    this.#bar.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.close();
    });
  }

  introduce(): void {
    this.#open(INTRODUCTION_DURATION);
  }

  close(): void {
    window.clearTimeout(this.#closeTimer);
    this.#isPointerNear = false;
    this.#isPointerOver = false;
    delete this.#bar.dataset.open;
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && this.#bar.contains(activeElement)) {
      activeElement.blur();
    }
  }

  // A mouse click also leaves the focus on a button, but that must not keep the toolbar open.
  get #hasKeyboardFocus(): boolean {
    return this.#bar.querySelector(':focus-visible') !== null;
  }

  #open(duration: number): void {
    this.#bar.dataset.open = '';
    this.#closeAfter(duration);
  }

  #closeAfter(duration: number): void {
    window.clearTimeout(this.#closeTimer);
    this.#closeTimer = window.setTimeout(() => {
      if (!this.#isPointerOver && !this.#hasKeyboardFocus) this.close();
    }, duration);
  }

  #handlePointerMove(event: PointerEvent): void {
    // A pressed button means a drag on the remote screen, which must not open the toolbar.
    if (event.pointerType === 'touch' || event.buttons !== 0 || document.pointerLockElement) return;
    this.#isPointerOver = this.#containsTarget(event);
    const isNear = event.clientY <= REVEAL_ZONE_HEIGHT || this.#isPointerOver;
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
