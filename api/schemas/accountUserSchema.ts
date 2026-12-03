import type { FastifySchema } from 'fastify';

import { ACCOUNT_ID_RE, USER_NAME_RE } from '../../core/pure/validate.ts';

export type AccountUserParams = {
  accountId: string;
  userName: string;
};

export const accountUserSchema: FastifySchema = {
  params: {
    properties: {
      accountId: { pattern: ACCOUNT_ID_RE.source, type: 'string' },
      userName: { pattern: USER_NAME_RE.source, type: 'string' },
    },
    required: ['accountId', 'userName'],
    type: 'object',
  },
};
