/**
 * `GET /api/events/stream`: server sent events. Only loaded when `EVENTS_STREAM` is on.
 */
import { getScopeToCurrentUser } from '@qelos/api-kit';
import { privilegedEditingRoles } from '../../config';
import type { Hub } from '../services/events-stream/hub';
import type { EventPattern, Viewer } from '../services/events-stream/visibility';
import logger from '../services/logger';

const LAST_EVENT_ID = /^\d+-\d+$/;

function listOf(value: unknown): string[] | undefined {
  const list = [value].flat().join(',').split(',').filter(item => item && item !== '*' && item !== 'undefined');
  return list.length ? list : undefined;
}

export function getViewer(req: any): Viewer {
  const user = req.user;
  return {
    tenant: req.headers.tenant,
    userId: String(user._id || ''),
    workspaceId: user.workspace?._id ? String(user.workspace._id) : undefined,
    all: !getScopeToCurrentUser(req) && !!user.roles?.some(role => privilegedEditingRoles.includes(role)),
    filters: {
      kind: listOf(req.query.kind),
      eventName: listOf(req.query.eventName),
      source: listOf(req.query.source),
    },
  };
}

export function createStreamHandler(hub: Hub, userEvents: EventPattern[]) {
  return async function streamEvents(req, res) {
    const viewer = getViewer(req);
    if (!viewer.all && !userEvents.length) {
      res.status(403).json({ message: 'the events stream is not open to users' }).end();
      return;
    }
    const lastEventId = String(req.headers['last-event-id'] || req.query.lastEventId || '');

    try {
      const added = await hub.add(res, viewer, () => {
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
