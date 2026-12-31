import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMockQelos, PERSONA_HEADER } from '../src/index.js';

/**
 * Contract between the mock and the bulk entity controllers of the data service (`apps/no-code`): the real
 * controllers and entity model run over a list instead of a database.
 */
const server = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'apps', 'no-code', 'server');
const named = async (path: string): Promise<any> => {
  const loaded: any = await import(join(server, path));
  return loaded.default ?? loaded;
};
const load = async (path: string): Promise<any> => {
  const loaded: any = await import(join(server, path));
  return loaded.default?.default ?? loaded.default ?? loaded;
};
const plain = (value: unknown) => JSON.parse(JSON.stringify(value ?? null));

const hex = (digit: string) => digit.repeat(24);
const ADMIN = { _id: hex('a'), roles: ['admin'] };
const EDITOR = { _id: hex('e'), roles: ['editor'] };
const USER = { _id: hex('b'), roles: ['user'] };
const WORKSPACE = { _id: hex('1'), name: 'w', labels: [], roles: [] };
const blueprint = {
  tenant: '0',
  identifier: 'order',
  name: 'Order',
  entityIdentifierMechanism: 'objectid',
  permissionScope: 'tenant',
  permissions: ['create', 'update', 'delete'].map((operation) => ({ operation, scope: 'tenant', roleBased: ['editor', 'user'] })),
  properties: { title: { title: 'Title', type: 'string', required: true } },
  relations: [],
  limitations: [],
  dispatchers: {},
  bulk: { create: true, update: true, delete: true, roles: ['editor'] },
};

describe('the mock follows the bulk entity controllers', () => {
  test('who may, what is refused and what each item answers', async () => {
    const storage = await named('services/entity-storage.service');
    const bulk = await named('controllers/entities-bulk');
    const logger = await load('services/logger');
    for (const level of ['log', 'error']) mock.method(logger, level, () => {});
    const model = storage.getEntityModel(undefined);
    let docs: any[] = [];
    const matching = (filter: any) => docs.filter((d) => filter.identifier.$in.includes(d.identifier));
    mock.method(model, 'find', (filter: any) => ({
      lean: () => ({ exec: async () => plain(matching(filter)) }),
      exec: async () => matching(filter).map((d) => model.hydrate(structuredClone(d))),
    }));
    mock.method(model, 'insertMany', async (entities: any[]) => void docs.push(...entities.map((e) => plain(e.toObject()))));
    mock.method(model, 'bulkSave', async () => {});
    mock.method(model, 'deleteMany', (filter: any) => ({ exec: async () => (docs = docs.filter((d) => !matching(filter).includes(d))) }));

    const personas = [ADMIN, EDITOR, USER].map((user) => ({ ...user, email: `${user.roles[0]}@x.com`, workspace: WORKSPACE }));
    const qelos = createMockQelos({ logger: () => {}, seed: { personas, blueprints: [structuredClone(blueprint)] } });
    const ids: { real: string[]; mine: string[] } = { real: [], mine: [] };

    /** `ids` are swapped for the ones each side gave the entities it created */
    const compare = async (method: 'POST' | 'PUT' | 'DELETE', user: typeof ADMIN, body: (ids: string[]) => object) => {
      const answer: { status: number; body?: any } = { status: 200 };
      const res: any = {
        status: (code: number) => ((answer.status = code), res),
        json: (value: unknown) => ((answer.body = plain(value)), res),
        end: () => {},
        set: () => res,
        setHeader: () => {},
      };
      const req = { headers: { tenant: '0' }, blueprint, user: { ...user, workspace: WORKSPACE }, workspace: WORKSPACE, params: {}, body: body(ids.real), query: {} };
      const operation = ({ POST: 'create', PUT: 'update', DELETE: 'delete' } as const)[method];
      let allowed = false;
      bulk.allowBulk(operation)(req, res, () => (allowed = true));
      const controller = { POST: bulk.createBlueprintEntities, PUT: bulk.updateBlueprintEntities, DELETE: bulk.removeBlueprintEntities }[method];
      if (allowed) await controller(req, res);
      const response = await qelos.fetch('/api/blueprints/order/entities/bulk', {
        method,
        headers: { [PERSONA_HEADER]: `${user.roles[0]}@x.com` },
        body: JSON.stringify(body(ids.mine)),
      });
      const mine: any = await response.json();

      const label = `${user.roles[0]} ${method} ${JSON.stringify(body(ids.real)).slice(0, 200)}`;
      assert.equal(response.status, answer.status, `${label}: ${JSON.stringify(mine)} / ${JSON.stringify(answer.body)}`);
      const comparable = (value: any, own: string[]) =>
        value.results
          ? {
              ...value,
              results: value.results.map(({ identifier, entity, ...result }: any) => ({
                ...result,
                identifier: own.indexOf(identifier),
                title: entity?.title,
              })),
            }
          : value;
      if (method === 'POST' && answer.status === 200) {
        ids.real.push(...answer.body.results.filter((r: any) => r.identifier).map((r: any) => r.identifier));
        ids.mine.push(...mine.results.filter((r: any) => r.identifier).map((r: any) => r.identifier));
      }
      assert.deepEqual(comparable(mine, ids.mine), comparable(answer.body, ids.real), label);
      return answer;
    };

    await compare('POST', USER, () => ({ items: [{ title: 'a' }] }));
    await compare('POST', EDITOR, () => ({ items: [] }));
    await compare('POST', EDITOR, () => ({ items: 'a' }));
    await compare('POST', EDITOR, () => ({ items: Array(1001).fill({ title: 'a' }) }));
    const created = await compare('POST', EDITOR, () => ({ items: [{ title: 'a' }, {}, { title: 'b' }] }));
    assert.equal(created.body.succeeded, 2, JSON.stringify(created.body));
    await compare('POST', ADMIN, () => ({ items: [{ title: 'c' }] }));
    const updated = await compare('PUT', EDITOR, ([a, b]) => ({ items: [{ identifier: a, title: 'z' }, { identifier: 'nope' }, { identifier: a }, { identifier: b, title: 'y' }] }));
    assert.equal(updated.body.succeeded, 2, JSON.stringify(updated.body));
    const removed = await compare('DELETE', EDITOR, ([a, b]) => ({ identifiers: [a, a, 'nope', b] }));
    assert.equal(removed.body.succeeded, 2, JSON.stringify(removed.body));
    assert.equal(qelos.state.entities.list('order').length, docs.length);
  });
});
