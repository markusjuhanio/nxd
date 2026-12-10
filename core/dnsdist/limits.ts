// core/dnsdist/limits.ts — the limits table's read helpers and the apply
// path shared by rate-limit, add-user, del-user and add-account. the limits
// table in /var/lib/nxd/data.sqlite is authoritative: applyRateLimit writes
// the row through writeStore (BEGIN IMMEDIATE → audit → bundle republish).
import type { ServerContext } from '../runtime/context.ts';

import { parseInt64 } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readStore } from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import { getAccountRow } from '../store/tables/accounts.ts';
import {
  deleteLimitRow,
  formatLimitRowKey,
  listLimitRows,
  setLimitRow,
} from '../store/tables/limits.ts';
import { getUserRow } from '../store/tables/users.ts';
import { restartDnsdist } from './dnsdist.ts';

// an absent or empty value means no limit.
export const readLimitValue = (
  limits: ReadonlyMap<string, string>,
  key: string,
): string | undefined => {
  const value = limits.get(key);
  return value === undefined || value === '' ? undefined : value;
};

// read the limits table into the flat map shape the readers use. values stay
// verbatim strings, including '0'; a missing store degrades to an empty map.
// the keys are '_ip', '@<account>' and 'account/user'.
export const readLimitMap = (context: ServerContext): Map<string, string> => {
  const rows = readStore(context.dataDb, listLimitRows) ?? [];
  return new Map(
    rows.map((limitRow) => [formatLimitRowKey(limitRow), limitRow.value]),
  );
};

// the limit target the writers address: the per-IP limit, one account's
// shared limit, or one account/user pair's limit.
export type LimitTarget =
  | { account: string; kind: 'account' }
  | { kind: 'ip' }
  | { account: string; kind: 'user'; user: string };

// the flat key the readers and the audit line use.
export const formatLimitTargetKey = (target: LimitTarget): string => {
  switch (target.kind) {
    case 'ip':
      return '_ip';
    case 'account':
      return `@${target.account}`;
    case 'user':
      return `${target.account}/${target.user}`;
  }
};

// build the limits table's (scope, acct, user) tuple. the store row keeps
// the `acct` column name even though the public target field is `account`.
const buildLimitTargetRow = (
  target: LimitTarget,
): {
  acct: string;
  scope: 'account' | 'ip' | 'user';
  user: string;
} => {
  switch (target.kind) {
    case 'ip':
      return { acct: '', scope: 'ip', user: '' };
    case 'account':
      return { acct: target.account, scope: 'account', user: '' };
    case 'user':
      return { acct: target.account, scope: 'user', user: target.user };
  }
};

// write path: check that account and user targets exist, set or delete the
// store row, republish the bundle, and restart dnsdist only for `_ip`.
// throws NxdError for the reported failures and lets ExecError propagate —
// a publish failure leaves the database committed and the audit line written;
// the generated file stays stale until the next write.
export const applyRateLimit = async (
  context: ServerContext,
  target: LimitTarget,
  qpsText: string,
): Promise<void> => {
  const parsedQps = parseInt64(qpsText);
  const targetKey = formatLimitTargetKey(target);
  const limitRow = buildLimitTargetRow(target);

  // existence check only for positive limits on real targets, never `_ip`:
  // the account and the user pair both look the id up in the store. a
  // missing or corrupt store reads as absent, and the check exits before
  // any write.
  if (parsedQps !== null && parsedQps > 0n && target.kind !== 'ip') {
    const targetExists =
      readStore(context.dataDb, (database) => {
        if (target.kind === 'account') {
          return getAccountRow(database, target.account) !== null;
        }
        return getUserRow(database, target.account, target.user) !== null;
      }) ?? false;
    if (!targetExists) {
      throw new NxdError(
        'not-found',
        target.kind === 'account'
          ? `no such account: ${target.account}`
          : `no such user: ${targetKey}`,
      );
    }
  }

  // a 0 limit on a real target deletes the key; `_ip` keeps an explicit 0
  // because it disables the per-IP limit.
  await writeStore(
    context,
    (database) => {
      if (parsedQps === 0n && target.kind !== 'ip') {
        deleteLimitRow(database, limitRow);
      } else {
        setLimitRow(database, limitRow, qpsText);
      }
    },
    { audit: `rate-limit ${targetKey} ${qpsText}` },
  );

  // only `_ip` restarts dnsdist because the limit is read at startup only.
  if (target.kind === 'ip') {
    await restartDnsdist(context);
  }
};
