import { getRouter, verifyUser, populateUser, getBodyParser } from '@qelos/api-kit';
import { onlyEditPrivileged, onlyEditPrivilegedOrPlugin } from '../middlewares/privileged-check';
import { createEvent, getAllEvents, getEvent, getEventsCount, getEventsSum, getEventsOverview, getFilterOptions } from '../controllers/events';

const eventsRouter = getRouter();

const AUTHENTICATION_MIDDLEWARES = [populateUser, verifyUser, onlyEditPrivileged]

eventsRouter
  .get('/api/events', AUTHENTICATION_MIDDLEWARES.concat(getAllEvents))
  .get('/api/events/filter-options', AUTHENTICATION_MIDDLEWARES.concat(getFilterOptions))
  .get('/api/events/count', AUTHENTICATION_MIDDLEWARES.concat(getEventsCount))
  .get('/api/events/overview', AUTHENTICATION_MIDDLEWARES.concat(getEventsOverview))
  .get('/api/events/sum', AUTHENTICATION_MIDDLEWARES.concat(getEventsSum))
  .post('/api/events', [getBodyParser(), populateUser, verifyUser, onlyEditPrivilegedOrPlugin, createEvent])

eventsRouter.post('/internal-api/events', getBodyParser(), createEvent);

const isStreamOn = process.env.EVENTS_STREAM === 'true';

/** Registered before `/:eventId`, which would otherwise take `stream` for an id. */
export async function loadEventsStreamRoute() {
  // without the setting, the code of the stream is not even loaded
  const stream = isStreamOn
    ? await (await import('../services/events-stream')).loadEventsStream()
    : (_req, res) => res.status(404).json({ message: 'the events stream is not enabled' }).end();

  eventsRouter.get('/api/events/stream', isStreamOn ? [populateUser, verifyUser, stream] as any[] : [stream]);
  eventsRouter.get('/api/events/:eventId', AUTHENTICATION_MIDDLEWARES.concat(getEvent));
}

export default eventsRouter;
