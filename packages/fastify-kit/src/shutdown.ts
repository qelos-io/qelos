import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { logger } from './logger.js';

export type ShutdownTask = () => unknown;

const isProduction = () => process.env.NODE_ENV === 'production';

/** How long shutdown tasks may take before the process exits anyway. */
const defaultTimeout = () => Number(process.env.SHUTDOWN_TIMEOUT) || (isProduction() ? 10_000 : 500);

const tasks = new Set<ShutdownTask>();
let restartMarker: string | undefined;
let isSetUp = false;
let isShuttingDown = false;

/** Registers cleanup to run before the process exits. Returns a function that unregisters it. */
export function onShutdown(task: ShutdownTask): () => void {
  tasks.add(task);
  return () => tasks.delete(task);
}

/** Runs the registered cleanup tasks, then exits. A second call exits immediately. */
export function shutdown(code = 0, timeout = defaultTimeout()): void {
  if (isShuttingDown) {
    process.exit(code);
  }
  isShuttingDown = true;

  setTimeout(() => process.exit(code), timeout);
  Promise.allSettled(Array.from(tasks, async (task) => task()))
    .then((results) => {
      for (const result of results) {
        if (result.status === 'rejected') logger.error(result.reason, 'shutdown task failed');
      }
      process.exit(code);
    });
}

/**
 * In development, `node --watch` restarts a process when a file it loaded changes.
 * Loading `tmp/tmp.js` and rewriting it after a crash brings a crashed service back up.
 */
function watchRestartMarker() {
  try {
    const folder = path.join(process.cwd(), 'tmp');
    const file = path.join(folder, 'tmp.js');
    fs.mkdirSync(folder, { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, '');
    createRequire(import.meta.url)(file);
    restartMarker = file;
  } catch (err) {
    logger.error(err, 'could not watch the restart marker');
  }
}

/** Handles termination signals, and keeps development processes alive and restartable. Safe to call repeatedly. */
export function setupProcess(): void {
  if (isSetUp) return;
  isSetUp = true;

  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGINT', () => shutdown(0));

  if (isProduction()) return;

  // print any error, and keep serving
  process.on('uncaughtException', (err) => logger.error(err, 'uncaught exception'));
  watchRestartMarker();
  process.on('exit', (code) => {
    if (code === 1 && restartMarker) fs.writeFileSync(restartMarker, '');
  });
}
