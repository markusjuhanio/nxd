#!/usr/bin/env node
// add-user.ts — create a user with its default profile (ports
// add-user.sh; set -e): the two arg forms, name/qps checks, account
// quotas, then add-profile in-process (stdout captured — only the first
// 4 lines reach our stdout like `| head -n 4`, its exit code masked by
// the pipeline) and the optional rate limit.
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';
import type { AddProfileDeps } from './add-profile.ts';

import { findAccount } from '../../../core/accounts/accounts.ts';
import {
  bashTestInt,
  validQps,
  validUserName,
} from '../../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { accountRowStats } from '../../../core/users/users.ts';
import { addProfile } from './add-profile.ts';
import { main as rateLimitMain } from './rate-limit.ts';

const USAGE =
  'usage: add-user.sh <id> [qps]  or  add-user.sh <account> <name> [qps]';

export const addUser = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
  profileDeps?: AddProfileDeps,
): Promise<number> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  // add-user.sh:8-12 — ${1:?usage}; an arg containing '_' is the
  // <acct>_<name> form split at the FIRST underscore, else the
  // <account> <name> form; ${N:-50} treats unset AND empty as 50
  const arg0 = args[0] ?? '';
  if (arg0 === '') {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  let acct: string;
  let name: string;
  let qps: string;
  if (arg0.includes('_')) {
    const i = arg0.indexOf('_');
    acct = arg0.slice(0, i);
    name = arg0.slice(i + 1);
    qps = args[1] || '50';
  } else {
    acct = arg0;
    name = args[1] ?? '';
    if (name === '') {
      io.err.write(`${USAGE}\n`);
      return 1;
    }
    qps = args[2] || '50';
  }
  // :13-14 — name format, then qps numeric
  if (!validUserName(name)) {
    io.err.write('name: a-z and 0-9, start with a letter, max 16 chars\n');
    return 1;
  }
  if (qps !== '' && !validQps(qps)) {
    io.err.write('limit must be a number\n');
    return 1;
  }
  // :17-24 — account row + user/profile quotas
  const acctRow = findAccount(accountsText, acct);
  if (acctRow === null) {
    io.err.write(`unknown account: ${acct}\n`);
    return 1;
  }
  const stats = accountRowStats(usersText, acct);
  const nu = stats.users;
  const np = stats.profiles;
  const muN = bashTestInt(acctRow.maxUsers);
  if (muN === null || BigInt(nu) >= muN) {
    io.err.write(
      `user limit reached for ${acct} (${nu}/${acctRow.maxUsers})\n`,
    );
    return 1;
  }
  const mpN = bashTestInt(acctRow.maxProfiles);
  if (mpN === null || BigInt(np) + 1n > mpN) {
    io.err.write(
      `profile limit reached for ${acct} (${np}/${acctRow.maxProfiles})\n`,
    );
    return 1;
  }
  // :25-28 — USR=${ACCT}_$NAME; exists check on the raw text
  const usr = `${acct}_${name}`;
  if (usersText.includes(`user="${usr}"`)) {
    io.err.write(`user already exists: ${usr}\n`);
    return 1;
  }
  // :29 — /usr/local/sbin/add-profile.sh "$USR" default "$ACCT" | head -n 4:
  // stdout is captured and only the first four lines are printed; the
  // pipeline's status is head's (always 0), so add-profile's exit code
  // is ignored and a crashed child only shows its stderr like bash
  const buf: string[] = [];
  const captureIo: Io = {
    ...io,
    out: { write: (c: string) => void buf.push(c) },
  };
  try {
    await addProfile(ctx, [usr, 'default', acct], captureIo, profileDeps);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    io.err.write(`${msg}\n`);
  }
  const captured = buf.join('');
  let seen = 0;
  let cut = captured.length;
  for (let i = 0; i < captured.length; i++) {
    if (captured[i] === '\n') {
      seen++;
      if (seen === 4) {
        cut = i + 1;
        break;
      }
    }
  }
  io.out.write(captured.slice(0, cut));
  // :30-32 — [ -n "$QPS" ] && [ "$QPS" -gt 0 ] → rate-limit.sh "$USR" "$QPS"
  const qn = bashTestInt(qps);
  if (qn !== null && qn > 0n) {
    const code = await rateLimitMain(ctx, [usr, qps], io);
    if (code !== 0) {
      return code;
    }
  }
  // :33
  io.out.write(`show links: show-profile ${usr} default\n`);
  return 0;
};

export const main = (ctx: ServerContext, args: string[], io: Io) =>
  addUser(ctx, args, io);

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
