import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RemoteMouse } from '../../../src/renderer/remote-mouse';
import type { InputEvent } from '../../../src/shared/session-types';

let sent: InputEvent[];
let frameCallbacks: (() => void)[];
let mouse: RemoteMouse;

function runAnimationFrame(): void {
  for (const callback of frameCallbacks.splice(0)) callback();
}

beforeEach(() => {
  sent = [];
  frameCallbacks = [];
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frameCallbacks.push(callback));
  mouse = new RemoteMouse({
    send: (event) => sent.push(event),
    getRemotePixelsPerCssPixel: () => 1.5,
  });
});

afterEach(() => vi.unstubAllGlobals());

it('sends one scaled movement for each animation frame', () => {
  mouse.move(1, 0);
  mouse.move(2, -1);
  expect(sent).toEqual([]);
  runAnimationFrame();
  expect(sent).toEqual([{ type: 'mouse-move', deltaX: 4, deltaY: -1 }]);
  mouse.move(1, -1);
  runAnimationFrame();
  expect(sent[1]).toEqual({ type: 'mouse-move', deltaX: 2, deltaY: -2 });
});

it('sends waiting movement before a button and before the wheel', () => {
  mouse.move(2, 0);
  mouse.setButton('left', true);
  mouse.move(2, 0);
  mouse.scroll(120);
  runAnimationFrame();
  expect(sent).toEqual([
    { type: 'mouse-move', deltaX: 3, deltaY: 0 },
    { type: 'mouse-button', button: 'left', pressed: true },
    { type: 'mouse-move', deltaX: 3, deltaY: 0 },
    { type: 'mouse-wheel', delta: 120 },
  ]);
});

it('adds up small wheel steps', () => {
  mouse.scroll(0.5);
  mouse.scroll(0.75);
  expect(sent).toEqual([{ type: 'mouse-wheel', delta: 1 }]);
});

it('releases each pressed button once', () => {
  mouse.setButton('left', true);
  mouse.setButton('right', true);
  mouse.release();
  mouse.release();
  mouse.setButton('left', false);
  expect(sent.slice(2)).toEqual([
    { type: 'mouse-button', button: 'left', pressed: false },
    { type: 'mouse-button', button: 'right', pressed: false },
  ]);
});
