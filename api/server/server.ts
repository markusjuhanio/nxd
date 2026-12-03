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

[...systemRoutes, ...accountRoutes].forEach((s) => {
  fastify.register(s, { prefix: '/api' });
});

fastify.listen({ host: config.host, port: config.port }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
});
