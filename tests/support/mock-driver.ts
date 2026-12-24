import { EventEmitter, once } from 'node:events';
import { type AddressInfo, createServer, type Socket } from 'node:net';
import { PACKET_TYPES } from '../../src/main/protocol/constants.ts';
import { PacketReader, ProtocolError } from '../../src/main/protocol/packet-reader.ts';
import type { Size } from '../../src/shared/session-types.ts';
import { decodeClientPacket, type ReceivedPacket } from './client-packets.ts';
import { createServerPacket, createTilePacket } from './server-packets.ts';
import { type Color, encodeTwoColorJpeg } from './two-color-jpeg.ts';

const PING_INTERVAL = 7_000;
const MAXIMUM_CONSECUTIVE_TIME_OUTS = 10;
const BAND_COUNT = 4;
// The real driver sends fragments in any order. A fixed order keeps the tests repeatable.
const BAND_ORDER = [2, 0, 3, 1];

const RED: Color = [255, 0, 0];
const LIME: Color = [0, 255, 0];
const BLUE: Color = [0, 0, 255];
const WHITE: Color = [255, 255, 255];

interface Client {
  socket: Socket;
  reader: PacketReader;
  /** Set by the identification. */
  frames: readonly Buffer[] | undefined;
  sentFrameCount: number;
  frameInterval: number;
  lastFrameTime: number;
  isAwaitingAcknowledgement: boolean;
  consecutiveTimeOutCount: number;
  timers: Set<NodeJS.Timeout>;
}

export interface MockDriverOptions {
  /** 0 selects a free port. */
  port?: number;
  /** Accept connections, but never send anything. */
  silent?: boolean;
  /**
   * Each item is the packets of one frame. Each connection sends them in turn, and then repeats
   * the last one, as the driver does for a still screen. Without them, it repeats one test pattern.
   */
  frames?: readonly Buffer[];
  /**
   * Milliseconds. Like the real driver after 3 s, send the next frame without an acknowledgement,
   * and stop sending frames after 10 such time-outs in a row. Without it, wait for ever.
   */
  acknowledgementTimeout?: number;
}

/** Red, lime, blue and white quarters, from the top left to the bottom right. */
function createFrame(screen: Size): Buffer {
  const tiles = BAND_ORDER.map((band) => {
    const top = Math.round((screen.height * band) / BAND_COUNT);
    const bottom = Math.round((screen.height * (band + 1)) / BAND_COUNT);
    const [left, right] = band < BAND_COUNT / 2 ? [RED, LIME] : [BLUE, WHITE];
    const jpeg = encodeTwoColorJpeg(screen.width, bottom - top, left, right);
    return createTilePacket({ screen, left: 0, top, right: screen.width, bottom, jpeg });
  });
  return Buffer.concat(tiles);
}

/** Emits `packet` for every decoded packet that a viewer sends. */
export class MockDriver extends EventEmitter<{ packet: [ReceivedPacket] }> {
  /** Every packet of all connections, in order. */
  readonly received: ReceivedPacket[] = [];
  /** Can change at any time. Only new connections get frames after a change back to `false`. */
  silent: boolean;
  /** The actual port after `start`. A restart uses the same port again. */
  port: number;
  framesSent = 0;
  /** Counts all connections since the creation of the mock driver. */
  connectionCount = 0;
  /** Counts the frames that were sent after a missing acknowledgement, in all connections. */
  acknowledgementTimeOutCount = 0;
  readonly #frames: readonly Buffer[] | undefined;
  readonly #acknowledgementTimeout: number | undefined;
  readonly #clients = new Set<Client>();
  readonly #server = createServer((socket) => this.#accept(socket));

  constructor({
    port = 0,
    silent = false,
    frames,
    acknowledgementTimeout,
  }: MockDriverOptions = {}) {
    super();
    this.port = port;
    this.silent = silent;
    this.#frames = frames;
    this.#acknowledgementTimeout = acknowledgementTimeout;
  }

  get ackCount(): number {
    return this.receivedOfType('acknowledgement').length;
  }

  receivedOfType<Type extends ReceivedPacket['type']>(
    type: Type,
  ): Extract<ReceivedPacket, { type: Type }>[] {
    return this.received.filter(
      (packet): packet is Extract<ReceivedPacket, { type: Type }> => packet.type === type,
    );
  }

  async start(): Promise<void> {
    this.#server.listen(this.port, '127.0.0.1');
    await once(this.#server, 'listening');
    this.port = (this.#server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    if (!this.#server.listening) return;
    const closed = once(this.#server, 'close');
    this.#server.close();
    this.dropConnections();
    await closed;
  }

  dropConnections(): void {
    for (const { socket } of this.#clients) socket.destroy();
  }

  /** Sends raw bytes to all open connections, even in silent mode. */
  sendPacket(packet: Uint8Array): void {
    for (const { socket } of this.#clients) socket.write(packet);
  }

  #accept(socket: Socket): void {
    const client: Client = {
      socket,
      reader: new PacketReader(),
      frames: undefined,
      sentFrameCount: 0,
      frameInterval: 0,
      lastFrameTime: 0,
      isAwaitingAcknowledgement: false,
      consecutiveTimeOutCount: 0,
      timers: new Set(),
    };
    this.connectionCount += 1;
    this.#clients.add(client);
    socket.setNoDelay(true);
    // The close event follows and does the cleanup.
    socket.on('error', () => {});
    socket.on('close', () => {
      this.#clients.delete(client);
      for (const timer of client.timers) clearTimeout(timer);
    });
    socket.on('data', (chunk) => this.#receive(client, chunk as Buffer));
  }

  #receive(client: Client, chunk: Buffer): void {
    client.reader.append(chunk);
    try {
      for (let packet = client.reader.read(); packet; packet = client.reader.read()) {
        this.#handlePacket(client, decodeClientPacket(packet));
      }
    } catch (error) {
      if (!(error instanceof ProtocolError)) throw error;
      client.socket.destroy();
    }
  }

  #handlePacket(client: Client, packet: ReceivedPacket): void {
    const isIdentified = client.frames !== undefined;
    if ((packet.type === 'identification') === isIdentified) {
      throw new ProtocolError('The identification must be the first packet, and sent only once');
    }
    this.received.push(packet);
    if (packet.type === 'identification') this.#startSession(client, packet);
    if (packet.type === 'disconnect') client.socket.end();
    if (packet.type === 'acknowledgement' && client.isAwaitingAcknowledgement) {
      client.isAwaitingAcknowledgement = false;
      client.consecutiveTimeOutCount = 0;
      this.#scheduleFrame(client);
    }
    this.emit('packet', packet);
  }

  #startSession(
    client: Client,
    { resolution, frameRate }: Extract<ReceivedPacket, { type: 'identification' }>,
  ): void {
    client.frames = this.#frames ?? [createFrame(resolution)];
    client.frameInterval = 1000 / frameRate;
    this.#send(
      client,
      createServerPacket(PACKET_TYPES.cursorPosition, {
        8: Math.round(resolution.width / 2),
        12: Math.round(resolution.height / 2),
        16: 1,
      }),
    );
    this.#send(client, createServerPacket(PACKET_TYPES.visibility, { 8: 1 }));
    const ping = createServerPacket(PACKET_TYPES.ping);
    this.#send(client, ping);
    client.timers.add(setInterval(() => this.#send(client, ping), PING_INTERVAL));
    this.#sendFrame(client);
  }

  #scheduleFrame(client: Client): void {
    const elapsedTime = performance.now() - client.lastFrameTime;
    const timer = setTimeout(
      () => {
        client.timers.delete(timer);
        this.#sendFrame(client);
      },
      Math.max(0, client.frameInterval - elapsedTime),
    );
    client.timers.add(timer);
  }

  #sendFrame(client: Client): void {
    const { frames, sentFrameCount } = client;
    const frame = frames?.[Math.min(sentFrameCount, frames.length - 1)];
    if (this.silent || !frame) return;
    this.#send(client, frame);
    client.sentFrameCount += 1;
    client.lastFrameTime = performance.now();
    client.isAwaitingAcknowledgement = true;
    this.framesSent += 1;
    if (this.#acknowledgementTimeout !== undefined) {
      this.#watchAcknowledgement(client, client.sentFrameCount, this.#acknowledgementTimeout);
    }
  }

  #watchAcknowledgement(client: Client, frameCount: number, timeout: number): void {
    const timer = setTimeout(() => {
      client.timers.delete(timer);
      const isAcknowledged =
        !client.isAwaitingAcknowledgement || client.sentFrameCount > frameCount;
      if (isAcknowledged) return;
      this.acknowledgementTimeOutCount += 1;
      client.consecutiveTimeOutCount += 1;
      if (client.consecutiveTimeOutCount < MAXIMUM_CONSECUTIVE_TIME_OUTS) this.#sendFrame(client);
    }, timeout);
    client.timers.add(timer);
  }

  #send({ socket }: Client, packet: Buffer): void {
    if (!this.silent) socket.write(packet);
  }
}
