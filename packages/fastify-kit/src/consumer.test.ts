import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const kit = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A service whose only dependency is the kit: nothing else can be resolved from its folder. */
const SERVICE = `
import { createServer, FastifyReply, FastifyRequest, RouteOptions, start } from '@qelos/fastify-kit';

declare module '@qelos/fastify-kit' {
  interface RequestExtensions { visitor: string }
  interface ReplyExtensions { greet(name: string): void }
  interface ServerExtensions { greeting: string }
  interface RouteConfigExtensions { audience?: 'public' | 'private' }
}

const app = createServer();
const greeting: string = app.greeting;

function onRequest(request: FastifyRequest, reply: FastifyReply, done: () => void) {
  request.visitor = String(request.routeOptions.config.audience);
  done();
}

const route: RouteOptions = {
  method: 'GET',
  url: '/',
  config: { audience: 'public' },
  onRequest: [onRequest],
  handler: async (request, reply) => {
    reply.greet(request.visitor + greeting);
  },
};
app.route(route);
app.addHook('onRequest', onRequest);
export const run = () => start(app, 'service');

// @ts-expect-error the augmentation is typed, not \`any\`
export const wrong: number = app.greeting;
`;

test('a service type-checks with the kit as its only dependency', (t) => {
  const folder = path.join(tmpdir(), `qelos-fastify-kit-consumer-${process.pid}`);
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(path.join(folder, 'node_modules/@qelos'), { recursive: true });
  symlinkSync(kit, path.join(folder, 'node_modules/@qelos/fastify-kit'), 'junction');
  writeFileSync(path.join(folder, 'package.json'), '{"type":"module"}');
  writeFileSync(path.join(folder, 'service.ts'), SERVICE);
  writeFileSync(path.join(folder, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { module: 'nodenext', target: 'es2023', strict: true, noEmit: true, skipLibCheck: true, types: [] },
    files: ['service.ts'],
  }));

  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  let output = '';
  try {
    execFileSync(process.execPath, [tsc, '-p', folder], { encoding: 'utf8' });
  } catch (error: any) {
    output = error.stdout || error.message;
  }
  assert.equal(output, '');
});
