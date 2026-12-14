import Fastify from 'fastify';

import { openAuthStore } from '../auth/db.ts';
import { systemRoutes } from '../routes/systemRoutes.ts';
import { userRoutes } from '../routes/userRoutes.ts';
import { config } from './config.ts';
import { errorHandler, notFoundHandler } from './handlers.ts';

const fastify = Fastify({
  logger: true,
});

const authDb = openAuthStore(config.authDb);
fastify.decorate('authDb', authDb);

fastify.setErrorHandler(errorHandler);
fastify.setNotFoundHandler(notFoundHandler);

for (const route of [...systemRoutes, ...userRoutes]) {
  await fastify.register(route, { prefix: '/api' });
}

fastify.listen({ host: config.host, port: config.port }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
});
