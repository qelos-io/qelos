import PlatformEvent, { IEvent } from '../../models/event';
import { emitPlatformEvent } from '../hook-events';
import logger from '../logger';

const DUPLICATE_KEY = 11000;

/**
 * Inserts events in one write and dispatches the ones that were stored. An event that is already
 * stored is skipped, so a redelivered batch is not dispatched twice. Rejects when nothing is known
 * about the write, such as a lost connection.
 */
export async function saveEvents(events: IEvent[]) {
  if (!events.length) return;
  const failed = new Set<number>();
  try {
    await PlatformEvent.insertMany(events, { ordered: false, throwOnValidationError: true });
  } catch (err: any) {
    const writeErrors: { index: number, code: number, errmsg?: string }[] = [err.writeErrors || []].flat();
    if (!writeErrors.length) throw err;
    for (const { index, code, errmsg } of writeErrors) {
      failed.add(index);
      if (code !== DUPLICATE_KEY) logger.error('could not save an event', errmsg);
    }
  }
  events.forEach((event, index) => failed.has(index) || emitPlatformEvent(event));
}
