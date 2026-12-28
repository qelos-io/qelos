import BaseSDK, { relativeUrlPath } from './base-sdk.js';
import { QelosSDKOptions } from './types.js';
import type { IQelosEvent } from './administrator/events.js';

export type { IQelosEvent };

export interface IEventsStreamFilters {
  kind?: string | string[];
  eventName?: string | string[];
  source?: string | string[];
  user?: string | string[];
  workspace?: string | string[];
}

export interface IEventsStreamOptions extends IEventsStreamFilters {
  onEvent: (event: IQelosEvent) => void;
  /** resume after this event id */
  lastEventId?: string;
  /** some events since the last connection are no longer kept: reload what depends on them */
  onGap?: () => void;
  /** called on every failed attempt. `fatal` means the stream will not be retried */
  onError?: (error: Error, fatal: boolean) => void;
}

export interface IEventsStream {
  close(): void;
}

const PATH = '/api/events';
const MAX_DELAY = 30_000;
/** statuses that will not change by trying again */
const FATAL = new Set([400, 401, 403, 404, 406]);

/**
 * Reads a server sent events body. `onMessage` gets every message, and `onId` the latest id.
 */
export async function readServerSentEvents(
  body: ReadableStream<Uint8Array>,
  onMessage: (event: string, data: string) => void,
  onId: (id: string) => void,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = 'message';
  let data: string[] = [];
  let id: string | undefined;

  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });

    let end: number;
    while ((end = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, end).replace(/\r$/, '');
      buffer = buffer.slice(end + 1);

      if (!line) {
        // the id only counts once its message is complete
        if (id !== undefined) onId(id);
        if (data.length) onMessage(event, data.join('\n'));
        event = 'message';
        data = [];
        id = undefined;
        continue;
      }
      const colon = line.indexOf(':');
      if (colon === 0) continue;
      const field = colon === -1 ? line : line.slice(0, colon);
      const content = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'data') data.push(content);
      else if (field === 'event') event = content;
      else if (field === 'id') id = content;
    }
  }
}

export default class QlEventsStream extends BaseSDK {
  constructor(private streamOptions: QelosSDKOptions) {
    super(streamOptions);
  }

  /**
   * Listens to the events of the app, reconnecting and resuming until closed. For admins only:
   * every event of the tenant arrives.
   */
  subscribe({ onEvent, onGap, onError, lastEventId, ...filters }: IEventsStreamOptions): IEventsStream {
    const abort = new AbortController();
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value?.length) query.set(key, [value].flat().join(','));
    }
    const url = PATH + (query.size ? `?${query}` : '');

    const connect = async () => {
      let delay = 1000;
      let refreshed = false;

      while (!abort.signal.aborted) {
        try {
          const res = await this.callApi(url, {
            signal: abort.signal,
            headers: { accept: 'text/event-stream', ...(lastEventId ? { 'last-event-id': lastEventId } : {}) },
          });

          if (!res.ok || !res.body) {
            // an expired access token gets one refresh
            if (res.status === 401 && !refreshed && this.streamOptions.forceRefresh && this.streamOptions.extraHeaders) {
              refreshed = true;
              await this.streamOptions.extraHeaders(relativeUrlPath(url), true);
              continue;
            }
            const error = new Error(`events stream failed with status ${res.status}`);
            if (FATAL.has(res.status)) {
              onError?.(error, true);
              return;
            }
            throw error;
          }

          // a server without the stream answers with the list of past events
          if (!res.headers.get('content-type')?.includes('text/event-stream')) {
            await res.body.cancel();
            onError?.(new Error('the server does not stream events'), true);
            return;
          }

          delay = 1000;
          refreshed = false;
          await readServerSentEvents(res.body, (event, data) => {
            if (event === 'gap') return onGap?.();
            if (event !== 'message') return;
            try {
              onEvent(JSON.parse(data));
            } catch (err) {
              onError?.(err as Error, false);
            }
          }, (id) => (lastEventId = id));
        } catch (err) {
          if (abort.signal.aborted) return;
          onError?.(err as Error, false);
        }

        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, delay);
          abort.signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
        });
        delay = Math.min(delay * 2, MAX_DELAY);
      }
    };

    connect();
    return { close: () => abort.abort() };
  }

  /**
   * One upstream stream shared by many local listeners, for a server that passes events on to its own
   * users. Each listener decides with `filter` what its user may receive: an admin token sees everything.
   * The stream is open only while someone listens.
   */
  createRelay(options: Omit<IEventsStreamOptions, 'onEvent'> = {}) {
    const listeners = new Set<{ filter: (event: IQelosEvent) => boolean, listener: (event: IQelosEvent) => void }>();
    let stream: IEventsStream | undefined;
    let lastSeen = options.lastEventId;

    const close = () => {
      stream?.close();
      stream = undefined;
      listeners.clear();
    };

    return {
      listen: (filter: (event: IQelosEvent) => boolean, listener: (event: IQelosEvent) => void) => {
        const entry = { filter, listener };
        listeners.add(entry);
        stream ||= this.subscribe({
          ...options,
          lastEventId: lastSeen,
          onError: (error, fatal) => {
            if (fatal) stream = undefined;
            options.onError?.(error, fatal);
          },
          onEvent: (event) => {
            for (const { filter, listener } of listeners) {
              // one failing listener must not keep the event from the others
              try {
                if (filter(event)) listener(event);
              } catch (err) {
                options.onError?.(err as Error, false);
              }
            }
          },
        });
        return () => {
          listeners.delete(entry);
          if (!listeners.size) close();
        };
      },
      close,
    };
  }
}
