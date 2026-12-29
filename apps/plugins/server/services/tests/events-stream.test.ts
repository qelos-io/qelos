import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHub, Connection } from '../events-stream/hub';
import { compareIds, Entry, EventsTransport, mayHaveMissed } from '../events-stream/transport';
import { isWanted, StreamedEvent, Viewer } from '../events-stream/viewer';
import { isEventsStreamEnabled } from '../events-stream/settings';
import { createStreamHandler } from '../../controllers/events-stream';

const event = (extra: Partial<StreamedEvent> = {}): StreamedEvent =>
  ({ tenant: 't1', source: 'blueprints', kind: 'post', eventName: 'create', user: 'u1', ...extra });
const viewer = (extra: Partial<Viewer> = {}): Viewer => ({ tenant: 't1', userId: 'u1', filters: {}, ...extra });

describe('which events a listener gets', () => {
  test('nothing of another tenant', () => {
    assert.equal(isWanted(viewer(), event({ tenant: 't2' })), false);
  });

  test('every event of the tenant, whoever it belongs to', () => {
    assert.equal(isWanted(viewer(), event({ user: 'other', kind: 'secret' })), true);
  });

  test('filters narrow the stream', () => {
    assert.equal(isWanted(viewer({ filters: { eventName: ['delete'] } }), event()), false);
    assert.equal(isWanted(viewer({ filters: { kind: ['post'] } }), event()), true);
  });
});

function memoryTransport() {
  const log: Entry[] = [];
  const watched = new Set<string>();
  let listener: (entry: Entry) => void;
  const transport: EventsTransport = {
    async publish(value) {
      const entry = { id: `1-${log.length + 1}`, event: value };
      log.push(entry);
      listener(entry);
    },
    async listen(onEntry) { listener = onEntry; },
    async since(id) { return { entries: log.filter(entry => compareIds(entry.id, id) > 0), trimmed: false }; },
    async lastId() { return log.at(-1)?.id || '0-0'; },
    async watch(tenant) { const before = watched.has(tenant); watched.add(tenant); return before; },
    isWatched: (tenant) => watched.has(tenant),
    async reload() {},
    async close() {},
  };
  return transport;
}

function connection() {
  let onClose = () => {};
  const chunks: string[] = [];
  const state = {
    chunks,
    writableLength: 0,
    destroyed: false,
    write: (chunk: string) => chunks.push(chunk),
    end: () => onClose(),
    destroy: () => { state.destroyed = true; onClose(); },
    on: (_: 'close', listener: () => void) => { onClose = listener; },
    kinds: () => chunks.filter(c => c.includes('data: {"')).map(c => JSON.parse(c.split('data: ')[1]).eventName),
  };
  return state satisfies Connection;
}

const options = { heartbeat: 60_000, maxAge: 60_000, maxConnectionsPerUser: 2, maxBuffered: 100, historyTtl: 60_000 };

describe('hub', () => {
  test('delivers live events, and replays the missed ones once', async () => {
    const hub = createHub(memoryTransport(), options);
    await hub.start();
    const first = connection();
    await hub.add(first, viewer(), () => {});
    await hub.publish(event({ eventName: 'a' }));
    first.end();
    await hub.publish(event({ eventName: 'b' }));
    await hub.publish(event({ eventName: 'elsewhere', tenant: 't2' }));

    const second = connection();
    await hub.add(second, viewer(), () => {}, '1-1');
    await hub.publish(event({ eventName: 'c' }));

    assert.deepEqual(first.kinds(), ['a']);
    assert.deepEqual(second.kinds(), ['b', 'c']);
    second.end();
    await hub.close();
  });

  test('records only tenants somebody listens to, and says when it did not', async () => {
    const hub = createHub(memoryTransport(), options);
    await hub.start();
    assert.equal(hub.wants('t1'), false);
    const late = connection();
    await hub.add(late, viewer(), () => {}, '1-1');
    assert.equal(hub.wants('t1'), true);
    assert.equal(hub.wants('t2'), false);
    assert.ok(late.chunks.some((chunk) => chunk.startsWith('event: gap')));
    late.end();
    await hub.close();
  });

  test('limits the connections of a user', async () => {
    const hub = createHub(memoryTransport(), options);
    const [a, b, c] = [connection(), connection(), connection()];
    assert.equal(await hub.add(a, viewer(), () => {}), true);
    assert.equal(await hub.add(b, viewer(), () => {}), true);
    assert.equal(await hub.add(c, viewer(), () => {}), false);
    a.end();
    assert.equal(await hub.add(c, viewer(), () => {}), true);
    b.end();
    c.end();
  });

  test('drops a client that does not read', async () => {
    const hub = createHub(memoryTransport(), options);
    await hub.start();
    const slow = connection();
    await hub.add(slow, viewer(), () => {});
    slow.writableLength = 101;
    await hub.publish(event());
    assert.equal(slow.destroyed, true);
    await hub.close();
  });
});

describe('a stream request', () => {
  async function request(query: Record<string, string>, tenant = 't1') {
    const hub = createHub(memoryTransport(), options);
    await hub.start();
    const res = connection() as ReturnType<typeof connection> & Record<string, any>;
    let status = 200;
    res.writeHead = () => {};
    res.status = (code: number) => ((status = code), res);
    res.json = () => res;
    await createStreamHandler(hub)({ headers: { tenant }, query, user: { _id: 'admin' } }, res);
    return { hub, res, status: () => status };
  }

  test('gets only what the query asks for, and only of its tenant', async () => {
    const { hub, res } = await request({ kind: 'post,like', user: 'u1', workspace: 'w1' });
    await hub.publish(event({ eventName: 'yes', workspace: 'w1' }));
    await hub.publish(event({ eventName: 'in-metadata', kind: 'like', metadata: { workspace: { _id: 'w1' } } }));
    await hub.publish(event({ eventName: 'other-kind', kind: 'x', workspace: 'w1' }));
    await hub.publish(event({ eventName: 'other-user', user: 'u2', workspace: 'w1' }));
    await hub.publish(event({ eventName: 'other-workspace', workspace: 'w2' }));
    await hub.publish(event({ eventName: 'other-tenant', tenant: 't2', workspace: 'w1' }));
    assert.deepEqual(res.kinds(), ['yes', 'in-metadata']);
    res.end();
    await hub.close();
  });

  test('cannot ask for a text search', async () => {
    const { status, hub } = await request({ search: 'x' });
    assert.equal(status(), 400);
    await hub.close();
  });
});

test('the stream is on wherever there is a redis, unless turned off', () => {
  assert.equal(isEventsStreamEnabled({ REDIS_HOST: 'redis://redis-service' }), true);
  assert.equal(isEventsStreamEnabled({ EVENTS_STREAM_REDIS_URL: 'redis://x' }), true);
  assert.equal(isEventsStreamEnabled({ EVENTS_STREAM: 'false', REDIS_URL: 'redis://x' }), false);
  assert.equal(isEventsStreamEnabled({}), false);
});

test('a gap is reported when events may have left the history', () => {
  const now = 100_000;
  assert.equal(mayHaveMissed('90000-0', 60_000, '95000-0', false, now), false);
  // away for longer than events are kept, even if nothing is left to show for it
  assert.equal(mayHaveMissed('30000-0', 60_000, undefined, false, now), true);
  // pushed out by newer events
  assert.equal(mayHaveMissed('90000-0', 60_000, '95000-0', true, now), true);
});
