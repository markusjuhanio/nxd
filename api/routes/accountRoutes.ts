import type { FastifyInstance } from 'fastify';

import { validAccountId } from '../../core/pure/validate.ts';
import {
  type AccountByIdParams,
  accountByIdSchema,
} from '../schemas/accountByIdSchema.ts';
import { ctl } from '../server/ctl.ts';

export const getAccountById = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountByIdParams }>(
    '/accounts/:accountId',
    {
      schema: accountByIdSchema,
    },
    async (request, reply) => {
      const { accountId } = request.params;

      if (!validAccountId(accountId)) {
        return reply
          .status(400)
          .send({ error: `invalid account ID: ${accountId}` });
      }

      const account = await ctl('getAccountById', [accountId]);
      reply.status(200).send(account);
    },
  );
};

export const getUsersByAccountId = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountByIdParams }>(
    '/accounts/:accountId/users',
    { schema: accountByIdSchema },
    async (request, reply) => {
      const { accountId } = request.params;

      if (!validAccountId(accountId)) {
        return reply
          .status(400)
          .send({ error: `invalid account ID: ${accountId}` });
      }

      const account = await ctl('getAccountById', [accountId]);

      reply.status(200).send(account.rows);
    },
  );
};

export const accountRoutes = [getAccountById, getUsersByAccountId];
