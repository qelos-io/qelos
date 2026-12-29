# @qelos/queue

A provider agnostic batch queue. `QUEUE_PROVIDER` selects the driver, and only that driver's client library is loaded.
Without it, `getQueueConfig()` returns `null` and nothing else needs to run.

```ts
const config = getQueueConfig(process.env, 'events');
if (config) {
  const queue = await createQueue(config);
  await queue.consume(async (messages) => {}, { batchSize: 500 });
  await queue.publish('hello');
}
```

| `QUEUE_PROVIDER` | Settings |
|---|---|
| `redis`, `valkey` (also Upstash Redis, with a `rediss://` URL) | `QUEUE_URL`, falls back to `REDIS_URL` / `REDIS_HOST` |
| `sqs` | `QUEUE_URL` (queue URL), `QUEUE_SQS_REGION` or `AWS_REGION`, the usual AWS credentials, `QUEUE_SQS_ENDPOINT` |
| `kafka` | `QUEUE_URL` (comma separated brokers), `QUEUE_KAFKA_TOPIC`, `QUEUE_KAFKA_GROUP`, `QUEUE_KAFKA_SSL`, `QUEUE_KAFKA_CA`, `QUEUE_KAFKA_USERNAME`, `QUEUE_KAFKA_PASSWORD`, `QUEUE_KAFKA_SASL_MECHANISM` |

Also: `QUEUE_PREFIX` (default `qelos`) and `QUEUE_VISIBILITY_TIMEOUT` in milliseconds (default `60000`).

Delivery is at least once.
