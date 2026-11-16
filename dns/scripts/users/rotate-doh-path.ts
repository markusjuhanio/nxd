#!/usr/bin/env node
// rotate-doh-path.ts — new random DoH path for one profile (ports
// rotate-doh-path.sh; set -e): users.lua path field swap gated by
// dnsdist --check-config with .bak restore, then update-profile.
import { constants } from 'node:os';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { checkDnsdistConfigRoot } from '../../../core/dnsdist/dnsdist.ts';
import { updateProfile } from '../../../core/profiles/mobileconfig.ts';
import { validName } from '../../../core/pure/validate.ts';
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

const USAGE = 'usage: rotate-doh-path.sh <user> <profile>';

const execCode = (err: ExecError): number =>
  err.code ?? (err.signal === null ? 1 : 128 + constants.signals[err.signal]);

export const rotateDohPath = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  // rotate-doh-path.sh:7-11 — ${1:?usage}; resolve_user; ${2:?usage}
  // AFTER resolve_user; valid_name on the profile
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
  // :12-14 — the row's path without the leading slash; bash's
  // `path="/\K[^"]+` needs at least one char after the slash, so a bare
  // `path="/"` or missing field reads as 'profile not found'
  const rowLine = firstProfileRowLine(usersText, usr, prof);
  const oldPath = rowLine === null ? '' : luaField(rowLine, 'path');
  if (!/^\/.+/.test(oldPath)) {
    io.out.write(`profile not found: ${usr}/${prof}\n`);
    return 1;
  }
  // :15 — NEW=dns-$(openssl rand -hex 8) (pre-write: failure exits with
  // openssl's code before the .bak exists)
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
  const newPath = `dns-${newHex}`;
  // :16-17 — cp -p .bak, then sed -i the path field on a FRESH read
  // (sed -i re-reads at write time)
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
      replaceProfileField(fresh, usr, prof, 'path', oldPath, `/${newPath}`),
    );
  } catch {
    return 1;
  }
  // :18-20 — check-config fail → restore .bak (KEPT) + stdout message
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
  // :21 — update-profile.sh VISIBLE; a failure keeps .bak (rm not reached)
  const upCode = await updateProfile(ctx, usr, prof, io);
  if (upCode !== 0) {
    return upCode;
  }
  // :22-23 — rm -f "$U.bak" then the rotated message
  const rmErr = rmForce(bak);
  if (rmErr !== null) {
    io.err.write(`rm: cannot remove '${bak}': ${rmErr}\n`);
    return 1;
  }
  io.out.write(
    `DoH path rotated for ${usr}/${prof}. install the profile again.\n`,
  );
  return 0;
};

export const main = (ctx: ServerContext, args: string[], io: Io) =>
  rotateDohPath(ctx, args, io);

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
