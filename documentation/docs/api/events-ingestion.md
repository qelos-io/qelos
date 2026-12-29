---
title: Events Ingestion
editLink: true
---
# Events Ingestion

`POST /api/events` takes one event, or an array of up to 500. It answers before anything is stored.

By default each request is written to the database as it arrives. With a **queue**, events are saved in batches of up to 500, and they survive a restart of the service.

## Turning the queue on

Set these on the **plugins** service (in Helm: `plugins.environment`). Without `QUEUE_PROVIDER` no queue code is loaded.

| `QUEUE_PROVIDER` | Settings |
|---|---|
| `redis`, `valkey` (also Upstash Redis, with a `rediss://` URL) | `QUEUE_URL` (required) |
| `sqs` | `QUEUE_URL` (queue URL), `AWS_REGION` and AWS credentials |
| `kafka` | `QUEUE_URL` (brokers), `QUEUE_KAFKA_USERNAME`, `QUEUE_KAFKA_PASSWORD`, `QUEUE_KAFKA_CA`, `QUEUE_KAFKA_TOPIC` |

`EVENTS_QUEUE_BATCH` changes the batch size.

::: warning
Keep the queue apart from the cache's Redis. A cache that evicts keys (the Helm chart's does, with `allkeys-lru`) can drop every queued event when it is full.
:::

For a queue inside the cluster:

```yaml
queue:
  internal:
    enabled: true
    # storage: 1Gi
    # storageClassName: do-block-storage
plugins:
  environment:
    QUEUE_PROVIDER: valkey
    QUEUE_URL: redis://queue-service:6379
```

It writes to its own volume (an append-only file, synced every second), so waiting events survive restarts and upgrades. A crash of the node can lose about the last second.

- Keep `storage` at three times `maxMemory` or more, which leaves room to compact the file.
- Turning the queue off keeps the volume, so nothing is lost by mistake. Delete the `queue-data` claim to remove it.
- It is a single instance: while it restarts, events are saved directly to the database.

## Delivery

- Events are saved and dispatched once, even when the queue delivers a message again.
- If the queue refuses an event, it is saved directly.
- A crash between the answer and the publish loses that request's events, as before.
- An event can reach integrations later than without a queue.

## SDK

```typescript
const dispatcher = sdk.events.createDispatcher({ flushInterval: 100, maxBatch: 100 });

dispatcher.dispatch({ source: 'app', kind: 'post', eventName: 'liked' }); // returns at once
await dispatcher.flush(); // before the process exits
```

`sdk.events.dispatch()` still sends one event and waits for the answer.
