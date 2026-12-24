import { beforeEach, describe, expect, it } from 'vitest';
import { OrderedDrawQueue } from '../../../src/renderer/ordered-draw-queue';

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('OrderedDrawQueue', () => {
  let events: string[];
  let decoders: Map<string, PromiseWithResolvers<string>>;
  let drawError: Error | undefined;
  let queue: OrderedDrawQueue<string, string>;

  function push(...items: string[]): void {
    for (const item of items) {
      decoders.set(item, Promise.withResolvers());
      queue.push(item);
    }
  }

  beforeEach(() => {
    events = [];
    decoders = new Map();
    drawError = undefined;
    queue = new OrderedDrawQueue({
      decode: (item) => {
        const decoder = decoders.get(item);
        if (!decoder) throw new Error(`No decoder for ${item}`);
        return decoder.promise;
      },
      draw: (_item, picture) => {
        if (drawError) throw drawError;
        events.push(`draw ${picture}`);
      },
      dispose: (picture) => events.push(`dispose ${picture}`),
      acknowledge: () => events.push('acknowledge'),
      reportError: (error) => events.push(`error ${(error as Error).message}`),
    });
  });

  it('draws in arrival order when decoding ends in another order', async () => {
    push('a', 'b');
    decoders.get('b')?.resolve('B');
    await settle();
    expect(events).toEqual([]);
    decoders.get('a')?.resolve('A');
    await settle();
    expect(events).toEqual([
      'draw A',
      'dispose A',
      'acknowledge',
      'draw B',
      'dispose B',
      'acknowledge',
    ]);
  });

  it('acknowledges a tile that cannot be decoded and goes on', async () => {
    push('a', 'b');
    decoders.get('a')?.reject(new Error('broken'));
    decoders.get('b')?.resolve('B');
    await settle();
    expect(events).toEqual(['error broken', 'acknowledge', 'draw B', 'dispose B', 'acknowledge']);
  });

  it('acknowledges a tile whose decoder fails at once', async () => {
    queue.push('unknown');
    await settle();
    expect(events).toEqual(['error No decoder for unknown', 'acknowledge']);
  });

  it('disposes and acknowledges once when drawing fails', async () => {
    drawError = new Error('lost canvas');
    push('a');
    decoders.get('a')?.resolve('A');
    await settle();
    expect(events).toEqual(['dispose A', 'error lost canvas', 'acknowledge']);
  });

  it('acknowledges discarded tiles without drawing them, but draws later ones', async () => {
    push('old');
    queue.discardPending();
    push('new');
    decoders.get('new')?.resolve('NEW');
    decoders.get('old')?.resolve('OLD');
    await settle();
    expect(events).toEqual([
      'dispose OLD',
      'acknowledge',
      'draw NEW',
      'dispose NEW',
      'acknowledge',
    ]);
  });
});
