import type { FastifySchema } from 'fastify';

import { ACCOUNT_ID_RE } from '../../core/pure/validate.ts';

export type AccountByIdParams = {
  accountId: string;
};

export const accountByIdSchema: FastifySchema = {
  params: {
    properties: {
      accountId: { pattern: ACCOUNT_ID_RE.source, type: 'string' },
    },
    required: ['accountId'],
    type: 'object',
  },
};
