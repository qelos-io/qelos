import type { IncomingMessage } from 'node:http';
import type { FastifyInstance, FastifyRequest } from 'fastify';

/** Latest API version when no `Accept-Version` header and no `/api/vN/` URL prefix. */
export const LATEST_API_VERSION = 'v1';

export const SUPPORTED_API_VERSIONS = new Set<string>([LATEST_API_VERSION]);

export interface ApiVersionOptions {
  latest?: string;
  supported?: Set<string>;
}

/**
 * Strips `/api/vN` from the URL path so existing `/api/...` routes keep matching.
 * Only applies to paths under `/api/` (not `/internal-api/`).
 */
export function stripApiVersionFromUrl(fullUrl: string): { rewritten: string; pathVersion?: string } {
  const qIndex = fullUrl.indexOf('?');
  const path = qIndex >= 0 ? fullUrl.slice(0, qIndex) : fullUrl;
  const query = qIndex >= 0 ? fullUrl.slice(qIndex) : '';

  const match = path.match(/^\/api\/(v\d+)(\/.*)?$/);
  if (!match) {
    return { rewritten: fullUrl };
  }
  return { rewritten: '/api' + (match[2] ?? '/') + query, pathVersion: match[1] };
}

export function normalizeAcceptVersionHeader(raw: string | undefined): string | undefined {
  const value = raw?.trim().toLowerCase();
  return value && /^v\d+$/.test(value) ? value : undefined;
}

export function resolveApiVersion(
  pathVersion: string | undefined,
  acceptHeaderRaw: string | undefined,
  latest: string,
  supported: Set<string>
): { version: string } | { error: string; status: number } {
  const headerVersion = normalizeAcceptVersionHeader(acceptHeaderRaw);
  const headerPresent = typeof acceptHeaderRaw === 'string' && acceptHeaderRaw.trim().length > 0;

  if (headerPresent && !headerVersion) {
    return { error: 'Invalid Accept-Version header', status: 400 };
  }

  if (pathVersion && headerVersion && pathVersion !== headerVersion) {
    return { error: 'Accept-Version header does not match URL version prefix', status: 400 };
  }

  const resolved = pathVersion ?? headerVersion ?? latest;

  if (!supported.has(resolved)) {
    return { error: `Unsupported API version: ${resolved}`, status: 400 };
  }

  return { version: resolved };
}

const PATH_VERSION = Symbol('qelos.pathVersion');

type VersionedMessage = IncomingMessage & { [PATH_VERSION]?: string };

/** Fastify `rewriteUrl`: runs before routing, so `/api/v1/x` matches the `/api/x` route. */
export function rewriteVersionedUrl(raw: IncomingMessage): string {
  const { rewritten, pathVersion } = stripApiVersionFromUrl(raw.url!);
  (raw as VersionedMessage)[PATH_VERSION] = pathVersion;
  return rewritten;
}

/** Validates the requested version and sets `request.apiVersion`. Needs `rewriteVersionedUrl`. */
export function addApiVersioning(app: FastifyInstance, options: ApiVersionOptions = {}) {
  const latest = options.latest ?? LATEST_API_VERSION;
  const supported = options.supported ?? SUPPORTED_API_VERSIONS;

  app.decorateRequest('apiVersion', undefined);
  app.addHook('onRequest', (request, reply, done) => {
    if (request.routeOptions.config.internal) return done();

    const header = request.headers['accept-version'];
    const resolved = resolveApiVersion(
      (request.raw as VersionedMessage)[PATH_VERSION],
      Array.isArray(header) ? header[0] : header,
      latest,
      supported
    );
    if ('error' in resolved) {
      reply.code(resolved.status).send({ message: resolved.error });
      return;
    }
    request.apiVersion = resolved.version;
    done();
  });
}

/** Value for the `X-API-Version` response header. */
export function getApiVersion(request: FastifyRequest): string {
  return request.apiVersion ?? LATEST_API_VERSION;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Resolved API version (e.g. `v1`), when the server was created with `apiVersion`. */
    apiVersion?: string;
  }
}
