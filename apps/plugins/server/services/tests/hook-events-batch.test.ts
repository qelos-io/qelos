import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import Plugin from '../../models/plugin';
import Integration from '../../models/integration';
import { emitPlatformEvent } from '../hook-events';

test('events saved together share one subscriber lookup per tenant', async () => {
  const plugins = mock.method(Plugin as any, 'find', () => ({ lean: async () => [] }));
  const integrations = mock.method(Integration as any, 'find', () => ({ populate: () => ({ lean: async () => [] }) }));
  await import('../hook-events-subscriber');

  for (const [tenant, eventName] of [['t1', 'a'], ['t1', 'b'], ['t2', 'c'], ['t1', 'a']]) {
    emitPlatformEvent({ tenant, source: 'app', kind: 'post', eventName } as any);
  }
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(plugins.mock.callCount(), 2);
  assert.equal(integrations.mock.callCount(), 2);
  const first: any = plugins.mock.calls[0].arguments[0];
  assert.deepEqual(first.$and[0], { tenant: 't1' });
  assert.deepEqual(first.$and[1].$or[2], { 'subscribedEvents.eventName': { $in: ['a', 'b'] } });
});
