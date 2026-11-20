// core/dnsdist/limits.ts — limits.lua parsing and the apply path shared
// by rate-limit, add-user, del-user and add-account (rate-limit.sh
// :19-21,:28,:32-57). Since roadmap 2(b2-1) the limits table in
// /var/lib/nxd/data.sqlite is authoritative: applyLimit writes the row
// through writeStore (BEGIN IMMEDIATE → audit → publish limits.lua) and
// the file is regenerated, so the .bak/check-config/install dance is
// gone — publish's renderChecked validation replaces it. Since b3-1 the
// rate-limit read mode reads the store via storeLimits; the remaining
// file readers (show-* counts, account summaries) move in 2(b3-2/b3-3).
import type { ServerContext } from '../runtime/context.ts';

import { cmpStr } from '../pure/format.ts';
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

// 94dd585:dns/scripts/users/rate-limit.sh:19-21 — two sed -n expressions:
//   s/^ *\([a-z0-9_]*\) *= *\([0-9]*\),.*/\1 \2/p
//   s/^ *\["\(@[a-z0-9]*\)"\] *= *\([0-9]*\),.*/\1 \2/p
// Spaces only (sed ` *`), value must be digits immediately followed by a
// comma; anything else on the line is ignored. The sed output "\1 \2" is
// re-split by `while read -r k v` on IFS: an empty \1 slides \2 into the
// key slot with an empty value (` = 5,` → key '5' → ''), and a fully
// empty key is a bash bad-subscript no-op — nothing is stored.
const putLimit = (map: Map<string, string>, key: string, value: string) => {
  if (key === '') {
    if (value !== '') {
      map.set(value, '');
    }
    return;
  }
  map.set(key, value);
};

export const parseLimitsLua = (text: string): Map<string, string> => {
  const map = new Map<string, string>();
  for (const line of text.split('\n')) {
    let m = /^ *([a-z0-9_]*) *= *([0-9]*),/.exec(line);
    if (m) {
      putLimit(map, m[1], m[2]);
      continue;
    }
    m = /^ *\["(@[a-z0-9]*)"\] *= *([0-9]*),/.exec(line);
    if (m) {
      putLimit(map, m[1], m[2]);
    }
  }
  return map;
};

// `${L[$k]:-no limit}` (rate-limit.sh:28): absent or empty value = no limit.
export const limitValue = (
  limits: ReadonlyMap<string, string>,
  key: string,
): string | undefined => {
  const v = limits.get(key);
  return v === undefined || v === '' ? undefined : v;
};

// Context reader over the limits table (roadmap 2 b3-1): same Map shape
// parseLimitsLua produced — values stay verbatim strings ('0' included),
// a missing store degrades to an empty set like a missing limits.lua.
export const storeLimits = (ctx: ServerContext): Map<string, string> => {
  const rows = readStore(ctx.dataDb, listLimitRows) ?? [];
  return new Map(rows.map((r) => [r.key, r.value]));
};

// rate-limit.sh:42-48 — the writer: `return {` + sorted keys (`sort`,
// C locale) as `  key = v,` or `  ["@key"] = v,` + `}`. Empty keys are
// skipped by `[ -n "$k" ]`; values print verbatim (qps '007' stays '007').
// Still used by core/store/render.ts and the file readers.
export const renderLimitsLua = (
  limits: ReadonlyMap<string, string>,
): string => {
  const lines = ['return {'];
  for (const k of [...limits.keys()].filter((k) => k !== '').sort(cmpStr)) {
    const v = limits.get(k) ?? '';
    lines.push(k.startsWith('@') ? `  ["${k}"] = ${v},` : `  ${k} = ${v},`);
  }
  lines.push('}');
  return `${lines.join('\n')}\n`;
};

// rate-limit.sh:32-57 — the write path: existence check (@account via
// the store since b2-2, user via the users table since b2-3), store row
// set/delete, publish of limits.lua only, _ip restart.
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
    { audit: `rate-limit ${usr} ${qps}`, files: ['limits.lua'] },
  );
  // rate-limit.sh:57 — only _ip restarts dnsdist (read at startup only)
  if (usr === '_ip') {
    await restartDnsdist(ctx);
  }
};
