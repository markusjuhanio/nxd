import type { FastifyInstance } from 'fastify';

import { Path } from '../../enums/path.enum.ts';

export const healthcheck = (fastify: FastifyInstance) => {
  fastify.get(Path.HEALTHCHECK, (_, reply) => {
    reply.code(200).send({ ok: true });
  });
};
