import Fastify from 'fastify';

import { accountRoutes } from '../routes/accountRoutes.ts';
import { systemRoutes } from '../routes/systemRoutes.ts';
import { config } from './config.ts';
import { errorHandler, notFoundHandler } from './handlers.ts';

const fastify = Fastify({
  logger: true,
});

fastify.setErrorHandler(errorHandler);
fastify.setNotFoundHandler(notFoundHandler);

for (const route of [...systemRoutes, ...accountRoutes]) {
  await fastify.register(route, { prefix: '/api' });
}

fastify.listen({ host: config.host, port: config.port }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
});
