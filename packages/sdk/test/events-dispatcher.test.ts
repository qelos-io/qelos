import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import QlEvents from '../src/administrator/events';

function setup(status = 200) {
  const bodies: any[] = [];
  const events = new QlEvents({
    appUrl: 'http://app',
    fetch: async (_url: any, init: any) => {
      bodies.push(JSON.parse(init.body).map((event: any) => event.eventName));
      return new Response('', { status });
    },
  } as any);
  return { events, bodies };
}

test('the dispatcher groups events into requests', async () => {
  const { events, bodies } = setup();
  const dispatcher = events.createDispatcher({ maxBatch: 2, flushInterval: 5 });
  for (const eventName of ['a', 'b', 'c']) dispatcher.dispatch({ eventName });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(bodies, [['a', 'b'], ['c']]);
});

test('flush sends what is waiting, and failures are reported', async () => {
  const { events, bodies } = setup(503);
  const failed: any[] = [];
  const dispatcher = events.createDispatcher({ flushInterval: 60_000, onError: (_error, batch) => failed.push(...batch) });
  dispatcher.dispatch({ eventName: 'a' });
  await dispatcher.flush();
  assert.deepEqual(bodies, [['a']]);
  assert.equal(failed.length, 1);
});
