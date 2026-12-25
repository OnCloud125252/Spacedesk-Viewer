import { describe, expect, it } from 'vitest';
import { PressedKeys } from '../../../src/renderer/pressed-keys';

const press = (code: string) => ({ code, pressed: true });
const release = (code: string) => ({ code, pressed: false });

describe('PressedKeys', () => {
  it('sends a press, its repeats and one release', () => {
    const keys = new PressedKeys({ isMac: false });
    expect(keys.keyDown('KeyA', false)).toEqual([press('KeyA')]);
    expect(keys.keyDown('KeyA', true)).toEqual([press('KeyA')]);
    expect(keys.keyUp('KeyA')).toEqual([release('KeyA')]);
    expect(keys.keyUp('KeyA')).toEqual([]);
  });

  it('ignores a key that was already held when the capture started', () => {
    const keys = new PressedKeys({ isMac: false });
    expect(keys.keyDown('Enter', true)).toEqual([]);
    expect(keys.keyUp('Enter')).toEqual([]);
  });

  it('ignores keys without a code', () => {
    const keys = new PressedKeys({ isMac: false });
    expect(keys.keyDown('', false)).toEqual([]);
    expect(keys.keyUp('')).toEqual([]);
  });

  it('releases stuck keys, but not modifiers, when Meta goes up on macOS', () => {
    const keys = new PressedKeys({ isMac: true });
    for (const code of ['MetaLeft', 'ShiftLeft', 'KeyC', 'KeyV']) keys.keyDown(code, false);
    expect(keys.keyUp('MetaLeft')).toEqual([release('KeyC'), release('KeyV'), release('MetaLeft')]);
    expect(keys.releaseAll()).toEqual([release('ShiftLeft')]);
  });

  it('releases stuck keys on macOS when Meta was held before the capture started', () => {
    const keys = new PressedKeys({ isMac: true });
    keys.keyDown('KeyC', false);
    expect(keys.keyUp('MetaLeft')).toEqual([release('KeyC')]);
  });

  it('releases only Meta on other systems', () => {
    const keys = new PressedKeys({ isMac: false });
    keys.keyDown('MetaLeft', false);
    keys.keyDown('KeyC', false);
    expect(keys.keyUp('MetaLeft')).toEqual([release('MetaLeft')]);
  });

  it('releases everything once, and modifiers after the keys that they modify', () => {
    const keys = new PressedKeys({ isMac: false });
    keys.keyDown('ControlLeft', false);
    keys.keyDown('KeyS', false);
    expect(keys.releaseAll()).toEqual([release('KeyS'), release('ControlLeft')]);
    expect(keys.releaseAll()).toEqual([]);
  });

  it('sends a full Caps Lock stroke for each change on macOS, and never holds it', () => {
    const keys = new PressedKeys({ isMac: true });
    const stroke = [press('CapsLock'), release('CapsLock')];
    expect(keys.keyDown('CapsLock', false)).toEqual(stroke);
    expect(keys.releaseAll()).toEqual([]);
    expect(keys.keyUp('CapsLock')).toEqual(stroke);
    expect(keys.releaseAll()).toEqual([]);
  });

  it('sends Caps Lock like any other key on other systems', () => {
    const keys = new PressedKeys({ isMac: false });
    expect(keys.keyDown('CapsLock', false)).toEqual([press('CapsLock')]);
    expect(keys.keyUp('CapsLock')).toEqual([release('CapsLock')]);
    expect(keys.keyUp('CapsLock')).toEqual([]);
  });

  it('adds the missing press of Print Screen on Windows', () => {
    const keys = new PressedKeys({ isMac: false });
    expect(keys.keyUp('PrintScreen')).toEqual([press('PrintScreen'), release('PrintScreen')]);
  });

  it('does not press Print Screen twice when the system reports both events', () => {
    const keys = new PressedKeys({ isMac: false });
    expect(keys.keyDown('PrintScreen', false)).toEqual([press('PrintScreen')]);
    expect(keys.keyUp('PrintScreen')).toEqual([release('PrintScreen')]);
  });
});
