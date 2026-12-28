import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHub, Connection } from '../events-stream/hub';
import { compareIds, Entry, EventsTransport } from '../events-stream/transport';
import { canSee, parsePatterns, StreamedEvent, Viewer } from '../events-stream/visibility';

const event = (extra: Partial<StreamedEvent> = {}): StreamedEvent =>
  ({ tenant: 't1', source: 'blueprints', kind: 'post', eventName: 'create', user: 'u1', ...extra });
const viewer = (extra: Partial<Viewer> = {}): Viewer => ({ tenant: 't1', userId: 'u1', all: false, filters: {}, ...extra });
const open = parsePatterns('blueprints:post:*');

describe('who sees an event', () => {
  test('nobody sees another tenant, not even an admin', () => {
    assert.equal(canSee(viewer({ all: true }), event({ tenant: 't2' }), open), false);
  });

  test('a privileged user sees every event of the tenant', () => {
    assert.equal(canSee(viewer({ all: true }), event({ user: 'other', kind: 'secret' }), []), true);
  });

  test('a user sees nothing unless the type is open', () => {
    assert.equal(canSee(viewer(), event(), []), false);
    assert.equal(canSee(viewer(), event({ kind: 'invoice' }), open), false);
  });

  test('a user sees their own events and those of their workspace', () => {
    assert.equal(canSee(viewer(), event(), open), true);
    assert.equal(canSee(viewer(), event({ user: 'u2' }), open), false);
    assert.equal(canSee(viewer({ workspaceId: 'w1' }), event({ user: 'u2', metadata: { workspace: 'w1' } }), open), true);
    assert.equal(canSee(viewer({ workspaceId: 'w1' }), event({ user: 'u2', workspace: 'w2' }), open), false);
    assert.equal(canSee(viewer({ userId: '' }), event({ user: undefined }), open), false);
  });

  test('filters narrow the stream', () => {
    assert.equal(canSee(viewer({ all: true, filters: { eventName: ['delete'] } }), event(), []), false);
    assert.equal(canSee(viewer({ all: true, filters: { kind: ['post'] } }), event(), []), true);
  });

  test('a source may hold a colon', () => {
    assert.deepEqual(parsePatterns('plugin:shop:order:*'), [['plugin:shop', 'order', '*']]);
    assert.throws(() => parsePatterns('order'), /source:kind:eventName/);
  });
});

function memoryTransport() {
  const log: Entry[] = [];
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

const options = { userEvents: open, heartbeat: 60_000, maxAge: 60_000, maxConnectionsPerUser: 2, maxBuffered: 100 };

describe('hub', () => {
  test('delivers live events, and replays the missed ones once', async () => {
    const hub = createHub(memoryTransport(), options);
    await hub.start();
    const first = connection();
    await hub.add(first, viewer(), () => {});
    await hub.publish(event({ eventName: 'a' }));
    first.end();
    await hub.publish(event({ eventName: 'b' }));
    await hub.publish(event({ eventName: 'hidden', user: 'u2' }));

    const second = connection();
    await hub.add(second, viewer(), () => {}, '1-1');
    await hub.publish(event({ eventName: 'c' }));

    assert.deepEqual(first.kinds(), ['a']);
    assert.deepEqual(second.kinds(), ['b', 'c']);
    second.end();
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
  });
});
