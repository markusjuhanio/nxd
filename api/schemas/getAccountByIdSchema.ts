import type { FastifySchema } from 'fastify';

export type AccountByIdParams = {
  accountId: string;
};

export const accountByIdSchema: FastifySchema = {
  params: {
    properties: {
      accountId: { maxLength: 16, minLength: 2, type: 'string' },
    },
    required: ['accountId'],
    type: 'object',
  },
};
