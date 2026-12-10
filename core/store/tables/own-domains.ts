// core/store/tables/own-domains.ts — the own_domains table: its
// CREATE text, the row types and every helper that reads or writes
// it. level is 'profile' (acct+user+profile set), 'user' (acct+user
// set, profile '') or 'account' (acct set, user/profile ''); kind
// 'regex' is the (\.|^)name$ shape — name and below. the UNIQUE
// index allows an allow+deny pair on the same name/kind but
// collapses exact duplicates.
import type { DatabaseSync } from 'node:sqlite';

import { NxdError } from '../../runtime/errors.ts';
import { requireNumber, requireText } from '../guards.ts';

export const OWN_DOMAINS_SCHEMA = `
CREATE TABLE IF NOT EXISTS own_domains (
  level TEXT NOT NULL,
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  profile TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  action TEXT NOT NULL,
  comment TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS own_domains_key ON own_domains (level, acct, user, profile, name, kind, action);
`;

export type OwnDomainAction = 'allow' | 'deny';
export type OwnDomainKind = 'exact' | 'regex';
export type OwnDomainLevel = 'account' | 'profile' | 'user';

export interface OwnDomainRow {
  acct: string;
  action: OwnDomainAction;
  comment: string;
  kind: OwnDomainKind;
  level: OwnDomainLevel;
  name: string;
  profile: string;
  user: string;
}

const parseOwnDomainRow = (rawRow: Record<string, unknown>): OwnDomainRow => {
  return {
    acct: requireText(rawRow.acct),
    action: requireText(rawRow.action) as OwnDomainRow['action'],
    comment: requireText(rawRow.comment),
    kind: requireText(rawRow.kind) as OwnDomainRow['kind'],
    level: requireText(rawRow.level) as OwnDomainRow['level'],
    name: requireText(rawRow.name),
    profile: requireText(rawRow.profile),
    user: requireText(rawRow.user),
  };
};

const OWN_DOMAIN_SELECT =
  'SELECT level, acct, user, profile, name, kind, action, comment ' +
  'FROM own_domains';

// own_domains rows in the UNIQUE key's order — the deterministic view
// the tests and readers share.
export const listOwnDomainRows = (database: DatabaseSync): OwnDomainRow[] => {
  return database
    .prepare(
      `${OWN_DOMAIN_SELECT} ORDER BY level, acct, user, profile, name, kind, action`,
    )
    .all()
    .map(parseOwnDomainRow);
};

// the (level, acct, user, profile) tuple own_domains rows key on —
// unused components are ''.
export interface OwnDomainKey {
  acct: string;
  level: OwnDomainRow['level'];
  profile: string;
  user: string;
}

// name+kind narrow a count/delete to one rule's rows (both actions);
// either both or neither — giving only one of them is a caller bug.
const validateOwnRuleSelector = (
  name: string | undefined,
  kind: OwnDomainRow['kind'] | undefined,
): { kind: OwnDomainRow['kind']; name: string } | null => {
  if ((name === undefined) !== (kind === undefined)) {
    throw new NxdError('invalid', 'name and kind must be given together');
  }
  if (name === undefined || kind === undefined) {
    return null;
  }
  return { kind, name };
};

const buildOwnDomainKeyFilter = (
  key: OwnDomainKey,
): { conditions: string[]; parameters: string[] } => {
  return {
    conditions: ['level = ?', 'acct = ?', 'user = ?', 'profile = ?'],
    parameters: [key.level, key.acct, key.user, key.profile],
  };
};

export const countOwnDomainRows = (
  database: DatabaseSync,
  key: OwnDomainKey,
  name?: string,
  kind?: OwnDomainRow['kind'],
  action?: OwnDomainRow['action'],
): number => {
  const ruleSelector = validateOwnRuleSelector(name, kind);
  const { conditions, parameters } = buildOwnDomainKeyFilter(key);

  if (ruleSelector !== null) {
    conditions.push('name = ?', 'kind = ?');
    parameters.push(ruleSelector.name, ruleSelector.kind);
  }

  // the rule cap's per-action count (user/account) passes action
  if (action !== undefined) {
    conditions.push('action = ?');
    parameters.push(action);
  }

  const result = database
    .prepare(
      `SELECT count(*) AS n FROM own_domains WHERE ${conditions.join(' AND ')}`,
    )
    .get(...parameters);
  return requireNumber((result as Record<string, unknown> | undefined)?.n);
};

// returns the inserted row count (0 = the row was already there).
export const insertOwnDomainRow = (
  database: DatabaseSync,
  row: OwnDomainRow,
): number => {
  const result = database
    .prepare(
      'INSERT OR IGNORE INTO own_domains ' +
        '(level, acct, user, profile, name, kind, action, comment) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      row.level,
      row.acct,
      row.user,
      row.profile,
      row.name,
      row.kind,
      row.action,
      row.comment,
    );
  return Number(result.changes);
};

// with only the key, every row of one own target is dropped (the
// delete lifecycles' in-transaction sweep). with name and kind given
// too, the delete narrows to one rule's rows, both actions (the part
// del-domain writes in the store).
// returns the deleted row count.
export const deleteOwnDomainRows = (
  database: DatabaseSync,
  key: OwnDomainKey,
  name?: string,
  kind?: OwnDomainRow['kind'],
): number => {
  const ruleSelector = validateOwnRuleSelector(name, kind);
  const { conditions, parameters } = buildOwnDomainKeyFilter(key);
  if (ruleSelector !== null) {
    conditions.push('name = ?', 'kind = ?');
    parameters.push(ruleSelector.name, ruleSelector.kind);
  }
  const result = database
    .prepare(`DELETE FROM own_domains WHERE ${conditions.join(' AND ')}`)
    .run(...parameters);
  return Number(result.changes);
};
