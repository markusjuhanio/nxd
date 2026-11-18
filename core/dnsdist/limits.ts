// core/dnsdist/limits.ts — limits.lua parsing and writing: the read side of
// rate-limit.sh plus the apply path shared by rate-limit.ts and
// add-account.ts (rate-limit.sh:32-57).
// The file is written by rate-limit.sh:42-48 as `key = N,` for user ids and
// `_ip`, and `["@account"] = N,` for account limits; the read patterns are
// rate-limit.sh:19-21.
import { randomBytes } from 'node:crypto';
import { copyFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { cmpStr } from '../pure/format.ts';
import { bashTestInt } from '../pure/validate.ts';
import { bin } from '../runtime/bin.ts';
import { NxdError } from '../runtime/errors.ts';
import { run } from '../runtime/exec.ts';
import {
  atomicRewrite,
  isFile,
  readIfExists,
  rmForce,
} from '../runtime/fsx.ts';
import { checkDnsdistConfig, restartDnsdist } from './dnsdist.ts';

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

// rate-limit.sh:42-48 — the writer: `return {` + sorted keys (`sort`,
// C locale) as `  key = v,` or `  ["@key"] = v,` + `}`. Empty keys are
// skipped by `[ -n "$k" ]`; values print verbatim (qps '007' stays '007').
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

// rate-limit.sh:41-51 — mktemp in the same dir + install
// -m 640 -o root -g _dnsdist, rm -f. Node has no name→uid/gid lookup, so
// the create case keeps the install spawn; an existing file is rewritten
// by atomicRewrite (keeps owner/mode). Hidden error #1: a failed install
// no longer falls through to check-config on the old file.
const installLimits = async (
  ctx: ServerContext,
  data: string,
): Promise<void> => {
  const tmp = join(
    dirname(ctx.limitsLua),
    `.${basename(ctx.limitsLua)}.${randomBytes(6).toString('hex')}`,
  );
  try {
    writeFileSync(tmp, data);
    await run(
      [
        bin.install,
        '-m',
        '640',
        '-o',
        'root',
        '-g',
        '_dnsdist',
        tmp,
        ctx.limitsLua,
      ],
      { runner: ctx.runner },
    );
  } finally {
    rmForce(tmp);
  }
};

// rate-limit.sh:32-57 — the whole write path: existence check, .bak copy,
// map update, write (install for a new file, atomicRewrite otherwise),
// dnsdist --check-config with .bak restore, _ip restart. Typed
// (core/commands split step 2): throws NxdError for the reported
// failures and lets ExecError propagate — the old tolerated failures
// (install, restore, restart) now surface instead of being swallowed.
export const applyLimit = async (
  ctx: ServerContext,
  usr: string,
  qps: string,
): Promise<void> => {
  const qn = bashTestInt(qps);
  // rate-limit.sh:32-37 — existence check only for positive limits on
  // real targets (never _ip): @[account] greps accounts.lua id=, else
  // users.lua user=; a failed grep exits before any file is touched.
  if (qn !== null && qn > 0n && usr !== '_ip') {
    if (usr.startsWith('@')) {
      const acct = usr.slice(1);
      if (!(readIfExists(ctx.accountsLua) ?? '').includes(`id="${acct}"`)) {
        throw new NxdError('not-found', `no such account: ${acct}`);
      }
    } else if (!(readIfExists(ctx.usersLua) ?? '').includes(`user="${usr}"`)) {
      throw new NxdError('not-found', `no such user: ${usr}`);
    }
  }
  // rate-limit.sh:39 — cp "$F" "$F.bak" 2>/dev/null: only when the file
  // exists; a cp failure (or a stale .bak) is left for the restore check.
  const bak = `${ctx.limitsLua}.bak`;
  if (isFile(ctx.limitsLua)) {
    try {
      copyFileSync(ctx.limitsLua, bak);
    } catch {
      /* cp failure tolerated like 2>/dev/null */
    }
  }
  // rate-limit.sh:40 — `[ "$Q" -eq 0 ] && [ "$USR" != _ip ]` deletes the
  // key; _ip keeps an explicit 0 (it disables the per-IP limit).
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  if (qn === 0n && usr !== '_ip') {
    limits.delete(usr);
  } else {
    limits.set(usr, qps);
  }
  const rendered = renderLimitsLua(limits);
  if (isFile(ctx.limitsLua)) {
    atomicRewrite(ctx.limitsLua, rendered);
  } else {
    await installLimits(ctx, rendered);
  }
  // rate-limit.sh:52-55 — dnsdist --check-config as _dnsdist; on failure
  // restore the .bak (kept, like bash) and report. A failed restore now
  // surfaces too — claiming 'restored' after a swallowed failure was the
  // other half of hidden error #1.
  if (!(await checkDnsdistConfig(ctx))) {
    if (isFile(bak)) {
      copyFileSync(bak, ctx.limitsLua);
    }
    throw new NxdError('failed', 'config check failed, old limits restored');
  }
  rmForce(bak); // rate-limit.sh:56 — rm -f "$F.bak" also clears a stale one
  // rate-limit.sh:57 — only _ip restarts dnsdist
  if (usr === '_ip') {
    await restartDnsdist(ctx);
  }
};
