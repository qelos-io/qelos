import { setTimeout as sleep } from 'node:timers/promises';
import { createClient } from 'redis';
import logger from '../logger';
import type { StreamedEvent } from './visibility';

export interface Entry {
  id: string;
  event: StreamedEvent;
}

/** A capped log of recent events that every replica reads in full. */
export interface EventsTransport {
  publish(event: StreamedEvent): Promise<void>;
  /** calls back for every event published from now on */
  listen(onEntry: (entry: Entry) => void): Promise<void>;
  /** events published after `id`, oldest first */
  since(id: string): Promise<{ entries: Entry[], trimmed: boolean }>;
  lastId(): Promise<string>;
  close(): Promise<void>;
}

/** Stream ids are `<milliseconds>-<sequence>` */
export function compareIds(a: string, b: string) {
  const [aTime, aSeq] = a.split('-').map(Number);
  const [bTime, bSeq] = b.split('-').map(Number);
  return aTime - bTime || aSeq - bSeq;
}

const toEntry = ({ id, message }: any): Entry => ({ id, event: JSON.parse(message.event) });

export async function createRedisTransport(url: string, key: string, maxLength: number): Promise<EventsTransport> {
  const onError = (err: Error) => logger.error('events stream redis error', err.message);
  const client = createClient({ url, disableOfflineQueue: true }).on('error', onError);
  await client.connect();
  // blocking reads hold their connection
  const reader = client.duplicate().on('error', onError);
  await reader.connect();
  let closed = false;

  async function lastId() {
    const [last] = await client.xRevRange(key, '+', '-', { COUNT: 1 }) as any[];
    return last?.id || '0-0';
  }

  return {
    async publish(event) {
      await client.xAdd(key, '*', { event: JSON.stringify(event) }, {
        TRIM: { strategy: 'MAXLEN', strategyModifier: '~', threshold: maxLength },
      });
    },

    async listen(onEntry) {
      let cursor = await lastId();
      (async () => {
        while (!closed) {
          try {
            const streams = await reader.xRead({ key, id: cursor }, { BLOCK: 5000, COUNT: 500 }) as any;
            for (const stream of streams || []) {
              for (const message of stream.messages) {
                cursor = message.id;
                onEntry(toEntry(message));
              }
            }
          } catch (err: any) {
            if (closed) break;
            logger.error('failed to read the events stream', err.message);
            await sleep(1000);
          }
        }
      })();
    },

    async since(id) {
      const [entries, [oldest]] = await Promise.all([
        client.xRange(key, `(${id}`, '+', { COUNT: maxLength }) as Promise<any[]>,
        client.xRange(key, '-', '+', { COUNT: 1 }) as Promise<any[]>,
      ]);
      return { entries: entries.map(toEntry), trimmed: !!oldest && compareIds(oldest.id, id) > 0 };
    },

    lastId,

    async close() {
      closed = true;
      reader.destroy();
      await client.close();
    },
  };
}
