import { describe, expect, it } from 'vitest';
import { PressedKeys } from '../../../src/renderer/pressed-keys';

describe('PressedKeys', () => {
  it('sends a press, its repeats and one release', () => {
    const keys = new PressedKeys(false);
    expect(keys.press('KeyA', false)).toBe(true);
    expect(keys.press('KeyA', true)).toBe(true);
    expect(keys.release('KeyA')).toEqual(['KeyA']);
    expect(keys.release('KeyA')).toEqual([]);
  });

  it('ignores a key that was already held when the capture started', () => {
    const keys = new PressedKeys(false);
    expect(keys.press('Enter', true)).toBe(false);
    expect(keys.release('Enter')).toEqual([]);
  });

  it('ignores keys without a code', () => {
    expect(new PressedKeys(false).press('', false)).toBe(false);
  });

  it('releases stuck keys, but not modifiers, when Meta goes up on macOS', () => {
    const keys = new PressedKeys(true);
    for (const code of ['MetaLeft', 'ShiftLeft', 'KeyC', 'KeyV']) keys.press(code, false);
    expect(keys.release('MetaLeft')).toEqual(['KeyC', 'KeyV', 'MetaLeft']);
    expect(keys.releaseAll()).toEqual(['ShiftLeft']);
  });

  it('releases only Meta on other systems', () => {
    const keys = new PressedKeys(false);
    keys.press('MetaLeft', false);
    keys.press('KeyC', false);
    expect(keys.release('MetaLeft')).toEqual(['MetaLeft']);
  });

  it('releases everything once', () => {
    const keys = new PressedKeys(false);
    keys.press('ControlLeft', false);
    keys.press('KeyS', false);
    expect(keys.releaseAll()).toEqual(['ControlLeft', 'KeyS']);
    expect(keys.releaseAll()).toEqual([]);
  });
});
