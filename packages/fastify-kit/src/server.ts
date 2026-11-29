import fastify, { FastifyBaseLogger, FastifyHttpOptions, FastifyInstance, LogController } from 'fastify';
import type { Server } from 'node:http';
import { addAccessLog } from './access-log.js';
import { addApiVersioning, ApiVersionOptions, rewriteVersionedUrl } from './api-version.js';
import { logger } from './logger.js';
import { onShutdown, setupProcess, shutdown } from './shutdown.js';

export const HEALTH_PATH = '/internal-api/health';

export interface ServerOptions extends FastifyHttpOptions<Server> {
  /** print access logs in production (they are always printed in development). Defaults to `SHOW_LOGS`. */
  showLogs?: boolean;
  /** accept `/api/vN/` URL prefixes and the `Accept-Version` header */
  apiVersion?: boolean | ApiVersionOptions;
}

/**
 * A Fastify instance with what every service needs: the health route, access logs and process lifecycle.
 */
export function createServer({ showLogs = !!process.env.SHOW_LOGS, apiVersion, ...options }: ServerOptions = {}): FastifyInstance {
  setupProcess();
  const isProduction = process.env.NODE_ENV === 'production';

  const app = fastify({
    // Fastify disables Node's limit on receiving a request, which leaves slow clients unbounded
    requestTimeout: 300_000,
    loggerInstance: logger as FastifyBaseLogger,
    // Fastify's two lines per request are replaced by the single one of the access log
    logController: new LogController({ disableRequestLogging: true }),
    ...(apiVersion ? { rewriteUrl: rewriteVersionedUrl } : {}),
    ...options,
  });

  if (!isProduction || showLogs) {
    addAccessLog(app, HEALTH_PATH);
  }
  if (apiVersion) {
    addApiVersioning(app, apiVersion === true ? {} : apiVersion);
  }

  app.get(HEALTH_PATH, { config: { internal: true } }, (_request, reply) => {
    reply.send('ok');
  });

  if (!isProduction) {
    app.get('/api/shutdown', { config: { internal: true } }, (_request, reply) => {
      reply.raw.once('close', () => shutdown(0));
      reply.send('ok');
    });
  }

  return app;
}

export interface StartOptions {
  port?: string | number;
  ip?: string;
}

/** Listens, and closes the server gracefully when the process is asked to exit. */
export async function start(
  app: FastifyInstance,
  serviceName = 'APP',
  { port = process.env.PORT || 3000, ip = process.env.IP || '127.0.0.1' }: StartOptions = {}
): Promise<void> {
  onShutdown(() => app.close());
  await app.listen({ port: Number(port), host: ip });
  app.log.info(`${serviceName} is running on port ${port}`);
}

declare module 'fastify' {
  interface FastifyContextConfig {
    /** a route of the service itself, which public API hooks skip */
    internal?: boolean;
  }
}
