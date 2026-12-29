/** Wires the events stream. Only loaded when the stream is enabled. */
import { redisUrl } from '../../../config';
import { createStreamHandler } from '../../controllers/events-stream';
import { hookEvents } from '../hook-events';
import logger from '../logger';
import { createHub } from './hub';
import { getStreamSettings } from './settings';
import { createRedisTransport } from './transport';

export async function loadEventsStream() {
  const settings = getStreamSettings();
  const url = process.env.EVENTS_STREAM_REDIS_URL || redisUrl;
  if (!url) {
    throw new Error('EVENTS_STREAM needs EVENTS_STREAM_REDIS_URL, REDIS_URL or REDIS_HOST');
  }
  const transport = await createRedisTransport(url.includes('://') ? url : `redis://${url}`, settings.key, settings.history, settings.historyTtl);
  const hub = createHub(transport, settings);
  await hub.start();

  // every saved event passes here, whichever service sent it
  hookEvents.on('hook', (event) => {
    // nothing is written for a tenant nobody listens to
    if (!hub.wants(event.tenant)) return;
    hub.publish(event.toObject()).catch(err => logger.error('failed to publish an event to the stream', err.message));
  });

  return createStreamHandler(hub);
}
