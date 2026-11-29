import Fastify from 'fastify';

import { config } from './config.ts';

const fastify = Fastify({
  logger: true,
});

fastify.get('/health', (_, reply) => {
  reply.code(200).send({ ok: true });
});

fastify.listen({ host: config.host, port: config.port }, (err) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
});
