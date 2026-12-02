import type { FastifyInstance } from 'fastify';

export const healthcheck = (fastify: FastifyInstance) => {
  fastify.get('/health', (_, reply) => {
    reply.code(200).send({ ok: true });
  });
};

export const systemRoutes = [healthcheck];
