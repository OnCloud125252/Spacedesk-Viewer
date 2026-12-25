const MODIFIER_CODE = /^(Shift|Control|Alt|Meta)(Left|Right)$/;
const META_CODE = /^Meta(Left|Right)$/;

export interface KeyChange {
  code: string;
  pressed: boolean;
}

function fullStroke(code: string): KeyChange[] {
  return [
    { code, pressed: true },
    { code, pressed: false },
  ];
}

function toReleases(codes: string[]): KeyChange[] {
  return codes.map((code) => ({ code, pressed: false }));
}

/**
 * Turns key events into the changes to send, and evens out what the systems report differently.
 * It remembers which keys are down on the remote PC, so that each one is released again.
 */
export class PressedKeys {
  readonly #codes = new Set<string>();
  readonly #isMac: boolean;

  constructor({ isMac }: { isMac: boolean }) {
    this.#isMac = isMac;
  }

  keyDown(code: string, isRepeat: boolean): KeyChange[] {
    if (code === '') return [];
    if (this.#isMacCapsLock(code)) return fullStroke(code);
    // A repeat of an unknown key belongs to a press from before the capture started.
    if (isRepeat && !this.#codes.has(code)) return [];
    this.#codes.add(code);
    return [{ code, pressed: true }];
  }

  keyUp(code: string): KeyChange[] {
    if (this.#isMacCapsLock(code)) return fullStroke(code);
    // Windows reports only the release of Print Screen.
    if (code === 'PrintScreen' && !this.#codes.has(code)) return fullStroke(code);
    const released = this.#codes.has(code) ? [code] : [];
    // macOS does not report the release of other keys while Meta is held, even when Meta went down
    // before the capture started.
    if (this.#isMac && META_CODE.test(code)) {
      const stuckCodes = [...this.#codes].filter((pressed) => !MODIFIER_CODE.test(pressed));
      released.unshift(...stuckCodes);
    }
    for (const releasedCode of released) this.#codes.delete(releasedCode);
    return toReleases(released);
  }

  releaseAll(): KeyChange[] {
    // Modifiers went down first, so they go up last.
    const released = [...this.#codes].reverse();
    this.#codes.clear();
    return toReleases(released);
  }

  // macOS reports the state of the lock: down when it turns on, up when it turns off.
  #isMacCapsLock(code: string): boolean {
    return this.#isMac && code === 'CapsLock';
  }
}
