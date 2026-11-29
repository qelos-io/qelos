import type { CacheManager } from '@qelos/cache-manager';
import { enableProxy, FastifyInstance, FastifyRequest, forward, getApiVersion } from '@qelos/fastify-kit';
import type { IncomingHttpHeaders } from 'node:http';
import { IApiProxyConfig, IServiceProxyConfig } from './types';
import { getApiProxyConfig } from './config';
import { createTenantByHost, createTenantResolver } from './tenant';
import { handleCors } from './cors';
import { createUserPopulation } from './user';
import { createTenantPages } from './pages';

const METHODS = ['DELETE', 'GET', 'HEAD', 'PATCH', 'POST', 'PUT', 'OPTIONS'];

// Every proxied service response is a tenant's private, post-login data (unlike the admin
// panel's static bundle, which is public and fine to cache). CDNs in front of custom tenant
// domains (e.g. Cloudflare) must never cache these - a cached response ignores auth/query-string
// changes entirely and can leak one user's/query's data to the next request on that path.
const NO_STORE = 'no-store, no-cache, must-revalidate, private';

// headers a service sends itself win over the gateway's defaults
function setServiceHeaders(headers: IncomingHttpHeaders, request: FastifyRequest): IncomingHttpHeaders {
  return { 'x-api-version': getApiVersion(request), 'cache-control': NO_STORE, ...headers };
}

function setAdminHeaders(headers: IncomingHttpHeaders, request: FastifyRequest): IncomingHttpHeaders {
  return { 'x-api-version': getApiVersion(request), ...headers };
}

function getProxyTarget(service: IServiceProxyConfig) {
  return `${service.protocol}://${service.url}:${service.port}`;
}

/** A prefix as it is compared: `/api/Users/` -> `/api/users`, `/` -> ``. */
function normalizePrefix(prefix: string) {
  return prefix.replace(/\/+$/, '').toLowerCase();
}

function isUnderPrefix(path: string, prefix: string) {
  return path === prefix || path.startsWith(prefix + '/');
}

const ignoreExtensions = new Set(['js', 'json', 'jpg', 'svg', 'png', 'ico', 'ts', 'vue', 'css', 'map', 'scss', 'mjs']);

/** Paths the admin panel serves as files. Every other unmatched path is a page of the app. */
function isAdminFile(path: string) {
  return path.startsWith('/@') || ignoreExtensions.has(path.substring(path.lastIndexOf('.') + 1));
}

export default function apiProxy(app: FastifyInstance, config: Partial<IApiProxyConfig>, cacheManager: CacheManager) {
  const {
    authService,
    contentService,
    adminPanel,
    assetsService,
    noCodeService,
    draftsService,
    pluginsService,
    aiService,
    mcpService,
    paymentsService,
    tenant: defaultTenant,
    applicationUrl,
    internalUrl,
    excludedServices,
  } = { ...getApiProxyConfig(), ...config };

  // a scope of its own, so the service routes of the server (health, shutdown) need no tenant
  app.register(async (gateway) => {
    enableProxy(gateway);

    gateway.decorateRequest('disableCors', false);
    gateway.addHook('onRequest', createTenantResolver({
      defaultTenant,
      applicationUrl,
      internalUrl,
      getTenantByHost: createTenantByHost(getProxyTarget(contentService), cacheManager),
    }));

    const populateUser = createUserPopulation(getProxyTarget(authService), defaultTenant);
    const servicesExceptAuth = [contentService, draftsService, assetsService, noCodeService, aiService, mcpService, paymentsService, pluginsService];
    const prefixesWithUser = servicesExceptAuth.flatMap((service) => service.proxies).map(normalizePrefix);

    const registered = new Set<string>();

    function useProxy(service: IServiceProxyConfig) {
      if (excludedServices.includes(service.name)) {
        gateway.log.info('excluding proxy to ' + service.name);
        return;
      }
      gateway.log.info(`Proxy ${service.name} to: ${service.proxies.join(', ')}`);
      const target = getProxyTarget(service);

      for (const proxy of service.proxies) {
        const prefix = normalizePrefix(proxy);
        // the first service to claim a prefix keeps it
        if (registered.has(prefix)) continue;
        registered.add(prefix);

        const withUser = prefixesWithUser.some((other) => isUnderPrefix(prefix, other));
        const path = proxy.replace(/\/+$/, '');

        // the router picks the most specific prefix, and matches whole path segments only
        for (const url of path ? [path, `${path}/*`] : ['/*']) {
          gateway.route({
            method: METHODS,
            url,
            exposeHeadRoute: false,
            onRequest: withUser ? [handleCors, populateUser] : [handleCors],
            handler: (_request, reply) => forward(reply, target, { rewriteHeaders: setServiceHeaders }),
          });
        }
      }
    }

    [authService, ...servicesExceptAuth].forEach(useProxy);

    const adminOrigin = getProxyTarget(adminPanel);
    const adminPrefixes = adminPanel.proxies.map(normalizePrefix);
    const pages = createTenantPages({ adminOrigin, contentOrigin: getProxyTarget(contentService), cacheManager });
    gateway.addHook('onClose', async () => pages.close());

    if (registered.has('')) return;

    gateway.route({
      method: METHODS,
      url: '/*',
      exposeHeadRoute: false,
      handler: (request, reply) => {
        const queryIndex = request.url.indexOf('?');
        const path = queryIndex === -1 ? request.url : request.url.substring(0, queryIndex);

        if (!isAdminFile(path)) {
          return pages.send(request, reply);
        }
        const lowerCased = path.toLowerCase();
        if (!adminPrefixes.some((prefix) => isUnderPrefix(lowerCased, prefix))) {
          return reply.callNotFound();
        }
        return forward(reply, adminOrigin, { rewriteHeaders: setAdminHeaders });
      },
    });
  });
}
