import {
  appendResponseHeader,
  getRequestHeader,
  proxyRequest,
  send,
  setResponseHeaders,
  setResponseStatus,
  type H3Event,
} from 'h3';
import { isRawIpTarget } from './middleware.js';

const OAUTH_HOSTS = new Set([
  'linkedin.com',
  'www.linkedin.com',
  'accounts.google.com',
  'www.facebook.com',
  'github.com',
]);

function isOAuthRedirect(location: string): boolean {
  try {
    const host = new URL(location).hostname.toLowerCase();
    return (
      OAUTH_HOSTS.has(host) ||
      host.endsWith('.linkedin.com') ||
      host.endsWith('.google.com') ||
      host.endsWith('.facebook.com') ||
      host.endsWith('.github.com')
    );
  } catch {
    return false;
  }
}

function escapeHtmlAttr(s: string) {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Paths that may return OAuth provider redirects. Only these go through the
// manual-fetch intercept; all other requests use the simpler proxyRequest path.
const OAUTH_CALLBACK_RE = /\/api\/auth\/[^/]+\/callback\b/;

/** Forward the current event to the Qelos API and answer with what it says.
 * Social-login callback routes are intercepted before forwarding: if the
 * backend returns a redirect to an OAuth provider, it is wrapped in an HTML
 * page so the browser follows it even from a serverless function. */
export async function proxyToQelos(event: H3Event, target: string) {
  const originalHost = getRequestHeader(event, 'host');

  // Always forward the original client host so the gateway resolves the right
  // tenant. Without this, CDN-added x-forwarded-host (app domain) conflicts with
  // the proxy target host (admin domain), causing the gateway's dual-host tenant
  // validation to return 400. For raw-IP targets the host header is also required
  // because an IP cannot be resolved to a tenant on its own.
  const rawIpOverrides = originalHost
    ? { host: originalHost, 'x-forwarded-host': originalHost }
    : {};

  // For social-login callback paths: peek at the upstream response so we can
  // intercept OAuth redirects and wrap them as HTML pages.
  if (OAUTH_CALLBACK_RE.test(event.path ?? '')) {
    const reqHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(event.node.req.headers)) {
      if (v == null) continue;
      reqHeaders[k] = Array.isArray(v) ? v.join(', ') : v;
    }
    Object.assign(reqHeaders, rawIpOverrides);

    const upstream = await (globalThis.fetch as typeof fetch)(target, {
      method: event.node.req.method ?? 'GET',
      headers: reqHeaders,
      body: ['GET', 'HEAD'].includes((event.node.req.method ?? 'GET').toUpperCase())
        ? undefined
        : (event.node.req as unknown as ReadableStream),
      redirect: 'manual',
      // @ts-ignore — undici requires duplex when body is a stream
      duplex: 'half',
    });

    const location = upstream.headers.get('location');
    if (upstream.status >= 300 && upstream.status < 400 && location && isOAuthRedirect(location)) {
      const html =
        `<!DOCTYPE html><html><head><meta charset="utf-8">` +
        `<meta http-equiv="refresh" content="0;url=${escapeHtmlAttr(location)}">` +
        `<script>location.replace(${JSON.stringify(location)})</script>` +
        `</head><body>Redirecting…</body></html>`;
      setResponseStatus(event, 200);
      setResponseHeaders(event, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return send(event, html);
    }

    return proxyRequest(event, target, {
      fetch: () => Promise.resolve(upstream),
      cookieDomainRewrite: { '*': originalHost ?? '' },
      fetchOptions: { redirect: 'manual' },
    });
  }

  // All other routes: use proxyRequest directly — no body-stream buffering,
  // no double fetch.
  // H3 strips the `Accept` header (it is in its ignoredHeaders list), but the
  // AI service uses it to detect SSE mode. Re-add it from the original request.
  const acceptHeader = getRequestHeader(event, 'accept');
  const extraHeaders: Record<string, string> = { ...rawIpOverrides };
  if (acceptHeader) extraHeaders.accept = acceptHeader;

  return proxyRequest(event, target, {
    fetchOptions: {
      redirect: 'manual',
      headers: extraHeaders,
    },
    cookieDomainRewrite: { '*': originalHost ?? '' },
  });
}
