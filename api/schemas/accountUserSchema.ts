import type { FastifySchema } from 'fastify';

import {
  ACCOUNT_ID_PATTERN,
  USER_NAME_PATTERN,
} from '../../core/pure/validate.ts';

export type AccountUserParams = {
  accountId: string;
  userName: string;
};

export const accountUserSchema: FastifySchema = {
  params: {
    properties: {
      accountId: { pattern: ACCOUNT_ID_PATTERN.source, type: 'string' },
      userName: { pattern: USER_NAME_PATTERN.source, type: 'string' },
    },
    required: ['accountId', 'userName'],
    type: 'object',
  },
};
