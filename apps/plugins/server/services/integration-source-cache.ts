import { cacheManager } from './cache-manager';
import logger from './logger';

/**
 * Drop the copy of an integration source that the auth service caches (client id and secret included).
 * The key has to match `getIntegrationSource` in apps/auth, and only reaches it when both services share a Redis.
 * Runs in the background: a cache failure must not fail or delay the change itself.
 */
export function clearIntegrationSourceCache(tenant: string, sourceId: string): void {
  cacheManager
    .setItem(`integration-source:${tenant}:${sourceId}`, '', { ttl: 1 })
    .catch((err) => logger.error('could not clear integration source cache', err));
}
