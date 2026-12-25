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
import { DrawnTiles } from './drawn-tiles.ts';
import { FlowControl } from './flow-control.ts';
import { PressedInput } from './pressed-input.ts';
import { DRIVER_PORT } from './protocol/constants.ts';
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
  /** While the picture is not wanted, each due acknowledgement waits at most this long. */
  maximumAcknowledgementHold: number;
}

interface SessionEvents {
  status: [ConnectionStatus];
  /** All tiles of one event loop turn, in arrival order. */
  tiles: [Tile[]];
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
  flowControl: FlowControl;
  drawnTiles: DrawnTiles;
}

const DEFAULT_TIMINGS: SessionTimings = {
  connectTimeout: 10_000,
  firstPacketTimeout: 5_000,
  inactivityTimeout: 30_000,
  reconnectDelays: [1_000, 2_000, 4_000, 8_000, 15_000],
  stableConnectionTime: 15_000,
  // Without an acknowledgement, the driver sends the next frame after 3 s anyway, and after 10 such
  // time-outs in a row it stops and later closes the connection. A hold below 3 s keeps a hidden
  // window connected at about 0.5 frames per second.
  maximumAcknowledgementHold: 2_000,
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
  #isPictureWanted = true;
  /** Tiles of the current connection that wait for the end of the event loop turn. */
  #waitingTiles: Tile[] = [];
  #tileFlush: NodeJS.Immediate | undefined;
  /**
   * The connection of each emitted tile that the renderer has not answered yet, in order. The
   * renderer can still answer for tiles of a lost connection after a reconnect.
   */
  #undrawnTileConnections: Connection[] = [];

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
    this.#flushTiles();
    if (this.#phase === 'disconnected') return;
    this.#phase = 'disconnected';
    const connection = this.#releaseConnection();
    if (connection) this.#close(connection);
    this.emit('status', { state: 'idle' });
  }

  /**
   * Call once for each `tiles` event, in the same order, with the number of its tiles, after each
   * tile is drawn or dropped. `allDrawn` is false when a tile is not on the canvas.
   */
  acknowledgeTiles(count: number, allDrawn: boolean): void {
    if (!allDrawn) this.forgetDrawnTiles();
    for (const connection of this.#undrawnTileConnections.splice(0, count)) {
      if (connection === this.#connection) connection.flowControl.settleSentTile();
    }
  }

  /** While the picture is not wanted, the driver sends no new frame. Pings and input go on. */
  setPictureWanted(isWanted: boolean): void {
    this.#isPictureWanted = isWanted;
    this.#connection?.flowControl.setPictureWanted(isWanted);
  }

  /** Call when the canvas may have lost its content, so that repeats are drawn again. */
  forgetDrawnTiles(): void {
    this.#connection?.drawnTiles.clear();
  }

  /** Only a new connection makes the driver send the whole screen, and not just its changes. */
  requestFullFrame(): void {
    this.#flushTiles();
    const connection = this.#connection;
    if (!connection?.isEstablished) return;
    this.#releaseConnection();
    this.#close(connection);
    this.#openConnection();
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

  #close(connection: Connection): void {
    const { socket } = connection;
    if (!connection.isEstablished) {
      socket.destroy();
      return;
    }
    this.#releasePressedInput(socket);
    // An immediate destroy can reset the connection before the driver reads the packet.
    socket.end(encodeDisconnect());
    socket.setTimeout(CLOSE_TIMEOUT, () => socket.destroy());
  }

  #openConnection(): void {
    const { port = DRIVER_PORT } = this.#options;
    const socket = connectSocket({ host: this.#host, port, noDelay: true });
    const connection: Connection = {
      socket,
      reader: new PacketReader(),
      isEstablished: false,
      establishedTime: 0,
      flowControl: new FlowControl(() => socket.write(encodeFlowControlAcknowledgement()), {
        isPictureWanted: this.#isPictureWanted,
        maximumHoldTime: this.#timings.maximumAcknowledgementHold,
      }),
      drawnTiles: new DrawnTiles(),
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
    if (message.type !== 'tile') {
      this.#flushTiles();
      if (connection !== this.#connection) return;
    }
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
    const { flowControl, drawnTiles } = connection;
    if (tile) this.#screen = tile.screen;
    // A still screen arrives as many identical repeats, which need no drawing.
    if (!tile || drawnTiles.has(tile)) {
      flowControl.addSkippedTile(isFragment);
      return;
    }
    drawnTiles.add(tile);
    flowControl.addSentTile(isFragment);
    this.#undrawnTileConnections.push(connection);
    this.#waitingTiles.push(tile);
    // One IPC message per turn costs less than one per tile, and adds no delay.
    this.#tileFlush ??= setImmediate(() => this.#flushTiles());
  }

  /** Runs before every other event, so that the renderer gets all events in arrival order. */
  #flushTiles(): void {
    clearImmediate(this.#tileFlush);
    this.#tileFlush = undefined;
    if (this.#waitingTiles.length === 0) return;
    const tiles = this.#waitingTiles;
    this.#waitingTiles = [];
    this.emit('tiles', tiles);
  }

  #handleConnectionLoss(connection: Connection, reason: FailureReason): void {
    if (connection !== this.#connection) return;
    this.#flushTiles();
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
    connection?.flowControl.close();
    // Unanswered tiles keep the connection alive, so its memory must not keep the tiles too.
    connection?.drawnTiles.clear();
    return connection;
  }

  #setDeadline(delay: number, action: () => void): void {
    clearTimeout(this.#deadline);
    this.#deadline = setTimeout(action, delay);
  }
}
