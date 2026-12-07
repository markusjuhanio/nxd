import type { FastifySchema } from 'fastify';

import {
  ACCOUNT_ID_PATTERN,
  NAME_PATTERN,
  USER_NAME_PATTERN,
} from '../../core/pure/validate.ts';

export type AccountUserProfileParams = {
  accountId: string;
  profile: string;
  userName: string;
};

export const accountUserProfileSchema: FastifySchema = {
  params: {
    properties: {
      accountId: { pattern: ACCOUNT_ID_PATTERN.source, type: 'string' },
      profile: { pattern: NAME_PATTERN.source, type: 'string' },
      userName: { pattern: USER_NAME_PATTERN.source, type: 'string' },
    },
    required: ['accountId', 'userName', 'profile'],
    type: 'object',
  },
};
