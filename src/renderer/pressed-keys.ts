const MODIFIER_CODE = /^(Shift|Control|Alt|Meta)(Left|Right)$/;
const META_CODE = /^Meta(Left|Right)$/;

/** Remembers which keys are down on the remote PC, so that each one is released again. */
export class PressedKeys {
  readonly #codes = new Set<string>();
  readonly #losesKeyUpDuringMeta: boolean;

  /** macOS does not report the release of other keys while Meta is held. */
  constructor(losesKeyUpDuringMeta: boolean) {
    this.#losesKeyUpDuringMeta = losesKeyUpDuringMeta;
  }

  /** Returns whether the press must be sent. */
  press(code: string, isRepeat: boolean): boolean {
    if (code === '') return false;
    // A repeat of an unknown key belongs to a press from before the capture started.
    if (isRepeat && !this.#codes.has(code)) return false;
    this.#codes.add(code);
    return true;
  }

  /** Returns the codes to release, in order. */
  release(code: string): string[] {
    if (!this.#codes.has(code)) return [];
    const released = [code];
    if (this.#losesKeyUpDuringMeta && META_CODE.test(code)) {
      const stuckCodes = [...this.#codes].filter((pressed) => !MODIFIER_CODE.test(pressed));
      released.unshift(...stuckCodes);
    }
    for (const releasedCode of released) this.#codes.delete(releasedCode);
    return released;
  }

  releaseAll(): string[] {
    const released = [...this.#codes];
    this.#codes.clear();
    return released;
  }
}
