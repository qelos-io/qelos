import { setTimeout } from "node:timers/promises";
import { createServer, httpRequest, logger, start } from "@qelos/fastify-kit";
import cacheManager from "./cache-manager";
import apiProxy from "./server/services/proxy-middleware";

// API prefixes are matched regardless of their case
const app = createServer({ apiVersion: true, routerOptions: { caseSensitive: false } });
apiProxy(app, {}, cacheManager);

const port = process.env.PORT || 3000;
const address = process.env.IP || "0.0.0.0";
await start(app, "Gateway", { port, ip: address });

if (process.env.NODE_ENV !== 'production') {
  const res = await httpRequest(`http://${address}:${port}`, { responseType: 'text', throwOnError: false });
  if (res.status >= 500) {
    process.exit(1);
  }
  logger.info('Gateway is running on dev');
  await setTimeout(3000);
  console.log('------');
  console.log('\n\x1b[32m🚀 Qelos Gateway is running!\x1b[0m');
  console.log('\x1b[36m📍 Admin UI: \x1b[4mhttp://localhost:3000\x1b[0m');
  console.log('\x1b[33m📚 API Documentation: \x1b[4mhttps://docs.qelos.io\x1b[0m');
  console.log('------');
}
