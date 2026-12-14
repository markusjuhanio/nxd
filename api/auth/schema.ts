import { LOGINS_SCHEMA } from './tables/logins.ts';
import { SESSIONS_SCHEMA } from './tables/sessions.ts';

export const AUTH_STORE_SCHEMA = [LOGINS_SCHEMA, SESSIONS_SCHEMA].join('\n');
