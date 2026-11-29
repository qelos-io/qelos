import type { FastifyReply, FastifyRequest } from '@qelos/fastify-kit';

const ALLOWED_METHODS = 'GET,HEAD,PUT,PATCH,POST,DELETE';

/**
 * `onRequest` hook: grants CORS access only to an `Origin` equal to the request's host.
 * Anything else gets no CORS headers from the gateway.
 */
export function handleCors(request: FastifyRequest, reply: FastifyReply, done: () => void) {
  const { origin, host } = request.headers;
  // TODO: support subdomains of host
  if (request.disableCors || !origin || origin !== host) {
    return done();
  }

  reply.header('access-control-allow-origin', origin);
  reply.header('access-control-allow-credentials', 'true');

  if (request.method !== 'OPTIONS') {
    reply.header('vary', 'Origin');
    return done();
  }

  const requestedHeaders = request.headers['access-control-request-headers'];
  if (requestedHeaders) {
    reply.header('access-control-allow-headers', requestedHeaders);
  }
  reply
    .code(204)
    .header('vary', 'Origin, Access-Control-Request-Headers')
    .header('access-control-allow-methods', ALLOWED_METHODS)
    .send();
}
