export type Color = readonly [red: number, green: number, blue: number];

const BLOCK_SIZE = 8;
const COMPONENT_IDS = [1, 2, 3];
// A flat block has only a DC coefficient, which is 8 times the sample value. A quantization step
// of 8 stores the sample value itself.
const QUANTIZATION_STEP = 8;
// Differences between two 8-bit samples need 0 to 8 bits. Each size is its own 4-bit code.
const DIFFERENCE_SIZES = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const DIFFERENCE_SIZE_CODE_LENGTH = 4;

class BitWriter {
  readonly #bytes: number[] = [];
  #pendingBits = 0;
  #pendingBitCount = 0;

  write(value: number, bitCount: number): void {
    this.#pendingBits = (this.#pendingBits << bitCount) | value;
    this.#pendingBitCount += bitCount;
    while (this.#pendingBitCount >= 8) {
      this.#pendingBitCount -= 8;
      const byte = (this.#pendingBits >> this.#pendingBitCount) & 0xff;
      this.#bytes.push(byte);
      // JPEG reserves 0xFF for markers, so a data byte with this value needs a zero after it.
      if (byte === 0xff) this.#bytes.push(0);
    }
    this.#pendingBits &= (1 << this.#pendingBitCount) - 1;
  }

  finish(): Buffer {
    if (this.#pendingBitCount > 0) {
      const paddingLength = 8 - this.#pendingBitCount;
      this.write((1 << paddingLength) - 1, paddingLength);
    }
    return Buffer.from(this.#bytes);
  }
}

function toComponents([red, green, blue]: Color): number[] {
  return [
    0.299 * red + 0.587 * green + 0.114 * blue,
    128 - 0.168736 * red - 0.331264 * green + 0.5 * blue,
    128 + 0.5 * red - 0.418688 * green - 0.081312 * blue,
  ].map((value) => Math.min(255, Math.round(value)));
}

function createSegment(marker: number, content: readonly number[]): Buffer {
  const segment = Buffer.from([0xff, marker, 0, 0, ...content]);
  segment.writeUInt16BE(content.length + 2, 2);
  return segment;
}

function createHuffmanTable(id: number, codeLength: number, symbols: readonly number[]): Buffer {
  const codeCounts = Array.from({ length: 16 }, (_, index) =>
    index === codeLength - 1 ? symbols.length : 0,
  );
  return createSegment(0xc4, [id, ...codeCounts, ...symbols]);
}

function encodeBlocks(width: number, height: number, left: Color, right: Color): Buffer {
  const writer = new BitWriter();
  const columnCount = Math.ceil(width / BLOCK_SIZE);
  const rowCount = Math.ceil(height / BLOCK_SIZE);
  const leftComponents = toComponents(left);
  const rightComponents = toComponents(right);
  let previousComponents = COMPONENT_IDS.map(() => 128);

  for (let block = 0; block < columnCount * rowCount; block++) {
    const isLeft = block % columnCount < columnCount / 2;
    const components = isLeft ? leftComponents : rightComponents;
    for (const [index, component] of components.entries()) {
      const difference = component - (previousComponents[index] as number);
      const size = 32 - Math.clz32(Math.abs(difference));
      writer.write(size, DIFFERENCE_SIZE_CODE_LENGTH);
      writer.write(difference < 0 ? difference + (1 << size) - 1 : difference, size);
      writer.write(0, 1); // End of block: no AC coefficients
    }
    previousComponents = components;
  }
  return writer.finish();
}

/** Encodes a baseline JPEG with a flat left half and a flat right half, for any size. */
export function encodeTwoColorJpeg(
  width: number,
  height: number,
  left: Color,
  right: Color,
): Buffer {
  const quantizationTable = new Array<number>(BLOCK_SIZE * BLOCK_SIZE).fill(QUANTIZATION_STEP);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    createSegment(0xdb, [0, ...quantizationTable]),
    createSegment(0xc0, [
      8, // Bits per sample
      height >> 8,
      height & 0xff,
      width >> 8,
      width & 0xff,
      COMPONENT_IDS.length,
      ...COMPONENT_IDS.flatMap((id) => [id, 0x11, 0]),
    ]),
    createHuffmanTable(0x00, DIFFERENCE_SIZE_CODE_LENGTH, DIFFERENCE_SIZES),
    createHuffmanTable(0x10, 1, [0]),
    createSegment(0xda, [
      COMPONENT_IDS.length,
      ...COMPONENT_IDS.flatMap((id) => [id, 0]),
      0,
      63,
      0,
    ]),
    encodeBlocks(width, height, left, right),
    Buffer.from([0xff, 0xd9]),
  ]);
}
