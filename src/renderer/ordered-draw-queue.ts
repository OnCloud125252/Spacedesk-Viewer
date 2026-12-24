export interface DrawSteps<Item, Picture> {
  decode(item: Item): Promise<Picture>;
  draw(item: Item, picture: Picture): void;
  dispose(picture: Picture): void;
  /** Runs exactly once for each batch, in arrival order. False when an item was not drawn. */
  finishBatch(allDrawn: boolean): void;
  reportError(error: unknown): void;
}

type DecodeResult<Picture> = { picture: Picture } | { error: unknown };

interface Slot<Item, Picture> {
  readonly item: Item;
  result?: DecodeResult<Picture>;
}

interface Batch<Item, Picture> {
  readonly slots: Slot<Item, Picture>[];
  readonly generation: number;
  finishedCount: number;
  allDrawn: boolean;
}

/** Decodes all items in parallel, but draws them and finishes their batches in arrival order. */
export class OrderedDrawQueue<Item, Picture> {
  readonly #steps: DrawSteps<Item, Picture>;
  readonly #batches: Batch<Item, Picture>[] = [];
  #generation = 0;

  constructor(steps: DrawSteps<Item, Picture>) {
    this.#steps = steps;
  }

  push(items: readonly Item[]): void {
    const batch: Batch<Item, Picture> = {
      slots: items.map((item) => ({ item })),
      generation: this.#generation,
      finishedCount: 0,
      allDrawn: true,
    };
    this.#batches.push(batch);
    for (const slot of batch.slots) this.#decode(slot);
    // A batch without items has no decoding that would finish it.
    if (batch.slots.length === 0) this.#drawDecodedSlots();
  }

  /** Batches that are still in the queue finish, but their items are no longer drawn. */
  discardPending(): void {
    this.#generation += 1;
  }

  async #decode(slot: Slot<Item, Picture>): Promise<void> {
    try {
      slot.result = { picture: await this.#steps.decode(slot.item) };
    } catch (error) {
      slot.result = { error };
    }
    this.#drawDecodedSlots();
  }

  #drawDecodedSlots(): void {
    for (let batch = this.#batches[0]; batch; batch = this.#batches[0]) {
      let slot = batch.slots[batch.finishedCount];
      while (slot?.result) {
        batch.finishedCount += 1;
        const isCurrent = batch.generation === this.#generation;
        if (!this.#drawSlot(slot.item, slot.result, isCurrent)) batch.allDrawn = false;
        slot = batch.slots[batch.finishedCount];
      }
      // The next item is still decoding.
      if (slot) return;
      this.#batches.shift();
      this.#steps.finishBatch(batch.allDrawn);
    }
  }

  /** Returns whether the picture is on the canvas. */
  #drawSlot(item: Item, result: DecodeResult<Picture>, isCurrent: boolean): boolean {
    if ('error' in result) {
      this.#steps.reportError(result.error);
      return false;
    }
    try {
      if (isCurrent) this.#steps.draw(item, result.picture);
      return isCurrent;
    } catch (error) {
      this.#steps.reportError(error);
      return false;
    } finally {
      this.#steps.dispose(result.picture);
    }
  }
}
