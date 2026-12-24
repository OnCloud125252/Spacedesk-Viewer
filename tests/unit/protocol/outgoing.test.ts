import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  encodeDisconnect,
  encodeFlowControlAcknowledgement,
  encodeInput,
} from '../../../src/main/protocol/outgoing.ts';
import type { InputEvent } from '../../../src/shared/session-types.ts';
import { createServerPacket } from '../../support/server-packets.ts';

const SCREEN = { width: 1920, height: 1080 };

afterEach(() => {
  vi.useRealTimers();
});

describe('control packets', () => {
  it('are a header without payload', () => {
    expect(encodeFlowControlAcknowledgement()).toEqual(createServerPacket(7));
    expect(encodeDisconnect()).toEqual(createServerPacket(8));
  });
});

describe('encodeInput', () => {
  it.each<[InputEvent, Record<number, number>]>([
    [
      { type: 'mouse-move', deltaX: -3, deltaY: 40 },
      { 8: -3, 12: 40, 20: 1 },
    ],
    [{ type: 'mouse-button', button: 'left', pressed: true }, { 20: 2 }],
    [{ type: 'mouse-button', button: 'left', pressed: false }, { 20: 4 }],
    [{ type: 'mouse-button', button: 'right', pressed: true }, { 20: 8 }],
    [{ type: 'mouse-button', button: 'right', pressed: false }, { 20: 16 }],
    [{ type: 'mouse-button', button: 'middle', pressed: true }, { 20: 32 }],
    [{ type: 'mouse-button', button: 'middle', pressed: false }, { 20: 64 }],
    [
      { type: 'mouse-wheel', delta: -120 },
      { 16: -120, 20: 0x800 },
    ],
  ])('encodes mouse event %j', (event, fields) => {
    expect(encodeInput(event, SCREEN)).toEqual(createServerPacket(10, fields));
  });

  it.each([
    ['down', 3],
    ['move', 1],
    ['up', 5],
  ] as const)('encodes touch %s', (phase, flags) => {
    vi.useFakeTimers({ now: 2 ** 32 + 5000 });
    const packet = encodeInput({ type: 'touch', phase, x: 100, y: 200 }, SCREEN);
    expect(packet).toEqual(
      createServerPacket(12, { 8: 100, 12: 200, 16: 1920, 20: 1080, 24: flags, 28: 5000 }),
    );
  });

  it.each([
    ['KeyA', true, { 8: 0xff, 12: 0x1e, 16: 8 }],
    ['KeyA', false, { 8: 0xff, 12: 0x1e, 16: 10 }],
    ['ArrowUp', true, { 8: 0xff, 12: 0x48, 16: 9 }],
    ['ArrowUp', false, { 8: 0xff, 12: 0x48, 16: 11 }],
  ] as const)('encodes key %s with pressed %s', (code, pressed, fields) => {
    expect(encodeInput({ type: 'key', code, pressed }, SCREEN)).toEqual(
      createServerPacket(11, fields),
    );
  });

  it.each(['', 'Unidentified', 'constructor', 'Pause', 'ContextMenu'])(
    'ignores the unknown key code "%s"',
    (code) => {
      expect(encodeInput({ type: 'key', code, pressed: true }, SCREEN)).toBeUndefined();
    },
  );
});
