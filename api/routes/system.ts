import type { FastifyInstance } from 'fastify';

import { apiCtl } from '../ctl.ts';

export const check = (fastify: FastifyInstance) => {
  fastify.get('/check', async (_, reply) => {
    const data = await apiCtl('check');
    reply.code(200).send(data);
  });
};

export const healthcheck = (fastify: FastifyInstance) => {
  fastify.get('/health', (_, reply) => {
    reply.code(200).send({ ok: true });
  });
};

export const system = [check, healthcheck];
