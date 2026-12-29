import { FOLLOW_INTERVAL_MS, fetchEvents } from './events.mjs';

/** how far before the last listing the stream replays from, to cover clocks that differ */
const REPLAY_MARGIN_MS = 30 * 1000;
/** ids remembered to print nothing twice */
const MAX_SEEN = 20000;

/**
 * Prints events as they arrive, from the server's events stream. A server without the stream is
 * polled instead. `printed` are the events listed already, covering `from` to `to`.
 */
export function followEvents(sdk, filters, { from, to, printed, print, warn, pollInterval = FOLLOW_INTERVAL_MS }) {
  const seen = new Set(printed.map((event) => event._id));
  let listedUntil = to;
  let busy = false;
  let timer;
  let stream;

  const emit = (event) => {
    if (seen.has(event._id) || new Date(event.created) < from) return;
    seen.add(event._id);
    if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value);
    print(event);
  };

  const catchUp = async () => {
    if (busy) return;
    busy = true;
    const now = new Date();
    try {
      (await fetchEvents(sdk, filters, listedUntil, now)).forEach(emit);
      listedUntil = now; // only advance after success so failed requests retry the same gap
    } catch (error) {
      warn(`Failed to fetch logs: ${error.response?.data?.message || error.message}`);
    } finally {
      busy = false;
    }
  };

  const poll = () => {
    timer ||= setInterval(catchUp, pollInterval);
  };

  // the SDK may be an older one, without the stream
  if (typeof sdk.events.subscribe !== 'function') {
    poll();
  } else {
    stream = sdk.events.subscribe({
      ...filters,
      lastEventId: `${Math.max(0, to.getTime() - REPLAY_MARGIN_MS)}-0`,
      onEvent: emit,
      onGap: catchUp,
      onError: (error, fatal) => {
        if (!fatal) return warn(`Events stream interrupted, reconnecting: ${error.message}`);
        warn(`No events stream (${error.message}), checking every ${pollInterval / 1000}s instead`);
        poll();
      },
    });
  }

  return () => {
    stream?.close();
    clearInterval(timer);
  };
}
