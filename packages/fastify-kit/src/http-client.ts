import type { IncomingHttpHeaders } from 'node:http';
import { Agent, Dispatcher, request } from 'undici';

/** Keep-alive connections shared by every service-to-service call of the process. */
const dispatcher = new Agent();

const DEFAULT_TIMEOUT = 30_000;

export interface HttpRequestOptions {
  method?: Dispatcher.HttpMethod;
  /** headers with an `undefined` or `null` value are not sent */
  headers?: Record<string, string | string[] | number | undefined | null>;
  /** query string parameters; `undefined` and `null` values are not sent */
  params?: Record<string, string | number | boolean | undefined | null>;
  /** request body: strings and buffers are sent as they are, anything else as JSON */
  data?: unknown;
  /** milliseconds for the whole exchange, response body included */
  timeout?: number;
  /** `json` (default) parses the body when it is JSON and returns the text otherwise */
  responseType?: 'json' | 'text';
  /** reject on a status outside 2xx (default) */
  throwOnError?: boolean;
  signal?: AbortSignal;
}

export interface HttpResponse<T = any> {
  status: number;
  headers: IncomingHttpHeaders;
  data: T;
}

/** The service answered with a status outside 2xx. Network failures and timeouts reject with undici's own errors. */
export class HttpError extends Error {
  constructor(url: string, public response: HttpResponse) {
    super(`request to ${url} failed with status ${response.status}`);
    this.name = 'HttpError';
  }
}

export async function httpRequest<T = any>(url: string, options: HttpRequestOptions = {}): Promise<HttpResponse<T>> {
  const { method = 'GET', params, data, timeout = DEFAULT_TIMEOUT, responseType = 'json', throwOnError = true } = options;

  const target = new URL(url);
  for (const key in params) {
    const value = params[key];
    if (value !== undefined && value !== null) target.searchParams.append(key, String(value));
  }

  const headers: Record<string, string | string[]> = {};
  for (const key in options.headers) {
    const value = options.headers[key];
    if (value !== undefined && value !== null) {
      headers[key.toLowerCase()] = typeof value === 'number' ? String(value) : value;
    }
  }

  let body: string | Buffer | undefined;
  if (typeof data === 'string' || Buffer.isBuffer(data)) {
    body = data;
  } else if (data !== undefined) {
    body = JSON.stringify(data);
    headers['content-type'] ??= 'application/json';
  }

  const deadline = AbortSignal.timeout(timeout);
  const response = await request(target, {
    dispatcher,
    method,
    headers,
    body,
    signal: options.signal ? AbortSignal.any([options.signal, deadline]) : deadline,
  });

  let result: any = await response.body.text();
  if (responseType === 'json' && result) {
    try {
      result = JSON.parse(result);
    } catch {
      // not JSON: keep the text
    }
  }

  const output: HttpResponse<T> = { status: response.statusCode, headers: response.headers, data: result };
  if (throwOnError && (output.status < 200 || output.status >= 300)) {
    throw new HttpError(url, output);
  }
  return output;
}

export interface ServiceDescriptor {
  protocol: string;
  url: string;
  port: string | number;
}

/** Where a peer service listens: `<NAME>_SERVICE_PROTOCOL`, `_URL` and `_PORT`, then the overrides. */
export function getServiceOrigin(name: string, overrides: Partial<ServiceDescriptor> = {}): string {
  const prefix = `${name.toUpperCase()}_SERVICE`;
  const protocol = process.env[`${prefix}_PROTOCOL`] || overrides.protocol || 'http';
  const url = process.env[`${prefix}_URL`] || overrides.url || '127.0.0.1';
  const port = process.env[`${prefix}_PORT`] || overrides.port || 8080;
  return `${protocol}://${url}:${port}`;
}

/**
 * A client of a peer service.
 *
 * ```ts
 * const callContent = service('CONTENT', { port: 9001 });
 * const { data } = await callContent({ url: '/internal-api/host-tenant', params: { host } });
 * ```
 */
export function service(name: string, overrides: Partial<ServiceDescriptor> = {}) {
  const origin = getServiceOrigin(name, overrides);
  return <T = any>({ url, ...options }: HttpRequestOptions & { url: string }) => httpRequest<T>(origin + url, options);
}
