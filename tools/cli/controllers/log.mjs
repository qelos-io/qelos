import { initializeSdk } from '../services/config/sdk.mjs';
import { logger, red } from '../services/utils/logger.mjs';
import { parseTime, fetchEvents, formatEvent, formatEventDetails } from '../services/log/events.mjs';
import { followEvents } from '../services/log/follow.mjs';

export default async function logController(argv) {
  const { id, kind, source, eventName, time, follow, json } = argv;
  try {
    if (id) {
      const sdk = await initializeSdk();
      console.log(formatEventDetails(await sdk.events.getEvent(id)));
      return;
    }
    const windowMs = parseTime(time);
    const sdk = await initializeSdk();
    const filters = { kind, source, eventName };
    const print = (event) => console.log(json ? JSON.stringify(event) : formatEvent(event));

    const to = new Date();
    const from = new Date(to.getTime() - windowMs);
    const printed = await fetchEvents(sdk, filters, from, to);
    printed.forEach(print);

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
