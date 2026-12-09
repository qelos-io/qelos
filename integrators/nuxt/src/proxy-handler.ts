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

/** Forward the current event to the Qelos API and answer with what it says.
 * OAuth provider redirects are wrapped in an HTML page so the browser follows
 * them even when the response comes from a serverless function. */
export async function proxyToQelos(event: H3Event, target: string) {
  const originalHost = getRequestHeader(event, 'host');

  // Build request headers from the inbound event. When the proxy target is a
  // raw IP the gateway cannot resolve the tenant from the connection hostname,
  // so we forward the original public host in both Host and X-Forwarded-Host
  // (same as the user-resolution middleware does for /api/me calls).
  const reqHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(event.node.req.headers)) {
    if (v == null) continue;
    reqHeaders[k] = Array.isArray(v) ? v.join(', ') : v;
  }
  if (originalHost && isRawIpTarget(target)) {
    reqHeaders['host'] = originalHost;
    reqHeaders['x-forwarded-host'] = originalHost;
  }

  // Peek at the upstream response before forwarding so we can intercept
  // OAuth redirects that must be delivered as HTML (not raw 302) from a
  // serverless function to avoid CDN/CORS edge-cases.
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

  // Not an OAuth redirect — forward the response normally via proxyRequest so
  // H3 handles body streaming, cookie-domain rewriting, and header copying.
  return proxyRequest(event, target, {
    fetch: () => Promise.resolve(upstream),
    cookieDomainRewrite: { '*': originalHost ?? '' },
    fetchOptions: { redirect: 'manual' },
  });
}
