export interface DrawSteps<Item, Picture> {
  decode(item: Item): Promise<Picture>;
  draw(item: Item, picture: Picture): void;
  dispose(picture: Picture): void;
  /** Runs exactly once for each item, in arrival order, also when the item was not drawn. */
  acknowledge(): void;
  reportError(error: unknown): void;
}

type DecodeResult<Picture> = { picture: Picture } | { error: unknown };

/** Decodes in parallel, but draws and acknowledges in arrival order. */
export class OrderedDrawQueue<Item, Picture> {
  readonly #steps: DrawSteps<Item, Picture>;
  #lastItem: Promise<void> = Promise.resolve();
  #generation = 0;

  constructor(steps: DrawSteps<Item, Picture>) {
    this.#steps = steps;
  }

  push(item: Item): void {
    this.#lastItem = this.#process(item, this.#decode(item), this.#lastItem, this.#generation);
  }

  /** Items that are still in the queue are acknowledged, but no longer drawn. */
  discardPending(): void {
    this.#generation += 1;
  }

  // A failure is a value here: a rejection that waits for its turn would count as unhandled.
  async #decode(item: Item): Promise<DecodeResult<Picture>> {
    try {
      return { picture: await this.#steps.decode(item) };
    } catch (error) {
      return { error };
    }
  }

  async #process(
    item: Item,
    decoding: Promise<DecodeResult<Picture>>,
    previousItem: Promise<void>,
    generation: number,
  ): Promise<void> {
    await previousItem;
    const result = await decoding;
    try {
      if ('error' in result) throw result.error;
      try {
        if (generation === this.#generation) this.#steps.draw(item, result.picture);
      } finally {
        this.#steps.dispose(result.picture);
      }
    } catch (error) {
      this.#steps.reportError(error);
    } finally {
      this.#steps.acknowledge();
    }
  }
}
