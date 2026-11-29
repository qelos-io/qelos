# @qelos/fastify-kit

Internal kit for Qelos services: Fastify HTTP servers, [undici](https://undici.nodejs.org) calls between services,
[pino](https://getpino.io) logging and process lifecycle. It replaces `@qelos/api-kit` one service at a time; the
gateway uses it today.

## Using it in a service

Depend on this kit only. Fastify, undici and pino come with it, so a service installs none of them. Import Fastify's
types from the kit, and type what the service adds to them through the kit's extension interfaces:

```ts
import type { FastifyRequest } from '@qelos/fastify-kit';

declare module '@qelos/fastify-kit' {
  interface RequestExtensions {
    user?: { _id: string };
  }
}
```

There are also `ReplyExtensions`, `ServerExtensions` and `RouteConfigExtensions`. Augmenting `FastifyRequest` itself
through the kit does not work, because TypeScript treats the re-exported interface as a second one.

A service needs TypeScript 5 to type-check against it.

## Server

```ts
import { createServer, start } from '@qelos/fastify-kit';

const app = createServer({ apiVersion: true });
app.get('/api/things', async () => []);
await start(app, 'Things', { port: 9000 });
```

`createServer` adds `GET /internal-api/health`, an access log, and in development `GET /api/shutdown`.
`start` closes the server gracefully on `SIGTERM` and `SIGINT`; register other cleanup with `onShutdown`.

## Calling a peer service

```ts
import { service } from '@qelos/fastify-kit';

const callContent = service('CONTENT', { port: 9001 });
const { data } = await callContent({ url: '/internal-api/host-tenant', params: { host } });
```

A status outside 2xx rejects with `HttpError` (pass `throwOnError: false` to receive it). Connections are kept alive
and shared by the process. Redirects are not followed.

## Proxying

```ts
import { enableProxy, forward } from '@qelos/fastify-kit';

app.register(async (scope) => {
  enableProxy(scope); // request bodies of this scope are streamed, not parsed
  scope.all('/api/things/*', (request, reply) => forward(reply, 'http://127.0.0.1:9000'));
});
```

## Environment

| Variable | Effect |
|---|---|
| `NODE_ENV` | `production` logs JSON lines asynchronously; anything else logs readable lines |
| `SHOW_LOGS` | write the access log in production too |
| `LOG_LEVEL` | pino level, `info` by default |
| `SHUTDOWN_TIMEOUT` | milliseconds to wait for open requests before exiting (10000 in production, 500 otherwise) |
| `<NAME>_SERVICE_PROTOCOL`, `_URL`, `_PORT` | where a peer service listens |

Services run the built `dist/`, so run `pnpm -F @qelos/fastify-kit build` after changing the kit.
