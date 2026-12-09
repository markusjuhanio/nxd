import type { FastifyInstance } from 'fastify';

import { type AccountParams, accountSchema } from '../schemas/accountSchema.ts';
import {
  type AccountUsageParams,
  accountUsageSchema,
} from '../schemas/accountUsageSchema.ts';
import {
  type AccountUserProfileParams,
  accountUserProfileSchema,
} from '../schemas/accountUserProfileSchema.ts';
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

      const accountUsers = await ctl('getAccountUsers', [accountId]);

      reply.status(200).send(accountUsers);
    },
  );
};

export const getAccountUser = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountUserParams }>(
    '/accounts/:accountId/users/:userName',
    { schema: accountUserSchema },
    async (request, reply) => {
      const { accountId, userName } = request.params;

      const user = await ctl('getUser', [accountId, userName]);

      reply.status(200).send(user);
    },
  );
};

export const getUserProfile = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountUserProfileParams }>(
    '/accounts/:accountId/users/:userName/profiles/:profile',
    { schema: accountUserProfileSchema },
    async (request, reply) => {
      const { accountId, profile, userName } = request.params;

      const userProfile = await ctl('getUserProfile', [
        accountId,
        userName,
        profile,
      ]);

      reply.status(200).send(userProfile);
    },
  );
};

export const getUsage = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountUsageParams }>(
    '/accounts/:accountId/usage/:days',
    { schema: accountUsageSchema },
    async (request, reply) => {
      const { accountId, days } = request.params;

      const daysAsString: string = `${days}`;

      const usage = await ctl('getUsage', [daysAsString, accountId]);

      reply.status(200).send(usage);
    },
  );
};

export const userRoutes = [
  getAccount,
  getAccountUsers,
  getAccountUser,
  getUserProfile,
  getUsage,
];
