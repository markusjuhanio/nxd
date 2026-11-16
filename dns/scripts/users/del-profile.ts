#!/usr/bin/env node
import { rmSync } from 'node:fs';
// del-profile.ts — delete one profile (ports del-profile.sh; set -e):
// confirm, users.lua row removal gated by dnsdist --check-config with
// .bak restore, mobileconfig dir + uuid state removal, Pi-hole client
// delete, stats rows drop, own-domain group cleanup.
import { constants } from 'node:os';
import { join } from 'node:path';

import type { PiFetch } from '../../../core/pihole/api.ts';
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { checkDnsdistConfigRoot } from '../../../core/dnsdist/dnsdist.ts';
import { statsDrop } from '../../../core/dnsdist/stats.ts';
import { piApi } from '../../../core/pihole/api.ts';
import { ownDrop, ownHasGroups } from '../../../core/pihole/own-domains.ts';
import { reloadLists } from '../../../core/pihole/reload.ts';
import { validName } from '../../../core/pure/validate.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { confirm, isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { ExecError, run } from '../../../core/runtime/exec.ts';
import {
  atomicRewrite,
  readIfExists,
  rmForce,
} from '../../../core/runtime/fsx.ts';
import {
  deleteProfileRows,
  firstProfileRowLine,
  luaField,
  parseUsersLua,
  resolveUser,
} from '../../../core/users/users.ts';

const USAGE = 'usage: del-profile.sh <user> <profile>';

const execCode = (err: ExecError): number =>
  err.code ?? (err.signal === null ? 1 : 128 + constants.signals[err.signal]);

export const delProfile = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
  piFetch: PiFetch = fetch,
): Promise<number> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  // del-profile.sh:9-13 — ${1:?usage}; resolve_user; ${2:?usage} is
  // checked AFTER resolve_user; valid_name on the profile
  const usrArg = args[0] ?? '';
  if (usrArg === '') {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    io.err.write(`${r.message}\n`);
    return 1;
  }
  const usr = r.user;
  const prof = args[1] ?? '';
  if (prof === '') {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  if (!validName(prof)) {
    io.err.write(`invalid name: ${prof}\n`);
    return 1;
  }
  // :14-18 — first matching row; dl/ecs extracted (bash also reads sni
  // but never uses it); 'profile not found' is STDOUT, not stderr
  const rowLine = firstProfileRowLine(usersText, usr, prof);
  if (rowLine === null) {
    io.out.write(`profile not found: ${usr}/${prof}\n`);
    return 1;
  }
  const dl = luaField(rowLine, 'dl');
  const ecs = luaField(rowLine, 'ecs');
  // :19-20 — the confirm; 'eof' exits silently like bash `read` failing
  // under set -e, 'no' prints cancelled
  const ans = await confirm(io, `delete ${usr}/${prof} (ECS ${ecs})? (y/n) `);
  if (ans === 'eof') {
    return 1;
  }
  if (ans !== 'yes') {
    io.out.write('cancelled\n');
    return 1;
  }
  const bak = `${ctx.usersLua}.bak`;
  // :21-22 — cp -p "$U" "$U.bak", then sed -i '/ROWRE/d' re-reads the
  // file at write time: a fresh read keeps edits made during the confirm
  try {
    await run([bin.cp, '-p', ctx.usersLua, bak], { runner: ctx.runner });
  } catch (err) {
    if (err instanceof ExecError) {
      return execCode(err);
    }
    throw err;
  }
  const fresh = readIfExists(ctx.usersLua);
  if (fresh === null) {
    return 1;
  }
  try {
    atomicRewrite(ctx.usersLua, deleteProfileRows(fresh, usr, prof));
  } catch {
    return 1;
  }
  // :23-26 — dnsdist --check-config as root; on failure restore the .bak
  // (it is KEPT, like bash) and print on stdout
  if (!(await checkDnsdistConfigRoot(ctx))) {
    try {
      await run([bin.cp, '-p', bak, ctx.usersLua], { runner: ctx.runner });
    } catch (err) {
      if (err instanceof ExecError) {
        return execCode(err);
      }
      throw err;
    }
    io.out.write('config check failed, old file restored\n');
    return 1;
  }
  // :27 — rm -rf "/srv/profile/$DL" "$STATEDIR/$USR-$PROF.uuid". The dl
  // value is guarded: bash would delete /srv/profile itself on an empty
  // or crafted dl in a hand-edited row.
  try {
    if (/^p-[0-9a-f]{16}$/.test(dl)) {
      rmSync(join(ctx.profileRoot, dl), { force: true, recursive: true });
    }
    rmSync(join(ctx.profileStateDir, `${usr}-${prof}.uuid`), {
      force: true,
      recursive: true,
    });
  } catch {
    return 1;
  }
  // :28 — pihole-client.sh del "${ECS%/32}" (its failures exit 1)
  const api = piApi(ctx, piFetch);
  try {
    await api.delClient(ecs.endsWith('/32') ? ecs.slice(0, -3) : ecs);
  } catch (err) {
    io.err.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  } finally {
    await api.close();
  }
  // :29-30 — stats_drop "$USR" "$PROF" (past days' files only)
  statsDrop(ctx, usr, ctx.nowMs ?? Date.now(), prof);
  // :31-33 — LEVEL=profile own domains: drop the level's groups and
  // reload only when they exist; a drop failure skips the reload and
  // exits with the child's code like `own_drop && …` under set -e
  const t = {
    acct: '',
    hasDomain: false,
    label: `${usr}/${prof}`,
    level: 'profile' as const,
    prof,
    usr,
  };
  try {
    if (await ownHasGroups(ctx, t)) {
      await ownDrop(ctx, t);
      await reloadLists(ctx);
    }
  } catch (err) {
    if (err instanceof ExecError) {
      return execCode(err);
    }
    throw err;
  }
  // :34-35 — rm -f "$U.bak"; 'deleted ….' on stdout
  const rmErr = rmForce(bak);
  if (rmErr !== null) {
    io.err.write(`rm: cannot remove '${bak}': ${rmErr}\n`);
    return 1;
  }
  io.out.write(`deleted ${usr}/${prof}.\n`);
  return 0;
};

export const main = (ctx: ServerContext, args: string[], io: Io) =>
  delProfile(ctx, args, io);

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
