import type { FastifyInstance } from 'fastify';

export const healthcheck = (fastify: FastifyInstance) => {
  fastify.get('/health', (_, reply) => {
    reply.code(200).send({ status: 'ok' });
  });
};

export const systemRoutes = [healthcheck];
