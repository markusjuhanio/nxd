// core/store/tables/limits.ts — the limits table: its CREATE text,
// the row types and every helper that reads or writes it. scope 'ip'
// is the per-IP limit ('_' components), 'account' the @<acct> shared
// limit, 'user' the per-user limit — unused components stay ''.
import type { DatabaseSync } from 'node:sqlite';

import { userKey } from '../../pure/format.ts';
import { requireText } from '../guards.ts';

export const LIMITS_SCHEMA = `
CREATE TABLE IF NOT EXISTS limits (
  scope TEXT NOT NULL,
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  value TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS limits_scope_acct_user ON limits (scope, acct, user);
`;

export type LimitScope = 'account' | 'ip' | 'user';

export interface LimitRow {
  acct: string;
  scope: LimitScope;
  user: string;
  value: string;
}

// formatLimitRowKey maps a LimitRow back to the flat key the readers use:
// '_ip' for the per-IP limit, '@<acct>' for the account limit,
// 'acct/user' for the per-user limit.
export const formatLimitRowKey = (row: LimitRow): string => {
  if (row.scope === 'ip') {
    return '_ip';
  }
  if (row.scope === 'account') {
    return `@${row.acct}`;
  }
  return userKey(row.acct, row.user);
};

const parseLimitRow = (rawRow: Record<string, unknown>): LimitRow => {
  return {
    acct: requireText(rawRow.acct),
    scope: requireText(rawRow.scope) as LimitScope,
    user: requireText(rawRow.user),
    value: requireText(rawRow.value),
  };
};

// limits table helper: key order like loadStoreRows — the rate-limit
// read mode prints sorted keys anyway.
export const listLimitRows = (db: DatabaseSync): LimitRow[] => {
  return db
    .prepare(
      'SELECT scope, acct, user, value FROM limits ORDER BY scope, acct, user',
    )
    .all()
    .map(parseLimitRow);
};

// Single-key limit writes for applyRateLimit: the value is stored exactly
// as given, so '08' keeps its leading zero.
export const setLimitRow = (
  db: DatabaseSync,
  row: { acct: string; scope: LimitScope; user: string },
  value: string,
): void => {
  db.prepare(
    'INSERT OR REPLACE INTO limits (scope, acct, user, value) VALUES (?, ?, ?, ?)',
  ).run(row.scope, row.acct, row.user, value);
};

export const deleteLimitRow = (
  db: DatabaseSync,
  row: { acct: string; scope: LimitScope; user: string },
): void => {
  db.prepare(
    'DELETE FROM limits WHERE scope = ? AND acct = ? AND user = ?',
  ).run(row.scope, row.acct, row.user);
};
