#!/usr/bin/env node
import { rmSync } from 'node:fs';
// rotate-download-path.ts — new random download path for one profile
// (ports rotate-download-path.sh; set -e): users.lua dl field swap,
// update-profile, then remove the old /srv/profile/<dl> dir. NO
// config.env, NO profile-name validation and NO dnsdist check in bash.
import { constants } from 'node:os';
import { join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { updateProfile } from '../../../core/profiles/mobileconfig.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { ExecError, run } from '../../../core/runtime/exec.ts';
import {
  atomicRewrite,
  readIfExists,
  rmForce,
} from '../../../core/runtime/fsx.ts';
import {
  firstProfileRowLine,
  luaField,
  parseUsersLua,
  replaceProfileField,
  resolveUser,
} from '../../../core/users/users.ts';

const USAGE = 'usage: rotate-download-path.sh <user> <profile>';

const execCode = (err: ExecError): number =>
  err.code ?? (err.signal === null ? 1 : 128 + constants.signals[err.signal]);

export const rotateDownloadPath = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  // rotate-download-path.sh:8-13 — ${1:?usage}; resolve_user; ${2:?usage}
  // AFTER resolve_user; NO valid_name, NO config.env, NO check-config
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
  // :14-16 — the row's dl; bash `dl="\K[^"]+` needs ≥1 char
  const rowLine = firstProfileRowLine(usersText, usr, prof);
  const oldDl = rowLine === null ? '' : luaField(rowLine, 'dl');
  if (oldDl === '') {
    io.out.write(`profile not found: ${usr}/${prof}\n`);
    return 1;
  }
  // :17 — NEW=p-$(openssl rand -hex 8) (pre-write: failure exits before
  // the .bak exists)
  let newHex: string;
  try {
    newHex = (
      await run([bin.openssl, 'rand', '-hex', '8'], { runner: ctx.runner })
    ).stdout.replace(/\n+$/, '');
  } catch (err) {
    if (err instanceof ExecError) {
      return execCode(err);
    }
    throw err;
  }
  // :18-19 — cp -p .bak, then sed -i the dl field on a FRESH read
  const bak = `${ctx.usersLua}.bak`;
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
    atomicRewrite(
      ctx.usersLua,
      replaceProfileField(fresh, usr, prof, 'dl', oldDl, `p-${newHex}`),
    );
  } catch {
    return 1;
  }
  // :20 — update-profile.sh VISIBLE; a failure keeps .bak AND the old
  // download dir (the rm below is not reached)
  const upCode = await updateProfile(ctx, usr, prof, io);
  if (upCode !== 0) {
    return upCode;
  }
  // :21 — rm -rf "/srv/profile/$OLD" — same dl guard as del-profile
  try {
    if (/^p-[0-9a-f]{16}$/.test(oldDl)) {
      rmSync(join(ctx.profileRoot, oldDl), { force: true, recursive: true });
    }
  } catch {
    return 1;
  }
  // :22-23 — rm -f "$U.bak" then the rotated message
  const rmErr = rmForce(bak);
  if (rmErr !== null) {
    io.err.write(`rm: cannot remove '${bak}': ${rmErr}\n`);
    return 1;
  }
  io.out.write(`download path rotated for ${usr}/${prof}. old link is dead.\n`);
  return 0;
};

export const main = (ctx: ServerContext, args: string[], io: Io) =>
  rotateDownloadPath(ctx, args, io);

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
