import { afterEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import PlatformEvent from '../../models/event';
import { hookEvents } from '../hook-events';
import { buildEvents } from '../events-ingest/build';
import { ingestEvents, useQueue } from '../events-ingest/ingest';
import { saveEvents } from '../events-ingest/save';

const item = (eventName: string) => ({ source: 'app', kind: 'post', eventName });

function dispatched() {
  const names: string[] = [];
  const listener = (event: any) => names.push(event.eventName);
  hookEvents.on('hook', listener);
  return { names, stop: () => hookEvents.off('hook', listener) };
}

afterEach(() => mock.restoreAll());

describe('events ingestion', () => {
  test('builds the valid events of the tenant, and marks those of a plugin', () => {
    const events = buildEvents([{ ...item('a'), tenant: 'other' }, { kind: 'post' }], 't1', true);
    assert.equal(events.length, 1);
    assert.equal(events[0].tenant, 't1');
    assert.equal(events[0].source, 'plugin:app');
  });

  test('dispatches only what was stored by this write', async () => {
    mock.method(PlatformEvent as any, 'insertMany', async () => {
      throw Object.assign(new Error('duplicate'), { writeErrors: [{ index: 0, code: 11000 }] });
    });
    const seen = dispatched();
    await saveEvents(buildEvents([item('again'), item('new')], 't1', false));
    seen.stop();
    assert.deepEqual(seen.names, ['new']);
  });

  test('rejects when the database cannot be reached, so the batch is delivered again', async () => {
    mock.method(PlatformEvent as any, 'insertMany', async () => { throw new Error('no connection'); });
    await assert.rejects(saveEvents(buildEvents([item('a')], 't1', false)), /no connection/);
  });

  test('saves directly when the queue refuses the events', async () => {
    const insert = mock.method(PlatformEvent as any, 'insertMany', async () => []);
    useQueue(async () => { throw new Error('queue is full'); });
    await ingestEvents(buildEvents([item('a')], 't1', false));
    assert.equal(insert.mock.callCount(), 1);

    useQueue(async () => {});
    await ingestEvents(buildEvents([item('b')], 't1', false));
    assert.equal(insert.mock.callCount(), 1);
  });
});
