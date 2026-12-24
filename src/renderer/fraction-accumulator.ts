/** Adds up fractional amounts and hands out whole ones, so that no part of a slow movement is lost. */
export class FractionAccumulator {
  #total = 0;

  add(amount: number): void {
    this.#total += amount;
  }

  takeInteger(): number {
    const integer = Math.trunc(this.#total);
    this.#total -= integer;
    // Math.trunc gives -0 for small negative totals.
    return integer === 0 ? 0 : integer;
  }

  reset(): void {
    this.#total = 0;
  }
}
