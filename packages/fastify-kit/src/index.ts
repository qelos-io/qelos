export * from './api-version.js';
export * from './http-client.js';
export * from './logger.js';
export * from './proxy.js';
export * from './server.js';
export * from './shutdown.js';
export type * from './fastify.js';

// Where a service types what it adds to Fastify: `declare module '@qelos/fastify-kit' { interface RequestExtensions {...} }`.
// They are declared in this file because TypeScript only merges an augmentation reliably into the module that
// declares the interface, not into one that re-exports it.

/** Properties a service decorates requests with. */
export interface RequestExtensions {}
/** Properties a service decorates replies with. */
export interface ReplyExtensions {}
/** Properties a service decorates the server with. */
export interface ServerExtensions {}
/** Options a service reads from `config` of its routes. */
export interface RouteConfigExtensions {}

declare module 'fastify' {
  interface FastifyRequest extends RequestExtensions {}
  interface FastifyReply extends ReplyExtensions {}
  interface FastifyInstance extends ServerExtensions {}
  interface FastifyContextConfig extends RouteConfigExtensions {}
}
