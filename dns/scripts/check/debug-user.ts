#!/usr/bin/env node
// debug-user.ts — log one user's DNS queries to RAM for a limited time
// (ports debug-user.sh; set -e). dnsdist writes /run/nxd-debug/<user>.log
// and deletes it when the time is up; off ends it now.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import { basename, dirname, join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { debugEntries, renderDebugLua } from '../../../core/dnsdist/debug.ts';
import { localHm } from '../../../core/pure/format.ts';
import { bashTestInt, parseDebugMinutes } from '../../../core/pure/validate.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { ExecError, run } from '../../../core/runtime/exec.ts';
import { readIfExists, rmForce } from '../../../core/runtime/fsx.ts';
import { parseUsersLua, resolveUser } from '../../../core/users/users.ts';

const USAGE = 'usage: debug-user <user> [minutes|off]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  try {
    // debug-user.sh:10-11 — ${1:?usage}, ${2:-15}: unset or empty → 15
    const arg = args[0] ?? '';
    const minutes = args[1] || '15';
    if (arg === '') {
      io.err.write(`${USAGE}\n`);
      return 1;
    }
    const usersText = readIfExists(ctx.usersLua) ?? '';
    // debug-user.sh:12-14 — resolve, then users.lua existence
    const r = resolveUser(parseUsersLua(usersText), arg);
    if (!r.ok) {
      io.err.write(`${r.message}\n`);
      return 1;
    }
    const usr = r.user;
    if (!usersText.includes(`user="${usr}"`)) {
      io.err.write(`user not found: ${usr}\n`);
      return 1;
    }
    // debug-user.sh:15-16 — the public profiles are shared; the public
    // page promises looked-up names are not stored
    if (usr === 'nxd_public') {
      io.err.write(
        'debug mode is not allowed for nxd_public (shared public profiles)\n',
      );
      return 1;
    }
    // debug-user.sh:17-22 — NOW=$(date +%s); ARG=off → EXP empty, else
    // 1-60 minutes (parseDebugMinutes ports the [ -ge/-le ] decimal range
    // + $(( )) octal value) → EXP = NOW + ARG*60
    const nowMs = ctx.nowMs ?? Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const parsed = parseDebugMinutes(minutes);
    if (parsed === null) {
      io.err.write('minutes must be 1-60, or off\n');
      return 1;
    }
    const exp = parsed === 'off' ? null : nowSec + parsed * 60;
    // debug-user.sh:24-35 — rewrite debug.lua: keep other users' running
    // modes (u != USR && [ e -gt NOW ] — bash [ ] decimal compare, an
    // >int64 epoch errors → dropped), drop expired, append [USR]=EXP
    const kept = debugEntries(readIfExists(ctx.debugLua) ?? '').filter(
      ([u, e]) => {
        if (u === usr) {
          return false;
        }
        const ev = bashTestInt(e);
        return ev !== null && ev > BigInt(nowSec);
      },
    );
    if (exp !== null) {
      kept.push([usr, String(exp)]);
    }
    const tmp = join(
      dirname(ctx.debugLua),
      `.${basename(ctx.debugLua)}.${randomBytes(6).toString('hex')}`,
    );
    writeFileSync(tmp, renderDebugLua(kept));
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
        ctx.debugLua,
      ],
      { runner: ctx.runner },
    );
    rmForce(tmp); // debug-user.sh:37 — rm -f "$TMP" (set -e: failure exits)
    // debug-user.sh:39-44 — off deletes the RAM log (set -e: an rm
    // failure exits before the echo); on prints the expiry
    if (exp === null) {
      const log = join(ctx.debugDir, `${usr}.log`);
      const reason = rmForce(log);
      if (reason !== null) {
        io.err.write(`rm: cannot remove '${log}': ${reason}\n`);
        return 1;
      }
      io.out.write(`debug off: ${usr}, log deleted\n`);
    } else {
      io.out.write(
        `debug on: ${usr} until ${localHm(exp * 1000)} (view: debug-log ${usr})\n`,
      );
    }
    return 0;
  } catch (err) {
    if (err instanceof ExecError) {
      // set -e parity: exit with the failed command's status (the child's
      // stderr already reached ours via inherit)
      return (
        err.code ??
        (err.signal === null ? 1 : 128 + constants.signals[err.signal])
      );
    }
    throw err;
  }
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
