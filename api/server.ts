import Fastify from 'fastify';

import { config } from './config.ts';
import { errorHandler, notFoundHandler } from './handlers.ts';
import { system } from './routes/system.ts';

const fastify = Fastify({
  logger: true,
});

fastify.setErrorHandler(errorHandler);
fastify.setNotFoundHandler(notFoundHandler);

// register routes
system.forEach((s) => {
  fastify.register(s);
});

fastify.listen({ host: config.host, port: config.port }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
});
