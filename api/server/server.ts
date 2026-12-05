import Fastify, { LogController } from 'fastify';

import { accountRoutes } from '../routes/accountRoutes.ts';
import { reportRoutes } from '../routes/reportRoutes.ts';
import { systemRoutes } from '../routes/systemRoutes.ts';
import { config } from './config.ts';
import { errorHandler, notFoundHandler } from './handlers.ts';

const fastify = Fastify({
  // per-request logging is off for the public report route — the
  // reporter IP must not reach the api log (Caddy's access log keeps
  // it under the existing 24 h abuse-log disclosure)
  logController: new LogController({
    disableRequestLogging: (req) =>
      req.method === 'POST' &&
      (req.raw.url ?? '').split('?')[0] === '/api/report',
  }),
  logger: true,
  // Caddy sets X-Forwarded-For — request.ip must be the real client IP
  // for the per-IP rate limit
  trustProxy: true,
});

fastify.setErrorHandler(errorHandler);
fastify.setNotFoundHandler(notFoundHandler);

for (const route of [...systemRoutes, ...accountRoutes, ...reportRoutes]) {
  await fastify.register(route, { prefix: '/api' });
}

fastify.listen({ host: config.host, port: config.port }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
});
