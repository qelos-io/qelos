import { before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

const setItem = mock.fn(async () => {});
const logError = mock.fn();

mock.module('../cache-manager', { namedExports: { cacheManager: { setItem } } });
mock.module('../logger', { defaultExport: { error: logError } });

let clearIntegrationSourceCache: typeof import('../integration-source-cache').clearIntegrationSourceCache;

before(async () => {
  ({ clearIntegrationSourceCache } = await import('../integration-source-cache'));
});

beforeEach(() => {
  setItem.mock.resetCalls();
  logError.mock.resetCalls();
});

test('empties the key the auth service reads', () => {
  clearIntegrationSourceCache('tenant-1', 'source-1');

  assert.deepEqual(setItem.mock.calls[0].arguments, ['integration-source:tenant-1:source-1', '', { ttl: 1 }]);
});

test('logs a cache failure instead of throwing', async () => {
  setItem.mock.mockImplementationOnce(async () => {
    throw new Error('redis is down');
  });

  clearIntegrationSourceCache('tenant-1', 'source-1');
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(logError.mock.callCount(), 1);
});
