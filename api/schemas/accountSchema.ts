import type { FastifySchema } from 'fastify';

import { ACCOUNT_ID_PATTERN } from '../../core/pure/validate.ts';

export type AccountParams = {
  accountId: string;
};

export const accountSchema: FastifySchema = {
  params: {
    properties: {
      accountId: { pattern: ACCOUNT_ID_PATTERN.source, type: 'string' },
    },
    required: ['accountId'],
    type: 'object',
  },
};
