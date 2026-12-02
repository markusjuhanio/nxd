import type { FastifyInstance } from 'fastify';

import { ctl } from '../server/ctl.ts';

export const check = (fastify: FastifyInstance) => {
  fastify.get('/check', async (_, reply) => {
    const data = await ctl('check', []);
    reply.code(200).send(data);
  });
};

export const healthcheck = (fastify: FastifyInstance) => {
  fastify.get('/health', (_, reply) => {
    reply.code(200).send({ status: 'ok' });
  });
};

export const systemRoutes = [check, healthcheck];
