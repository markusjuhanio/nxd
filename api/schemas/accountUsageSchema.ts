import type { FastifySchema } from 'fastify';

import { ACCOUNT_ID_PATTERN } from '../../core/pure/validate.ts';

export type AccountUsageParams = {
  accountId: string;
  days: string;
};

export const accountUsageSchema: FastifySchema = {
  params: {
    properties: {
      accountId: { pattern: ACCOUNT_ID_PATTERN.source, type: 'string' },
      // digits only — api-ctl enforces the 1-90 range
      days: { pattern: '^[0-9]+$', type: 'string' },
    },
    required: ['accountId', 'days'],
    type: 'object',
  },
};
