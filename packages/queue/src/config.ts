import type { QueueConfig } from './types.js';

type Env = Record<string, string | undefined>;

function required(env: Env, key: string, provider: string): string {
  const value = env[key];
  if (!value) throw new Error(`${key} is required when QUEUE_PROVIDER is "${provider}"`);
  return value;
}

/**
 * The queue described by the environment, or `null` when `QUEUE_PROVIDER` is not set.
 * A provider with missing settings throws, so a misconfiguration is not mistaken for "disabled".
 */
export function getQueueConfig(env: Env = process.env, channel = 'default'): QueueConfig | null {
  const provider = env.QUEUE_PROVIDER?.trim().toLowerCase();
  if (!provider) return null;

  const prefix = env.QUEUE_PREFIX || 'qelos';
  const visibilityTimeout = Number(env.QUEUE_VISIBILITY_TIMEOUT) || 60_000;

  switch (provider) {
    case 'redis':
    case 'valkey': {
      const url = env.QUEUE_URL || env.REDIS_URL || (env.REDIS_HOST ? `${env.REDIS_HOST}:${env.REDIS_PORT || 6379}` : undefined);
      if (!url) throw new Error(`QUEUE_URL or REDIS_URL is required when QUEUE_PROVIDER is "${provider}"`);
      return { provider: 'redis', url: url.includes('://') ? url : `redis://${url}`, name: `${prefix}:queue:${channel}`, visibilityTimeout };
    }
    case 'sqs':
      return {
        provider: 'sqs',
        queueUrl: required(env, 'QUEUE_URL', provider),
        region: env.QUEUE_SQS_REGION || env.AWS_REGION,
        endpoint: env.QUEUE_SQS_ENDPOINT,
        visibilityTimeout,
      };
    case 'kafka': {
      const username = env.QUEUE_KAFKA_USERNAME;
      return {
        provider: 'kafka',
        brokers: required(env, 'QUEUE_URL', provider).split(',').map((broker) => broker.trim()),
        topic: env.QUEUE_KAFKA_TOPIC || `${prefix}-${channel}`,
        groupId: env.QUEUE_KAFKA_GROUP || `${prefix}-${channel}`,
        ssl: env.QUEUE_KAFKA_SSL === 'true' || !!env.QUEUE_KAFKA_CA || !!username,
        ca: env.QUEUE_KAFKA_CA,
        sasl: username ? {
          mechanism: (env.QUEUE_KAFKA_SASL_MECHANISM || 'scram-sha-256').toLowerCase(),
          username,
          password: required(env, 'QUEUE_KAFKA_PASSWORD', provider),
        } : undefined,
      };
    }
    default:
      throw new Error(`unknown QUEUE_PROVIDER "${provider}". Use redis, valkey, sqs or kafka`);
  }
}
