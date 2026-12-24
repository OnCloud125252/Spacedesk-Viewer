import type { InputEvent, MouseButton, TouchPhase } from '../shared/session-types';

const MOUSE_BUTTONS: readonly unknown[] = ['left', 'middle', 'right'] satisfies MouseButton[];
const TOUCH_PHASES: readonly unknown[] = ['down', 'move', 'up'] satisfies TouchPhase[];

function isInt32(value: unknown): value is number {
  return Number.isInteger(value) && Math.abs(value as number) <= 0x7fffffff;
}

/** Checks renderer data before it reaches the wire format, which cannot hold other values. */
export function parseInputEvent(value: unknown): InputEvent | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const event = value as Record<string, unknown>;
  const isValid = (() => {
    switch (event.type) {
      case 'mouse-move':
        return isInt32(event.deltaX) && isInt32(event.deltaY);
      case 'mouse-button':
        return MOUSE_BUTTONS.includes(event.button) && typeof event.pressed === 'boolean';
      case 'mouse-wheel':
        return isInt32(event.delta);
      case 'touch':
        return TOUCH_PHASES.includes(event.phase) && isInt32(event.x) && isInt32(event.y);
      case 'key':
        return typeof event.code === 'string' && typeof event.pressed === 'boolean';
      default:
        return false;
    }
  })();
  return isValid ? (value as InputEvent) : undefined;
}
