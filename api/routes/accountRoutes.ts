import type { FastifyInstance } from 'fastify';

import { type AccountParams, accountSchema } from '../schemas/accountSchema.ts';
import {
  type AccountUserParams,
  accountUserSchema,
} from '../schemas/accountUserSchema.ts';
import { ctl } from '../server/ctl.ts';

export const getAccount = (fastify: FastifyInstance) => {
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

export const getAccountUsers = (fastify: FastifyInstance) => {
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

export const getAccountUser = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountUserParams }>(
    '/accounts/:accountId/users/:userName',
    { schema: accountUserSchema },
    async (request, reply) => {
      const { accountId, userName } = request.params;

      // getUser resolves the pair scoped to accountId — a foreign user
      // is a not-found inside the lookup, never a mismatch
      const user = await ctl('getUser', [accountId, userName]);

      reply.status(200).send(user);
    },
  );
};

export const accountRoutes = [getAccount, getAccountUsers, getAccountUser];
