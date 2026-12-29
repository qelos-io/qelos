import { getRouter, verifyUser, populateUser, getBodyParser } from '@qelos/api-kit';
import { onlyEditPrivileged, onlyEditPrivilegedOrPlugin } from '../middlewares/privileged-check';
import { createEvent, getAllEvents, getEvent, getEventsCount, getEventsSum, getEventsOverview, getFilterOptions } from '../controllers/events';
import { isEventsStreamEnabled } from '../services/events-stream/settings';
import logger from '../services/logger';

const eventsRouter = getRouter();

// room for a batch, and read only after the caller was let in
const parseEvents = getBodyParser({ limit: '1mb' });

const refuse = (status: number, message: string) => (_req, res) => res.status(status).json({ message }).end();

let streamEvents = refuse(406, 'the events stream is not enabled');

export function loadEventsStream() {
  // when it is off, the code of the stream is not even loaded
  if (!isEventsStreamEnabled()) return;
  // clients retry a 503
  streamEvents = refuse(503, 'the events stream is not ready');
  // not awaited: the service must start even while Redis cannot be reached
  import('../services/events-stream')
    .then(async (stream) => { streamEvents = await stream.loadEventsStream(); })
    .catch((err) => logger.error('failed to start the events stream', err.message));
}

/** The same events, as a page of the past ones or as a stream of the coming ones. */
function listOrStream(req, res) {
  return req.headers.accept?.includes('text/event-stream') ? streamEvents(req, res) : getAllEvents(req, res);
}

const AUTHENTICATION_MIDDLEWARES = [populateUser, verifyUser, onlyEditPrivileged]

eventsRouter
  .get('/api/events', AUTHENTICATION_MIDDLEWARES.concat(listOrStream))
  .get('/api/events/filter-options', AUTHENTICATION_MIDDLEWARES.concat(getFilterOptions))
  .get('/api/events/count', AUTHENTICATION_MIDDLEWARES.concat(getEventsCount))
  .get('/api/events/overview', AUTHENTICATION_MIDDLEWARES.concat(getEventsOverview))
  .get('/api/events/sum', AUTHENTICATION_MIDDLEWARES.concat(getEventsSum))
  .post('/api/events', [populateUser, verifyUser, onlyEditPrivilegedOrPlugin, parseEvents, createEvent])

eventsRouter.post('/internal-api/events', parseEvents, createEvent);

eventsRouter.get('/api/events/:eventId', AUTHENTICATION_MIDDLEWARES.concat(getEvent));

export default eventsRouter;
