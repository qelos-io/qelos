import { start, config } from '@qelos/api-kit';
import { connect } from './server/models';
import { mongoUri } from './config';
import { loadRoutes } from './server/routes';

// catch any error and print it
process.on('uncaughtException', (err) => {
  console.error(err)
})

connect(mongoUri)

config({
  bodyParser: null,
})

loadRoutes().then(async () => {
  await import('./server/services/hook-events-subscriber');
  // without a queue, its code is not even loaded
  if (process.env.QUEUE_PROVIDER) {
    await (await import('./server/services/events-ingest/queue')).startEventsQueue();
  }
  return start('Plugins Service', process.env.PORT || 9006, process.env.IP || '127.0.0.1')
})
