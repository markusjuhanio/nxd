// core/dnsdist/limits.ts — the limits table's read helpers and the
// apply path shared by rate-limit, add-user, del-user and add-account.
// The limits table in /var/lib/nxd/data.sqlite is authoritative:
// applyLimit writes the row through writeStore (BEGIN IMMEDIATE →
// audit → bundle republish).
import type { ServerContext } from '../runtime/context.ts';

import { parseInt64 } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readStore } from '../store/db.ts';
import {
  deleteLimitRow,
  formatLimitRowKey,
  getAccountRow,
  getUserRow,
  listLimitRows,
  setLimitRow,
} from '../store/entities.ts';
import { writeStore } from '../store/publish.ts';
import { restartDnsdist } from './dnsdist.ts';

// absent or empty value = no limit.
export const limitValue = (
  limits: ReadonlyMap<string, string>,
  key: string,
): string | undefined => {
  const v = limits.get(key);
  return v === undefined || v === '' ? undefined : v;
};

// Context reader over the limits table: values stay verbatim strings
// ('0' included); a missing store degrades to an empty set. The map
// keys are the flat readers' shapes: '_ip', '@<acct>', 'acct/user'.
export const storeLimits = (ctx: ServerContext): Map<string, string> => {
  const rows = readStore(ctx.dataDb, listLimitRows) ?? [];
  return new Map(rows.map((r) => [formatLimitRowKey(r), r.value]));
};

// The limit target the writers address: the per-IP limit, one
// account's shared limit, or one (acct, user) pair's limit.
export type LimitTarget =
  | { acct: string; kind: 'account' }
  | { kind: 'ip' }
  | { acct: string; kind: 'user'; user: string };

// limitTargetKey — the flat key the readers and the audit line use.
export const limitTargetKey = (t: LimitTarget): string => {
  switch (t.kind) {
    case 'ip':
      return '_ip';
    case 'account':
      return `@${t.acct}`;
    case 'user':
      return `${t.acct}/${t.user}`;
  }
};

// targetRow — the limits table's (scope, acct, user) tuple.
const targetRow = (
  t: LimitTarget,
): {
  acct: string;
  scope: 'account' | 'ip' | 'user';
  user: string;
} => {
  switch (t.kind) {
    case 'ip':
      return { acct: '', scope: 'ip', user: '' };
    case 'account':
      return { acct: t.acct, scope: 'account', user: '' };
    case 'user':
      return { acct: t.acct, scope: 'user', user: t.user };
  }
};

// the write path: existence check (@account and user both look the id
// up in the store), store row set/delete, bundle republish, _ip
// restart.
// Throws NxdError for the reported failures and lets ExecError
// propagate — a publish failure leaves the DB committed and the audit
// line written (the generated file stays stale until the next write).
export const applyLimit = async (
  ctx: ServerContext,
  target: LimitTarget,
  qps: string,
): Promise<void> => {
  const qn = parseInt64(qps);
  const key = limitTargetKey(target);
  const row = targetRow(target);

  // existence check only for positive limits on real targets (never
  // _ip): the account and the user pair both look the id up in the
  // store (a missing/corrupt store reads as absent), else the check
  // exits before any write
  if (qn !== null && qn > 0n && target.kind !== 'ip') {
    const exists =
      readStore(ctx.dataDb, (db) =>
        target.kind === 'account'
          ? getAccountRow(db, target.acct) !== null
          : getUserRow(db, target.acct, target.user) !== null,
      ) ?? false;
    if (!exists) {
      throw new NxdError(
        'not-found',
        target.kind === 'account'
          ? `no such account: ${target.acct}`
          : `no such user: ${key}`,
      );
    }
  }
  // a 0 limit on a real target deletes the key; _ip keeps an explicit
  // 0 — it disables the per-IP limit
  await writeStore(
    ctx,
    (db) => {
      if (qn === 0n && target.kind !== 'ip') {
        deleteLimitRow(db, row);
      } else {
        setLimitRow(db, row, qps);
      }
    },
    { audit: `rate-limit ${key} ${qps}` },
  );

  // only _ip restarts dnsdist — the limit is read at startup only
  if (target.kind === 'ip') {
    await restartDnsdist(ctx);
  }
};
