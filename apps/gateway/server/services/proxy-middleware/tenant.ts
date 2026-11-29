import type { CacheManager } from '@qelos/cache-manager';
import { FastifyReply, FastifyRequest, httpRequest } from '@qelos/fastify-kit';
import { internalServicesSecret } from './config';

export type TenantByHost = (hostUrl: string) => Promise<string>;

export interface TenantResolverOptions {
  defaultTenant: string;
  applicationUrl: string;
  internalUrl: string;
  getTenantByHost: TenantByHost;
}

export function createTenantByHost(contentOrigin: string, cacheManager: CacheManager): TenantByHost {
  const hostTenantUrl = contentOrigin + '/internal-api/host-tenant';

  return (hostUrl) => cacheManager.wrap(':' + hostUrl, async () => {
    const { data } = await httpRequest(hostTenantUrl, {
      params: { host: hostUrl },
      headers: { internal_secret: internalServicesSecret },
      throwOnError: false,
    });
    return data.tenant;
  });
}

/**
 * `onRequest` hook: sets the `tenant` and `tenanthost` headers the services trust, and clears
 * the `user` header so a client can never send one.
 */
export function createTenantResolver({ defaultTenant, applicationUrl, internalUrl, getTenantByHost }: TenantResolverOptions) {
  const defaultApplicationHost = new URL(applicationUrl).host;
  const defaultHostname = getHostHostname(defaultApplicationHost);
  const internalHostname = getHostHostname(internalUrl);

  async function isHostForTenant(hostValue: string, tenant: string): Promise<boolean> {
    const hostname = getHostHostname(hostValue);
    if (hostname === defaultHostname) {
      return tenant === defaultTenant;
    }
    if (hostname === internalHostname) {
      return true;
    }
    try {
      return (await getTenantByHost(hostValue)) === tenant;
    } catch {
      return false;
    }
  }

  /** The host the tenant is served on, or null when the request names a host of another tenant. */
  async function resolveTenanthost(
    requestHost: string,
    requestHostname: string,
    forwardedHostHeader: string | string[] | undefined,
    tenant: string
  ): Promise<string | null> {
    const requestHostValue = normalizeHostHeader(requestHost);
    const requestHostnameValue = normalizeHostHeader(requestHostname);
    if (!requestHostValue || !requestHostnameValue) return null;

    const forwardedHost = normalizeHostHeader(forwardedHostHeader);
    if (!forwardedHost) {
      return (await isHostForTenant(requestHostnameValue, tenant)) ? requestHostValue : null;
    }

    const [requestValid, forwardedValid] = await Promise.all([
      isHostForTenant(requestHostnameValue, tenant),
      isHostForTenant(forwardedHost, tenant),
    ]);
    return requestValid && forwardedValid ? forwardedHost : null;
  }

  return async function resolveTenant(request: FastifyRequest, reply: FastifyReply) {
    const { headers } = request;
    const originalHost = headers.host || '';
    const host = stripPort(originalHost);
    // disable cors when tenant defined from request headers:
    if (headers.tenant) {
      request.disableCors = true;
    }

    const hostname = getHostHostname(host);

    if (hostname === defaultHostname || hostname === internalHostname) {
      headers.tenant = headers.tenant || defaultTenant;
    } else {
      try {
        headers.tenant = (await getTenantByHost(host)) || '';
      } catch {
        //
      }
    }

    if (!headers.tenant) {
      return reply.code(400).send({ message: 'no website for host: ' + host });
    }

    const tenanthost = await resolveTenanthost(originalHost, host, headers['x-forwarded-host'], headers.tenant as string);
    if (!tenanthost) {
      return reply.code(400).send({ message: 'invalid host for tenant' });
    }
    headers.tenanthost = tenanthost;
    headers.user = '';
  };
}

/** The `Host` header without its port. IPv6 addresses keep their brackets. */
function stripPort(host: string): string {
  const offset = host[0] === '[' ? host.indexOf(']') + 1 : 0;
  const index = host.indexOf(':', offset);
  return index === -1 ? host : host.substring(0, index);
}

function normalizeHostHeader(value: string | string[] | undefined): string | null {
  if (value == null) return null;
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.split(',')[0].trim();
  return trimmed || null;
}

function getHostHostname(value: string): string {
  try {
    return new URL(value).hostname;
  } catch {
    return value.split(':')[0];
  }
}

declare module '@qelos/fastify-kit' {
  interface RequestExtensions {
    disableCors: boolean;
  }
}
