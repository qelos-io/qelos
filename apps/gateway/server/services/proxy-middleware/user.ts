import { FastifyReply, FastifyRequest, httpRequest } from '@qelos/fastify-kit';

const USER_TIMEOUT = 2000;

/**
 * `onRequest` hook: asks the auth service who sent the request, and passes the answer to the
 * services in the `user` header. A request is never rejected here.
 */
export function createUserPopulation(authOrigin: string, defaultTenant: string) {
  const meUrl = authOrigin + '/api/me';

  return async function populateUser(request: FastifyRequest, reply: FastifyReply) {
    const { headers } = request;
    if (!(headers.authorization || headers['x-api-key'] || headers.cookie?.includes('qlt_'))) {
      return;
    }

    const query = request.query as Record<string, string | string[] | undefined>;
    const impersonate = (header: string, param: string) => headers[header] || query[param]?.toString() || '';

    try {
      const response = await httpRequest<string>(meUrl, {
        headers: {
          'content-type': 'application/json',
          tenant: headers.tenant,
          cookie: headers.cookie,
          tenanthost: headers.host,
          authorization: headers.authorization,
          'x-api-key': headers['x-api-key'] || '',
          'x-workspace': headers['x-workspace'] || '',
          'x-impersonate-tenant': impersonate('x-impersonate-tenant', 'impersonateTenant'),
          'x-impersonate-user': impersonate('x-impersonate-user', 'impersonateUser'),
          'x-impersonate-workspace': impersonate('x-impersonate-workspace', 'impersonateWorkspace'),
        },
        timeout: USER_TIMEOUT,
        responseType: 'text',
        throwOnError: false,
      });

      // forward cookies even when the user was rejected
      const setCookie = response.headers['set-cookie'];
      if (setCookie) {
        reply.header('set-cookie', setCookie);
      }
      const tokenTenant = headers.tenant === defaultTenant && response.headers['x-qelos-tenant'];
      if (tokenTenant) {
        headers.tenant = tokenTenant;
      }

      if (response.status === 200 && response.data) {
        // Base64 encode the user object to handle non-ASCII characters
        headers.user = Buffer.from(response.data).toString('base64');
      }
    } catch (err) {
      request.log.warn({ err }, 'could not resolve the user of the request');
    }
  };
}
