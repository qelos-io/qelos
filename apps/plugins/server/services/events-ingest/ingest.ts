import type { IEvent } from '../../models/event';
import logger from '../logger';
import { saveEvents } from './save';

type Publish = (events: IEvent[]) => Promise<void>;

let publish: Publish | undefined;

/** Set when a queue is configured. */
export function useQueue(publisher: Publish) {
  publish = publisher;
}

/** Hands events to the queue when there is one, and stores them right away when there is not. */
export async function ingestEvents(events: IEvent[]) {
  if (publish) {
    try {
      return await publish(events);
    } catch (err: any) {
      // the event matters more than the batching
      logger.error('could not queue events, saving them directly', err.message);
    }
  }
  await saveEvents(events);
}
