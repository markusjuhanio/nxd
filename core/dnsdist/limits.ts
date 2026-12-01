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
// ('0' included); a missing store degrades to an empty set.
export const storeLimits = (ctx: ServerContext): Map<string, string> => {
  const rows = readStore(ctx.dataDb, listLimitRows) ?? [];
  return new Map(rows.map((r) => [r.key, r.value]));
};

// the write path: existence check (@account and user both look the id
// up in the store), store row set/delete, bundle republish, _ip
// restart.
// Throws NxdError for the reported failures and lets ExecError
// propagate — a publish failure leaves the DB committed and the audit
// line written (the generated file stays stale until the next write).
export const applyLimit = async (
  ctx: ServerContext,
  usr: string,
  qps: string,
): Promise<void> => {
  const qn = parseInt64(qps);

  // existence check only for positive limits on real targets (never
  // _ip): @[account] and user both look the id up in the store (a
  // missing/corrupt store reads as absent), else the check exits
  // before any write
  if (qn !== null && qn > 0n && usr !== '_ip') {
    if (usr.startsWith('@')) {
      const acct = usr.slice(1);
      const exists =
        readStore(ctx.dataDb, (db) => getAccountRow(db, acct) !== null) ??
        false;
      if (!exists) {
        throw new NxdError('not-found', `no such account: ${acct}`);
      }
    } else {
      const exists =
        readStore(ctx.dataDb, (db) => getUserRow(db, usr) !== null) ?? false;
      if (!exists) {
        throw new NxdError('not-found', `no such user: ${usr}`);
      }
    }
  }
  // a 0 limit on a real target deletes the key; _ip keeps an explicit
  // 0 — it disables the per-IP limit
  await writeStore(
    ctx,
    (db) => {
      if (qn === 0n && usr !== '_ip') {
        deleteLimitRow(db, usr);
      } else {
        setLimitRow(db, usr, qps);
      }
    },
    { audit: `rate-limit ${usr} ${qps}` },
  );

  // only _ip restarts dnsdist — the limit is read at startup only
  if (usr === '_ip') {
    await restartDnsdist(ctx);
  }
};
