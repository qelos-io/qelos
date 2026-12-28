import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import QlEventsStream from '../src/events-stream';

const headers = { 'content-type': 'text/event-stream' };
const sse = (...chunks: string[]) => new Response(new ReadableStream({
  start(controller) {
    chunks.forEach((chunk) => controller.enqueue(new TextEncoder().encode(chunk)));
    controller.close();
  },
}), { headers });

test('subscribe parses split messages, and resumes from the last id', async () => {
  const requests: any[] = [];
  const events: any[] = [];
  let gaps = 0;
  const responses = [
    sse('retry: 3000\n\n: ping\n\nid: 1-1\ndata: {"eventName"', ':"a"}\n\n'),
    sse('event: gap\ndata: {}\n\nid: 1-2\ndata: {"eventName":"b"}\n\n'),
    new Response('', { status: 403 }),
  ];
  const stream = new QlEventsStream({
    appUrl: 'http://app',
    fetch: async (url: any, init: any) => {
      requests.push([String(url), init.headers['last-event-id']]);
      return responses.shift()!;
    },
  } as any);

  await new Promise<void>((resolve) => {
    stream.subscribe({
      kind: ['post', 'comment'],
      onEvent: (event) => events.push(event.eventName),
      onGap: () => gaps++,
      onError: (_error, fatal) => fatal && resolve(),
    });
  });

  assert.deepEqual(events, ['a', 'b']);
  assert.equal(gaps, 1);
  assert.deepEqual(requests.map(([, id]) => id), [undefined, '1-1', '1-2']);
  assert.equal(requests[0][0], 'http://app/api/events?kind=post%2Ccomment');
});

test('a relay shares one stream between listeners', async () => {
  let opened = 0;
  let signal: AbortSignal;
  let push: (text: string) => void;
  const stream = new QlEventsStream({
    appUrl: 'http://app',
    fetch: async (_url: any, init: any) => {
      opened++;
      signal = init.signal;
      return new Response(new ReadableStream({
        start(controller) {
          push = (text) => controller.enqueue(new TextEncoder().encode(text));
          init.signal.addEventListener('abort', () => controller.error(new Error('aborted')));
        },
      }), { headers });
    },
  } as any);

  const relay = stream.createRelay();
  const seen: string[] = [];
  const stopA = relay.listen((event) => event.user === 'a', () => seen.push('a'));
  relay.listen(() => { throw new Error('broken'); }, () => {});
  const stopB = relay.listen(() => true, () => seen.push('b'));
  await new Promise((resolve) => setTimeout(resolve, 10));
  push!('data: {"user":"a"}\n\ndata: {"user":"z"}\n\n');
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(opened, 1);
  assert.deepEqual(seen, ['a', 'b', 'b']);
  stopA();
  stopB();
  relay.close();
  assert.equal(signal!.aborted, true);
});

test('a server that answers with the list is not retried', async () => {
  let requests = 0;
  const stream = new QlEventsStream({
    appUrl: 'http://app',
    fetch: async () => (requests++, new Response('{"events":[]}', { headers: { 'content-type': 'application/json' } })),
  } as any);
  const error = await new Promise<Error>((resolve) => stream.subscribe({ onEvent: () => {}, onError: resolve }));

  assert.match(error.message, /does not stream/);
  assert.equal(requests, 1);
});
