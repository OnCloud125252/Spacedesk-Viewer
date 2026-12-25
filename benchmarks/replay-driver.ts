import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';
import { DRIVER_PORT, HEADER_LENGTH, PACKET_TYPES } from '../src/main/protocol/constants.ts';
import { createServerPacket } from '../tests/support/server-packets.ts';

// Like the real driver. Without pings, the viewer reconnects after 30 seconds.
const PING_INTERVAL = 7_000;

/** One frame is the packets of four fragments. */
export type Frame = Buffer;

export interface ReplayStatistics {
  frames: number;
  seconds: number;
  /** Milliseconds from the send of a frame to its acknowledgement. */
  latencies: number[];
}

/** Plays prepared frames like the real driver: the next frame waits for the acknowledgement. */
export class ReplayDriver {
  readonly #server = createServer((socket) => this.#accept(socket));
  #socket: Socket | undefined;
  #frames: Frame[] = [];
  #interval = 0;
  #nextIndex = 0;
  #sendTime = 0;
  #isAwaitingAcknowledgement = false;
  #timer: NodeJS.Timeout | undefined;
  #startTime = 0;
  #latencies: number[] = [];
  #onIdentified: (() => void) | undefined;

  async start(): Promise<void> {
    this.#server.listen(DRIVER_PORT, '127.0.0.1');
    await once(this.#server, 'listening');
  }

  async stop(): Promise<void> {
    this.pause();
    const closed = once(this.#server, 'close');
    this.#server.close();
    this.#socket?.destroy();
    await closed;
  }

  identified(): Promise<void> {
    return new Promise((resolve) => {
      this.#onIdentified = resolve;
    });
  }

  /** `framesPerSecond` 0 sends each frame as soon as the last one is acknowledged. */
  play(frames: Frame[], framesPerSecond: number): void {
    this.pause();
    this.#frames = frames;
    this.#interval = framesPerSecond === 0 ? 0 : 1000 / framesPerSecond;
    this.#startTime = performance.now();
    this.#latencies = [];
    if (!this.#isAwaitingAcknowledgement) this.#send();
  }

  pause(): void {
    clearTimeout(this.#timer);
    this.#frames = [];
  }

  statistics(): ReplayStatistics {
    return {
      frames: this.#latencies.length,
      seconds: (performance.now() - this.#startTime) / 1000,
      latencies: this.#latencies,
    };
  }

  #accept(socket: Socket): void {
    this.#socket = socket;
    this.#isAwaitingAcknowledgement = false;
    socket.setNoDelay(true);
    socket.on('error', () => {});
    const ping = setInterval(
      () => socket.write(createServerPacket(PACKET_TYPES.ping)),
      PING_INTERVAL,
    );
    socket.on('close', () => clearInterval(ping));
    let pending = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      pending = Buffer.concat([pending, chunk as Buffer]);
      while (pending.length >= HEADER_LENGTH) {
        const length = HEADER_LENGTH + pending.readUInt32LE(4);
        if (pending.length < length) return;
        const type = pending.readUInt32LE(0);
        pending = pending.subarray(length);
        if (type === PACKET_TYPES.identification) this.#identify(socket);
        if (type === PACKET_TYPES.flowControlAcknowledgement) this.#acknowledge();
      }
    });
  }

  #identify(socket: Socket): void {
    socket.write(createServerPacket(PACKET_TYPES.visibility, { 8: 1 }));
    this.#onIdentified?.();
  }

  #acknowledge(): void {
    this.#isAwaitingAcknowledgement = false;
    const elapsedTime = performance.now() - this.#sendTime;
    this.#latencies.push(elapsedTime);
    if (this.#frames.length === 0) return;
    if (this.#interval === 0) this.#send();
    else this.#timer = setTimeout(() => this.#send(), Math.max(0, this.#interval - elapsedTime));
  }

  #send(): void {
    const frame = this.#frames[this.#nextIndex++ % this.#frames.length];
    if (!frame) return;
    this.#isAwaitingAcknowledgement = true;
    this.#sendTime = performance.now();
    this.#socket?.write(frame);
  }
}
