import { getRouter, verifyUser, populateUser, getBodyParser } from '@qelos/api-kit';
import { onlyEditPrivileged, onlyEditPrivilegedOrPlugin } from '../middlewares/privileged-check';
import { createEvent, getAllEvents, getEvent, getEventsCount, getEventsSum, getEventsOverview, getFilterOptions } from '../controllers/events';

const eventsRouter = getRouter();

// room for a batch, and read only after the caller was let in
const parseEvents = getBodyParser({ limit: '1mb' });

const AUTHENTICATION_MIDDLEWARES = [populateUser, verifyUser, onlyEditPrivileged]

eventsRouter
  .get('/api/events', AUTHENTICATION_MIDDLEWARES.concat(getAllEvents))
  .get('/api/events/filter-options', AUTHENTICATION_MIDDLEWARES.concat(getFilterOptions))
  .get('/api/events/count', AUTHENTICATION_MIDDLEWARES.concat(getEventsCount))
  .get('/api/events/overview', AUTHENTICATION_MIDDLEWARES.concat(getEventsOverview))
  .get('/api/events/sum', AUTHENTICATION_MIDDLEWARES.concat(getEventsSum))
  .post('/api/events', [populateUser, verifyUser, onlyEditPrivilegedOrPlugin, parseEvents, createEvent])

eventsRouter.post('/internal-api/events', parseEvents, createEvent);

eventsRouter.get('/api/events/:eventId', AUTHENTICATION_MIDDLEWARES.concat(getEvent));

export default eventsRouter;
