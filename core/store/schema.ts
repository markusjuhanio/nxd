// Assembles STORE_SCHEMA from per-table DDL. users must precede profiles
// because profiles references users.
import { ACCOUNTS_SCHEMA } from './tables/accounts.ts';
import { DEBUG_EXPIRIES_SCHEMA } from './tables/debug.ts';
import { LIMITS_SCHEMA } from './tables/limits.ts';
import { LISTS_SCHEMA } from './tables/lists.ts';
import { OWN_DOMAINS_SCHEMA } from './tables/own-domains.ts';
import { PARTNERS_SCHEMA } from './tables/partners.ts';
import { SAFESEARCH_SCHEMA } from './tables/safesearch.ts';
import { PROFILES_SCHEMA, USERS_SCHEMA } from './tables/users.ts';

export const STORE_SCHEMA = [
  PARTNERS_SCHEMA,
  ACCOUNTS_SCHEMA,
  USERS_SCHEMA,
  PROFILES_SCHEMA,
  LIMITS_SCHEMA,
  DEBUG_EXPIRIES_SCHEMA,
  OWN_DOMAINS_SCHEMA,
  LISTS_SCHEMA,
  SAFESEARCH_SCHEMA,
].join('\n');
