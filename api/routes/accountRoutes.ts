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

      const account = await ctl('getAccount', [accountId]);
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

      const account = await ctl('getAccount', [accountId]);
      const users = account.rows;

      reply.status(200).send(users);
    },
  );
};

export const getAccountUserByUsername = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountUserParams }>(
    '/accounts/:accountId/users/:userName',
    { schema: accountUserSchema },
    async (request, reply) => {
      const { accountId, userName } = request.params;

      const user = await ctl('getUser', [userName]);

      if (user.account !== accountId) {
        return reply
          .status(403)
          .send({ error: 'user does not belong to account' });
      }

      reply.status(200).send(user);
    },
  );
};

export const accountRoutes = [
  getAccountById,
  getUsersByAccountId,
  getAccountUserByUsername,
];
