import { powerSaveBlocker } from 'electron';

export class SleepBlocker {
  #blockerId: number | undefined;

  update(shouldBlock: boolean): void {
    if (shouldBlock && this.#blockerId === undefined) {
      this.#blockerId = powerSaveBlocker.start('prevent-display-sleep');
    } else if (!shouldBlock && this.#blockerId !== undefined) {
      powerSaveBlocker.stop(this.#blockerId);
      this.#blockerId = undefined;
    }
  }
}
