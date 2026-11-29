import replyFrom from '@fastify/reply-from';
import type { IncomingHttpHeaders } from 'node:http';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

/** A media type Fastify can parse. It answers 415 to any other `Content-Type`, even for a body it will not read. */
const PARSABLE_CONTENT_TYPE = /^\s*[\w!#$%&'*+.^`|~-]+\/[\w!#$%&'*+.^`|~-]+\s*(;|$)/;

/** The `Content-Type` of requests whose header was replaced to get past Fastify. */
const originalContentTypes = new WeakMap<object, string>();

/**
 * Turns an encapsulated Fastify scope into a streaming proxy scope: request bodies are not parsed,
 * and `forward()` becomes available to its routes.
 *
 * Call it inside `app.register(...)`, because it replaces every body parser of the scope.
 */
export function enableProxy(scope: FastifyInstance) {
  // judging a content type is the business of the service behind the proxy
  scope.addHook('onRequest', (request, _reply, done) => {
    const contentType = request.headers['content-type'];
    if (contentType !== undefined && !PARSABLE_CONTENT_TYPE.test(contentType)) {
      originalContentTypes.set(request.headers, contentType);
      request.headers['content-type'] = 'application/octet-stream';
    }
    done();
  });
  scope.removeAllContentTypeParsers();
  scope.addContentTypeParser('*', (_request, payload, done) => done(null, payload));
  scope.register(replyFrom, {
    // passing undici options is what makes reply-from use undici
    undici: {
      // streaming responses hold a connection each, so a cap would queue every other request behind them
      connections: null,
      // services may take long to answer, and event streams may stay silent between messages
      headersTimeout: 0,
      bodyTimeout: 0,
    },
    destroyAgent: true,
    disableRequestLogging: true,
  });
}

export interface ForwardOptions {
  /** edits the headers of the response before they reach the client */
  rewriteHeaders?: (headers: IncomingHttpHeaders, request: FastifyRequest) => IncomingHttpHeaders;
}

const UNREACHABLE = new Set([
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPIPE',
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function getErrorStatus(code: string) {
  if (code.startsWith('HPE_')) return 502;
  return UNREACHABLE.has(code) ? 504 : 500;
}

function onError(reply: FastifyReply, { error }: { error: any }) {
  const code: string = error.cause?.code || error.code || '';
  const { host } = reply.request.headers;
  const { url } = reply.request;
  reply.log.error({ err: error.cause || error, host, url }, 'proxy request failed');
  reply
    .code(getErrorStatus(code))
    .type('text/plain; charset=utf-8')
    .send(`Error occurred while trying to proxy: ${host}${url}`);
}

function rewriteRequestHeaders(request: { headers: IncomingHttpHeaders }, headers: IncomingHttpHeaders) {
  // Node has already answered `Expect: 100-continue`, and undici refuses to send the header
  delete headers.expect;
  const contentType = originalContentTypes.get(request.headers);
  if (contentType !== undefined) {
    headers['content-type'] = contentType;
  }
  return headers;
}

/**
 * Streams the request to `origin` (e.g. `http://127.0.0.1:9000`) with the same path and query string,
 * and streams the response back. The request is sent once: it is never retried.
 */
export function forward(reply: FastifyReply, origin: string, { rewriteHeaders }: ForwardOptions = {}) {
  const { url } = reply.request;
  const queryIndex = url.indexOf('?');
  const query = queryIndex === -1 ? '' : url.substring(queryIndex + 1);

  // The path is checked by reply-from, which refuses dot segments. The query is handed over apart,
  // so it is forwarded byte for byte instead of being decoded, validated and encoded again.
  return reply.from(origin + (queryIndex === -1 ? url : url.substring(0, queryIndex)), {
    queryString: () => query,
    retriesCount: 0,
    maxRetriesOn503: 0,
    rewriteRequestHeaders: rewriteRequestHeaders as any,
    ...(rewriteHeaders ? { rewriteHeaders: rewriteHeaders as any } : {}),
    onError: onError as any,
  });
}
