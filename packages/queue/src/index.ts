import type { Queue, QueueConfig } from './types.js';

export * from './config.js';
export type * from './types.js';

// a driver and its client library are only loaded when its provider is the configured one
const drivers: Record<QueueConfig['provider'], () => Promise<{ createDriver: (config: any) => Promise<Queue> }>> = {
  redis: () => import('./drivers/redis.js'),
  sqs: () => import('./drivers/sqs.js'),
  kafka: () => import('./drivers/kafka.js'),
};

export async function createQueue(config: QueueConfig): Promise<Queue> {
  const { createDriver } = await drivers[config.provider]();
  return createDriver(config);
}
