import { describe, expect, it } from 'vitest';
import { MAXIMUM_PAYLOAD_LENGTH } from '../../../src/main/protocol/constants.ts';
import {
  type Packet,
  PacketReader,
  ProtocolError,
} from '../../../src/main/protocol/packet-reader.ts';
import { createServerPacket } from '../../support/server-packets.ts';

function readAll(reader: PacketReader): Packet[] {
  const packets: Packet[] = [];
  for (let packet = reader.read(); packet; packet = reader.read()) packets.push(packet);
  return packets;
}

const FIRST = createServerPacket(2, { 8: 11 }, Buffer.from('first payload'));
const SECOND = createServerPacket(1);
const THIRD = createServerPacket(5, { 8: 33 }, Buffer.from('third'));
const STREAM = Buffer.concat([FIRST, SECOND, THIRD]);

describe('PacketReader', () => {
  it.each([1, 7, 127, 128, 129, 200, STREAM.length])('reads chunks of %i bytes', (chunkLength) => {
    const reader = new PacketReader();
    const packets: Packet[] = [];
    for (let offset = 0; offset < STREAM.length; offset += chunkLength) {
      reader.append(STREAM.subarray(offset, offset + chunkLength));
      packets.push(...readAll(reader));
    }
    expect(packets.map(({ type }) => type)).toEqual([2, 1, 5]);
    expect(packets.map(({ payload }) => payload.toString())).toEqual([
      'first payload',
      '',
      'third',
    ]);
    expect(packets.map(({ header }) => header.readInt32LE(8))).toEqual([11, 0, 33]);
  });

  it('waits for the complete header and payload', () => {
    const reader = new PacketReader();
    expect(reader.read()).toBeUndefined();
    reader.append(FIRST.subarray(0, 127));
    expect(reader.read()).toBeUndefined();
    reader.append(FIRST.subarray(127, FIRST.length - 1));
    expect(reader.read()).toBeUndefined();
    reader.append(FIRST.subarray(FIRST.length - 1));
    expect(reader.read()?.payload.toString()).toBe('first payload');
  });

  it('hands out payloads that own their memory', () => {
    const chunk = Buffer.from(FIRST);
    const reader = new PacketReader();
    reader.append(chunk);
    const payload = reader.read()?.payload;
    chunk.fill(0);
    expect(payload?.toString()).toBe('first payload');
    expect(payload?.buffer.byteLength).toBe(payload?.length);
  });

  it('accepts the largest payload length and rejects a larger one', () => {
    const header = createServerPacket(2);
    header.writeUInt32LE(MAXIMUM_PAYLOAD_LENGTH, 4);
    const acceptingReader = new PacketReader();
    acceptingReader.append(header);
    expect(acceptingReader.read()).toBeUndefined();

    const tooLong = Buffer.from(header);
    tooLong.writeUInt32LE(MAXIMUM_PAYLOAD_LENGTH + 1, 4);
    const rejectingReader = new PacketReader();
    rejectingReader.append(tooLong);
    expect(() => rejectingReader.read()).toThrow(ProtocolError);
  });

  it('copies each byte once when a payload arrives in many chunks', () => {
    const payload = Buffer.alloc(200_000, 7);
    const packet = createServerPacket(2, {}, payload);
    const reader = new PacketReader();
    let copiedLength = 0;
    for (const byte of packet) {
      const chunk = Buffer.from([byte]);
      const { copy } = chunk;
      chunk.copy = (...parameters) => {
        copiedLength += 1;
        return copy.apply(chunk, parameters);
      };
      reader.append(chunk);
      const result = reader.read();
      if (result) expect(result.payload.equals(payload)).toBe(true);
    }
    expect(copiedLength).toBe(packet.length);
  });
});
