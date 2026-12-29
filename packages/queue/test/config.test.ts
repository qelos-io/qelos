import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { getQueueConfig } from '../src/index';

describe('getQueueConfig', () => {
  test('is disabled without a provider', () => {
    assert.equal(getQueueConfig({ REDIS_URL: 'redis://x', QUEUE_URL: 'redis://y' }), null);
  });

  test('valkey falls back to the redis of the app', () => {
    const config = getQueueConfig({ QUEUE_PROVIDER: 'valkey', REDIS_HOST: 'redis-service', REDIS_PORT: '6379' }, 'events');
    assert.deepEqual(config, { provider: 'redis', url: 'redis://redis-service:6379', name: 'qelos:queue:events', visibilityTimeout: 60_000 });
  });

  test('managed kafka uses TLS and SASL', () => {
    const config: any = getQueueConfig({ QUEUE_PROVIDER: 'kafka', QUEUE_URL: 'a:1, b:2', QUEUE_KAFKA_USERNAME: 'u', QUEUE_KAFKA_PASSWORD: 'p' });
    assert.deepEqual(config.brokers, ['a:1', 'b:2']);
    assert.equal(config.ssl, true);
    assert.equal(config.sasl.mechanism, 'scram-sha-256');
  });

  test('incomplete or unknown settings are an error, not "disabled"', () => {
    assert.throws(() => getQueueConfig({ QUEUE_PROVIDER: 'sqs' }), /QUEUE_URL/);
    assert.throws(() => getQueueConfig({ QUEUE_PROVIDER: 'rabbit' }), /unknown/);
  });
});
