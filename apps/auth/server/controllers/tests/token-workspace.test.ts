import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it, mock } from 'node:test';

const require = createRequire(import.meta.url);

const workspaceDoc = { _id: 'w1', name: "David's workspace", labels: ['a'], members: [{ roles: ['admin'] }] };
const findOneMock = mock.fn((query: any) => ({
  select: () => ({ exec: async () => (query._id === 'w1' ? workspaceDoc : null) }),
}));
mock.module('../../models/workspace', { defaultExport: { findOne: findOneMock } });

const user: any = {
  _id: 'u1',
  tokens: [] as any[],
  getToken: mock.fn((_options: any) => 'token'),
  getRefreshToken: mock.fn((_token: string, _workspace: any) => 'refresh'),
  save: async () => {},
};
mock.module('../../models/user', { defaultExport: { findOne: () => ({ exec: async () => user }) } });

const verifyRefreshTokenMock = mock.fn(async (): Promise<any> => null);
mock.module('../../services/tokens', { namedExports: { verifyRefreshToken: verifyRefreshTokenMock } });

const { buildMeResponse } = require('../../services/user-me-cache');

const expected = { _id: 'w1', name: "David's workspace", roles: ['admin'], labels: ['a'] };

describe('workspace of a token created from a refresh token', async () => {
  const { refreshToken } = await import('../refresh-token');

  async function refresh(workspace?: string) {
    user.tokens = [{ tokenIdentifier: 't1' }];
    user.getToken.mock.resetCalls();
    user.getRefreshToken.mock.resetCalls();
    verifyRefreshTokenMock.mock.mockImplementation(async () => ({ sub: 'u1', tenant: 'a', tokenIdentifier: 't1', workspace }));
    const res: any = { status: () => res, json: () => res, end: () => res };
    await refreshToken({ headers: { authorization: 'bearer x', tenant: 'a' } }, res);
  }

  it('signs the full workspace and keeps it on the next refresh token', async () => {
    await refresh('w1');
    assert.deepEqual(user.getToken.mock.calls[0].arguments[0].workspace, expected);
    assert.deepEqual(user.getRefreshToken.mock.calls[0].arguments[1], expected);
  });

  it('drops a workspace the user is no longer a member of', async () => {
    await refresh('gone');
    assert.equal(user.getToken.mock.calls[0].arguments[0].workspace, null);
  });

  it('returns the workspace name decoded from the token payload', () => {
    const response = buildMeResponse(
      { sub: 'u1', tenant: 'a' },
      null,
      {},
      { _id: 'w1', name: encodeURIComponent("David's workspace") }
    );
    assert.equal(response.workspace.name, "David's workspace");
  });
});
