import { createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import type { CacheManager } from '@qelos/cache-manager';
import { FastifyReply, FastifyRequest, getApiVersion, httpRequest, logger } from '@qelos/fastify-kit';
import { internalServicesSecret } from './config';

const CSP = {
  default: `'self' 'unsafe-inline' 'unsafe-eval' https: https://*.clarity.ms https://*.qelos.io ${process.env.PRODUCTION ? '' : 'ws:'}`,
  img: `data: https: 'self'`,
  connect: `'self' https: ${process.env.PRODUCTION ? '' : 'http: ws:'}`,
  frame: `'self' 'unsafe-inline' 'unsafe-eval' https: ${process.env.PRODUCTION ? '' : 'http:'}`,
  style: `'self' 'unsafe-inline' https: ${process.env.PRODUCTION ? '' : 'http:'}`,
}

const CONTENT_SECURITY_POLICY = `default-src ${CSP.default}; img-src ${CSP.img}; connect-src ${CSP.connect}; frame-src ${CSP.frame}; style-src-elem ${CSP.style};`;

const STATIC_HEAD = '<link rel="icon" href="/favicon.ico" /><title>APP</title>'

const REFRESH_INTERVAL = 1000 * 60 * 10;

export interface TenantPagesOptions {
  adminOrigin: string;
  contentOrigin: string;
  cacheManager: CacheManager;
}

/** The admin panel's `index.html`, customized per tenant. */
export function createTenantPages({ adminOrigin, contentOrigin, cacheManager }: TenantPagesOptions) {
  const ssrScriptsUrl = contentOrigin + '/internal-api/configurations/ssr-scripts';
  const appConfigUrl = contentOrigin + '/internal-api/configurations/app-configuration';

  async function loadIndexHtml(retry = 0): Promise<string> {
    try {
      const { status, data } = await httpRequest<string>(adminOrigin + '/index.html', {
        headers: { internal_secret: internalServicesSecret },
        responseType: 'text',
        throwOnError: false,
      });
      if (status !== 200) {
        throw new Error('failed to load index.html');
      }
      return data.replace("NODE_ENV:'development'", `NODE_ENV:'${process.env.NODE_ENV || 'development'}'`);
    } catch {
      if (retry > 5) {
        throw new Error('failed to load index.html');
      }
      logger.warn('failed to load index.html, retrying...');
      await setTimeout(1000);
      return loadIndexHtml(retry + 1);
    }
  }

  // deliberately not caught: a gateway that cannot load the page at startup exits and gets restarted
  let indexHtml = loadIndexHtml();

  const refresh = setInterval(() => {
    loadIndexHtml()
      .then((html) => {
        indexHtml = Promise.resolve(html);
      })
      // keep serving the page that was loaded before
      .catch((err) => logger.error({ err }, 'could not refresh index.html'));
  }, REFRESH_INTERVAL);

  function getMetadata(key: string, url: string, tenant: string) {
    return cacheManager.wrap(key + tenant, () => {
      return httpRequest(url, { headers: { internal_secret: internalServicesSecret, tenant }, throwOnError: false })
        .then(({ data }) => data.metadata || {})
        .catch(() => ({}))
        .then(JSON.stringify)
    }).then(JSON.parse);
  }

  async function getTenantHtml(tenant: string): Promise<string> {
    const cached = await cacheManager.wrap('tenant-html:' + tenant, async () => {
      let html = await indexHtml;

      try {
        const [scripts, config] = await Promise.all([
          getMetadata('ssr-scripts:', ssrScriptsUrl, tenant),
          getMetadata('app-configuration:', appConfigUrl, tenant),
        ])
        html = html
          .replace('<!--HEAD-->', scripts?.head || STATIC_HEAD)
          .replace('<!--BODY-->', scripts?.body || '')

        // replace {{propName}} with config[propName]
        html = html.replace(/{{(.*?)}}/g, (_, propName) => {
          if (propName.includes('.')) {
            const [key, value] = propName.split('.');
            return config[key]?.[value] || '';
          }
          return config[propName] || '';
        });
      } catch {
        // error in parse ssr-scripts
      }
      return html;
    }, { ttl: 60 });

    return cached || indexHtml;
  }

  return {
    async send(request: FastifyRequest, reply: FastifyReply) {
      const html = await getTenantHtml(request.headers.tenant as string);
      const etag = getWeakEtag(html);

      reply.header('x-api-version', getApiVersion(request));
      reply.header('content-security-policy', CONTENT_SECURITY_POLICY);
      reply.header('etag', etag);

      const isRead = request.method === 'GET' || request.method === 'HEAD';
      if (isRead && request.headers['if-none-match']?.split(',').some((value) => value.trim() === etag)) {
        return reply.code(304).send();
      }
      return reply.type('text/html; charset=utf-8').send(html);
    },
    close() {
      clearInterval(refresh);
    },
  };
}

function getWeakEtag(content: string) {
  const hash = createHash('sha1').update(content).digest('base64').substring(0, 27);
  return `W/"${Buffer.byteLength(content).toString(16)}-${hash}"`;
}
