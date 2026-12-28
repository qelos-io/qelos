---
title: Events Stream (SSE)
editLink: true
---
# Events Stream

`GET /api/events/stream` keeps a [server-sent events](https://developer.mozilla.org/docs/Web/API/Server-sent_events) connection open and sends platform events as they are saved, so clients do not have to poll.

The stream is **off by default**.

## Turning it on

Set these on the **plugins** service (in Helm: `plugins.environment`):

| Variable | Default | |
|---|---|---|
| `EVENTS_STREAM` | | `true` turns the stream on |
| `EVENTS_STREAM_REDIS_URL` | the app's Redis | Redis 6.2+, Valkey or Upstash Redis |
| `EVENTS_STREAM_USER_EVENTS` | none | event types regular users may receive, as `source:kind:eventName` with `*`, comma separated |
| `EVENTS_STREAM_HISTORY` | `10000` | recent events kept for reconnecting clients, across all tenants |
| `EVENTS_STREAM_MAX_CONNECTIONS` | `10` | open streams per user, on each replica |
| `EVENTS_STREAM_MAX_AGE` | `900000` | milliseconds before a connection is closed, so the client authenticates again |
| `EVENTS_STREAM_HEARTBEAT` | `25000` | milliseconds between keep-alive comments |

```yaml
plugins:
  environment:
    EVENTS_STREAM: "true"
    EVENTS_STREAM_USER_EVENTS: "blueprints:post:*,blueprints:comment:create"
```

## Who receives what

| Caller | Receives |
|---|---|
| Privileged users (`PRIVILEGED_EDIT_ROLES`, by default `admin`) | every event of their tenant |
| Other users | events of an open type whose `user` is them, or whose workspace is their active one |
| Guests | nothing (`401`) |

With no `EVENTS_STREAM_USER_EVENTS`, regular users get `403`.

::: warning
Opening a type shows its whole event, including `metadata`, to every member of the event's workspace. This does not follow blueprint permissions: with a `user` scoped blueprint, workspace members still learn that an entity was created or changed.
:::

## Request

Query parameters, each a comma separated list: `kind`, `eventName`, `source`.

```
GET /api/events/stream?kind=post,comment
Last-Event-ID: 1798434356056-0
```

Each message's `data` is the event as JSON. `Last-Event-ID` (or `?lastEventId=`) replays what was missed. When part of it is no longer kept, an `event: gap` message is sent first: reload the data you show.

## SDK

```typescript
const stream = sdk.events.subscribe({
  kind: 'post',
  onEvent: (event) => console.log(event),
  onGap: () => reloadFeed(),
});

stream.close();
```

It reconnects and resumes by itself. It stops on `401`, `403` and `404`, calling `onError(error, true)`.

## Relaying to your own users

For an app with many users, open one admin stream per server instance and pass events on yourself. Your app decides who receives what.

```typescript
const sdk = new QelosAdministratorSDK({ appUrl, apiToken, fetch });
const relay = sdk.events.createRelay({ source: 'blueprints' });

app.get('/feed', (req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  const stop = relay.listen(
    (event) => follows(req.user, event.user), // required: an admin stream holds everyone's events
    (event) => res.write(`data: ${JSON.stringify(event)}\n\n`),
  );
  req.on('close', stop);
});
```

Keep the admin token on your server.
