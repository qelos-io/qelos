/**
 * `GET /api/events` with `Accept: text/event-stream`. Only loaded when the stream is enabled.
 * The route lets privileged users only through.
 */
import type { Hub } from '../services/events-stream/hub';
import type { Viewer } from '../services/events-stream/viewer';
import logger from '../services/logger';

const LAST_EVENT_ID = /^\d+-\d+$/;

function listOf(value: unknown): string[] | undefined {
  const list = [value].flat().join(',').split(',').filter(item => item && item !== '*' && item !== 'undefined');
  return list.length ? list : undefined;
}

export function getViewer(req: any): Viewer {
  return {
    tenant: req.headers.tenant,
    userId: String(req.user._id || ''),
    filters: {
      kind: listOf(req.query.kind),
      eventName: listOf(req.query.eventName),
      source: listOf(req.query.source),
      user: listOf(req.query.user),
      workspace: listOf(req.query.workspace),
    },
  };
}

export function createStreamHandler(hub: Hub) {
  return async function streamEvents(req, res) {
    // a text search needs the database: better refused than answered with every event
    if (req.query.search) {
      res.status(400).json({ message: 'the events stream cannot filter by search' }).end();
      return;
    }
    const lastEventId = String(req.headers['last-event-id'] || req.query.lastEventId || '');

    try {
      const added = await hub.add(res, getViewer(req), () => {
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache, no-transform, private',
          // proxies such as nginx would otherwise hold events back
          'x-accel-buffering': 'no',
        });
      }, LAST_EVENT_ID.test(lastEventId) ? lastEventId : undefined);

      if (!added) {
        res.status(429).json({ message: 'too many open event streams' }).end();
      }
    } catch (err) {
      logger.error('failed to open an events stream', err);
      if (res.headersSent) {
        res.end();
      } else {
        res.status(503).json({ message: 'the events stream is unavailable' }).end();
      }
    }
  };
}
