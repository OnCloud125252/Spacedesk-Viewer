import { once } from 'node:events';
import { type AddressInfo, createServer, Socket } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DrawnTiles } from '../../src/main/drawn-tiles.ts';
import { PACKET_TYPES } from '../../src/main/protocol/constants.ts';
import {
  type SessionOptions,
  type SessionTimings,
  ViewerSession,
} from '../../src/main/viewer-session.ts';
import type { ConnectionStatus, InputEvent, Tile } from '../../src/shared/session-types.ts';
import { MockDriver, type MockDriverOptions } from '../support/mock-driver.ts';
import { createServerPacket, createTilePacket } from '../support/server-packets.ts';

const HOST = '127.0.0.1';
const SCREEN = { width: 640, height: 480 };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const TILE = { screen: SCREEN, left: 0, top: 0, right: 640, bottom: 480, jpeg: JPEG };
const VISIBLE = createServerPacket(PACKET_TYPES.visibility, { 8: 1 });
const PING = createServerPacket(PACKET_TYPES.ping);
const BANDS = [0, 1, 2, 3].map((band) => ({
  left: 0,
  top: band * 120,
  right: 640,
  bottom: (band + 1) * 120,
}));

type Rectangle = (typeof BANDS)[number];

/** A tile with a JPEG that differs for each `version`. The session does not decode it. */
function createFragment(rectangle: Rectangle, version: number): Buffer {
  const jpeg = Buffer.from([0xff, 0xd8, version, 0xff, 0xd9]);
  return createTilePacket({ screen: SCREEN, ...rectangle, jpeg });
}

/** Four bands, from the top down, with one version for each band. */
function createFrame(versions: number[]): Buffer {
  return Buffer.concat(BANDS.map((band, index) => createFragment(band, versions[index] ?? 0)));
}

function describeTile({ left, top, jpeg }: Tile): string {
  return `${left},${top} v${jpeg[2]}`;
}

// Only the timeout under test is short. The others must not end a test on a slow machine.
const TIMINGS: SessionTimings = {
  connectTimeout: 5_000,
  firstPacketTimeout: 5_000,
  inactivityTimeout: 5_000,
  reconnectDelays: [5, 5, 5],
  stableConnectionTime: 5_000,
  maximumAcknowledgementHold: 5_000,
};

const CONNECTING = { state: 'connecting', host: HOST };
const CONNECTED = { state: 'connected', host: HOST };
const IDLE = { state: 'idle' };
const failed = (reason: string) => ({ state: 'failed', host: HOST, reason });
const reconnecting = (attempt: number, maximumAttempts = 3) => ({
  state: 'reconnecting',
  host: HOST,
  attempt,
  maximumAttempts,
});

const cleanups: (() => unknown)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

function waitFor(assertion: () => void): Promise<void> {
  return vi.waitFor(assertion, { timeout: 4_000, interval: 2 });
}

async function startDriver(options?: MockDriverOptions): Promise<MockDriver> {
  const driver = new MockDriver(options);
  await driver.start();
  cleanups.push(() => driver.stop());
  return driver;
}

function createSession(options: Partial<SessionOptions>, timings: Partial<SessionTimings> = {}) {
  const session = new ViewerSession(
    {
      host: HOST,
      clientId: '01234567-89ab-cdef-0123-456789abcdef',
      deviceName: 'Test device',
      resolution: SCREEN,
      quality: 70,
      frameRate: 60,
      autoReconnect: true,
      ...options,
    },
    { ...TIMINGS, ...timings },
  );
  const statuses: ConnectionStatus[] = [];
  const batches: Tile[][] = [];
  const tiles: Tile[] = [];
  session.on('status', (status) => statuses.push(status));
  session.on('tiles', (batch) => {
    batches.push(batch);
    tiles.push(...batch);
  });
  cleanups.push(() => session.disconnect());
  return { session, statuses, batches, tiles };
}

function acknowledgeTiles(session: ViewerSession, count: number): void {
  session.acknowledgeTiles(count, true);
}

/** TCP keeps the order, so after this the driver has received everything sent before. */
async function flush(session: ViewerSession, driver: MockDriver): Promise<void> {
  const inputCount = driver.receivedOfType('mouse').length;
  session.sendInput({ type: 'mouse-wheel', delta: 120 });
  await waitFor(() => expect(driver.receivedOfType('mouse')).toHaveLength(inputCount + 1));
}

/** Replaces the TCP connection, because real network errors depend on the machine. */
function simulateConnection(outcome: (socket: Socket) => void): void {
  vi.spyOn(Socket.prototype, 'connect').mockImplementation(function (this: Socket) {
    outcome(this);
    return this;
  });
}

describe('connecting', () => {
  it('identifies itself, connects on the first packet, and echoes the ping', async () => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession({ port: driver.port });
    const visibility: boolean[] = [];
    const positions: unknown[] = [];
    session.on('screen-visible', (visible) => visibility.push(visible));
    session.on('cursor-position', (position) => positions.push(position));
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    await waitFor(() => expect(driver.receivedOfType('ping')).toHaveLength(1));

    expect(statuses).toEqual([CONNECTING, CONNECTED]);
    expect(visibility).toEqual([true]);
    expect(positions).toEqual([{ x: 320, y: 240, visible: true }]);
    expect(driver.received[0]).toEqual({
      type: 'identification',
      clientId: '{01234567-89ab-cdef-0123-456789abcdef}',
      deviceName: 'Test device',
      resolution: SCREEN,
      quality: 70,
      frameRate: 60,
    });
  });

  it('does not report a TCP connection without a packet as connected', async () => {
    const driver = await startDriver({ silent: true });
    const { session, statuses } = createSession({ port: driver.port }, { firstPacketTimeout: 40 });
    session.connect();
    await waitFor(() => expect(statuses).toHaveLength(2));
    expect(statuses).toEqual([CONNECTING, failed('timeout')]);
    expect(driver.received).toHaveLength(1);
  });

  it('fails with a timeout when the host does not answer', async () => {
    simulateConnection(() => {});
    const { session, statuses } = createSession({}, { connectTimeout: 20 });
    session.connect();
    await waitFor(() => expect(statuses).toEqual([CONNECTING, failed('timeout')]));
  });

  it.each([
    ['ENOTFOUND', 'host-not-found'],
    ['EAI_AGAIN', 'host-not-found'],
    ['ECONNREFUSED', 'refused'],
    ['EHOSTUNREACH', 'unreachable'],
    ['ENETUNREACH', 'unreachable'],
    ['ETIMEDOUT', 'timeout'],
    ['ECONNRESET', 'rejected'],
  ])('maps %s to %s and does not retry', async (code, reason) => {
    simulateConnection((socket) => socket.destroy(Object.assign(new Error(code), { code })));
    const { session, statuses } = createSession({});
    session.connect();
    await waitFor(() => expect(statuses).toEqual([CONNECTING, failed(reason)]));
    await sleep(20);
    expect(statuses).toHaveLength(2);
    expect(Socket.prototype.connect).toHaveBeenCalledTimes(1);
  });

  it('reports a closed port as refused', async () => {
    const driver = await startDriver();
    await driver.stop();
    const { session, statuses } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(statuses).toEqual([CONNECTING, failed('refused')]));
  });

  it('reports a close before the first packet as rejected', async () => {
    const server = createServer((socket) => socket.end());
    server.listen(0, HOST);
    await once(server, 'listening');
    cleanups.push(() => server.close());
    const { session, statuses } = createSession({ port: (server.address() as AddressInfo).port });
    session.connect();
    await waitFor(() => expect(statuses).toEqual([CONNECTING, failed('rejected')]));
  });

  it.each([
    ['a disconnect packet', createServerPacket(PACKET_TYPES.disconnect), 'rejected'],
    ['another protocol', Buffer.from('HTTP/1.1 400 Bad Request\r\n'.repeat(8)), 'protocol-error'],
    ['a bad tile', createTilePacket({ ...TILE, right: 9999 }), 'protocol-error'],
  ])('fails when the first data is %s', async (_name, data, reason) => {
    const driver = await startDriver({ silent: true });
    driver.on('packet', () => driver.sendPacket(data));
    const { session, statuses } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(statuses).toEqual([CONNECTING, failed(reason)]));
  });

  it.each(['', '  ', 'my pc', 'http://pc', 'pc/path', 'pc:28252', '10.0.0.1:28252', '[::1]'])(
    'rejects the host "%s"',
    (host) => {
      const connect = vi.spyOn(Socket.prototype, 'connect');
      const { session, statuses } = createSession({ host });
      session.connect();
      expect(statuses.at(-1)).toEqual({
        state: 'failed',
        host: host.trim(),
        reason: 'invalid-host',
      });
      expect(connect).not.toHaveBeenCalled();
    },
  );

  it.each([' my-pc.local ', '::1', 'fe80::1%en0', '10.0.0.1'])('accepts the host "%s"', (host) => {
    simulateConnection(() => {});
    const { session, statuses } = createSession({ host });
    session.connect();
    expect(statuses).toEqual([{ state: 'connecting', host: host.trim() }]);
    expect(Socket.prototype.connect).toHaveBeenCalledTimes(1);
  });

  it('opens only one connection when connect is called twice', async () => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession({ port: driver.port });
    session.connect();
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    expect(statuses).toEqual([CONNECTING, CONNECTED]);
    expect(driver.connectionCount).toBe(1);
  });
});

describe('flow control', () => {
  it('acknowledges after 4 drawn fragments, and only then gets a new frame', async () => {
    const driver = await startDriver({
      frames: [createFrame([1, 1, 1, 1]), createFrame([2, 2, 2, 2])],
    });
    const { session, tiles } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    acknowledgeTiles(session, 3);
    await flush(session, driver);
    expect(driver.ackCount).toBe(0);
    expect(driver.framesSent).toBe(1);

    acknowledgeTiles(session, 1);
    await waitFor(() => expect(tiles).toHaveLength(8));
    expect(driver.ackCount).toBe(1);
  });

  it('acknowledges a tile that is not a fragment right away', async () => {
    const driver = await startDriver({ silent: true });
    const { session, tiles } = createSession({ port: driver.port });
    driver.once('packet', () =>
      driver.sendPacket(createTilePacket({ ...TILE, isFragment: false })),
    );
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(1));
    await flush(session, driver);
    expect(driver.ackCount).toBe(0);
    acknowledgeTiles(session, 1);
    await flush(session, driver);
    expect(driver.ackCount).toBe(1);
  });

  it('counts tiles that cannot be drawn without emitting them', async () => {
    const driver = await startDriver({ silent: true });
    const { session, tiles } = createSession({ port: driver.port });
    const emptyTile = createTilePacket({ ...TILE, jpeg: new Uint8Array() });
    const rawTile = createTilePacket({ ...TILE, compression: 0 });
    driver.once('packet', () =>
      driver.sendPacket(
        Buffer.concat([
          createFragment(TILE, 1),
          emptyTile,
          rawTile,
          createFragment(TILE, 2),
          VISIBLE,
        ]),
      ),
    );
    session.connect();
    await once(session, 'screen-visible');
    expect(tiles).toHaveLength(2);
    acknowledgeTiles(session, 1);
    await flush(session, driver);
    expect(driver.ackCount).toBe(0);
    acknowledgeTiles(session, 1);
    await flush(session, driver);
    expect(driver.ackCount).toBe(1);
  });

  it('ignores acknowledgements without an outstanding tile', async () => {
    const driver = await startDriver({ silent: true });
    const { session } = createSession({ port: driver.port });
    driver.once('packet', () => driver.sendPacket(VISIBLE));
    session.connect();
    await once(session, 'screen-visible');
    acknowledgeTiles(session, 8);
    await flush(session, driver);
    expect(driver.ackCount).toBe(0);
  });

  it('does not count tiles of a lost connection for the new one', async () => {
    const driver = await startDriver();
    const { session, tiles } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    acknowledgeTiles(session, 2);
    await flush(session, driver);
    driver.dropConnections();
    await waitFor(() => expect(tiles).toHaveLength(8));
    // The session acknowledges an identical next frame on its own, which would change the count.
    driver.silent = true;

    acknowledgeTiles(session, 2 + 3);
    await flush(session, driver);
    expect(driver.ackCount).toBe(0);
    acknowledgeTiles(session, 1);
    await flush(session, driver);
    expect(driver.ackCount).toBe(1);
  });
});

describe('batches', () => {
  it('emits the tiles of one turn together, and keeps the order of other events', async () => {
    const driver = await startDriver({ silent: true });
    const { session, batches } = createSession({ port: driver.port });
    const events: string[] = [];
    session.on('tiles', (batch) => events.push(`tiles ${batch.map(describeTile).join(', ')}`));
    session.on('screen-visible', () => events.push('visible'));
    const [first, second, third] = BANDS as [Rectangle, Rectangle, Rectangle];
    driver.once('packet', () =>
      driver.sendPacket(
        Buffer.concat([
          createFragment(first, 1),
          createFragment(second, 1),
          VISIBLE,
          createFragment(third, 1),
        ]),
      ),
    );
    session.connect();
    await waitFor(() => expect(batches).toHaveLength(2));
    expect(events).toEqual(['tiles 0,0 v1, 0,120 v1', 'visible', 'tiles 0,240 v1']);
  });

  it('emits waiting tiles before a status change', async () => {
    const driver = await startDriver({ silent: true });
    const { session } = createSession({ port: driver.port });
    const events: string[] = [];
    session.on('tiles', () => events.push('tiles'));
    session.on('status', ({ state }) => events.push(state));
    driver.once('packet', () =>
      driver.sendPacket(
        Buffer.concat([createFragment(TILE, 1), createServerPacket(PACKET_TYPES.disconnect)]),
      ),
    );
    session.connect();
    await waitFor(() => expect(events).toContain('reconnecting'));
    expect(events.slice(0, 4)).toEqual(['connecting', 'connected', 'tiles', 'reconnecting']);
  });
});

describe('drawn tiles', () => {
  it('skips identical repeats, so that frames keep coming while nothing is drawn', async () => {
    const driver = await startDriver();
    const { session, batches } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(batches).toHaveLength(1));
    acknowledgeTiles(session, 4);
    await waitFor(() => expect(driver.framesSent).toBeGreaterThanOrEqual(10));
    expect(batches).toHaveLength(1);
    expect(driver.ackCount).toBeGreaterThanOrEqual(9);
  });

  it.each([
    ['first', [2, 1, 1, 1]],
    ['last', [1, 1, 1, 2]],
  ])(
    'sends only the changed tile of a frame when it comes %s, and waits for it',
    async (_position, versions) => {
      const driver = await startDriver({
        frames: [createFrame([1, 1, 1, 1]), createFrame(versions)],
      });
      const { session, batches } = createSession({ port: driver.port });
      session.connect();
      await waitFor(() => expect(batches).toHaveLength(1));
      acknowledgeTiles(session, 4);
      await waitFor(() => expect(batches).toHaveLength(2));
      const changedBand = versions.indexOf(2);
      expect(batches[1]?.map(describeTile)).toEqual([`0,${changedBand * 120} v2`]);
      await flush(session, driver);
      expect(driver.ackCount).toBe(1);

      acknowledgeTiles(session, 1);
      // The last frame repeats, and needs no drawing.
      await waitFor(() => expect(driver.ackCount).toBeGreaterThanOrEqual(4));
      expect(batches).toHaveLength(2);
    },
  );

  it('sends a repeat again after an overlapping tile', async () => {
    const smallTile = { left: 10, top: 10, right: 50, bottom: 50 };
    const [, ...otherBands] = BANDS;
    const frameWithSmallTile = Buffer.concat([
      createFragment(smallTile, 7),
      ...otherBands.map((band) => createFragment(band, 1)),
    ]);
    const frame = createFrame([1, 1, 1, 1]);
    const driver = await startDriver({ frames: [frame, frameWithSmallTile, frame] });
    const { session, batches } = createSession({ port: driver.port });
    session.on('tiles', (batch) => acknowledgeTiles(session, batch.length));
    session.connect();
    await waitFor(() => expect(batches).toHaveLength(3));
    await waitFor(() => expect(driver.framesSent).toBeGreaterThanOrEqual(6));
    expect(batches.map((batch) => batch.map(describeTile))).toEqual([
      ['0,0 v1', '0,120 v1', '0,240 v1', '0,360 v1'],
      ['10,10 v7'],
      ['0,0 v1'],
    ]);
  });

  it('sends repeats again after a tile that was not drawn', async () => {
    const driver = await startDriver();
    const { session, batches } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(batches).toHaveLength(1));
    session.acknowledgeTiles(4, false);
    await waitFor(() => expect(batches).toHaveLength(2));
    expect(batches[1]).toHaveLength(4);
    expect(driver.ackCount).toBe(1);

    acknowledgeTiles(session, 4);
    await waitFor(() => expect(driver.framesSent).toBeGreaterThanOrEqual(6));
    expect(batches).toHaveLength(2);
  });

  it.each([
    ['is lost', (_session: ViewerSession, driver: MockDriver) => driver.dropConnections()],
    ['ends', (session: ViewerSession) => session.disconnect()],
  ])('frees the drawn tiles when a connection %s', async (_name, endConnection) => {
    const driver = await startDriver();
    const { session, tiles } = createSession({ port: driver.port });
    const add = vi.spyOn(DrawnTiles.prototype, 'add');
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    const [drawnTilesOfConnection] = add.mock.contexts;
    // The renderer never answers, so only the end of the connection can free its tiles.
    const clear = vi.spyOn(DrawnTiles.prototype, 'clear');
    endConnection(session, driver);
    await waitFor(() => expect(clear.mock.contexts).toContain(drawnTilesOfConnection));
  });

  it('sends a repeat again after forgetting the drawn tiles', async () => {
    const driver = await startDriver();
    const { session, batches } = createSession({ port: driver.port });
    session.on('tiles', (batch) => acknowledgeTiles(session, batch.length));
    session.connect();
    await waitFor(() => expect(driver.framesSent).toBeGreaterThanOrEqual(3));
    session.forgetDrawnTiles();
    await waitFor(() => expect(batches).toHaveLength(2));
  });

  it('ignores late answers for an earlier session', async () => {
    const driver = await startDriver({
      frames: [createFrame([1, 1, 1, 1]), createFrame([2, 2, 2, 2])],
    });
    const first = createSession({ port: driver.port });
    first.session.connect();
    await waitFor(() => expect(first.tiles).toHaveLength(4));
    first.session.disconnect();
    const second = createSession({ port: driver.port });
    second.session.connect();
    await waitFor(() => expect(second.tiles).toHaveLength(4));

    acknowledgeTiles(first.session, 4);
    await flush(second.session, driver);
    expect(driver.ackCount).toBe(0);
    acknowledgeTiles(second.session, 4);
    await waitFor(() => expect(second.tiles).toHaveLength(8));
    expect(driver.ackCount).toBe(1);
  });
});

describe('unwanted picture', () => {
  it('draws the frame, holds the acknowledgement, and writes it when the picture is wanted', async () => {
    const driver = await startDriver();
    const { session, tiles } = createSession({ port: driver.port });
    session.setPictureWanted(false);
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    acknowledgeTiles(session, 4);
    driver.sendPacket(PING);
    await waitFor(() => expect(driver.receivedOfType('ping')).toHaveLength(2));
    expect(driver.ackCount).toBe(0);
    expect(driver.framesSent).toBe(1);

    session.setPictureWanted(true);
    await waitFor(() => expect(driver.framesSent).toBeGreaterThanOrEqual(3));
    session.setPictureWanted(false);
    await sleep(50);
    const framesSent = driver.framesSent;
    await sleep(50);
    expect(driver.framesSent).toBe(framesSent);
  });

  it('keeps a hidden session connected for many holds, with at most one held acknowledgement', async () => {
    const maximumAcknowledgementHold = 40;
    const driver = await startDriver({ acknowledgementTimeout: 3 * maximumAcknowledgementHold });
    const { session, statuses } = createSession(
      { port: driver.port },
      { maximumAcknowledgementHold },
    );
    const acknowledgementTimes: number[] = [];
    // Each acknowledgement answers exactly one frame, so neither count may run ahead by more.
    let mostUnansweredFrames = 0;
    let mostExtraAcknowledgements = 0;
    driver.on('packet', ({ type }) => {
      if (type !== 'acknowledgement') return;
      acknowledgementTimes.push(performance.now());
      mostUnansweredFrames = Math.max(mostUnansweredFrames, driver.framesSent - driver.ackCount);
      mostExtraAcknowledgements = Math.max(
        mostExtraAcknowledgements,
        driver.ackCount - driver.framesSent,
      );
    });
    session.on('tiles', (batch) => acknowledgeTiles(session, batch.length));
    session.setPictureWanted(false);
    session.connect();
    await waitFor(() => expect(driver.ackCount).toBeGreaterThanOrEqual(12));

    expect(driver.acknowledgementTimeOutCount).toBe(0);
    expect(driver.connectionCount).toBe(1);
    expect(statuses).toEqual([CONNECTING, CONNECTED]);
    expect(mostUnansweredFrames).toBeLessThanOrEqual(1);
    expect(mostExtraAcknowledgements).toBe(0);
    const gaps = acknowledgementTimes
      .slice(1)
      .map((time, index) => time - (acknowledgementTimes[index] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(maximumAcknowledgementHold - 5);
  });

  it('lets the mock driver stop after 10 time-outs when a hold has no limit', async () => {
    const driver = await startDriver({ acknowledgementTimeout: 10 });
    const { session } = createSession({ port: driver.port });
    session.on('tiles', (batch) => acknowledgeTiles(session, batch.length));
    session.setPictureWanted(false);
    session.connect();
    await waitFor(() => expect(driver.acknowledgementTimeOutCount).toBe(10));
    await sleep(40);
    expect(driver.framesSent).toBe(10);
    expect(driver.ackCount).toBe(0);
  });

  it('writes a held acknowledgement at once when the picture is wanted again', async () => {
    const driver = await startDriver();
    const { session, tiles } = createSession(
      { port: driver.port },
      { maximumAcknowledgementHold: 1_000 },
    );
    session.setPictureWanted(false);
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    acknowledgeTiles(session, 4);
    await flush(session, driver);
    expect(driver.ackCount).toBe(0);
    const startTime = performance.now();
    session.setPictureWanted(true);
    await waitFor(() => expect(driver.ackCount).toBeGreaterThanOrEqual(1));
    expect(performance.now() - startTime).toBeLessThan(500);
  });

  it('disconnects while an acknowledgement is held', async () => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession({ port: driver.port });
    session.setPictureWanted(false);
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    acknowledgeTiles(session, 4);
    session.disconnect();
    await waitFor(() => expect(driver.receivedOfType('disconnect')).toHaveLength(1));
    session.setPictureWanted(true);
    await sleep(20);
    expect(driver.ackCount).toBe(0);
    expect(statuses.at(-1)).toEqual(IDLE);
  });

  it('drops a held acknowledgement with its connection, and draws the first frame of the next', async () => {
    const driver = await startDriver({
      frames: [createFrame([1, 1, 1, 1]), createFrame([2, 2, 2, 2])],
    });
    const { session, tiles } = createSession({ port: driver.port });
    session.setPictureWanted(false);
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    acknowledgeTiles(session, 4);
    await flush(session, driver);
    driver.dropConnections();
    await waitFor(() => expect(tiles).toHaveLength(8));
    acknowledgeTiles(session, 4);
    await flush(session, driver);
    expect(driver.ackCount).toBe(0);

    session.setPictureWanted(true);
    await waitFor(() => expect(tiles).toHaveLength(12));
    await flush(session, driver);
    expect(driver.ackCount).toBe(1);
  });
});

describe('full frame', () => {
  it('reconnects, so that the driver sends the whole frame again', async () => {
    const driver = await startDriver();
    const { session, statuses, batches } = createSession({ port: driver.port });
    session.on('tiles', (batch) => acknowledgeTiles(session, batch.length));
    session.connect();
    await waitFor(() => expect(driver.framesSent).toBeGreaterThanOrEqual(3));
    session.requestFullFrame();
    await waitFor(() => expect(batches).toHaveLength(2));
    expect(batches[1]).toHaveLength(4);
    expect(driver.connectionCount).toBe(2);
    expect(driver.receivedOfType('disconnect')).toHaveLength(1);
    expect(statuses).toEqual([CONNECTING, CONNECTED, CONNECTED]);
  });

  it('does nothing without an established connection', () => {
    simulateConnection(() => {});
    const { session } = createSession({});
    session.connect();
    session.requestFullFrame();
    expect(Socket.prototype.connect).toHaveBeenCalledTimes(1);
  });
});

describe('connected', () => {
  it('ignores unknown packet types', async () => {
    const driver = await startDriver({ silent: true });
    const { session, statuses } = createSession({ port: driver.port });
    const unknown = createServerPacket(99, {}, Buffer.from('unknown'));
    driver.once('packet', () => driver.sendPacket(Buffer.concat([unknown, VISIBLE, unknown])));
    session.connect();
    await once(session, 'screen-visible');
    await flush(session, driver);
    expect(statuses).toEqual([CONNECTING, CONNECTED]);
  });

  it('emits cursors of every format, and ignores a broken one', async () => {
    const driver = await startDriver({ silent: true });
    const { session } = createSession({ port: driver.port });
    const bitmaps: unknown[] = [];
    session.on('cursor-bitmap', (bitmap) => bitmaps.push(bitmap));
    const createCursor = (flags: number, height = 1) =>
      createServerPacket(5, { 8: 1, 12: height, 16: 4, 28: flags }, Buffer.from([1, 2, 3, 4]));
    driver.once('packet', () =>
      driver.sendPacket(
        Buffer.concat([createCursor(4), createCursor(2, 9), createCursor(2), VISIBLE]),
      ),
    );
    session.connect();
    await once(session, 'screen-visible');
    expect(bitmaps).toEqual([
      { width: 1, height: 1, hotspotX: 0, hotspotY: 0, rgba: new Uint8Array([0, 0, 0, 255]) },
      { width: 1, height: 1, hotspotX: 0, hotspotY: 0, rgba: new Uint8Array([3, 2, 1, 4]) },
    ]);
  });

  it('sends inputs, and uses the current screen size for touch', async () => {
    const driver = await startDriver({ silent: true });
    const { session, tiles } = createSession({ port: driver.port });
    session.sendInput({ type: 'mouse-wheel', delta: 120 });
    driver.once('packet', () =>
      driver.sendPacket(createTilePacket({ ...TILE, screen: { width: 800, height: 600 } })),
    );
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(1));
    session.sendInput({ type: 'touch', phase: 'down', x: 10, y: 20 });
    session.sendInput({ type: 'key', code: 'Unknown', pressed: true });
    session.sendInput({ type: 'key', code: 'Delete', pressed: true });
    session.sendInput({ type: 'mouse-move', deltaX: -1, deltaY: 2 });
    await waitFor(() => expect(driver.received).toHaveLength(4));
    expect(driver.received.slice(1)).toEqual([
      {
        type: 'touch',
        x: 10,
        y: 20,
        screen: { width: 800, height: 600 },
        flags: 3,
        timestamp: expect.any(Number),
      },
      { type: 'keyboard', keyCode: 0xff, scanCode: 0x53, flags: 9 },
      { type: 'mouse', deltaX: -1, deltaY: 2, wheelDelta: 0, flags: 1 },
    ]);
  });
});

describe('reconnecting', () => {
  it('reconnects after each loss and keeps counting while the connection is unstable', async () => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    driver.dropConnections();
    await waitFor(() => expect(tiles).toHaveLength(8));
    driver.dropConnections();
    await waitFor(() => expect(tiles).toHaveLength(12));
    expect(statuses).toEqual([
      CONNECTING,
      CONNECTED,
      reconnecting(1),
      CONNECTED,
      reconnecting(2),
      CONNECTED,
    ]);
    expect(driver.connectionCount).toBe(3);
  });

  it('counts from the start after a stable connection', async () => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession(
      { port: driver.port },
      { stableConnectionTime: 30 },
    );
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    driver.dropConnections();
    await waitFor(() => expect(tiles).toHaveLength(8));
    await sleep(50);
    driver.dropConnections();
    await waitFor(() => expect(tiles).toHaveLength(12));
    expect(statuses.filter(({ state }) => state === 'reconnecting')).toEqual([
      reconnecting(1),
      reconnecting(1),
    ]);
  });

  it('gives up on a driver that closes each connection after the first packet', async () => {
    const driver = await startDriver({ silent: true });
    const disconnect = createServerPacket(PACKET_TYPES.disconnect);
    driver.on('packet', () => driver.sendPacket(Buffer.concat([VISIBLE, disconnect])));
    const { session, statuses } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(statuses.at(-1)).toEqual(failed('connection-lost')));
    expect(driver.connectionCount).toBe(4);
  });

  it('gives up after the last attempt', async () => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    await driver.stop();
    await waitFor(() => expect(statuses.at(-1)).toEqual(failed('connection-lost')));
    expect(statuses.slice(2)).toEqual([
      reconnecting(1),
      reconnecting(2),
      reconnecting(3),
      failed('connection-lost'),
    ]);
  });

  it('fails at once without automatic reconnect', async () => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession({ port: driver.port, autoReconnect: false });
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    driver.dropConnections();
    await waitFor(() => expect(statuses.at(-1)).toEqual(failed('connection-lost')));
    await sleep(20);
    expect(statuses).toHaveLength(3);
    expect(driver.connectionCount).toBe(1);
  });

  it('reconnects when the driver goes silent, but not while data arrives', async () => {
    const driver = await startDriver({ silent: true });
    const inactivityTimeout = 150;
    const { session, statuses } = createSession({ port: driver.port }, { inactivityTimeout });
    driver.once('packet', () => driver.sendPacket(VISIBLE));
    session.connect();
    await once(session, 'screen-visible');
    const startTime = performance.now();
    while (performance.now() - startTime < 2 * inactivityTimeout) {
      driver.sendPacket(VISIBLE);
      await sleep(10);
    }
    expect(statuses).toEqual([CONNECTING, CONNECTED]);
    await waitFor(() => expect(statuses.at(-1)).toEqual(reconnecting(1)));
  });

  it.each([
    ['a disconnect packet', createServerPacket(PACKET_TYPES.disconnect)],
    ['a bad tile', createTilePacket({ ...TILE, left: -1 })],
    ['an impossible length', Buffer.alloc(128, 0xff)],
  ])('reconnects after %s', async (_name, data) => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    driver.sendPacket(data);
    await waitFor(() => expect(tiles).toHaveLength(8));
    expect(statuses).toEqual([CONNECTING, CONNECTED, reconnecting(1), CONNECTED]);
  });

  it('starts with a clean packet reader after a loss inside a packet', async () => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    const partialTile = createTilePacket(TILE).subarray(0, 130);
    driver.sendPacket(Buffer.concat([VISIBLE, partialTile]));
    await once(session, 'screen-visible');
    driver.dropConnections();
    await waitFor(() => expect(tiles).toHaveLength(8));
    expect(statuses.at(-1)).toEqual(CONNECTED);
  });
});

describe('pressed input', () => {
  const PRESSES: InputEvent[] = [
    { type: 'mouse-button', button: 'right', pressed: true },
    { type: 'key', code: 'KeyA', pressed: true },
    { type: 'touch', phase: 'down', x: 1, y: 2 },
    { type: 'touch', phase: 'move', x: 3, y: 4 },
  ];
  const RELEASES: InputEvent[] = [
    { type: 'mouse-button', button: 'right', pressed: false },
    { type: 'key', code: 'KeyA', pressed: false },
    { type: 'touch', phase: 'up', x: 3, y: 4 },
  ];
  const RECEIVED_RELEASES = [
    { type: 'touch', x: 3, y: 4, screen: SCREEN, flags: 5, timestamp: expect.any(Number) },
    { type: 'keyboard', keyCode: 0xff, scanCode: 0x1e, flags: 10 },
    { type: 'mouse', deltaX: 0, deltaY: 0, wheelDelta: 0, flags: 0x10 },
  ];

  async function startSession() {
    const driver = await startDriver();
    const { session, tiles } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    await waitFor(() => expect(driver.receivedOfType('ping')).toHaveLength(1));
    const sendAll = (events: InputEvent[]) => {
      for (const event of events) session.sendInput(event);
    };
    /** Disconnects, and returns the last packets of the viewer. */
    const finish = async () => {
      session.disconnect();
      await waitFor(() => expect(driver.receivedOfType('disconnect')).toHaveLength(1));
      const start = driver.received.findLastIndex(({ type }) => type === 'identification') + 1;
      return driver.received.slice(start).filter(({ type }) => type !== 'ping');
    };
    return { driver, session, tiles, sendAll, finish };
  }

  it('is released before the disconnect packet', async () => {
    const { sendAll, finish } = await startSession();
    sendAll(PRESSES);
    const packets = await finish();
    expect(packets.slice(PRESSES.length)).toEqual([...RECEIVED_RELEASES, { type: 'disconnect' }]);
  });

  it('is not released again after a normal release', async () => {
    const { sendAll, finish } = await startSession();
    sendAll([...PRESSES, ...RELEASES]);
    const packets = await finish();
    expect(packets).toHaveLength(PRESSES.length + RELEASES.length + 1);
  });

  it('is released exactly once after a reconnect', async () => {
    const { driver, session, tiles, sendAll, finish } = await startSession();
    sendAll(PRESSES);
    await waitFor(() => expect(driver.receivedOfType('touch')).toHaveLength(2));
    // These releases are lost, because there is no connection.
    session.once('status', () => sendAll(RELEASES));
    driver.dropConnections();
    await waitFor(() => expect(tiles).toHaveLength(8));
    // The renderer can also send its releases after the reconnect.
    sendAll(RELEASES);
    expect(await finish()).toEqual([...RECEIVED_RELEASES, { type: 'disconnect' }]);
  });
});

describe('disconnect', () => {
  it('tells the driver, and emits idle once', async () => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession({ port: driver.port });
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    session.disconnect();
    session.disconnect();
    acknowledgeTiles(session, 1);
    session.sendInput({ type: 'mouse-wheel', delta: 120 });
    await waitFor(() => expect(driver.receivedOfType('disconnect')).toHaveLength(1));
    await sleep(20);
    expect(statuses).toEqual([CONNECTING, CONNECTED, IDLE]);
    expect(driver.received.at(-1)).toEqual({ type: 'disconnect' });
    expect(driver.connectionCount).toBe(1);
  });

  it('works before connect, and prevents a later connect', () => {
    const connect = vi.spyOn(Socket.prototype, 'connect');
    const { session, statuses } = createSession({});
    session.disconnect();
    session.connect();
    expect(statuses).toEqual([IDLE]);
    expect(connect).not.toHaveBeenCalled();
  });

  it('works during the TCP connect', async () => {
    const driver = await startDriver();
    const { session, statuses } = createSession({ port: driver.port }, { connectTimeout: 10 });
    session.connect();
    session.disconnect();
    await sleep(30);
    expect(statuses).toEqual([CONNECTING, IDLE]);
    expect(driver.received).toHaveLength(0);
  });

  it('works while the session waits for the first packet', async () => {
    const driver = await startDriver({ silent: true });
    const { session, statuses } = createSession({ port: driver.port }, { firstPacketTimeout: 200 });
    session.connect();
    await once(driver, 'packet');
    session.disconnect();
    await sleep(220);
    expect(statuses).toEqual([CONNECTING, IDLE]);
  });

  it('works while the session waits for a reconnect', async () => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession(
      { port: driver.port },
      { reconnectDelays: [20] },
    );
    session.connect();
    await waitFor(() => expect(tiles).toHaveLength(4));
    // The listener runs during the event, so the reconnect timer cannot be faster.
    session.on('status', ({ state }) => {
      if (state === 'reconnecting') session.disconnect();
    });
    driver.dropConnections();
    await waitFor(() => expect(statuses.at(-1)).toEqual(IDLE));
    await sleep(40);
    expect(statuses).toEqual([CONNECTING, CONNECTED, reconnecting(1, 1), IDLE]);
    expect(driver.connectionCount).toBe(1);
  });

  it('works after a failure', async () => {
    simulateConnection(() => {});
    const { session, statuses } = createSession({}, { connectTimeout: 5 });
    session.connect();
    await waitFor(() => expect(statuses.at(-1)).toEqual(failed('timeout')));
    session.disconnect();
    session.disconnect();
    expect(statuses).toEqual([CONNECTING, failed('timeout'), IDLE]);
  });

  it.each(['connecting', 'connected'])('works in a listener for "%s"', async (expectedState) => {
    const driver = await startDriver();
    const { session, statuses, tiles } = createSession({ port: driver.port });
    session.on('status', ({ state }) => {
      if (state === expectedState) session.disconnect();
    });
    session.connect();
    await waitFor(() => expect(statuses.at(-1)).toEqual(IDLE));
    await sleep(20);
    expect(statuses.at(-1)).toEqual(IDLE);
    expect(statuses.filter(({ state }) => state === 'idle')).toHaveLength(1);
    expect(tiles).toHaveLength(0);
  });

  it('delivers nothing more after a disconnect in a tiles listener', async () => {
    const driver = await startDriver({ silent: true });
    const { session, statuses, batches } = createSession({ port: driver.port });
    session.on('tiles', () => session.disconnect());
    driver.once('packet', () =>
      driver.sendPacket(Buffer.concat([createFragment(TILE, 1), VISIBLE, createFragment(TILE, 2)])),
    );
    session.connect();
    await waitFor(() => expect(driver.receivedOfType('disconnect')).toHaveLength(1));
    await sleep(20);
    expect(batches).toHaveLength(1);
    expect(statuses).toEqual([CONNECTING, CONNECTED, IDLE]);
  });

  it('closes the socket when the driver never does', async () => {
    const server = createServer({ allowHalfOpen: true }, (socket) => {
      socket.on('error', () => {});
      socket.once('data', () => socket.write(VISIBLE));
    });
    server.listen(0, HOST);
    await once(server, 'listening');
    cleanups.push(() => server.close());
    const destroy = vi.spyOn(Socket.prototype, 'destroy');
    const { session } = createSession({ port: (server.address() as AddressInfo).port });
    session.connect();
    await once(session, 'screen-visible');
    session.disconnect();
    expect(destroy).not.toHaveBeenCalled();
    await waitFor(() => expect(destroy).toHaveBeenCalled());
  });
});
