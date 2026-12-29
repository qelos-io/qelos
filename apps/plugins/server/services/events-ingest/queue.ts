/** Only loaded when `QUEUE_PROVIDER` is set. */
import { createQueue, getQueueConfig } from '@qelos/queue';
import PlatformEvent from '../../models/event';
import logger from '../logger';
import { useQueue } from './ingest';
import { saveEvents } from './save';

function parse(message: string): any[] {
  try {
    return [JSON.parse(message)].flat();
  } catch {
    // it would fail the same way every time it is delivered
    logger.error('dropped an unreadable queue message');
    return [];
  }
}

export async function startEventsQueue() {
  const config = getQueueConfig(process.env, 'events')!;
  const queue = await createQueue(config);
  await queue.consume(
    messages => saveEvents(messages.flatMap(parse).map(event => new PlatformEvent(event))),
    { batchSize: Number(process.env.EVENTS_QUEUE_BATCH) || 500 },
  );
  // one message per request, so a batched request costs a single publish
  useQueue(events => queue.publish(JSON.stringify(events)));
  logger.log(`events are ingested through the ${config.provider} queue`);
}
