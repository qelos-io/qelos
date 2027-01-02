import { initializeSdk } from '../services/config/sdk.mjs';
import { logger, red } from '../services/utils/logger.mjs';
import { parseTime, fetchEvents, parseMetadataPaths, renderEvent, formatEventDetails } from '../services/log/events.mjs';
import { followEvents } from '../services/log/follow.mjs';

export default async function logController(argv) {
  const { id, kind, source, eventName, time, follow, json, compact } = argv;
  const paths = parseMetadataPaths(argv.metadata);
  try {
    if (id) {
      const sdk = await initializeSdk();
      const event = await sdk.events.getEvent(id);
      // the whole event has its metadata already; with paths, only those are printed
      console.log(paths?.length ? renderEvent(event, { json, paths }) : formatEventDetails(event, { compact }));
      return;
    }
    const windowMs = parseTime(time);
    const sdk = await initializeSdk();
    const filters = { kind, source, eventName };
    const print = (event) => console.log(renderEvent(event, { json, paths, compact }));

    const to = new Date();
    const from = new Date(to.getTime() - windowMs);
    const printed = await fetchEvents(sdk, filters, from, to);
    printed.forEach(print);
    // stderr, so piped and --json output stay clean
    if (!printed.length) {
      console.error(`No logs in the last ${time}. ${follow ? 'Waiting for new ones...' : 'Look further back with -t, e.g. qelos log -t 7d'}`);
    }

    if (!follow) return;

    const stop = followEvents(sdk, filters, { from, to, printed, print, warn: (message) => console.error(red(message)) });

    process.on('SIGINT', () => {
      stop();
      process.exit(0);
    });
    await new Promise(() => {});
  } catch (error) {
    logger.error('Failed to fetch logs', error);
    process.exit(1);
  }
}
