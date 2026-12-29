import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { getQueueConfig } from '../src/index';

describe('getQueueConfig', () => {
  test('is disabled without a provider', () => {
    assert.equal(getQueueConfig({ REDIS_URL: 'redis://x', QUEUE_URL: 'redis://y' }), null);
  });

  test('the redis of the app is not taken for a queue', () => {
    assert.throws(() => getQueueConfig({ QUEUE_PROVIDER: 'redis', REDIS_URL: 'redis://cache', REDIS_HOST: 'cache' }), /QUEUE_URL/);
  });

  test('valkey takes an address with or without a scheme', () => {
    const config = getQueueConfig({ QUEUE_PROVIDER: 'valkey', QUEUE_URL: 'queue-service:6379' }, 'events');
    assert.deepEqual(config, { provider: 'redis', url: 'redis://queue-service:6379', name: 'qelos:queue:events', visibilityTimeout: 60_000 });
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
