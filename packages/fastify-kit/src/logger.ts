import { createRequire } from 'node:module';
import { destination, DestinationStream, pino } from 'pino';

function createStream(): DestinationStream {
  if (process.env.NODE_ENV === 'production') {
    // JSON lines, written without blocking the event loop; pino flushes what is left when the process exits
    return destination({ sync: false });
  }
  // readable lines for development; loaded only here, so production never pays for it
  return createRequire(import.meta.url)('pino-pretty')({
    translateTime: 'SYS:HH:MM:ss.l',
    ignore: 'pid,hostname',
    singleLine: true,
    sync: true,
  });
}

/** The logger of the process. Inside a request prefer `request.log`, which also carries the request id. */
export const logger = pino({ level: process.env.LOG_LEVEL || 'info' }, createStream());
