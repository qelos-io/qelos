import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import { freePort, Gateway, INTERNAL_SECRET, request, ServiceName, startGateway, startUpstreams, Upstreams } from './harness';

let upstreams: Upstreams;
let gateway: Gateway;

const get = (url: string, options?: Parameters<typeof request>[2]) => request(gateway.port, url, options);
const hitsSince = (index: number) => upstreams.hits.slice(index);
const NO_STORE = 'no-store, no-cache, must-revalidate, private';

before(async () => {
  upstreams = await startUpstreams();
  gateway = await startGateway(upstreams.env);
});

after(async () => {
  await gateway?.stop();
  await upstreams?.close();
});

describe('health', () => {
  test('answers without a tenant', async () => {
    const res = await get('/internal-api/health', { headers: { host: 'unknown.test' } });
    assert.equal(res.status, 200);
    assert.equal(res.body, 'ok');
  });
});

describe('routing', () => {
  const routes: Array<[string, ServiceName]> = [
    ['/api/signin', 'auth'],
    ['/api/me', 'auth'],
    ['/api/me/permissions', 'auth'],
    ['/api/users/1', 'auth'],
    ['/api/workspaces', 'auth'],
    ['/.well-known/oauth-authorization-server', 'auth'],
    ['/api/blocks', 'content'],
    ['/api/configurations/app', 'content'],
    ['/api/tenants-configurations', 'content'],
    ['/api/assets', 'assets'],
    ['/api/upload/file', 'assets'],
    ['/api/blueprints/user/entities', 'no-code'],
    ['/api/static/x.js', 'no-code'],
    ['/api/drafts', 'drafts'],
    ['/api/ai', 'ai'],
    ['/api/ai/threads', 'ai'],
    ['/api/mcp/x', 'mcp'],
    ['/api/plans', 'payments'],
    ['/api/checkout/session', 'payments'],
    ['/api/plugins', 'plugins'],
    ['/api/events', 'plugins'],
    // prefixes only match whole path segments, everything else under /api falls to plugins
    ['/api/members', 'plugins'],
    ['/api/aix', 'plugins'],
    ['/api', 'plugins'],
    ['/api/', 'plugins'],
    ['/api/anything/else', 'plugins'],
    // prefixes are case-insensitive
    ['/API/Users', 'auth'],
    ['/Api/AI/threads', 'ai'],
    ['/api/users/', 'auth'],
    // everything with a static extension goes to the admin panel
    ['/assets/app.js', 'admin'],
    ['/favicon.ico', 'admin'],
    ['/src/main.ts', 'admin'],
    ['/@vite/client', 'admin'],
    ['/src/App.vue?vue&type=style', 'admin'],
  ];

  for (const [url, service] of routes) {
    test(`${url} -> ${service}`, async () => {
      const res = await get(url);
      assert.equal(res.status, 200);
      assert.equal(res.json.service, service);
      assert.equal(res.json.url, url);
    });
  }

  test('keeps the query string and the original encoding', async () => {
    const url = '/api/blueprints/a%2Fb/%D7%90?x=1&x=2&q=a%20b+c';
    assert.equal((await get(url)).json.url, url);
  });

  test('forwards a query string byte for byte', async () => {
    const url = "/api/users?q=100%&latin=%E9&quote='a'&empty=&b[0]={x}|y";
    assert.equal((await get(url)).json.url, url);
  });

  test('handles very long paths', async () => {
    const url = `/api/blueprints/${'a'.repeat(600)}/${'b'.repeat(600)}`;
    assert.equal((await get(url)).json.url, url);
  });

  test('sends the upstream its own host and no forwarding headers', async () => {
    const { json } = await get('/api/users', { headers: { 'x-custom': 'kept' } });
    assert.equal(json.headers.host, `127.0.0.1:${upstreams.env.AUTH_SERVICE_PORT}`);
    assert.equal(json.headers['x-forwarded-for'], undefined);
    assert.equal(json.headers['x-custom'], 'kept');
  });

  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    test(`forwards ${method}`, async () => {
      assert.equal((await get('/api/drafts', { method })).json.method, method);
    });
  }

  test('forwards HEAD', async () => {
    const res = await get('/api/drafts', { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.equal(res.headers['x-upstream'], 'drafts');
  });
});

describe('tenant resolution', () => {
  test('default application host gets the default tenant', async () => {
    const { json } = await get('/api/users', { headers: { host: 'app.test:3000', user: 'spoofed' } });
    assert.equal(json.headers.tenant, '0');
    assert.equal(json.headers.tenanthost, 'app.test:3000');
    assert.equal(json.headers.user, '');
  });

  test('default host and internal host accept a tenant header', async () => {
    for (const host of ['app.test', 'internal.test']) {
      const { json } = await get('/api/users', { headers: { host, tenant: 'chosen' } });
      if (host === 'app.test') {
        // the default host only serves the default tenant
        assert.equal(json.message, 'invalid host for tenant');
      } else {
        assert.equal(json.headers.tenant, 'chosen');
      }
    }
  });

  test('a custom host overrides a client tenant header', async () => {
    const { json } = await get('/api/users', { headers: { host: 'tenant-one.test', tenant: 't2' } });
    assert.equal(json.headers.tenant, 't1');
    assert.equal(json.headers.tenanthost, 'tenant-one.test');
  });

  test('asks the content service with the internal secret', async () => {
    const index = upstreams.hits.length;
    await get('/api/users', { headers: { host: 'tenant-two.test' } });
    const lookup = hitsSince(index).find((hit) => hit.url.startsWith('/internal-api/host-tenant'))!;
    assert.equal(lookup.headers.internal_secret, INTERNAL_SECRET);
    assert.equal(new URL(lookup.url, 'http://x').searchParams.get('host'), 'tenant-two.test');
  });

  test('rejects an unknown host', async () => {
    const res = await get('/api/users', { headers: { host: 'nope.test:8080' } });
    assert.equal(res.status, 400);
    assert.deepEqual(res.json, { message: 'no website for host: nope.test' });
  });

  test('accepts a forwarded host of the same tenant', async () => {
    const { json } = await get('/api/users', {
      headers: { host: 'tenant-one.test', 'x-forwarded-host': 'alias-one.test, proxy.test' },
    });
    assert.equal(json.headers.tenanthost, 'alias-one.test');
  });

  test('rejects a forwarded host of another tenant', async () => {
    const res = await get('/api/users', { headers: { host: 'tenant-one.test', 'x-forwarded-host': 'tenant-two.test' } });
    assert.equal(res.status, 400);
    assert.deepEqual(res.json, { message: 'invalid host for tenant' });
  });
});

describe('user population', () => {
  test('resolves the user of a bearer token and forwards the cookies', async () => {
    const index = upstreams.hits.length;
    const res = await get('/api/blueprints?impersonateUser=u1', {
      headers: { authorization: 'Bearer good', 'x-workspace': 'w1', 'x-impersonate-tenant': 'it' },
    });
    assert.deepEqual(JSON.parse(Buffer.from(res.json.headers.user, 'base64').toString()), { name: 'שלום', tenant: '0' });
    // the default tenant is replaced by the tenant of the token
    assert.equal(res.json.headers.tenant, 'from-token');
    assert.deepEqual(res.headers['set-cookie']!.join(', '), 'qlt_a=1; Path=/, qlt_b=2; Path=/');

    const me = hitsSince(index).find((hit) => hit.url === '/api/me')!;
    assert.equal(me.headers.tenant, '0');
    assert.equal(me.headers.tenanthost, 'app.test');
    assert.equal(me.headers['x-workspace'], 'w1');
    assert.equal(me.headers['x-impersonate-tenant'], 'it');
    assert.equal(me.headers['x-impersonate-user'], 'u1');
    assert.equal(me.headers['x-impersonate-workspace'], '');
  });

  test('keeps a custom tenant even when the token names another one', async () => {
    const { json } = await get('/api/blueprints', { headers: { host: 'tenant-one.test', 'x-api-key': 'key' } });
    assert.equal(json.headers.tenant, 't1');
    assert.ok(json.headers.user);
  });

  test('works with a session cookie', async () => {
    const { json } = await get('/api/events', { headers: { cookie: 'qlt_x=1' } });
    assert.ok(json.headers.user);
  });

  test('continues without a user when the token is rejected, and clears the cookie', async () => {
    const res = await get('/api/blueprints', { headers: { authorization: 'Bearer bad' } });
    assert.equal(res.status, 200);
    assert.equal(res.json.headers.user, '');
    assert.match(String(res.headers['set-cookie']), /Max-Age=0/);
  });

  test('gives up on the auth service after 2 seconds', async () => {
    const started = Date.now();
    const res = await get('/api/blueprints', { headers: { authorization: 'Bearer slow' } });
    assert.equal(res.status, 200);
    assert.equal(res.json.headers.user, '');
    assert.ok(Date.now() - started >= 1900 && Date.now() - started < 3500);
  });

  // `/api` (plugins) covers the auth routes too, so they are looked up like any other API call
  for (const [url, headers, expected] of [
    ['/api/blueprints', {}, 0],
    ['/api/users', { authorization: 'Bearer good' }, 1],
    ['/.well-known/oauth-authorization-server', { authorization: 'Bearer good' }, 0],
    ['/assets/app.js', { authorization: 'Bearer good' }, 0],
  ] as const) {
    test(`looks up the user ${expected} time(s) for ${url} with ${JSON.stringify(headers)}`, async () => {
      const index = upstreams.hits.length;
      await get(url, { headers });
      const lookups = hitsSince(index).filter((hit) => hit.url === '/api/me' && 'x-impersonate-tenant' in hit.headers);
      assert.equal(lookups.length, expected);
    });
  }
});

describe('bodies and responses', () => {
  const cases: Array<[string, string, Buffer]> = [
    ['JSON', 'application/json', Buffer.from('{"a":1}')],
    ['invalid JSON', 'application/json', Buffer.from('{oops')],
    ['empty JSON', 'application/json', Buffer.alloc(0)],
    ['form', 'application/x-www-form-urlencoded', Buffer.from('a=1&b=2')],
    ['text', 'text/plain', Buffer.from('hello')],
    ['multipart', 'multipart/form-data; boundary=x', Buffer.from('--x\r\n\r\ny\r\n--x--')],
    ['unparsable content type', 'garbage', Buffer.from('x')],
    ['empty content type', '', Buffer.from('x')],
    ['repeated content type', 'application/json, application/json', Buffer.from('{}')],
    ['12MB binary', 'application/octet-stream', randomBytes(12 * 1024 * 1024)],
  ];

  for (const [name, contentType, body] of cases) {
    test(`streams a body untouched: ${name}`, async () => {
      const res = await get('/api/upload', {
        method: 'POST',
        headers: { 'content-type': contentType, 'content-length': body.length },
        body,
      });
      assert.equal(res.status, 200);
      assert.equal(res.json.length, body.length);
      assert.equal(res.json.sha, createHash('sha256').update(body).digest('hex'));
      assert.equal(res.json.headers['content-type'], contentType);
    });
  }

  test('forwards an upload that expects 100-continue', async () => {
    const body = randomBytes(2 * 1024 * 1024);
    const res = await get('/api/upload', { method: 'POST', headers: { expect: '100-continue', 'content-length': body.length }, body });
    assert.equal(res.status, 200);
    assert.equal(res.json.length, body.length);
  });

  test('reuses connections to a service', async () => {
    const ports = new Set<number>();
    for (let i = 0; i < 3; i++) ports.add((await get('/api/drafts/socket')).json.port);
    assert.equal(ports.size, 1);
  });

  test('keeps serving when more event streams are open than any pool would hold', async () => {
    const streams = await Promise.all(Array.from({ length: 200 }, () => new Promise<http.ClientRequest>((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port: gateway.port, path: '/api/ai/open', headers: { host: 'app.test' }, agent: false }, (res) => {
        res.once('data', () => resolve(req));
      });
      req.on('error', reject);
    })));
    try {
      assert.equal((await get('/api/ai')).status, 200);
    } finally {
      streams.forEach((req) => req.destroy());
    }
  });

  test('rejects dot segments instead of resolving them', async () => {
    const index = upstreams.hits.length;
    assert.equal((await get('/api/users/%2e%2e/%2e%2e/internal-api/health')).status, 400);
    assert.equal(hitsSince(index).filter((hit) => hit.url.includes('internal-api/health')).length, 0);
  });

  test('forwards a chunked body without a content type', async () => {
    const res = await get('/api/upload', { method: 'POST', headers: { 'transfer-encoding': 'chunked' }, body: 'abc' });
    assert.equal(res.json.length, 3);
  });

  test('passes redirects and repeated headers through', async () => {
    const res = await get('/api/auth/redirect');
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, 'http://elsewhere.test/x');
    assert.deepEqual(res.headers['set-cookie'], ['one=1', 'two=2']);
  });

  for (const status of [204, 304]) {
    test(`passes an empty ${status} through`, async () => {
      const res = await get(`/api/static/empty?status=${status}`, { headers: { 'if-none-match': '"v1"' } });
      assert.equal(res.status, status);
      assert.equal(res.headers.etag, '"v1"');
      assert.equal(res.body, '');
    });
  }

  test('cuts the client off when a service dies mid-response, and keeps serving', async () => {
    await assert.rejects(get('/api/drafts/broken'));
    assert.equal((await get('/api/drafts')).status, 200);
  });

  test('survives a client leaving in the middle of an upload', async () => {
    await new Promise<void>((resolve) => {
      const req = http.request({
        host: '127.0.0.1', port: gateway.port, path: '/api/upload', method: 'POST', agent: false,
        headers: { host: 'app.test', 'content-length': 10_000_000 },
      });
      req.on('error', () => {});
      req.write(Buffer.alloc(100_000), () => setTimeout(() => {
        req.destroy();
        resolve();
      }, 100));
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal((await get('/api/upload')).status, 200);
    assert.equal(gateway.process.exitCode, null);
  });

  test('passes a 503 through without retrying', async () => {
    const index = upstreams.hits.length;
    const res = await get('/api/drafts/unavailable');
    assert.equal(res.status, 503);
    assert.deepEqual(res.json, { message: 'busy' });
    assert.equal(hitsSince(index).length, 1);
  });

  test('streams server-sent events as they arrive', async () => {
    const started = Date.now();
    const chunks: Array<[number, string]> = [];
    await new Promise<void>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: gateway.port, path: '/api/ai/stream', headers: { host: 'app.test' } }, (res) => {
        res.on('data', (chunk) => chunks.push([Date.now() - started, chunk.toString()]));
        res.on('end', resolve);
      }).on('error', reject);
    });
    assert.equal(chunks.length, 2);
    assert.ok(chunks[1][0] - chunks[0][0] >= 400);
  });

  test('closes the upstream stream when the client leaves', async () => {
    await new Promise<void>((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port: gateway.port, path: '/api/ai/endless', headers: { host: 'app.test' }, agent: false }, (res) => {
        res.once('data', () => {
          req.destroy();
          resolve();
        });
      });
      req.on('error', reject);
    });
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('upstream stayed open')), 3000).unref());
    await Promise.race([upstreams.endlessClosed, timeout]);
  });
});

describe('caching and API version headers', () => {
  test('forbids caching of service responses', async () => {
    const res = await get('/api/users');
    assert.equal(res.headers['cache-control'], NO_STORE);
    assert.equal(res.headers['x-api-version'], 'v1');
  });

  test('keeps the cache-control a service chose', async () => {
    assert.equal((await get('/api/static/cached')).headers['cache-control'], 'public, max-age=60');
  });

  test('leaves admin panel assets cacheable', async () => {
    const res = await get('/assets/app.js');
    assert.equal(res.headers['cache-control'], undefined);
    assert.equal(res.headers['x-api-version'], 'v1');
  });

  test('accepts the version in a header', async () => {
    assert.equal((await get('/api/users', { headers: { 'accept-version': 'V1' } })).status, 200);
  });

  test('strips the version prefix before routing and proxying', async () => {
    const res = await get('/api/v1/users?a=1');
    assert.equal(res.json.service, 'auth');
    assert.equal(res.json.url, '/api/users?a=1');
  });

  for (const [url, version, message] of [
    ['/api/v2/users', undefined, 'Unsupported API version: v2'],
    ['/api/users', 'nope', 'Invalid Accept-Version header'],
    ['/api/v1/users', 'v2', 'Accept-Version header does not match URL version prefix'],
  ] as const) {
    test(`rejects ${url} with Accept-Version ${version}`, async () => {
      const res = await get(url, { headers: version ? { 'accept-version': version } : {} });
      assert.equal(res.status, 400);
      assert.deepEqual(res.json, { message });
    });
  }
});

describe('CORS', () => {
  test('grants nothing to a foreign origin, and lets the service answer preflights', async () => {
    const res = await get('/api/users', { method: 'OPTIONS', headers: { origin: 'http://evil.test', 'access-control-request-method': 'POST' } });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
    assert.equal(res.json.method, 'OPTIONS');
  });

  test('allows an origin equal to the host', async () => {
    const res = await get('/api/users', { headers: { origin: 'app.test' } });
    assert.equal(res.headers['access-control-allow-origin'], 'app.test');
    assert.equal(res.headers['access-control-allow-credentials'], 'true');
  });

  test('answers a preflight of an origin equal to the host', async () => {
    const res = await get('/api/users', {
      method: 'OPTIONS',
      headers: { origin: 'app.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-a' },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers['access-control-allow-methods'], 'GET,HEAD,PUT,PATCH,POST,DELETE');
    assert.equal(res.headers['access-control-allow-headers'], 'x-a');
  });

  test('grants nothing when the request chose its tenant', async () => {
    const res = await get('/api/users', { headers: { host: 'internal.test', origin: 'internal.test', tenant: 't1' } });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });
});

describe('admin panel HTML', () => {
  test('renders the tenant page for any other path', async () => {
    const res = await get('/admin/users', { headers: { host: 'tenant-one.test' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(
      res.body,
      `<!doctype html><head><meta name="t" content="t1"></head><body>app-t1|red||NODE_ENV:'production'<i>body</i></body>`
    );
    assert.match(String(res.headers['content-security-policy']), /^default-src 'self' .*; img-src .*; connect-src .*; frame-src .*; style-src-elem .*;$/);
    assert.equal(res.headers['x-api-version'], 'v1');
  });

  test('renders the root page and supports conditional requests', async () => {
    const first = await get('/');
    assert.match(first.body, /app-0\|red/);
    assert.ok(first.headers.etag);
    const second = await get('/', { headers: { 'if-none-match': first.headers.etag! } });
    assert.equal(second.status, 304);
    assert.equal(second.body, '');
  });

  test('answers HEAD without a body', async () => {
    const res = await get('/', { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.ok(Number(res.headers['content-length']) > 0);
    assert.equal(res.body, '');
  });

  test('renders the page for a POST to an unknown path', async () => {
    const res = await get('/whatever', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
    assert.equal(res.status, 200);
    assert.match(res.body, /app-0/);
  });
});

describe('failures', () => {
  for (const [name, body] of [['an empty', undefined], ['a large', randomBytes(8 * 1024 * 1024)]] as const) {
    test(`answers 504 to ${name} upload when a service is down`, async () => {
      const broken = await startGateway({ ...upstreams.env, DRAFTS_SERVICE_PORT: String(await freePort()) });
      try {
        const res = await request(broken.port, '/api/drafts', {
          method: 'POST',
          headers: body ? { 'content-length': body.length } : {},
          body,
        });
        assert.equal(res.status, 504);
      } finally {
        await broken.stop();
      }
    });
  }

  test('answers 504 when a service is down', async () => {
    const port = await freePort();
    const broken = await startGateway({ ...upstreams.env, DRAFTS_SERVICE_PORT: String(port) });
    try {
      const res = await request(broken.port, '/api/drafts');
      assert.equal(res.status, 504);
      assert.equal((await request(broken.port, '/api/users')).status, 200);
    } finally {
      await broken.stop();
    }
  });
});

describe('configuration', () => {
  test('honours custom proxy prefixes', async () => {
    const custom = await startGateway({ ...upstreams.env, AI_SERVICE_PROXIES: '/api/ai,/api/brain,/api/users' });
    try {
      assert.equal((await request(custom.port, '/api/brain/x')).json.service, 'ai');
      // when two services claim a prefix the one registered first wins
      assert.equal((await request(custom.port, '/api/users')).json.service, 'auth');
    } finally {
      await custom.stop();
    }
  });
});

describe('process', () => {
  test('exits cleanly on SIGTERM, even with an open stream', async () => {
    const stopping = await startGateway({ ...upstreams.env, SHUTDOWN_TIMEOUT: '500' });
    await new Promise<void>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: stopping.port, path: '/api/ai/open', headers: { host: 'app.test' }, agent: false }, (res) => {
        res.on('error', () => {});
        res.once('data', () => resolve());
      }).on('error', reject);
    });
    const exit = new Promise((resolve) => stopping.process.once('exit', (code) => resolve(code)));
    stopping.process.kill('SIGTERM');
    assert.equal(await exit, 0);
  });

  test('logs requests as JSON when asked to, without the health checks', async () => {
    const logged = await startGateway({ ...upstreams.env, SHOW_LOGS: 'true' });
    try {
      await request(logged.port, '/api/v1/users?a=1');
      await request(logged.port, '/internal-api/health');
      await new Promise((resolve) => setTimeout(resolve, 200));
      const entries = logged.output().split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line));
      const requests = entries.filter((entry) => entry.msg === 'request completed');
      assert.equal(requests.length, 1);
      assert.equal(requests[0].url, '/api/v1/users?a=1');
      assert.equal(requests[0].status, 200);
      assert.ok(requests[0].responseTime >= 0);
    } finally {
      await logged.stop();
    }
  });
});
