import Workspace from '../models/workspace';

export async function getWorkspaceForUser(tenant: string, userId: any, workspaceId?: string) {
  const query: any = {
    tenant,
    'members.user': userId
  };
  if (workspaceId) {
    query._id = workspaceId;
  }
  const { _id, name, members, labels } = await Workspace
    .findOne(query)
    .select('name labels members.$')
    .exec();
  return ({
    _id,
    name,
    roles: members[0].roles,
    labels
  });
}

/**
 * The full workspace to sign into a new token, from the workspace id stored in a refresh token.
 * Null when the token has no workspace, or the user is no longer a member of it.
 */
export async function getTokenWorkspace(tenant: string, userId: any, workspaceId?: string) {
  if (!workspaceId) {
    return null;
  }
  try {
    return await getWorkspaceForUser(tenant, userId, workspaceId);
  } catch {
    return null;
  }
}
