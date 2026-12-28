import { hostname } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { createClient } from 'redis';
import type { Queue, RedisQueueConfig } from '../types.js';

const GROUP = 'workers';
const BLOCK = 2000;

/** Redis Streams with a consumer group. Works with Redis 6.2+, Valkey and Upstash Redis. */
export async function createDriver({ url, name, visibilityTimeout }: RedisQueueConfig): Promise<Queue> {
  const consumer = `${hostname()}:${process.pid}`;
  const onError = (err: Error) => console.warn('queue redis connection error:', err.message);
  // without the offline queue a publish fails right away while the server is unreachable
  const publisher = createClient({ url, disableOfflineQueue: true }).on('error', onError);
  await publisher.connect();

  let reader: typeof publisher | undefined;
  let loop: Promise<void> | undefined;
  let closed = false;

  async function createGroup() {
    try {
      await reader!.xGroupCreate(name, GROUP, '0', { MKSTREAM: true });
    } catch (err: any) {
      if (!err.message.includes('BUSYGROUP')) throw err;
    }
  }

  return {
    async publish(message) {
      await publisher.xAdd(name, '*', { message });
    },

    async consume(handler, { batchSize }) {
      // blocking reads hold their connection
      reader = publisher.duplicate().on('error', onError);
      await reader.connect();
      await createGroup();

      async function handle(entries: any[]) {
        if (!entries.length) return;
        await handler(entries.map((entry) => entry.message.message));
        const ids = entries.map((entry) => entry.id);
        await publisher.multi().xAck(name, GROUP, ids).xDel(name, ids).exec();
      }

      loop = (async () => {
        let nextClaim = 0;
        while (!closed) {
          try {
            // take over what a failed or crashed consumer never acknowledged
            if (Date.now() >= nextClaim) {
              nextClaim = Date.now() + Math.min(visibilityTimeout, 30_000);
              const claimed = await reader!.xAutoClaim(name, GROUP, consumer, visibilityTimeout, '0', { COUNT: batchSize });
              await handle(claimed.messages.filter(Boolean));
            }
            const streams = await reader!.xReadGroup(GROUP, consumer, { key: name, id: '>' }, { COUNT: batchSize, BLOCK }) as any;
            await handle(streams?.[0]?.messages || []);
          } catch (err: any) {
            if (closed) break;
            console.warn('queue batch failed, it will be delivered again:', err.message);
            await sleep(1000);
            // the stream and its group are gone after a flush, an eviction or a restart without persistence
            if (err.message.includes('NOGROUP')) await createGroup().catch(() => {});
          }
        }
      })();
    },

    async close() {
      closed = true;
      await loop;
      await Promise.allSettled([reader?.close(), publisher.close()]);
    },
  };
}
