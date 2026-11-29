/**
 * Black-box harness: starts one fake HTTP server per upstream service and runs the real gateway
 * (`index.ts`) in a child process, wired to them through its environment variables.
 */
import { spawn, ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { AddressInfo, createServer as createNetServer } from 'node:net';
import path from 'node:path';

export const SERVICES = {
  auth: 'AUTH_SERVICE',
  content: 'CONTENT_SERVICE',
  assets: 'ASSETS_SERVICE',
  'no-code': 'NO_CODE_SERVICE',
  admin: 'ADMIN_PANEL',
  drafts: 'DRAFTS_SERVICE',
  plugins: 'PLUGINS_SERVICE',
  ai: 'AI_SERVICE',
  mcp: 'MCP_SERVICE',
  payments: 'PAYMENTS_SERVICE',
} as const;

export type ServiceName = keyof typeof SERVICES;

export const INTERNAL_SECRET = 'test-secret';

export interface Hit {
  service: ServiceName;
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
}

export interface Upstreams {
  hits: Hit[];
  /** resolves when the upstream response of `/api/ai/endless` is closed by the gateway */
  endlessClosed: Promise<void>;
  env: Record<string, string>;
  close(): Promise<void>;
}

const INDEX_HTML = `<!doctype html><head><!--HEAD--></head><body>{{name}}|{{theme.color}}|{{missing}}|NODE_ENV:'development'<!--BODY--></body>`;

const HOSTS: Record<string, string> = {
  'tenant-one.test': 't1',
  'alias-one.test': 't1',
  'tenant-two.test': 't2',
};

function sendJson(res: http.ServerResponse, status: number, body: unknown, headers: http.OutgoingHttpHeaders = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

export async function startUpstreams(): Promise<Upstreams> {
  const hits: Hit[] = [];
  const servers: http.Server[] = [];
  const env: Record<string, string> = {};
  let endlessResolve: () => void;
  const endlessClosed = new Promise<void>((resolve) => (endlessResolve = resolve));

  for (const [name, prefix] of Object.entries(SERVICES) as Array<[ServiceName, string]>) {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url!, 'http://upstream');
      hits.push({ service: name, method: req.method!, url: req.url!, headers: req.headers });
      const hash = createHash('sha256');
      let length = 0;
      req.on('data', (chunk) => {
        hash.update(chunk);
        length += chunk.length;
      });
      req.on('end', () => {
        if (name === 'admin' && url.pathname === '/index.html') {
          res.writeHead(200, { 'content-type': 'text/html' });
          return res.end(INDEX_HTML);
        }
        if (name === 'content' && url.pathname === '/internal-api/host-tenant') {
          return sendJson(res, 200, { tenant: HOSTS[url.searchParams.get('host')!.split(':')[0]] || '' });
        }
        if (name === 'content' && url.pathname === '/internal-api/configurations/ssr-scripts') {
          return sendJson(res, 200, { metadata: { head: `<meta name="t" content="${req.headers.tenant}">`, body: '<i>body</i>' } });
        }
        if (name === 'content' && url.pathname === '/internal-api/configurations/app-configuration') {
          return sendJson(res, 200, { metadata: { name: `app-${req.headers.tenant}`, theme: { color: 'red' } } });
        }
        // the gateway's own user lookup always sends the impersonation headers; proxied calls here never do
        if (name === 'auth' && url.pathname === '/api/me' && req.headers['x-impersonate-tenant'] !== undefined) {
          const auth = req.headers.authorization;
          if (auth === 'Bearer slow') {
            return void setTimeout(() => sendJson(res, 200, { name: 'late' }), 4000).unref();
          }
          if (auth === 'Bearer good' || req.headers['x-api-key'] === 'key' || req.headers.cookie?.includes('qlt_')) {
            return sendJson(res, 200, { name: 'שלום', tenant: req.headers.tenant }, {
              'set-cookie': ['qlt_a=1; Path=/', 'qlt_b=2; Path=/'],
              'x-qelos-tenant': 'from-token',
            });
          }
          return sendJson(res, 401, { message: 'nope' }, { 'set-cookie': 'qlt_a=; Max-Age=0' });
        }
        if (url.pathname.endsWith('/cached')) {
          return sendJson(res, 200, {}, { 'cache-control': 'public, max-age=60' });
        }
        if (url.pathname.endsWith('/redirect')) {
          res.writeHead(302, { location: 'http://elsewhere.test/x', 'set-cookie': ['one=1', 'two=2'] });
          return res.end();
        }
        if (url.pathname.endsWith('/unavailable')) {
          return sendJson(res, 503, { message: 'busy' });
        }
        if (url.pathname.endsWith('/stream')) {
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
          res.write('data: first\n\n');
          return void setTimeout(() => res.end('data: last\n\n'), 600);
        }
        if (url.pathname.endsWith('/empty')) {
          res.writeHead(Number(url.searchParams.get('status')), { etag: '"v1"' });
          return res.end();
        }
        if (url.pathname.endsWith('/broken')) {
          res.writeHead(200, { 'content-length': 1000 });
          res.write('partial');
          return void setTimeout(() => res.destroy(), 50);
        }
        if (url.pathname.endsWith('/socket')) {
          return sendJson(res, 200, { port: req.socket.remotePort });
        }
        if (url.pathname.endsWith('/open')) {
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          return void res.write('data: first\n\n');
        }
        if (url.pathname.endsWith('/endless')) {
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          res.write('data: first\n\n');
          return void res.on('close', () => endlessResolve());
        }
        sendJson(res, 200, {
          service: name,
          method: req.method,
          url: req.url,
          headers: req.headers,
          length,
          sha: hash.digest('hex'),
        }, { 'x-upstream': name });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    env[`${prefix}_PORT`] = String((server.address() as AddressInfo).port);
    env[`${prefix}_URL`] = '127.0.0.1';
  }

  return {
    hits,
    endlessClosed,
    env,
    async close() {
      await Promise.all(servers.map((server) => new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      })));
    },
  };
}

export function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createNetServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

export interface Gateway {
  port: number;
  process: ChildProcess;
  output: () => string;
  stop(): Promise<void>;
}

export async function startGateway(env: Record<string, string>): Promise<Gateway> {
  const port = await freePort();
  const base: NodeJS.ProcessEnv = { ...process.env };
  // nothing from the developer's shell may leak into the gateway under test
  for (const key of Object.keys(base)) {
    if (/^(REDIS_|BASIC_TENANT|APPLICATION_URL|INTERNAL_URL|API_|SHOW_LOGS|PRODUCTION|NODE_TEST_CONTEXT)|_SERVICE_|^ADMIN_PANEL_/.test(key)) {
      delete base[key];
    }
  }
  const child = spawn(process.execPath, ['--import', 'tsx', 'index.ts'], {
    cwd: path.resolve(__dirnameCompat(), '..'),
    env: {
      ...base,
      NODE_ENV: 'production',
      IP: '127.0.0.1',
      PORT: String(port),
      APPLICATION_URL: 'http://app.test',
      INTERNAL_URL: 'http://internal.test',
      INTERNAL_SECRET,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout!.on('data', (data) => (output += data));
  child.stderr!.on('data', (data) => (output += data));

  const deadline = Date.now() + 20_000;
  while (true) {
    if (child.exitCode !== null) throw new Error(`gateway exited:\n${output}`);
    try {
      const res = await request(port, '/internal-api/health');
      if (res.status === 200) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error(`gateway did not start:\n${output}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  return {
    port,
    process: child,
    output: () => output,
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGKILL');
      await exited;
    },
  };
}

function __dirnameCompat() {
  return path.dirname(new URL(import.meta.url).pathname);
}

export interface Response {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  json: any;
}

export function request(
  port: number,
  url: string,
  { method = 'GET', headers = {}, body }: { method?: string; headers?: http.OutgoingHttpHeaders; body?: Buffer | string } = {}
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: url, method, headers: { host: 'app.test', ...headers }, agent: false },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: any;
          try {
            json = JSON.parse(text);
          } catch {
            // not JSON
          }
          resolve({ status: res.statusCode!, headers: res.headers, body: text, json });
        });
        res.on('error', reject);
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}
