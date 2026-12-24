import { describe, expect, it } from 'vitest';
import { encodeIdentification } from '../../../src/main/protocol/identification.ts';

const IDENTIFICATION = {
  clientId: '01234567-89ab-cdef-0123-456789abcdef',
  deviceName: 'Büro 電腦',
  resolution: { width: 2560, height: 1440 },
  quality: 70,
  frameRate: 60,
} as const;

describe('encodeIdentification', () => {
  it('writes the exact layout and leaves all other bytes at zero', () => {
    const expected = Buffer.alloc(462);
    const values = {
      4: 334,
      8: 4,
      12: 8,
      20: 3,
      24: 3,
      28: 2,
      32: 70,
      36: 0x10003,
      44: 60 | (4 << 16),
      48: 1,
      52: 2560,
      88: 1440,
      128: 1,
    };
    for (const [offset, value] of Object.entries(values)) {
      expected.writeUInt32LE(value, Number(offset));
    }
    expected.write('{01234567-89ab-cdef-0123-456789abcdef}', 132, 'utf16le');
    expected.write('Büro 電腦', 208, 'utf16le');
    expect(encodeIdentification(IDENTIFICATION)).toEqual(expected);
  });

  it('truncates a long device name and keeps the terminator', () => {
    const packet = encodeIdentification({ ...IDENTIFICATION, deviceName: 'x'.repeat(500) });
    expect(packet).toHaveLength(462);
    expect(packet.toString('utf16le', 208)).toBe(`${'x'.repeat(126)}\0`);
  });
});
