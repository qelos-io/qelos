const { describe, it } = require('node:test');
const assert = require('node:assert');

/** an SDK whose events answer in pages, as the service does */
const eventsSdk = (pages, calls = []) => ({
  events: {
    getList: async (params) => {
      calls.push(params);
      const events = pages[params.page] || [];
      return { events, total: pages.flat().length, page: params.page, limit: params.limit, totalPages: pages.length };
    },
  },
});

describe('log command', () => {
  it('parseTime handles units and defaults bare numbers to minutes', async () => {
    const { parseTime } = await import('../../services/log/events.mjs');
    assert.strictEqual(parseTime('30'), 30 * 60 * 1000);
    assert.strictEqual(parseTime('30m'), 30 * 60 * 1000);
    assert.strictEqual(parseTime('2h'), 2 * 60 * 60 * 1000);
    assert.strictEqual(parseTime('45s'), 45 * 1000);
    assert.throws(() => parseTime('abc'));
  });

  it('fetchEvents pages through results and returns oldest-first', async () => {
    const { fetchEvents } = await import('../../services/log/events.mjs');
    const pages = [
      Array.from({ length: 100 }, (_, i) => ({ _id: `a${i}` })),
      [{ _id: 'b0' }],
    ];
    const calls = [];
    const sdk = eventsSdk(pages, calls);
    const result = await fetchEvents(sdk, { kind: 'x' }, new Date(0), new Date(1));
    assert.strictEqual(result.length, 101);
    assert.strictEqual(result[0]._id, 'b0');
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[0].kind, 'x');
  });
});

describe('log command by id', () => {
  it('list lines start with the id and details print full metadata', async () => {
    const { formatEvent, formatEventDetails } = await import('../../services/log/events.mjs');
    const event = { _id: 'abc123', created: new Date(0), kind: 'k', source: 's', eventName: 'e', description: 'd', metadata: { a: { b: 1 } } };
    assert.ok(formatEvent(event).startsWith('abc123 '));
    assert.deepStrictEqual(JSON.parse(formatEventDetails(event)).metadata, { a: { b: 1 } });
  });
});

describe('log command registration', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', '..', ...p), 'utf-8');

  it('is registered in the commands index', () => {
    const index = read('commands', 'index.mjs');
    assert.ok(index.includes("import logCommand from './log.mjs'"));
    assert.match(index, /^\s*logCommand,$/m);
  });

  it('declares filters, 30m default time, follow alias and optional id', () => {
    const cmd = read('commands', 'log.mjs');
    assert.ok(cmd.includes("'log [id]'"));
    for (const opt of ['kind', 'source', 'event-name', 'time', 'follow', 'json']) {
      assert.ok(cmd.includes(`'${opt}'`), `missing option ${opt}`);
    }
    assert.ok(cmd.includes("default: '30m'"));
    assert.ok(cmd.includes("alias: 'f'"));
  });

  it('controller fetches by id via sdk.events.getEvent and follows new logs', () => {
    const ctrl = read('controllers', 'log.mjs');
    assert.ok(ctrl.includes('sdk.events.getEvent(id)'));
    assert.ok(ctrl.includes('followEvents('));
    const svc = read('services', 'log', 'events.mjs');
    assert.ok(svc.includes('FOLLOW_INTERVAL_MS = 5000'));
  });
});

describe('log services edge cases', () => {
  it('parseTime is case-insensitive, supports decimals, rejects empty/negative', async () => {
    const { parseTime } = await import('../../services/log/events.mjs');
    assert.strictEqual(parseTime('1D'), 24 * 60 * 60 * 1000);
    assert.strictEqual(parseTime('1.5h'), 90 * 60 * 1000);
    assert.throws(() => parseTime(''));
    assert.throws(() => parseTime('-5m'));
    assert.throws(() => parseTime('5x'));
  });

  it('fetchEvents sends from/to as ISO strings and stops on an empty first page', async () => {
    const { fetchEvents } = await import('../../services/log/events.mjs');
    const calls = [];
    const sdk = eventsSdk([[]], calls);
    const result = await fetchEvents(sdk, {}, new Date(0), new Date(1000));
    assert.deepStrictEqual(result, []);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].from, '1970-01-01T00:00:00.000Z');
    assert.strictEqual(calls[0].to, '1970-01-01T00:00:01.000Z');
  });

  it('fetchEvents also reads a service that answers the list itself', async () => {
    const { fetchEvents } = await import('../../services/log/events.mjs');
    const sdk = { events: { getList: async () => [{ _id: 'b' }, { _id: 'a' }] } };
    const result = await fetchEvents(sdk, {}, new Date(0), new Date(1));
    assert.deepStrictEqual(result.map((event) => event._id), ['a', 'b']);
  });

  it('fetchEvents fails on an answer without events, instead of showing none', async () => {
    const { fetchEvents } = await import('../../services/log/events.mjs');
    const sdk = { events: { getList: async () => ({ message: 'something else' }) } };
    await assert.rejects(fetchEvents(sdk, {}, new Date(0), new Date(1)), /unexpected answer/i);
  });

  it('formatEvent omits the description separator when there is none', async () => {
    const { formatEvent } = await import('../../services/log/events.mjs');
    const line = formatEvent({ _id: 'x', created: new Date(0), kind: 'k', source: 's', eventName: 'e' });
    assert.ok(!line.includes(' - '));
  });
});

describe('log follow', () => {
  const at = (ms) => new Date(ms).toISOString();
  const window = { from: new Date(1000), to: new Date(5000) };

  it('prints what the stream sends, without repeating the listed logs', async () => {
    const { followEvents } = await import('../../services/log/follow.mjs');
    let options;
    let closed = false;
    const sdk = { events: { subscribe: (given) => ((options = given), { close: () => (closed = true) }) } };
    const printed = [];
    const stop = followEvents(sdk, { kind: 'k' }, {
      ...window, printed: [{ _id: 'listed' }], print: (event) => printed.push(event._id), warn: () => {},
    });
    assert.strictEqual(options.kind, 'k');
    assert.strictEqual(options.lastEventId, '0-0');
    for (const _id of ['listed', 'new', 'new']) options.onEvent({ _id, created: at(6000) });
    options.onEvent({ _id: 'too-old', created: at(10) });
    stop();
    assert.deepStrictEqual(printed, ['new']);
    assert.ok(closed);
  });

  it('polls a server without the stream', async () => {
    const { followEvents } = await import('../../services/log/follow.mjs');
    let options;
    const calls = [];
    const sdk = eventsSdk([[{ _id: 'polled', created: at(6000) }]], calls);
    sdk.events.subscribe = (given) => ((options = given), { close: () => {} });
    const printed = [];
    const warnings = [];
    const stop = followEvents(sdk, {}, {
      ...window, printed: [], print: (event) => printed.push(event._id), warn: (m) => warnings.push(m), pollInterval: 5,
    });
    options.onError(new Error('events stream failed with status 406'), true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    stop();
    assert.deepStrictEqual(printed, ['polled']);
    assert.match(warnings[0], /406/);
    assert.strictEqual(calls[0].from, at(5000));
  });
});

describe('log metadata', () => {
  const event = { _id: 'a1', created: new Date(0), kind: 'k', source: 's', eventName: 'e', metadata: { status: 502, error: { code: 'x y' }, items: [{ id: 'i1' }] } };

  it('reads the option as a list of paths', async () => {
    const { parseMetadataPaths } = await import('../../services/log/events.mjs');
    assert.strictEqual(parseMetadataPaths(undefined), undefined);
    assert.deepStrictEqual(parseMetadataPaths(''), []);
    assert.deepStrictEqual(parseMetadataPaths(['a, b', 'c.d']), ['a', 'b', 'c.d']);
  });

  it('prints only the paths asked for, leaving out missing ones', async () => {
    const { renderEvent } = await import('../../services/log/events.mjs');
    const paths = ['status', 'error.code', 'items.0.id', 'nothing', 'constructor'];
    assert.ok(renderEvent(event, { paths }).endsWith(' status=502 error.code="x y" items.0.id=i1'));
    assert.deepStrictEqual(JSON.parse(renderEvent(event, { paths: ['status'], json: true })).metadata, { status: 502 });
  });

  it('takes the user and workspace from the event itself', async () => {
    const { renderEvent } = await import('../../services/log/events.mjs');
    assert.ok(renderEvent({ ...event, user: 'u1', workspace: 'w1' }, { paths: ['user', 'workspace', 'status'] }).endsWith(' user=u1 workspace=w1 status=502'));
  });

  it('keeps everything on one line when compact', async () => {
    const { renderEvent, formatEventDetails } = await import('../../services/log/events.mjs');
    const line = renderEvent(event, { paths: [], compact: true });
    assert.ok(!line.includes('\n') && line.endsWith(JSON.stringify(event.metadata)));
    assert.ok(!formatEventDetails(event, { compact: true }).includes('\n'));
  });

  it('prints all of it under the line, and none when not asked', async () => {
    const { renderEvent } = await import('../../services/log/events.mjs');
    const [, ...rest] = renderEvent(event, { paths: [] }).split('\n');
    assert.deepStrictEqual(JSON.parse(rest.join('\n')), event.metadata);
    assert.ok(!renderEvent(event).includes('502'));
  });
});
