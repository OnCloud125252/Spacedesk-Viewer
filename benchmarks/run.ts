// Compares the built app of one or more checkouts with a replay driver, in alternating rounds.
// The window must stay visible on an awake, unlocked screen: the app slows down on purpose when
// nobody can see it, so the run stops when the window cannot be seen.
//
// What the numbers mean, for all processes of the app together:
// - "window shown": milliseconds from the start of Electron until the window first shows.
// - "CPU until idle": CPU time from the start until 3 s after the page loaded.
// - "memory": the footprint on macOS, the proportional set size on Linux, and the private bytes
//   on Windows.
// - "CPU (%)": CPU time during the measurement, where 100 % is one core.
// - "frames drawn per second": frames that the app acknowledged. The app acknowledges a frame when
//   each of its tiles is on the canvas, or already was, because it is an identical repeat. This
//   does not count the frames that the display presents.
// - "CPU per frame": CPU time for each frame drawn.
// - "draw latency": time from the send of a frame until its acknowledgement. It includes the
//   transfer, the decoding and the drawing on the canvas, but not the way to the display.
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import { type Frame, ReplayDriver } from './replay-driver.ts';
import { createRepeats, createSmallChanges, createVideo } from './workloads.ts';

interface ProcessSample {
  type: string;
  cpuSeconds: number;
  footprint: number;
}
interface Sample {
  time: number;
  processes: ProcessSample[];
  marks: Record<string, number>;
}
type Result = Record<string, number>;

const FULL_HD = { width: 1920, height: 1080 };
const RETINA = { width: 3024, height: 1964 };
const MEASURE_TIME = Number(process.env.BENCHMARK_SECONDS ?? 5) * 1000;
const MEGABYTE = 1024 * 1024;

class RunningApp {
  readonly #child: ChildProcess;
  readonly #answers = new Map<number, (value: unknown) => void>();
  readonly loaded: Promise<void>;
  readonly #stopped: Promise<never>;
  #lastId = 0;

  /** `target` is a checkout, or `checkout#--switch;--switch` to compare command-line switches. */
  constructor(target: string) {
    const [checkout = '', switches = ''] = target.split('#');
    const profile = mkdtempSync(join(tmpdir(), 'viewer-benchmark-'));
    writeFileSync(
      join(profile, 'settings.json'),
      JSON.stringify({ settings: { ...DEFAULT_SETTINGS, preventSleep: false } }),
    );
    const electron = createRequire(join(checkout, 'package.json'))('electron') as unknown as string;
    this.#child = spawn(
      electron,
      [
        join(import.meta.dirname, 'host-main.mjs'),
        `--user-data-dir=${profile}`,
        ...switches.split(';').filter(Boolean),
      ],
      {
        env: {
          ...process.env,
          BENCHMARK_CHECKOUT: checkout,
          BENCHMARK_SPAWN_TIME: String(Date.now()),
        },
        stdio: ['ignore', 'ignore', process.env.BENCHMARK_DEBUG ? 'inherit' : 'ignore', 'ipc'],
      },
    );
    this.#stopped = new Promise((_done, fail) => {
      this.#child.once('error', fail);
      this.#child.once('exit', (code) =>
        fail(new Error(`The app of ${checkout} stopped with exit code ${code}`)),
      );
    });
    // The normal end of a run also stops the app, when nobody waits for an answer.
    this.#stopped.catch(() => undefined);
    const loaded = new Promise<void>((done) => {
      this.#child.on('message', (message: { type: string; id: number; value: unknown }) => {
        if (message.type === 'loaded') done();
        else this.#answers.get(message.id)?.(message.value);
      });
    });
    this.loaded = Promise.race([loaded, this.#stopped]);
    this.loaded.catch(() => undefined);
  }

  ask<Value>(command: string, argument?: string): Promise<Value> {
    const id = ++this.#lastId;
    const answer = new Promise<Value>((done) => {
      this.#answers.set(id, done as (value: unknown) => void);
      this.#child.send({ id, command, argument });
    });
    return Promise.race([answer, this.#stopped]);
  }

  async quit(): Promise<void> {
    if (!this.#child.connected) return;
    const exited = new Promise((done) => this.#child.once('exit', done));
    this.#child.send({ id: 0, command: 'quit' });
    await Promise.race([exited, delay(5000)]);
    this.#child.kill('SIGKILL');
  }
}

function cpuSeconds(sample: Sample, type?: string): number {
  return sample.processes
    .filter((entry) => type === undefined || entry.type === type)
    .reduce((sum, entry) => sum + entry.cpuSeconds, 0);
}

function percentile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
}

/** The app slows down on purpose when nobody can see it, so such a run measures nothing. */
async function requireVisibleWindow(app: RunningApp, patience = 0): Promise<void> {
  const deadline = Date.now() + patience;
  while (!(await app.ask<boolean>('canBeSeen'))) {
    if (Date.now() < deadline) {
      await delay(100);
      continue;
    }
    const { marks } = await app.ask<Sample>('sample');
    throw new Error(
      `The window cannot be seen: unlock the screen, wake it up, and run again. ${JSON.stringify(marks)}`,
    );
  }
}

async function measureCpu(
  app: RunningApp,
): Promise<{ percent: number; seconds: number; byType: Result }> {
  const before = await app.ask<Sample>('cpu');
  await delay(MEASURE_TIME);
  const after = await app.ask<Sample>('cpu');
  const elapsed = (after.time - before.time) / 1000;
  const types = [...new Set(after.processes.map((entry) => entry.type))];
  const byType = Object.fromEntries(
    types.map((type) => [
      type,
      (100 * (cpuSeconds(after, type) - cpuSeconds(before, type))) / elapsed,
    ]),
  );
  const seconds = cpuSeconds(after) - cpuSeconds(before);
  return { percent: (100 * seconds) / elapsed, seconds, byType };
}

async function readMemory(app: RunningApp): Promise<{ total: number; byType: Result }> {
  const { processes } = await app.ask<Sample>('sample');
  const byType: Result = {};
  for (const { type, footprint } of processes)
    byType[type] = (byType[type] ?? 0) + footprint / MEGABYTE;
  return { total: Object.values(byType).reduce((sum, value) => sum + value, 0), byType };
}

async function runOnce(checkout: string): Promise<{ result: Result; details: unknown }> {
  const driver = new ReplayDriver();
  await driver.start();
  try {
    const app = new RunningApp(checkout);
    try {
      return await measure(app, driver);
    } finally {
      await app.quit();
    }
  } finally {
    await driver.stop();
  }
}

async function measure(
  app: RunningApp,
  driver: ReplayDriver,
): Promise<{ result: Result; details: unknown }> {
  const result: Result = {};
  const details: Record<string, unknown> = {};
  await app.loaded;
  // A cold start on a slow machine can take several seconds.
  await requireVisibleWindow(app, 20_000);
  await delay(3000);

  const start = await app.ask<Sample>('sample');
  result['startup: window shown (ms)'] = start.marks.shown ?? 0;
  result['startup: CPU until idle (ms)'] = 1000 * cpuSeconds(start);
  details.marks = start.marks;
  const startMemory = await readMemory(app);
  result['start screen: memory (MB)'] = startMemory.total;
  details.startMemory = startMemory.byType;
  result['start screen: processes'] = start.processes.length;
  result['start screen: CPU (%)'] = (await measureCpu(app)).percent;

  if (process.env.BENCHMARK_ONLY === 'start') return { result, details };

  const identified = driver.identified();
  await app.ask('connect');
  await identified;

  const play = async (name: string, frames: Frame[], framesPerSecond: number): Promise<void> => {
    driver.play(frames, framesPerSecond);
    await delay(1500);
    driver.play(frames, framesPerSecond);
    const cpu = await measureCpu(app);
    await requireVisibleWindow(app);
    const { frames: count, seconds, latencies } = driver.statistics();
    result[`${name}: frames drawn per second`] = count / seconds;
    if (framesPerSecond > 0) result[`${name}: CPU (%)`] = cpu.percent;
    result[`${name}: CPU per frame (ms)`] = (1000 * cpu.seconds) / Math.max(1, count);
    result[`${name}: draw latency median (ms)`] = percentile(latencies, 0.5);
    result[`${name}: draw latency p99 (ms)`] = percentile(latencies, 0.99);
    details[name] = cpu.byType;
    driver.pause();
    await delay(300);
  };
  const video = createVideo(FULL_HD);
  await play('1080p video 60 fps', video, 60);
  const memory = await readMemory(app);
  result['1080p session: memory (MB)'] = memory.total;
  details.sessionMemory = memory.byType;
  await play('1080p video maximum', video, 0);
  await play('1080p small changes 60 fps', createSmallChanges(FULL_HD), 60);
  await play('1080p unchanged 60 fps', createRepeats(FULL_HD), 60);
  await play('retina video 60 fps', createVideo(RETINA), 60);
  await play('retina video maximum', createVideo(RETINA), 0);

  // Chromium drops unused GPU resources after a few seconds.
  await delay(10_000);
  const stillMemory = await readMemory(app);
  result['connected, still picture: memory (MB)'] = stillMemory.total;
  details.stillMemory = stillMemory.byType;
  result['connected, still picture: CPU (%)'] = (await measureCpu(app)).percent;
  driver.play(video, 60);
  await app.ask('hide');
  await delay(1500);
  result['hidden window, 1080p video: CPU (%)'] = (await measureCpu(app)).percent;
  // The memory swings with each of the rare frames, so one sample could hit a peak.
  const hiddenMemory: number[] = [];
  for (let count = 0; count < 9; count++) {
    await delay(1_100);
    hiddenMemory.push((await readMemory(app)).total);
  }
  result['hidden window: memory (MB)'] = percentile(hiddenMemory, 0.5);
  await app.ask('restore');
  driver.pause();

  await app.ask('evaluate', `document.querySelector('#disconnect-button').click()`);
  await delay(10_000);
  result['after disconnect: memory (MB)'] = (await readMemory(app)).total;

  return { result, details };
}

const [mode, ...checkouts] = process.argv.slice(2);
if (mode !== 'run' || checkouts.length === 0)
  throw new Error('Usage: node benchmarks/run.ts run <checkout> [<checkout> …]');
const rounds = Number(process.env.BENCHMARK_ROUNDS ?? 3);
const results = new Map(checkouts.map((checkout) => [checkout, [] as Result[]]));
const details: Record<string, unknown> = {};
for (let round = 0; round < rounds; round++) {
  // The alternating order spreads the drift of the machine over all checkouts.
  for (const checkout of round % 2 === 0 ? checkouts : checkouts.toReversed()) {
    const outcome = await runOnce(checkout.replace(/^[^#]*/, (path) => resolve(path)));
    results.get(checkout)?.push(outcome.result);
    details[checkout] = outcome.details;
  }
}
const medians = checkouts.map((checkout) => {
  const runs = results.get(checkout) ?? [];
  return Object.fromEntries(
    Object.keys(runs[0] ?? {}).map((name) => [
      name,
      percentile(
        runs.map((run) => run[name] ?? 0),
        0.5,
      ),
    ]),
  );
});
const names = Object.keys(medians[0] ?? {});
const nameWidth = Math.max(0, ...names.map((name) => name.length)) + 2;
for (const name of names) {
  const values = medians.map((median) => (median[name] ?? 0).toFixed(2).padStart(10));
  const ratio =
    medians.length === 2
      ? `  ×${((medians[0]?.[name] ?? 0) / (medians[1]?.[name] || Number.NaN)).toFixed(2)}`
      : '';
  console.log(`${name.padEnd(nameWidth)}${values.join('')}${ratio}`);
}
mkdirSync('benchmark-results', { recursive: true });
const file = join('benchmark-results', `${new Date().toISOString().replaceAll(':', '-')}.json`);
writeFileSync(
  file,
  JSON.stringify({ checkouts, medians, results: [...results.values()], details }, null, 2),
);
console.log(`Saved ${file}`);
