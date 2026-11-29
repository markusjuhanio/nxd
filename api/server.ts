import Fastify from 'fastify';

import { config } from './config.ts';
import { errorHandler, notFoundHandler } from './handlers.ts';
import { index } from './routes/index.ts';

const fastify = Fastify({
  logger: true,
});

fastify.setErrorHandler(errorHandler);
fastify.setNotFoundHandler(notFoundHandler);

index.forEach((i) => {
  fastify.register(i);
});

fastify.listen({ host: config.host, port: config.port }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
});
