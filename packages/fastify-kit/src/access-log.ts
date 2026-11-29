import type { FastifyInstance } from 'fastify';

/** One log entry per request, written when the exchange is over. */
export function addAccessLog(app: FastifyInstance, skipPath: string) {
  app.addHook('onRequest', (request, reply, done) => {
    if (request.url !== skipPath) {
      const started = performance.now();
      // `close` also fires when the client leaves before the response ends
      reply.raw.once('close', () => {
        const { headers } = request;
        request.log.info({
          method: request.method,
          url: request.originalUrl,
          status: reply.raw.headersSent ? reply.raw.statusCode : undefined,
          aborted: reply.raw.writableFinished ? undefined : true,
          responseTime: Math.round((performance.now() - started) * 10) / 10,
          contentLength: reply.raw.getHeader('content-length'),
          host: headers.host,
          ip: request.ip,
          referrer: headers.referer,
          userAgent: headers['user-agent'],
        }, 'request completed');
      });
    }
    done();
  });
}
