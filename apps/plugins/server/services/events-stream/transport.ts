import { setTimeout as sleep } from 'node:timers/promises';
import { createClient } from 'redis';
import logger from '../logger';
import type { StreamedEvent } from './viewer';

export interface Entry {
  id: string;
  event: StreamedEvent;
}

/** A short, capped log of recent events that every replica reads in full. */
export interface EventsTransport {
  publish(event: StreamedEvent): Promise<void>;
  /** calls back for every event published from now on */
  listen(onEntry: (entry: Entry) => void): Promise<void>;
  /** events published after `id`, oldest first */
  since(id: string): Promise<{ entries: Entry[], trimmed: boolean }>;
  lastId(): Promise<string>;
  /**
   * Records the tenant's events, on every replica, for the history's length from now. Resolves
   * whether they were recorded already.
   */
  watch(tenant: string): Promise<boolean>;
  /** whether anyone listens to the tenant, on any replica */
  isWatched(tenant: string): boolean;
  /** reads which tenants the other replicas listen to */
  reload(): Promise<void>;
  close(): Promise<void>;
}

/** Whether events after `id` may have left the history already. */
export function mayHaveMissed(id: string, ttl: number, oldest: string | undefined, full: boolean, now = Date.now()) {
  // older than what is kept, or pushed out by newer events
  return Number(id.split('-')[0]) < now - ttl || (full && !!oldest && compareIds(oldest, id) > 0);
}

/** Stream ids are `<milliseconds>-<sequence>` */
export function compareIds(a: string, b: string) {
  const [aTime, aSeq] = a.split('-').map(Number);
  const [bTime, bSeq] = b.split('-').map(Number);
  return aTime - bTime || aSeq - bSeq;
}

const toEntry = ({ id, message }: any): Entry => ({ id, event: JSON.parse(message.event) });

export async function createRedisTransport(url: string, key: string, maxLength: number, ttl: number): Promise<EventsTransport> {
  const onError = (err: Error) => logger.error('events stream redis error', err.message);
  const client = createClient({ url, disableOfflineQueue: true }).on('error', onError);
  await client.connect();
  // blocking reads hold their connection
  const reader = client.duplicate().on('error', onError);
  await reader.connect();
  let closed = false;

  // a sorted set of tenants by the time their mark runs out, announced as they are added
  const watchedKey = `${key}:watched`;
  const watched = new Map<string, number>();
  const mark = (tenant: string, until: number) => watched.set(tenant, Math.max(until, watched.get(tenant) || 0));

  async function reload() {
    const now = Date.now();
    await client.zRemRangeByScore(watchedKey, 0, now);
    for (const { value, score } of await client.zRangeWithScores(watchedKey, 0, -1)) mark(value, score);
    for (const [tenant, until] of watched) {
      if (until <= now) watched.delete(tenant);
    }
  }

  const subscriber = client.duplicate().on('error', onError);
  await subscriber.connect();
  await subscriber.subscribe(watchedKey, (tenant) => { mark(tenant, Date.now() + ttl); });
  await reload();

  async function lastId() {
    const [last] = await client.xRevRange(key, '+', '-', { COUNT: 1 }) as any[];
    return last?.id || '0-0';
  }

  return {
    async publish(event) {
      // one round trip: add, drop what is too old, and let the whole stream go when nothing follows
      await client.multi()
        .xAdd(key, '*', { event: JSON.stringify(event) }, {
          TRIM: { strategy: 'MAXLEN', strategyModifier: '~', threshold: maxLength },
        })
        .xTrim(key, 'MINID', Date.now() - ttl)
        .pExpire(key, ttl)
        .exec();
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
      const [entries, [oldest], length] = await Promise.all([
        client.xRange(key, `(${id}`, '+', { COUNT: maxLength }) as Promise<any[]>,
        client.xRange(key, '-', '+', { COUNT: 1 }) as Promise<any[]>,
        client.xLen(key),
      ]);
      return { entries: entries.map(toEntry), trimmed: mayHaveMissed(id, ttl, oldest?.id, length >= maxLength) };
    },

    lastId,
    reload,

    async watch(tenant) {
      const now = Date.now();
      const [before] = await client.multi()
        .zScore(watchedKey, tenant)
        .zAdd(watchedKey, { score: now + ttl, value: tenant })
        .publish(watchedKey, tenant)
        .exec() as unknown as [number | null];
      mark(tenant, now + ttl);
      return Number(before) > now;
    },

    isWatched: (tenant) => (watched.get(tenant) || 0) > Date.now(),

    async close() {
      closed = true;
      reader.destroy();
      subscriber.destroy();
      await client.close();
    },
  };
}
