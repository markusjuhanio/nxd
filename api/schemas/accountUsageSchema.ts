import type { FastifySchema } from 'fastify';

import { ACCOUNT_ID_PATTERN } from '../../core/pure/validate.ts';

export type AccountUsageParams = {
  accountId: string;
  days: number;
};

export const accountUsageSchema: FastifySchema = {
  params: {
    properties: {
      accountId: { pattern: ACCOUNT_ID_PATTERN.source, type: 'string' },
      days: { maximum: 90, minimum: 1, type: 'number' },
    },
    required: ['accountId', 'days'],
    type: 'object',
  },
};
