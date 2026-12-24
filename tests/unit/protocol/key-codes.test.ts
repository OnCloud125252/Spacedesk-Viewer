import { describe, expect, it } from 'vitest';
import { KEY_MAPPINGS } from '../../../src/main/protocol/key-codes.ts';

function range(length: number, toCode: (index: number) => string): string[] {
  return Array.from({ length }, (_, index) => toCode(index));
}

const LETTERS = range(26, (index) => `Key${String.fromCharCode(65 + index)}`);
const DIGITS = range(10, (index) => `Digit${index}`);
const NUMPAD_DIGITS = range(10, (index) => `Numpad${index}`);
const FUNCTION_KEYS = range(24, (index) => `F${index + 1}`);
const OTHER_KEYS =
  `Escape Minus Equal Backspace Tab BracketLeft BracketRight Enter Semicolon Quote Backquote
  Backslash Comma Period Slash Space CapsLock NumLock ScrollLock IntlBackslash PrintScreen Pause
  ShiftLeft ShiftRight ControlLeft ControlRight AltLeft AltRight MetaLeft MetaRight ContextMenu
  Insert Delete Home End PageUp PageDown ArrowUp ArrowDown ArrowLeft ArrowRight
  NumpadMultiply NumpadSubtract NumpadAdd NumpadDecimal NumpadDivide NumpadEnter`.split(/\s+/);

describe('KEY_MAPPINGS', () => {
  it('covers exactly the keys of a full US keyboard', () => {
    const expected = [...LETTERS, ...DIGITS, ...NUMPAD_DIGITS, ...FUNCTION_KEYS, ...OTHER_KEYS];
    expect([...KEY_MAPPINGS.keys()].sort()).toEqual(expected.sort());
  });

  it('gives each key its own scan code', () => {
    const scanCodes = [...KEY_MAPPINGS.values()].map(
      ({ scanCode, extended }) => `${extended}-${scanCode}`,
    );
    expect(new Set(scanCodes).size).toBe(KEY_MAPPINGS.size);
  });

  it('uses the Windows virtual keys for letters, digits and function keys', () => {
    const virtualKeys = (codes: string[]) =>
      codes.map((code) => KEY_MAPPINGS.get(code)?.virtualKey);
    expect(virtualKeys(LETTERS)).toEqual(LETTERS.map((_, index) => 0x41 + index));
    expect(virtualKeys(DIGITS)).toEqual(DIGITS.map((_, index) => 0x30 + index));
    expect(virtualKeys(NUMPAD_DIGITS)).toEqual(NUMPAD_DIGITS.map((_, index) => 0x60 + index));
    expect(virtualKeys(FUNCTION_KEYS)).toEqual(FUNCTION_KEYS.map((_, index) => 0x70 + index));
  });

  it.each([
    ['Enter', 0x0d, 0x1c, false],
    ['NumpadEnter', 0x0d, 0x1c, true],
    ['ShiftLeft', 0xa0, 0x2a, false],
    ['ShiftRight', 0xa1, 0x36, false],
    ['ControlRight', 0xa3, 0x1d, true],
    ['AltRight', 0xa5, 0x38, true],
    ['Slash', 0xbf, 0x35, false],
    ['NumpadDivide', 0x6f, 0x35, true],
    ['Numpad7', 0x67, 0x47, false],
    ['Home', 0x24, 0x47, true],
    ['NumLock', 0x90, 0x45, false],
    ['Pause', 0x13, 0x45, true],
    ['IntlBackslash', 0xe2, 0x56, false],
    ['MetaLeft', 0x5b, 0x5b, true],
    ['F12', 0x7b, 0x58, false],
    ['F24', 0x87, 0x76, false],
  ])('maps %s', (code, virtualKey, scanCode, extended) => {
    expect(KEY_MAPPINGS.get(code)).toEqual({ virtualKey, scanCode, extended });
  });
});
