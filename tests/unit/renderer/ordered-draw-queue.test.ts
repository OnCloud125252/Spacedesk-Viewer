import { beforeEach, describe, expect, it } from 'vitest';
import { OrderedDrawQueue } from '../../../src/renderer/ordered-draw-queue';

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('OrderedDrawQueue', () => {
  let events: string[];
  let decoders: Map<string, PromiseWithResolvers<string>>;
  let drawError: Error | undefined;
  let lostPictures: Set<string>;
  let queue: OrderedDrawQueue<string, string>;

  function push(...items: string[]): void {
    for (const item of items) decoders.set(item, Promise.withResolvers());
    queue.push(items);
  }

  function decode(item: string, picture = item.toUpperCase()): void {
    decoders.get(item)?.resolve(picture);
  }

  beforeEach(() => {
    events = [];
    decoders = new Map();
    drawError = undefined;
    lostPictures = new Set();
    queue = new OrderedDrawQueue({
      decode: (item) => {
        const decoder = decoders.get(item);
        if (!decoder) throw new Error(`No decoder for ${item}`);
        return decoder.promise;
      },
      draw: (_item, picture) => {
        if (drawError) throw drawError;
        const isDrawn = !lostPictures.has(picture);
        events.push(`${isDrawn ? 'draw' : 'lost'} ${picture}`);
        return isDrawn;
      },
      dispose: (picture) => events.push(`dispose ${picture}`),
      finishBatch: (allDrawn) => events.push(`finish ${allDrawn}`),
      reportError: (error) => events.push(`error ${(error as Error).message}`),
    });
  });

  it('draws in arrival order across batches when decoding ends in another order', async () => {
    push('a', 'b');
    push('c');
    decode('c');
    decode('b');
    await settle();
    expect(events).toEqual([]);
    decode('a');
    await settle();
    expect(events).toEqual([
      'draw A',
      'dispose A',
      'draw B',
      'dispose B',
      'finish true',
      'draw C',
      'dispose C',
      'finish true',
    ]);
  });

  it('finishes each batch once, as soon as its last item is drawn', async () => {
    push('a', 'b');
    push('c');
    decode('a');
    await settle();
    expect(events).toEqual(['draw A', 'dispose A']);
    decode('b');
    await settle();
    expect(events.filter((event) => event.startsWith('finish'))).toEqual(['finish true']);
  });

  it('finishes a batch as not drawn when a picture did not reach the canvas', async () => {
    push('a', 'b');
    push('c');
    lostPictures.add('A');
    decode('a');
    decode('b');
    decode('c');
    await settle();
    expect(events).toEqual([
      'lost A',
      'dispose A',
      'draw B',
      'dispose B',
      'finish false',
      'draw C',
      'dispose C',
      'finish true',
    ]);
  });

  it('reports a tile that cannot be decoded, draws the others, and finishes the batch', async () => {
    push('a', 'b');
    push('c');
    decoders.get('a')?.reject(new Error('broken'));
    decode('b');
    decode('c');
    await settle();
    expect(events).toEqual([
      'error broken',
      'draw B',
      'dispose B',
      'finish false',
      'draw C',
      'dispose C',
      'finish true',
    ]);
  });

  it('finishes a batch whose decoder fails at once', async () => {
    queue.push(['unknown']);
    await settle();
    expect(events).toEqual(['error No decoder for unknown', 'finish false']);
  });

  it('disposes the picture and finishes once when drawing fails', async () => {
    drawError = new Error('lost canvas');
    push('a');
    decode('a');
    await settle();
    expect(events).toEqual(['error lost canvas', 'dispose A', 'finish false']);
  });

  it('finishes discarded batches without drawing them, but draws later ones', async () => {
    push('old', 'older');
    queue.discardPending();
    push('new');
    decode('new');
    decode('older');
    decode('old');
    await settle();
    expect(events).toEqual([
      'dispose OLD',
      'dispose OLDER',
      'finish false',
      'draw NEW',
      'dispose NEW',
      'finish true',
    ]);
  });

  it('disposes each decoded picture exactly once', async () => {
    drawError = new Error('lost canvas');
    push('a', 'b');
    queue.discardPending();
    push('c');
    for (const item of ['a', 'b', 'c']) decode(item);
    await settle();
    const disposed = events.filter((event) => event.startsWith('dispose'));
    expect(disposed).toEqual(['dispose A', 'dispose B', 'dispose C']);
  });
});
