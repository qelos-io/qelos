---
title: Events Stream (SSE)
editLink: true
---
# Events Stream

`GET /api/events` with `Accept: text/event-stream` keeps a [server-sent events](https://developer.mozilla.org/docs/Web/API/Server-sent_events) connection open and sends platform events as they are saved, so your servers do not have to poll. Without that header the same path returns the [list of past events](#request).

It is for **admins only** (`PRIVILEGED_EDIT_ROLES`), like the list: a listener receives every event of the tenant. It is **on by default** wherever the plugins service has a Redis. Turned off, a stream request gets `406`.

## Settings

Set these on the **plugins** service (in Helm: `plugins.environment`):

| Variable | Default | |
|---|---|---|
| `EVENTS_STREAM` | on with a Redis | `false` turns the stream off |
| `EVENTS_STREAM_REDIS_URL` | the app's Redis | Redis 6.2+, Valkey or Upstash Redis |
| `EVENTS_STREAM_HISTORY_TTL` | `60000` | milliseconds an event is kept, only to cover a reconnect |
| `EVENTS_STREAM_HISTORY` | `10000` | most events kept at once, across all tenants |
| `EVENTS_STREAM_MAX_CONNECTIONS` | `100` | open streams per user, on each replica. Instances sharing an API token count as one user |
| `EVENTS_STREAM_MAX_AGE` | `900000` | milliseconds before a connection is closed, so the client authenticates again |
| `EVENTS_STREAM_HEARTBEAT` | `25000` | milliseconds between keep-alive comments |

```yaml
plugins:
  environment:
    EVENTS_STREAM: "false"
```

## Request

Query parameters narrow the stream, each a comma separated list: `kind`, `eventName`, `source`, `user`, `workspace`. `search` is refused with `400`, and `period`, `from` and `to` do not apply to events yet to come. You only ever receive events of your own tenant.

```
GET /api/events?kind=post,comment
Accept: text/event-stream
Last-Event-ID: 1798434356056-0
```

Each message's `data` is the event as JSON. The stream is for live events: nothing is kept for a tenant nobody listens to. `Last-Event-ID` (or `?lastEventId=`) replays what was missed during a short disconnection. When some of it may no longer be kept, an `event: gap` message is sent first: reload the data you show.

## SDK

```typescript
const sdk = new QelosAdministratorSDK({ appUrl, apiToken, fetch });

const stream = sdk.events.subscribe({
  kind: 'post',
  onEvent: (event) => console.log(event),
  onGap: () => reloadFeed(),
});

stream.close();
```

It reconnects and resumes by itself. It stops on `400`, `401`, `403`, `404` and `406`, calling `onError(error, true)`.

## Relaying to your own users

For an app with many users, open one admin stream per server instance and pass events on yourself. Your app decides who receives what.

```typescript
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
