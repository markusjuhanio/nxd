// core/dnsdist/limits.ts — the limits table's read helpers and the
// apply path shared by rate-limit, add-user, del-user and add-account
// (rate-limit.sh :19-21,:28,:32-57). Since roadmap 2(b2-1) the limits
// table in /var/lib/nxd/data.sqlite is authoritative: applyLimit writes
// the row through writeStore (BEGIN IMMEDIATE → audit → bundle
// republish). C2-2 deleted limits.lua and its render — the store is
// the only data source.
import type { ServerContext } from '../runtime/context.ts';

import { bashTestInt } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import {
  deleteLimitRow,
  getAccountRow,
  getUserRow,
  listLimitRows,
  readStore,
  setLimitRow,
} from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import { restartDnsdist } from './dnsdist.ts';

// `${L[$k]:-no limit}` (rate-limit.sh:28): absent or empty value = no limit.
export const limitValue = (
  limits: ReadonlyMap<string, string>,
  key: string,
): string | undefined => {
  const v = limits.get(key);
  return v === undefined || v === '' ? undefined : v;
};

// Context reader over the limits table (roadmap 2 b3-1): same Map shape
// the deleted parseLimitsLua produced — values stay verbatim strings
// ('0' included), a missing store degrades to an empty set like a
// missing limits.lua.
export const storeLimits = (ctx: ServerContext): Map<string, string> => {
  const rows = readStore(ctx.dataDb, listLimitRows) ?? [];
  return new Map(rows.map((r) => [r.key, r.value]));
};

// rate-limit.sh:32-57 — the write path: existence check (@account via
// the store since b2-2, user via the users table since b2-3), store row
// set/delete, bundle republish, _ip restart.
// Throws NxdError for the reported failures and lets ExecError
// propagate — a publish failure leaves the DB committed and the audit
// line written (the generated file stays stale until the next write).
export const applyLimit = async (
  ctx: ServerContext,
  usr: string,
  qps: string,
): Promise<void> => {
  const qn = bashTestInt(qps);
  // rate-limit.sh:32-37 — existence check only for positive limits on
  // real targets (never _ip): @[account] and user both look the id up
  // in the store now (b2-2/b2-3; a missing/corrupt store fails like
  // the old grep), else the check exits before any write.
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
  // rate-limit.sh:40 — `[ "$Q" -eq 0 ] && [ "$USR" != _ip ]` deletes the
  // key; _ip keeps an explicit 0 (it disables the per-IP limit).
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
  // rate-limit.sh:57 — only _ip restarts dnsdist (read at startup only)
  if (usr === '_ip') {
    await restartDnsdist(ctx);
  }
};
