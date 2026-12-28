import { afterEach, describe, it, mock } from 'node:test';
import { strict as assert } from 'node:assert';
import BlueprintEntity from '../../models/blueprint-entity';
import {
  allowBulk,
  canUseBulk,
  createBlueprintEntities,
  removeBlueprintEntities,
} from '../entities-bulk';
import { CRUDOperation } from '@qelos/global-types';

const USER = 'a'.repeat(24);

const blueprint = (extra: Record<string, unknown> = {}) => ({
  identifier: 'order',
  name: 'Order',
  entityIdentifierMechanism: 'objectid',
  permissionScope: 'user',
  properties: { title: { type: 'string', required: true } },
  relations: [],
  permissions: ['create', 'delete'].map(operation => ({ operation, scope: 'user', roleBased: ['user'] })),
  bulk: { create: true, delete: true, roles: ['editor'] },
  ...extra,
});

async function call(handler: any, body: any, bp = blueprint()) {
  const sent: { status?: number, body?: any } = {};
  const res: any = {
    status: (status: number) => (sent.status = status, res),
    json: (data: any) => (sent.body = data, res),
    end: () => res,
    setHeader: () => res,
  };
  await handler({ blueprint: bp, headers: { tenant: 'tenant-1' }, user: { _id: USER, roles: ['user', 'editor'] }, query: {}, body } as any, res);
  return sent;
}

afterEach(() => mock.restoreAll());

describe('bulk access', () => {
  const user = (...roles: string[]) => ({ roles });

  it('should need the operation to be turned on', () => {
    assert.equal(canUseBulk(user('admin'), blueprint({ bulk: undefined }) as any, CRUDOperation.CREATE), false);
    assert.equal(canUseBulk(user('admin'), blueprint() as any, CRUDOperation.UPDATE), false);
  });

  it('should allow the listed roles, any user with "*", and admins', () => {
    const bp = blueprint() as any;
    assert.equal(canUseBulk(user('editor'), bp, CRUDOperation.CREATE), true);
    assert.equal(canUseBulk(user('admin'), bp, CRUDOperation.CREATE), true);
    assert.equal(canUseBulk(user('user'), bp, CRUDOperation.CREATE), false);
    assert.equal(canUseBulk(user('user'), blueprint({ bulk: { create: true, roles: ['*'] } }) as any, CRUDOperation.CREATE), true);
    assert.equal(canUseBulk(user('user'), blueprint({ bulk: { create: true } }) as any, CRUDOperation.CREATE), false);
  });

  it('should answer 401 to guests and 403 to other roles', () => {
    const statusFor = (user: any) => {
      let status = 200;
      const res: any = { status: (value: number) => (status = value, res), json: () => res, end: () => res };
      allowBulk(CRUDOperation.CREATE)({ user, blueprint: blueprint() }, res, () => {});
      return status;
    };
    assert.equal(statusFor(undefined), 401);
    assert.equal(statusFor(user('user')), 403);
    assert.equal(statusFor(user('editor')), 200);
  });
});

describe('bulk create', () => {
  it('should insert the valid items at once and report the invalid ones', async () => {
    const insert = mock.method(BlueprintEntity as any, 'insertMany', async () => []);
    const { body } = await call(createBlueprintEntities, { items: [{ title: 'a' }, { title: 5 }, { metadata: { title: 'c' } }] });

    assert.equal(insert.mock.callCount(), 1);
    assert.equal((insert.mock.calls[0].arguments[0] as any[]).length, 2);
    assert.deepEqual([body.succeeded, body.failed], [2, 1]);
    assert.deepEqual(body.results.map((r: any) => r.status), [200, 406, 200]);
    assert.equal(body.results[2].entity.title, 'c');
  });

  it('should count the items of the request against the limitations', async () => {
    mock.method(BlueprintEntity as any, 'countDocuments', () => ({ lean: () => ({ exec: async () => 1 }) }));
    mock.method(BlueprintEntity as any, 'insertMany', async () => []);
    const bp = blueprint({ limitations: [{ scope: 'user', value: 3 }] });
    const { body } = await call(createBlueprintEntities, { items: [{ title: 'a' }, { title: 'b' }, { title: 'c' }] }, bp);

    assert.deepEqual(body.results.map((r: any) => r.status), [200, 200, 403]);
  });

  it('should report the items the database rejected', async () => {
    mock.method(BlueprintEntity as any, 'insertMany', async () => {
      throw Object.assign(new Error('duplicate'), { writeErrors: [{ index: 1 }] });
    });
    const { body } = await call(createBlueprintEntities, { items: [{ title: 'a' }, { title: 'b' }] });

    assert.deepEqual(body.results.map((r: any) => r.status), [200, 500]);
  });

  it('should refuse a request without items or with too many', async () => {
    for (const items of [undefined, [], Array(1001).fill({ title: 'a' })]) {
      assert.equal((await call(createBlueprintEntities, { items })).status, 400);
    }
  });
});

describe('bulk delete', () => {
  it('should delete only what the user may, and report the rest', async () => {
    let filter: any;
    mock.method(BlueprintEntity as any, 'find', () => ({ lean: () => ({ exec: async () => [{ identifier: '1' }] }) }));
    mock.method(BlueprintEntity as any, 'deleteMany', (query: any) => {
      filter = query;
      return { exec: async () => ({}) };
    });
    const { body } = await call(removeBlueprintEntities, { identifiers: ['1', '2', '1'] });

    assert.equal(filter.user, USER);
    assert.equal(filter.tenant, 'tenant-1');
    assert.deepEqual(filter.identifier, { $in: ['1'] });
    assert.deepEqual(body.results.map((r: any) => r.status), [200, 404, 404]);
  });
});
