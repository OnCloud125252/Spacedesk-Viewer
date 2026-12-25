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
  Backslash Comma Period Slash Space CapsLock NumLock ScrollLock IntlBackslash PrintScreen
  ShiftLeft ShiftRight ControlLeft ControlRight AltLeft AltRight MetaLeft MetaRight
  Insert Delete Home End PageUp PageDown ArrowUp ArrowDown ArrowLeft ArrowRight
  NumpadMultiply NumpadSubtract NumpadAdd NumpadDecimal NumpadDivide NumpadEnter`.split(/\s+/);

describe('KEY_MAPPINGS', () => {
  it('covers every US key that the driver handles correctly', () => {
    const expected = [...LETTERS, ...DIGITS, ...NUMPAD_DIGITS, ...FUNCTION_KEYS, ...OTHER_KEYS];
    expect([...KEY_MAPPINGS.keys()].sort()).toEqual(expected.sort());
  });

  it('gives each key its own scan code', () => {
    const scanCodes = [...KEY_MAPPINGS.values()].map(
      ({ scanCode, extended }) => `${extended}-${scanCode}`,
    );
    expect(new Set(scanCodes).size).toBe(KEY_MAPPINGS.size);
  });

  it.each([
    ['Enter', 0x1c, false],
    ['NumpadEnter', 0x1c, true],
    ['ShiftLeft', 0x2a, false],
    ['ShiftRight', 0x36, false],
    ['ControlRight', 0x1d, true],
    ['AltRight', 0x38, true],
    ['Slash', 0x35, false],
    ['NumpadDivide', 0x35, true],
    ['Numpad7', 0x47, false],
    ['Home', 0x47, true],
    ['NumLock', 0x45, false],
    ['IntlBackslash', 0x56, false],
    ['MetaLeft', 0x5b, true],
    ['F12', 0x58, false],
    ['F24', 0x76, false],
  ])('maps %s', (code, scanCode, extended) => {
    expect(KEY_MAPPINGS.get(code)).toEqual({ scanCode, extended });
  });
});
