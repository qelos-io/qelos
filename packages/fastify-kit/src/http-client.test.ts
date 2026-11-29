import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { getServiceOrigin, HttpError, httpRequest, service } from './http-client.js';

let server: http.Server;
let port: number;

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      if (req.url === '/slow') return;
      if (req.url === '/text') return res.end('plain');
      if (req.url === '/empty') return res.writeHead(204).end();
      if (req.url === '/missing') return res.writeHead(404).end('{"message":"no"}');
      res.writeHead(200, { 'set-cookie': ['a=1', 'b=2'] });
      res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body, socket: req.socket.remotePort }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

const url = (path: string) => `http://127.0.0.1:${port}${path}`;

test('parses a JSON answer and keeps repeated headers', async () => {
  const res = await httpRequest(url('/'));
  assert.equal(res.status, 200);
  assert.equal(res.data.method, 'GET');
  assert.deepEqual(res.headers['set-cookie'], ['a=1', 'b=2']);
});

test('sends objects as JSON, with parameters and headers', async () => {
  const call = service('PEER', { port });
  const { data } = await call({
    method: 'POST',
    url: '/items?a=1',
    params: { host: 'x&y', skip: undefined, page: 2 },
    headers: { Tenant: 't1', cookie: undefined, authorization: null, 'x-count': 3 },
    data: { name: 'n' },
  });
  assert.equal(data.url, '/items?a=1&host=x%26y&page=2');
  assert.equal(data.body, '{"name":"n"}');
  assert.equal(data.headers['content-type'], 'application/json');
  assert.equal(data.headers.tenant, 't1');
  assert.equal(data.headers['x-count'], '3');
  assert.ok(!('cookie' in data.headers) && !('authorization' in data.headers));
});

test('sends a string as it is', async () => {
  const { data } = await httpRequest(url('/'), { method: 'PUT', data: 'raw', headers: { 'content-type': 'text/plain' } });
  assert.equal(data.body, 'raw');
  assert.equal(data.headers['content-type'], 'text/plain');
});

test('returns text when the answer is not JSON, or when asked to', async () => {
  assert.equal((await httpRequest(url('/text'))).data, 'plain');
  assert.equal(typeof (await httpRequest(url('/'), { responseType: 'text' })).data, 'string');
  assert.equal((await httpRequest(url('/empty'))).data, '');
});

test('rejects a status outside 2xx, unless asked not to', async () => {
  await assert.rejects(httpRequest(url('/missing')), (error: unknown) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.response.status, 404);
    assert.deepEqual(error.response.data, { message: 'no' });
    return true;
  });
  assert.equal((await httpRequest(url('/missing'), { throwOnError: false })).status, 404);
});

test('gives up after the timeout', async () => {
  await assert.rejects(httpRequest(url('/slow'), { timeout: 100 }), { name: 'TimeoutError' });
});

test('reuses connections', async () => {
  const sockets = new Set<number>();
  for (let i = 0; i < 10; i++) sockets.add((await httpRequest(url('/'))).data.socket);
  assert.ok(sockets.size <= 2, `${sockets.size} connections for 10 sequential requests`);
});

test('reads where a service listens from the environment', () => {
  assert.equal(getServiceOrigin('nowhere'), 'http://127.0.0.1:8080');
  assert.equal(getServiceOrigin('nowhere', { port: 9001 }), 'http://127.0.0.1:9001');
  process.env.NOWHERE_SERVICE_URL = 'peer';
  process.env.NOWHERE_SERVICE_PORT = '80';
  process.env.NOWHERE_SERVICE_PROTOCOL = 'https';
  assert.equal(getServiceOrigin('nowhere', { port: 9001 }), 'https://peer:80');
});
