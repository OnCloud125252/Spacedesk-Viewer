import { FRAGMENTS_PER_ACKNOWLEDGEMENT } from './protocol/constants.ts';

export interface FlowControlOptions {
  isPictureWanted: boolean;
  /** Milliseconds. An acknowledgement that is due waits at most this long for a wanted picture. */
  maximumHoldTime: number;
}

interface UnsettledTile {
  isFragment: boolean;
  isWaitingForRenderer: boolean;
}

/**
 * Decides when one connection writes an acknowledgement, which asks the driver for the next frame.
 * The driver reads an acknowledgement as "everything before it is drawn", so tiles settle strictly
 * in arrival order, also the ones that need no drawing.
 */
export class FlowControl {
  readonly #writeAcknowledgement: () => void;
  /** In arrival order. The first tile always waits for the renderer. */
  readonly #unsettledTiles: UnsettledTile[] = [];
  #settledFragmentCount = 0;
  #isPictureWanted: boolean;
  readonly #maximumHoldTime: number;
  #heldAcknowledgementCount = 0;
  #holdTimer: NodeJS.Timeout | undefined;

  constructor(
    writeAcknowledgement: () => void,
    { isPictureWanted, maximumHoldTime }: FlowControlOptions,
  ) {
    this.#writeAcknowledgement = writeAcknowledgement;
    this.#isPictureWanted = isPictureWanted;
    this.#maximumHoldTime = maximumHoldTime;
  }

  addSentTile(isFragment: boolean): void {
    this.#unsettledTiles.push({ isFragment, isWaitingForRenderer: true });
  }

  /** For a tile that needs no drawing, because it is broken or already on the canvas. */
  addSkippedTile(isFragment: boolean): void {
    if (this.#unsettledTiles.length === 0) this.#settle(isFragment);
    else this.#unsettledTiles.push({ isFragment, isWaitingForRenderer: false });
  }

  /** Call once for each sent tile, in the same order, after the renderer drew or dropped it. */
  settleSentTile(): void {
    const nextWaitingIndex = this.#unsettledTiles.findIndex(
      (tile, index) => index > 0 && tile.isWaitingForRenderer,
    );
    const settledTiles = this.#unsettledTiles.splice(
      0,
      nextWaitingIndex === -1 ? this.#unsettledTiles.length : nextWaitingIndex,
    );
    for (const tile of settledTiles) this.#settle(tile.isFragment);
  }

  /** Nobody looks at a picture that is not wanted, so the driver can send frames more slowly. */
  setPictureWanted(isWanted: boolean): void {
    this.#isPictureWanted = isWanted;
    if (isWanted) this.#writeHeldAcknowledgements();
  }

  /** Held acknowledgements belong to their connection, so they end with it. */
  close(): void {
    clearTimeout(this.#holdTimer);
    this.#holdTimer = undefined;
    this.#heldAcknowledgementCount = 0;
  }

  #settle(isFragment: boolean): void {
    if (isFragment) {
      this.#settledFragmentCount += 1;
      if (this.#settledFragmentCount < FRAGMENTS_PER_ACKNOWLEDGEMENT) return;
      this.#settledFragmentCount = 0;
    }
    if (this.#isPictureWanted) {
      this.#writeAcknowledgement();
      return;
    }
    this.#heldAcknowledgementCount += 1;
    this.#holdTimer ??= setTimeout(() => this.#writeHeldAcknowledgements(), this.#maximumHoldTime);
  }

  #writeHeldAcknowledgements(): void {
    clearTimeout(this.#holdTimer);
    this.#holdTimer = undefined;
    for (; this.#heldAcknowledgementCount > 0; this.#heldAcknowledgementCount--) {
      this.#writeAcknowledgement();
    }
  }
}
