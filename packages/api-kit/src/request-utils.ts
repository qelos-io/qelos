import type { Request } from 'express';

/**
 * Reads scopeToCurrentUser (or the deprecated bypassAdmin) from request body, query, or header.
 * When true, privileged users (e.g. admin) are treated as regular users for scope filtering.
 */
export function getScopeToCurrentUser(req: Request): boolean {
  const body = (req as any).body;
  if (typeof body?.scopeToCurrentUser !== 'undefined') return !!body.scopeToCurrentUser;
  if (typeof body?.bypassAdmin !== 'undefined') return !!body.bypassAdmin;
  if ((req as any).query?.scopeToCurrentUser === 'true') return true;
  if ((req as any).query?.bypassAdmin === 'true') return true;
  const h = req.headers?.['x-scope-to-current-user'] ?? req.headers?.['x-bypass-admin'];
  return h === 'true' || h === '1';
}

/** @deprecated use {@link getScopeToCurrentUser} */
export const getBypassAdmin = getScopeToCurrentUser;
