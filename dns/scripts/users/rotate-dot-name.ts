#!/usr/bin/env node
// rotate-dot-name.ts — new random DoT SNI for one profile (ports
// rotate-dot-name.sh; set -e): users.lua sni field swap gated by
// dnsdist --check-config with .bak restore. NO update-profile call and
// NO profile-name validation (bash checks neither).
import { constants } from 'node:os';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { checkDnsdistConfigRoot } from '../../../core/dnsdist/dnsdist.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { parseEnvFile } from '../../../core/runtime/config.ts';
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

const USAGE = 'usage: rotate-dot-name.sh <user> <profile>';

const execCode = (err: ExecError): number =>
  err.code ?? (err.signal === null ? 1 : 128 + constants.signals[err.signal]);

export const rotateDotName = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const rows = parseUsersLua(usersText);
  // :2 — . config.env; export DOMAIN (the new sni is <hex>.$DOMAIN)
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  // :8-13 — ${1:?usage}; resolve_user; ${2:?usage} AFTER resolve_user;
  // NO valid_name in bash
  const usrArg = args[0] ?? '';
  if (usrArg === '') {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  const r = resolveUser(rows, usrArg);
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
  // :14-16 — the row's sni; bash `sni="\K[^"]+` needs ≥1 char
  const rowLine = firstProfileRowLine(usersText, usr, prof);
  const oldSni = rowLine === null ? '' : luaField(rowLine, 'sni');
  if (oldSni === '') {
    io.out.write(`profile not found: ${usr}/${prof}\n`);
    return 1;
  }
  // :17 — NEW=$(openssl rand -hex 8).$DOMAIN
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
  // :18-19 — cp -p .bak, then sed -i the sni field on a FRESH read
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
      replaceProfileField(
        fresh,
        usr,
        prof,
        'sni',
        oldSni,
        `${newHex}.${domain}`,
      ),
    );
  } catch {
    return 1;
  }
  // :20-23 — check-config fail → restore .bak (KEPT) + stdout message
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
  // :24-25 — rm -f "$U.bak" then the rotated message (no update-profile
  // call: the DoT name is not in the mobileconfig)
  const rmErr = rmForce(bak);
  if (rmErr !== null) {
    io.err.write(`rm: cannot remove '${bak}': ${rmErr}\n`);
    return 1;
  }
  io.out.write(
    `DoT name rotated for ${usr}/${prof}. show it with: show-profile.sh ${usr} ${prof}\n`,
  );
  return 0;
};

export const main = (ctx: ServerContext, args: string[], io: Io) =>
  rotateDotName(ctx, args, io);

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
