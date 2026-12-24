import { EventEmitter } from 'node:events';
import { connect as connectSocket, isIPv6, type Socket } from 'node:net';
import type {
  ConnectionStatus,
  CursorBitmap,
  CursorPosition,
  FailureReason,
  InputEvent,
  Size,
  Tile,
} from '../shared/session-types.ts';
import type { FrameRate } from '../shared/settings.ts';
import { PressedInput } from './pressed-input.ts';
import { DRIVER_PORT, FRAGMENTS_PER_ACKNOWLEDGEMENT } from './protocol/constants.ts';
import { encodeIdentification } from './protocol/identification.ts';
import { decodeServerPacket, type ServerMessage } from './protocol/incoming.ts';
import {
  encodeDisconnect,
  encodeFlowControlAcknowledgement,
  encodeInput,
} from './protocol/outgoing.ts';
import { PacketReader, ProtocolError } from './protocol/packet-reader.ts';

export interface SessionOptions {
  host: string;
  port?: number;
  /** A UUID without braces. */
  clientId: string;
  deviceName: string;
  resolution: Size;
  quality: number;
  frameRate: FrameRate;
  autoReconnect: boolean;
}

/** All values are in milliseconds. */
export interface SessionTimings {
  connectTimeout: number;
  firstPacketTimeout: number;
  inactivityTimeout: number;
  reconnectDelays: readonly number[];
  /** A connection that lasts this long resets the count of reconnect attempts. */
  stableConnectionTime: number;
}

interface SessionEvents {
  status: [ConnectionStatus];
  tile: [Tile];
  'screen-visible': [boolean];
  'cursor-position': [CursorPosition];
  'cursor-bitmap': [CursorBitmap];
}

interface Connection {
  socket: Socket;
  reader: PacketReader;
  /** True after the first valid packet. A TCP connection alone does not prove a driver. */
  isEstablished: boolean;
  establishedTime: number;
  settledFragments: number;
}

interface OutstandingTile {
  connection: Connection;
  isFragment: boolean;
}

const DEFAULT_TIMINGS: SessionTimings = {
  connectTimeout: 10_000,
  firstPacketTimeout: 5_000,
  inactivityTimeout: 30_000,
  reconnectDelays: [1_000, 2_000, 4_000, 8_000, 15_000],
  stableConnectionTime: 15_000,
};

const CLOSE_TIMEOUT = 1_000;

const FAILURE_REASONS: Record<string, FailureReason> = {
  ENOTFOUND: 'host-not-found',
  EAI_AGAIN: 'host-not-found',
  ECONNREFUSED: 'refused',
  ETIMEDOUT: 'timeout',
  ECONNRESET: 'rejected',
  EPIPE: 'rejected',
};

function toFailureReason(error: NodeJS.ErrnoException): FailureReason {
  return FAILURE_REASONS[error.code ?? ''] ?? 'unreachable';
}

function isValidHost(host: string): boolean {
  if (host === '' || /[\s/\\]/.test(host)) return false;
  return !host.includes(':') || isIPv6(host);
}

/** One user connection to a driver, including its reconnects. */
export class ViewerSession extends EventEmitter<SessionEvents> {
  readonly #options: SessionOptions;
  readonly #timings: SessionTimings;
  readonly #host: string;
  #phase: 'new' | 'active' | 'failed' | 'disconnected' = 'new';
  #connection: Connection | undefined;
  // Each phase of a connection waits for exactly one thing, so one timer is enough.
  #deadline: NodeJS.Timeout | undefined;
  #hasBeenConnected = false;
  #reconnectAttempt = 0;
  #screen: Size;
  readonly #pressedInput = new PressedInput();
  // The renderer can still draw tiles of a lost connection after a reconnect.
  readonly #outstandingTiles: OutstandingTile[] = [];

  constructor(options: SessionOptions, timings: SessionTimings = DEFAULT_TIMINGS) {
    super();
    this.#options = options;
    this.#timings = timings;
    this.#host = options.host.trim();
    this.#screen = options.resolution;
  }

  connect(): void {
    if (this.#phase !== 'new') return;
    this.#phase = 'active';
    this.emit('status', { state: 'connecting', host: this.#host });
    // A status listener can disconnect the session.
    if (!this.#isActive()) return;
    if (isValidHost(this.#host)) this.#openConnection();
    else this.#fail('invalid-host');
  }

  disconnect(): void {
    if (this.#phase === 'disconnected') return;
    this.#phase = 'disconnected';
    const connection = this.#releaseConnection();
    if (connection?.isEstablished) {
      const { socket } = connection;
      this.#releasePressedInput(socket);
      // An immediate destroy can reset the connection before the driver reads the packet.
      socket.end(encodeDisconnect());
      socket.setTimeout(CLOSE_TIMEOUT, () => socket.destroy());
    } else {
      connection?.socket.destroy();
    }
    this.emit('status', { state: 'idle' });
  }

  /** Call exactly once for each `tile` event, in the same order. */
  acknowledgeTile(): void {
    const tile = this.#outstandingTiles.shift();
    if (tile && tile.connection === this.#connection) {
      this.#settleTile(tile.connection, tile.isFragment);
    }
  }

  sendInput(event: InputEvent): void {
    if (!this.#connection?.isEstablished) return;
    const packet = encodeInput(event, this.#screen);
    if (packet && this.#pressedInput.apply(event)) this.#connection.socket.write(packet);
  }

  #releasePressedInput(socket: Socket): void {
    for (const event of this.#pressedInput.takeReleases()) {
      const packet = encodeInput(event, this.#screen);
      if (packet) socket.write(packet);
    }
  }

  #isActive(): boolean {
    return this.#phase === 'active';
  }

  #openConnection(): void {
    const { port = DRIVER_PORT } = this.#options;
    const socket = connectSocket({ host: this.#host, port, noDelay: true });
    const connection: Connection = {
      socket,
      reader: new PacketReader(),
      isEstablished: false,
      establishedTime: 0,
      settledFragments: 0,
    };
    this.#connection = connection;
    this.#setDeadline(this.#timings.connectTimeout, () =>
      this.#handleConnectionLoss(connection, 'timeout'),
    );

    socket.on('connect', () => {
      if (connection !== this.#connection) return;
      socket.write(encodeIdentification(this.#options));
      this.#setDeadline(this.#timings.firstPacketTimeout, () =>
        this.#handleConnectionLoss(connection, 'timeout'),
      );
    });
    // Without an encoding, a socket delivers only buffers.
    socket.on('data', (chunk) => this.#receive(connection, chunk as Buffer));
    socket.on('error', (error) => this.#handleConnectionLoss(connection, toFailureReason(error)));
    socket.on('end', () => this.#handleConnectionLoss(connection, 'rejected'));
    socket.on('close', () => this.#handleConnectionLoss(connection, 'rejected'));
  }

  #receive(connection: Connection, chunk: Buffer): void {
    if (connection !== this.#connection) return;
    if (connection.isEstablished) this.#deadline?.refresh();
    connection.reader.append(chunk);
    try {
      // Every handled message can end the connection, directly or through an event listener.
      while (connection === this.#connection) {
        const packet = connection.reader.read();
        if (!packet) return;
        const message = decodeServerPacket(packet);
        if (message) this.#handleMessage(connection, message);
      }
    } catch (error) {
      if (!(error instanceof ProtocolError)) throw error;
      this.#handleConnectionLoss(connection, 'protocol-error');
    }
  }

  #handleMessage(connection: Connection, message: ServerMessage): void {
    if (message.type === 'disconnect') {
      this.#handleConnectionLoss(connection, 'rejected');
      return;
    }
    if (!connection.isEstablished) {
      this.#establish(connection);
      if (connection !== this.#connection) return;
    }
    switch (message.type) {
      case 'ping':
        connection.socket.write(message.reply);
        break;
      case 'tile':
        this.#handleTile(connection, message.tile, message.isFragment);
        break;
      case 'visibility':
        this.emit('screen-visible', message.visible);
        break;
      case 'cursor-position':
        this.emit('cursor-position', message.position);
        break;
      case 'cursor-bitmap':
        this.emit('cursor-bitmap', message.bitmap);
        break;
    }
  }

  #establish(connection: Connection): void {
    connection.isEstablished = true;
    connection.establishedTime = performance.now();
    this.#hasBeenConnected = true;
    this.#setDeadline(this.#timings.inactivityTimeout, () =>
      this.#handleConnectionLoss(connection, 'timeout'),
    );
    // The releases that the renderer sent during the connection loss did not reach the driver.
    this.#releasePressedInput(connection.socket);
    this.emit('status', { state: 'connected', host: this.#host });
  }

  #handleTile(connection: Connection, tile: Tile | null, isFragment: boolean): void {
    if (!tile) {
      this.#settleTile(connection, isFragment);
      return;
    }
    this.#screen = tile.screen;
    this.#outstandingTiles.push({ connection, isFragment });
    this.emit('tile', tile);
  }

  #settleTile(connection: Connection, isFragment: boolean): void {
    if (isFragment) {
      connection.settledFragments += 1;
      if (connection.settledFragments < FRAGMENTS_PER_ACKNOWLEDGEMENT) return;
      connection.settledFragments = 0;
    }
    connection.socket.write(encodeFlowControlAcknowledgement());
  }

  #handleConnectionLoss(connection: Connection, reason: FailureReason): void {
    if (connection !== this.#connection) return;
    this.#releaseConnection();
    connection.socket.destroy();

    if (!this.#hasBeenConnected) {
      this.#fail(reason);
      return;
    }
    const { reconnectDelays, stableConnectionTime } = this.#timings;
    // Without this condition, a driver that closes each new connection would cause endless retries.
    const isStable =
      connection.isEstablished &&
      performance.now() - connection.establishedTime >= stableConnectionTime;
    if (isStable) this.#reconnectAttempt = 0;
    const delay = reconnectDelays[this.#reconnectAttempt];
    if (!this.#options.autoReconnect || delay === undefined) {
      this.#fail('connection-lost');
      return;
    }
    this.#reconnectAttempt += 1;
    this.#setDeadline(delay, () => this.#openConnection());
    this.emit('status', {
      state: 'reconnecting',
      host: this.#host,
      attempt: this.#reconnectAttempt,
      maximumAttempts: reconnectDelays.length,
    });
  }

  #fail(reason: FailureReason): void {
    this.#phase = 'failed';
    this.emit('status', { state: 'failed', host: this.#host, reason });
  }

  /** Makes all later events and timers of the current connection have no effect. */
  #releaseConnection(): Connection | undefined {
    const connection = this.#connection;
    this.#connection = undefined;
    clearTimeout(this.#deadline);
    return connection;
  }

  #setDeadline(delay: number, action: () => void): void {
    clearTimeout(this.#deadline);
    this.#deadline = setTimeout(action, delay);
  }
}
