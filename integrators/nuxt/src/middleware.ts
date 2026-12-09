import {
  appendResponseHeader,
  createError,
  defineEventHandler,
  getRequestHeader,
  type H3Event,
} from 'h3';
import type { IUser } from '@qelos/sdk/dist/authentication';
import type { IWorkspace } from '@qelos/sdk/workspaces';
import { rewriteSetCookieDomain } from './cookies.js';
import { getQelosMock, MOCK_APP_URL } from './mock.js';
import { resolveQelosProxyTarget } from './proxy-target.js';
import { createRequestSdk } from './sdk-factory.js';
import type { QelosNuxtRuntimeConfig, QelosRequestContext } from './types.js';

export interface CreateMiddlewareOptions {
  config: QelosNuxtRuntimeConfig;
  /**
   * Resolve the active workspace for a request. Defaults to whatever
   * `/api/me` reports on `user.workspace` (the user's currently activated
   * workspace, or `null` when none is active).
   */
  resolveWorkspace?: (params: {
    event: H3Event;
    user: IUser;
    workspaces: IWorkspace[];
  }) => IWorkspace | null | Promise<IWorkspace | null>;
}

function shouldSkip(event: H3Event, config: QelosNuxtRuntimeConfig): boolean {
  if (!config.skipPaths?.length) {
    return false;
  }
  const path = event.path || event.node?.req?.url || '';
  return config.skipPaths.some((prefix) => path.startsWith(prefix));
}

function buildMeUrl(base: string): string {
  return `${base.replace(/\/+$/, '')}/api/me`;
}

export function createQelosMiddleware(options: CreateMiddlewareOptions) {
  const { config, resolveWorkspace } = options;
  const mock = getQelosMock(config);

  return defineEventHandler(async (event) => {
    if (shouldSkip(event, config)) {
      return;
    }

    const sdk = createRequestSdk({ config, event });

    const ctx: QelosRequestContext = {
      user: null,
      workspace: null,
      workspaces: [],
      sdk,
    };
    event.context.qelos = ctx;
    if (mock.active) event.context.qelosMock = mock;

    const base = mock.active ? MOCK_APP_URL : resolveQelosProxyTarget(config);
    if (!base && !config.apiToken) {
      if (config.requireAuth) {
        throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
      }
      return;
    }

    if (base) {
      const headers: Record<string, string> = {};
      const cookieHeader = getRequestHeader(event, 'cookie');
      if (cookieHeader) headers.cookie = cookieHeader;
      const authHeader = getRequestHeader(event, 'authorization');
      if (authHeader) headers.authorization = authHeader;

      const originalHost = getRequestHeader(event, 'host');
      // Forward the original Host so the backend can identify the tenant when
      // the proxy target is a raw IP (e.g. QELOS_API_IP=159.203.152.168).
      // When the target is a named domain the DNS/SNI already identifies the
      // tenant — sending the app's public host as x-forwarded-host would cause
      // the gateway to validate it as a Qelos-managed domain and reject it.
      if (originalHost && isRawIpTarget(base)) {
        headers['x-forwarded-host'] = originalHost;
        // Node.js fetch (undici) allows overriding Host server-side; needed
        // for direct-IP calls where the backend derives the tenant from Host.
        headers.host = originalHost;
      }

      let response: Response | undefined;
      try {
        response = await (mock.active ? mock.fetch : fetch)(buildMeUrl(base), {
          method: 'GET',
          headers,
          redirect: 'manual',
        });
      } catch {
        if (config.requireAuth) {
          throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
        }
        return;
      }

      const setCookieValues = response.headers.getSetCookie?.() ?? [];
      for (const value of setCookieValues) {
        appendResponseHeader(event, 'set-cookie', rewriteSetCookieDomain(value, originalHost));
      }

      if (response.ok) {
        try {
          ctx.user = (await response.json()) as IUser;
        } catch {
          ctx.user = null;
        }
      }
    }

    if (!ctx.user) {
      if (config.requireAuth) {
        throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
      }
      return;
    }

    try {
      ctx.workspaces = await sdk.workspaces.getList();
    } catch {
      ctx.workspaces = [];
    }

    if (resolveWorkspace) {
      ctx.workspace = (await resolveWorkspace({
        event,
        user: ctx.user,
        workspaces: ctx.workspaces,
      })) || null;
    } else {
      // `/api/me` carries `user.workspace` (`{ _id, name, roles }`) only when
      // the user has activated a workspace. Null means the frontend must
      // prompt to activate/create one — don't silently pick workspaces[0].
      ctx.workspace =
        (ctx.user as unknown as { workspace?: IWorkspace | null }).workspace || null;
    }
  });
}

export type QelosMiddleware = ReturnType<typeof createQelosMiddleware>;

/** True when the proxy target is a bare IP address (no hostname). Exported for testing. */
export function isRawIpTarget(target: string): boolean {
  try {
    const hostname = new URL(target).hostname;
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname === 'localhost';
  } catch {
    // not a URL — treat as raw host/IP
    return /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(target.trim());
  }
}
