import type { FastifySchema } from 'fastify';

import {
  ACCOUNT_ID_RE,
  NAME_RE,
  USER_NAME_RE,
} from '../../core/pure/validate.ts';

export type AccountUserProfileParams = {
  accountId: string;
  profile: string;
  userName: string;
};

export const accountUserProfileSchema: FastifySchema = {
  params: {
    properties: {
      accountId: { pattern: ACCOUNT_ID_RE.source, type: 'string' },
      profile: { pattern: NAME_RE.source, type: 'string' },
      userName: { pattern: USER_NAME_RE.source, type: 'string' },
    },
    required: ['accountId', 'userName', 'profile'],
    type: 'object',
  },
};
