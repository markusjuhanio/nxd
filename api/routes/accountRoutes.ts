import type { FastifyInstance } from 'fastify';

import { validAccountId } from '../../core/pure/validate.ts';
import {
  type AccountByIdParams,
  accountByIdSchema,
} from '../schemas/getAccountByIdSchema.ts';
import { ctl } from '../server/ctl.ts';

export const getAccountById = (fastify: FastifyInstance) => {
  fastify.get<{ Params: AccountByIdParams }>(
    '/account/:accountId',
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

export const accountRoutes = [getAccountById];
