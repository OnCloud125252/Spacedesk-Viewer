// Starts the built app of any checkout without taking the focus, and answers measurement requests.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { app, BrowserWindow, powerMonitor, screen } from 'electron';

const { BENCHMARK_CHECKOUT: checkout, BENCHMARK_SPAWN_TIME: spawnTime } = process.env;
const run = promisify(execFile);
const since = () => Date.now() - Number(spawnTime);
const marks = { mainStart: since() };

app.setActivationPolicy?.('accessory');
const showInactive = BrowserWindow.prototype.showInactive;
BrowserWindow.prototype.show = function show() {
  const { workArea } = screen.getPrimaryDisplay();
  const { width, height } = this.getBounds();
  this.setPosition(workArea.x + workArea.width - width, workArea.y + workArea.height - height);
  this.setIgnoreMouseEvents(true);
  this.setAlwaysOnTop(true);
  showInactive.call(this);
  marks.shown ??= since();
};
// macOS also emits `hide` for a covered window and a locked screen, but isVisible() stays true.
let isShown = false;
app.on('browser-window-created', (_event, window) => {
  window.on('show', () => {
    isShown = true;
  });
  window.on('hide', () => {
    isShown = false;
  });
  window.webContents.once('did-finish-load', () => {
    marks.loaded ??= since();
    process.send?.({ type: 'loaded' });
  });
});

/** Memory that only this process holds, plus its share of common pages where the system knows it. */
async function readFootprint({ pid, memory }) {
  if (process.platform === 'darwin') {
    const { stdout } = await run('footprint', ['-p', String(pid), '-f', 'bytes', '--noCategories']);
    return Number(/Footprint:\s*(\d+)/.exec(stdout)?.[1] ?? 0);
  }
  if (process.platform === 'linux') {
    const rollup = await readFile(`/proc/${pid}/smaps_rollup`, 'utf8');
    return Number(/^Pss:\s*(\d+)/m.exec(rollup)?.[1] ?? 0) * 1024;
  }
  return (memory.privateBytes ?? 0) * 1024;
}

async function sample() {
  const metrics = app.getAppMetrics();
  const processes = await Promise.all(
    metrics.map(async (metric) => {
      const { type, name, serviceName, cpu } = metric;
      return {
        type: serviceName ?? name ?? type,
        cpuSeconds: cpu.cumulativeCPUUsage ?? 0,
        footprint: await readFootprint(metric).catch(() => 0),
      };
    }),
  );
  return { time: Date.now(), processes, marks };
}

process.on('message', async ({ id, command, argument }) => {
  const [window] = BrowserWindow.getAllWindows();
  const answers = {
    sample,
    cpu: async () => ({
      time: Date.now(),
      processes: app.getAppMetrics().map(({ type, name, serviceName, cpu }) => ({
        type: serviceName ?? name ?? type,
        cpuSeconds: cpu.cumulativeCPUUsage ?? 0,
      })),
    }),
    // Like a user: the page prepares its decoder before it asks for a connection.
    connect: () =>
      window.webContents.executeJavaScript(
        `document.querySelector('#host').value = '127.0.0.1';
         document.querySelector('#connect-form').requestSubmit();`,
      ),
    evaluate: () => window.webContents.executeJavaScript(argument),
    // Windows does not emit `hide` for a locked screen.
    canBeSeen: async () => isShown && powerMonitor.getSystemIdleState(1) !== 'locked',
    hide: async () => window.hide(),
    restore: async () => window.showInactive(),
    quit: async () => app.quit(),
  };
  process.send?.({ type: 'answer', id, value: await answers[command]() });
});

try {
  await import(pathToFileURL(join(checkout, 'out/main/index.js')).href);
} catch (error) {
  // Electron would stay open with an error dialog.
  console.error(error);
  app.exit(1);
}
