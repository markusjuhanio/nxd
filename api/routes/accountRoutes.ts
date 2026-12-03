import type { FastifyInstance } from 'fastify';

import { type AccountParams, accountSchema } from '../schemas/accountSchema.ts';
import {
  type AccountUserParams,
  accountUserSchema,
} from '../schemas/accountUserSchema.ts';
import { ctl } from '../server/ctl.ts';

export const getAccountById = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountParams }>(
    '/accounts/:accountId',
    {
      schema: accountSchema,
    },
    async (request, reply) => {
      const { accountId } = request.params;

      const account = await ctl('getAccountById', [accountId]);
      reply.status(200).send(account);
    },
  );
};

export const getUsersByAccountId = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountParams }>(
    '/accounts/:accountId/users',
    { schema: accountSchema },
    async (request, reply) => {
      const { accountId } = request.params;

      const account = await ctl('getAccountById', [accountId]);
      reply.status(200).send(account.rows);
    },
  );
};

export const getAccountUserByUsername = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountUserParams }>(
    '/accounts/:accountId/users/:userName',
    { schema: accountUserSchema },
    async (request, reply) => {
      const { accountId, userName } = request.params;

      const account = await ctl('getAccountById', [accountId]);

      const userInAccount = account.rows.find((row) => row.user === userName);
      if (!userInAccount) {
        return reply.status(403).send({ error: 'user not in account' });
      }

      reply.status(200).send(userInAccount);
    },
  );
};

export const accountRoutes = [
  getAccountById,
  getUsersByAccountId,
  getAccountUserByUsername,
];
