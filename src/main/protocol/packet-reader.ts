import { HEADER_LENGTH, MAXIMUM_PAYLOAD_LENGTH } from './constants.ts';

export interface Packet {
  type: number;
  header: Buffer;
  payload: Buffer;
}

export class ProtocolError extends Error {
  override name = 'ProtocolError';
}

/** Splits a TCP byte stream into packets. */
export class PacketReader {
  #chunks: Buffer[] = [];
  #availableLength = 0;
  #header: Buffer | undefined;

  append(chunk: Buffer): void {
    this.#chunks.push(chunk);
    this.#availableLength += chunk.length;
  }

  /** Returns the next complete packet, or `undefined` until more data arrives. */
  read(): Packet | undefined {
    this.#header ??= this.#take(HEADER_LENGTH);
    if (!this.#header) return undefined;

    const payloadLength = this.#header.readUInt32LE(4);
    if (payloadLength > MAXIMUM_PAYLOAD_LENGTH) {
      throw new ProtocolError(`Payload of ${payloadLength} bytes is too large`);
    }
    const payload = this.#take(payloadLength);
    if (!payload) return undefined;

    const header = this.#header;
    this.#header = undefined;
    return { type: header.readUInt32LE(0), header, payload };
  }

  #take(length: number): Buffer | undefined {
    if (this.#availableLength < length) return undefined;
    // Buffer.alloc never uses the shared pool. IPC clones the whole memory block behind a view,
    // so a pooled payload would also send unrelated bytes to the renderer.
    const result = Buffer.alloc(length);
    let filledLength = 0;
    let usedChunkCount = 0;
    for (const chunk of this.#chunks) {
      if (filledLength === length) break;
      const copiedLength = chunk.copy(result, filledLength);
      filledLength += copiedLength;
      if (copiedLength < chunk.length) {
        this.#chunks[usedChunkCount] = chunk.subarray(copiedLength);
        break;
      }
      usedChunkCount += 1;
    }
    this.#chunks.splice(0, usedChunkCount);
    this.#availableLength -= length;
    return result;
  }
}
