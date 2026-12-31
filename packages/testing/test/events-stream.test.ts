import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as adminModule from '@qelos/sdk/administrator';
import { createMockQelos, PERSONA_HEADER } from '../src/index.js';

const loaded: any = adminModule;
const Admin: new (options: any) => any = loaded.default?.default ?? loaded.default ?? loaded;
const viewerPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'apps', 'plugins', 'server', 'services', 'events-stream', 'viewer');

const personas = [{ email: 'admin@x.com', roles: ['admin'] }, { email: 'user@x.com', roles: ['user'] }];
const event = (eventName: string, extra: object = {}) => ({ source: 'app', kind: 'k', eventName, description: 'd', ...extra });

function setup() {
  const mock = createMockQelos({ logger: () => {}, seed: { personas } });
  const admin = new Admin({ appUrl: 'http://qelos.mock', fetch: mock.fetch, extraHeaders: async () => ({ [PERSONA_HEADER]: 'admin@x.com' }) });
  const dispatch = (body: object) => mock.fetch('/api/events', { method: 'POST', headers: { [PERSONA_HEADER]: 'admin@x.com' }, body: JSON.stringify(body) });
  return { mock, events: admin.events, dispatch };
}

const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(done(), 'timed out');
};

describe('the events stream', () => {
  test('sends the events sdk.events.subscribe asks for, and resumes after the last one', async () => {
    const { events, dispatch } = setup();
    await dispatch(event('before'));
    const seen: any[] = [];
    let lastEventId = '';
    const stream = events.subscribe({ kind: 'k', eventName: ['a', 'b'], onEvent: (e: any) => seen.push(e) });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await dispatch(event('a'));
    await dispatch(event('other'));
    await dispatch(event('b', { kind: 'other' }));
    await until(() => seen.length === 1);
    stream.close();

    // what happens while away arrives on the way back
    await dispatch(event('b'));
    lastEventId = '2-0';
    const resumed: any[] = [];
    const again = events.subscribe({ lastEventId, onEvent: (e: any) => resumed.push(e.eventName) });
    await until(() => resumed.length === 3);
    again.close();
    assert.deepEqual(resumed, ['other', 'b', 'b']);
    assert.equal(seen[0].eventName, 'a');
  });

  test('tells a client of a gap after a reset', async () => {
    const { mock, events } = setup();
    mock.state.reset();
    let gaps = 0;
    const stream = events.subscribe({ lastEventId: '5-0', onEvent: () => {}, onGap: () => gaps++ });
    await until(() => gaps === 1);
    stream.close();
  });

  test('is for administrators, and cannot search', async () => {
    const { mock } = setup();
    const open = (persona: string, query = '') =>
      mock.fetch(`/api/events${query}`, { headers: { accept: 'text/event-stream', [PERSONA_HEADER]: persona } });
    assert.equal((await open('user@x.com')).status, 401);
    assert.equal((await open('admin@x.com', '?search=a')).status, 400);
  });

  test('filters as the service does', async () => {
    const viewer: any = await import(viewerPath);
    const isWanted = viewer.isWanted ?? viewer.default.isWanted;
    const stored = [
      event('a', { user: 'u1' }),
      event('b', { workspace: 'w1' }),
      event('c', { metadata: { workspace: 'w1' } }),
      event('d', { metadata: { workspace: { _id: 'w1' } }, source: 'other' }),
      event('e', { metadata: { workspaceId: 'w2' } }),
    ];
    const filters: Array<Record<string, string[]>> = [{}, { user: ['u1'] }, { workspace: ['w1'] }, { workspace: ['w1', 'w2'], source: ['app'] }, { eventName: ['b', 'e'] }];
    for (const filter of filters) {
      const { events, dispatch } = setup();
      const seen: string[] = [];
      const stream = events.subscribe({ ...filter, onEvent: (e: any) => seen.push(e.eventName) });
      await new Promise((resolve) => setTimeout(resolve, 10));
      for (const body of stored) await dispatch(body);
      const expected = stored.filter((e) => isWanted({ tenant: '0', userId: 'x', filters: filter }, { tenant: '0', ...e })).map((e) => e.eventName);
      await until(() => seen.length >= expected.length);
      stream.close();
      assert.deepEqual(seen, expected, JSON.stringify(filter));
    }
  });
});
