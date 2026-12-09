import type { QelosNextConfig } from './types.js';

/**
 * Resolve the origin to which `/api/**` requests are proxied. The managed
 * Qelos app URL (`config.appUrl`) is the proxy target — env vars are only
 * dev-time overrides when the configured `appUrl` is not reachable from
 * the local host.
 *
 * Priority (highest first):
 *   1. `process.env.NEXT_QELOS_PROXY_TARGET`
 *   2. `process.env.QELOS_IP`
 *   3. `process.env.QELOS_API_IP`
 *   4. `config.appUrl`
 *
 * Empty / whitespace-only values are skipped, and `undefined` is returned when
 * nothing is configured so the caller can surface a clear error.
 */
export function resolveQelosProxyTarget(
  config: QelosNextConfig,
): string | undefined {
  const env = process.env;
  const fromEnv =
    env.NEXT_QELOS_PROXY_TARGET?.trim() ||
    env.QELOS_IP?.trim() ||
    env.QELOS_API_IP?.trim();
  if (fromEnv) return fromEnv;

  const fromAppUrl = config.appUrl?.trim();
  return fromAppUrl || undefined;
}

/** True when the proxy target is a bare IPv4 address or localhost (no hostname). */
export function isRawIpTarget(target: string): boolean {
  try {
    const hostname = new URL(target).hostname;
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname === 'localhost';
  } catch {
    return /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(target.trim());
  }
}
