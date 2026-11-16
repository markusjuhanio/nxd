#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { request } from 'node:https';
// add-profile.ts — add a profile to a user: DoH path, DoT name, download
// path and ECS address (ports add-profile.sh; set -eE + ERR trap :58-73 —
// any failure inside the protected section restores users.lua from the
// in-memory snapshot and exits with the failed step's code).
import { constants } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

import type { PiFetch } from '../../../core/pihole/api.ts';
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { findAccount } from '../../../core/accounts/accounts.ts';
import { checkDnsdistConfigRoot } from '../../../core/dnsdist/dnsdist.ts';
import { piApi } from '../../../core/pihole/api.ts';
import { ownLinkProfile } from '../../../core/pihole/own-domains.ts';
import { reloadLists } from '../../../core/pihole/reload.ts';
import { updateProfile } from '../../../core/profiles/mobileconfig.ts';
import { nextProfileOctet, nextUserEcsXY } from '../../../core/pure/model.ts';
import {
  bashTestInt,
  validName,
  validUserId,
} from '../../../core/pure/validate.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { parseEnvFile } from '../../../core/runtime/config.ts';
import { ExecError, run } from '../../../core/runtime/exec.ts';
import { atomicRewrite, readIfExists } from '../../../core/runtime/fsx.ts';
import {
  accountRowStats,
  insertProfileRow,
  parseUsersLua,
  profileRowNeedle,
  resolveUser,
} from '../../../core/users/users.ts';

const USAGE = 'usage: add-profile.sh <user> [profile] [account]';

// Test seams: the DoH probe is real HTTPS in production (node:https keeps
// the secret path out of argv — bash passed it to curl), the sleep is the
// dnsdist re-read wait, piFetch is the Pi-hole REST client.
export interface AddProfileDeps {
  dohProbe?: (domain: string, dohPath: string) => Promise<number>;
  piFetch?: PiFetch;
  sleep?: (ms: number) => Promise<void>;
}

// ExecError → the exit code bash's set -e would propagate (the repeated
// `err.code ?? (err.signal === null ? 1 : 128 + signo)` idiom).
const execCode = (err: ExecError): number =>
  err.code ?? (err.signal === null ? 1 : 128 + constants.signals[err.signal]);

// curl's exit codes for the transport failures node:https can hit
// (add-profile.sh:69-70 ran `curl -s -o /dev/null -w %{http_code}`; a
// non-zero curl exit triggers the ERR trap like any other failure).
const CURL_CODES: Partial<Record<string, number>> = {
  EAI_AGAIN: 6,
  ECONNREFUSED: 7,
  ENOTFOUND: 6,
  EPROTO: 35,
  ESOCKETTIMEDOUT: 28,
  ETIMEDOUT: 28,
};

const curlCode = (err: NodeJS.ErrnoException): number => {
  const c = CURL_CODES[err.code ?? ''];
  if (c !== undefined) {
    return c;
  }
  // certificate/TLS verification failures → curl 60
  if (err.code !== undefined && /CERT|TLS|SSL/i.test(err.code)) {
    return 60;
  }
  return 1;
};

// add-profile.sh:69-70 — curl to https://$DOMAIN/$DOHPATH?dns=… resolved
// to 127.0.0.1:443 (--resolve), TLS verified for DOMAIN like curl's
// default. Resolves the HTTP status; rejects with a curl-mapped code on
// transport failure.
const dohProbeHttps = (domain: string, dohPath: string): Promise<number> =>
  new Promise((resolve, reject) => {
    const fail = (err: NodeJS.ErrnoException) => {
      reject(
        new ExecError({
          argv: [
            'curl',
            '-s',
            '-o',
            '/dev/null',
            '-w',
            '%{http_code}',
            '--resolve',
            `${domain}:443:127.0.0.1`,
            `https://${domain}/${dohPath}?dns=AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE`,
          ],
          code: curlCode(err),
          signal: null,
        }),
      );
    };
    const req = request(
      {
        headers: { Host: domain },
        hostname: '127.0.0.1',
        path: `/${dohPath}?dns=AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE`,
        port: 443,
        servername: domain,
      },
      (res) => {
        res.resume();
        res.on('end', () => {
          resolve(res.statusCode ?? 0);
        });
        res.on('error', fail);
      },
    );
    req.on('error', fail);
    req.end();
  });

export const addProfile = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
  deps: AddProfileDeps = {},
): Promise<number> => {
  const probe = deps.dohProbe ?? dohProbeHttps;
  const nap = deps.sleep ?? delay;
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const rows = parseUsersLua(usersText);
  // add-profile.sh:2 — . config.env; export DOMAIN (used for sni + URLs)
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  // :9-11 — ${1:?usage}; resolve_user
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
  // :12-21 — PROF=${2:-default}; charset check, 'all' reserved, duplicate
  const prof = args[1] || 'default';
  if (!(validUserId(usr) && validName(prof))) {
    io.err.write('use only a-z and 0-9 in names\n');
    return 1;
  }
  if (prof === 'all') {
    io.err.write('"all" is reserved (user-level own domains)\n');
    return 1;
  }
  if (usersText.includes(profileRowNeedle(usr, prof))) {
    io.err.write(`profile ${prof} already exists\n`);
    return 1;
  }
  // :24-35 — account: first non-empty acct= across the user's rows,
  // else the third argument (required for a new user); quota check
  let acct = '';
  for (const row of rows) {
    if (row.user === usr && row.acct !== '') {
      acct = row.acct;
      break;
    }
  }
  const arg3 = args[2] ?? '';
  if (acct === '') {
    acct = arg3;
    if (acct === '') {
      io.err.write('new user: give the account as third argument\n');
      return 1;
    }
  } else if (arg3 !== '' && arg3 !== acct) {
    io.err.write(`user ${usr} belongs to account ${acct}\n`);
    return 1;
  }
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  if (!accountsText.includes(`id="${acct}"`)) {
    io.err.write(`unknown account: ${acct}\n`);
    return 1;
  }
  const acctRow = findAccount(accountsText, acct);
  const mp = acctRow?.maxProfiles ?? '';
  const np = accountRowStats(usersText, acct).profiles;
  const mpN = bashTestInt(mp);
  if (mpN === null || BigInt(np) >= mpN) {
    io.err.write(`profile limit reached for ${acct} (${np}/${mp})\n`);
    return 1;
  }
  // :37-49 — ECS address: 10.X.Y.Z/32, user number n = (X-200)*254 + Y
  const allEcs = rows.map((row) => row.ecs);
  let usrEcs = '';
  for (const row of rows) {
    if (row.user !== usr) {
      continue;
    }
    const m = /^10\.(\d+)\.(\d+)/.exec(row.ecs);
    if (m !== null) {
      usrEcs = `${m[1]}.${m[2]}`;
      break;
    }
  }
  let x: number;
  let y: number;
  if (usrEcs === '') {
    const xy = nextUserEcsXY(allEcs);
    if (xy === null) {
      io.err.write('out of users\n');
      return 1;
    }
    x = xy.x;
    y = xy.y;
  } else {
    const parts = usrEcs.split('.');
    x = Number(parts[0]);
    y = Number(parts[1]);
  }
  const z = nextProfileOctet(allEcs, x, y);
  if (z === null) {
    io.err.write('out of addresses for this user\n');
    return 1;
  }
  const ecs = `10.${x}.${y}.${z}/32`;
  // :51-53 — three openssl rand -hex 8 (pre-trap: a failure exits with
  // openssl's code before anything is written)
  let dohHex: string;
  let sniHex: string;
  let dlHex: string;
  try {
    dohHex = (
      await run([bin.openssl, 'rand', '-hex', '8'], {
        runner: ctx.runner,
      })
    ).stdout.replace(/\n+$/, '');
    sniHex = (
      await run([bin.openssl, 'rand', '-hex', '8'], {
        runner: ctx.runner,
      })
    ).stdout.replace(/\n+$/, '');
    dlHex = (
      await run([bin.openssl, 'rand', '-hex', '8'], {
        runner: ctx.runner,
      })
    ).stdout.replace(/\n+$/, '');
  } catch (err) {
    if (err instanceof ExecError) {
      return execCode(err);
    }
    throw err;
  }
  const dohPath = `dns-${dohHex}`;
  const sniHost = `${sniHex}.${domain}`;
  const dl = `p-${dlHex}`;
  // :55-73 — the ERR-trap region: bash snapshots users.lua into a mktemp
  // dir; here the pre-edit text IS the snapshot. Any failure prints
  // 'failed, restoring old files' on stderr, restores users.lua and
  // exits with the failed step's code.
  const restore = (): void => {
    io.err.write('failed, restoring old files\n');
    try {
      writeFileSync(ctx.usersLua, usersText);
    } catch {
      /* restore is best-effort like cp inside the trap */
    }
  };
  const fail = (code: number): number => {
    restore();
    return code;
  };
  // sed -i re-reads the file at write time — insert into a FRESH read so
  // an external edit between our first read and now is kept (the
  // restore() snapshot stays usersText, like the mktemp copy)
  const insertText = readIfExists(ctx.usersLua);
  if (insertText === null) {
    // nothing written yet — no restore; bash exits 1 earlier at the
    // quota check (grep on the missing file), this is the same net exit
    return 1;
  }
  try {
    atomicRewrite(
      ctx.usersLua,
      insertProfileRow(insertText, {
        acct,
        dl,
        dohPath,
        ecs,
        profile: prof,
        sniHost,
        user: usr,
      }),
    );
  } catch {
    return fail(1);
  }
  // :63 — dnsdist --check-config as root, output discarded
  if (!(await checkDnsdistConfigRoot(ctx))) {
    return fail(1);
  }
  // :66 — sleep 4 (dnsdist re-reads users.lua by itself within 3 s)
  try {
    await nap(4000);
  } catch {
    return fail(1);
  }
  // :67 — update-profile.sh >/dev/null: stdout muted, stderr inherited
  const mutedIo: Io = { ...io, out: { write: () => {} } };
  const upCode = await updateProfile(ctx, usr, prof, mutedIo);
  if (upCode !== 0) {
    return fail(upCode);
  }
  // :69-70 — DoH probe; a transport failure is curl's non-zero exit
  let httpCode: number;
  try {
    httpCode = await probe(domain, dohPath);
  } catch (err) {
    if (err instanceof ExecError) {
      return fail(execCode(err));
    }
    throw err;
  }
  // :71 — DoT probe: `dig … | head -n1 || true` masks every failure —
  // spawn errors and non-zero exits both read as an empty answer
  let dot = '';
  try {
    const r2 = await run(
      [
        bin.dig,
        '+tls',
        `+tls-hostname=${sniHost}`,
        '@127.0.0.1',
        '-p',
        '853',
        '+short',
        'example.com',
      ],
      { allowFail: true, runner: ctx.runner },
    );
    dot = r2.stdout.split('\n', 1)[0] ?? '';
  } catch (err) {
    if (!(err instanceof ExecError)) {
      throw err;
    }
  }
  // :73 — trap - ERR: the protected section is over, users.lua keeps
  // the new row from here on
  // :74-78 — Pi-hole group for the profile name
  const grp =
    prof === 'default'
      ? 'Default'
      : prof === 'ads' ||
          prof === 'security' ||
          prof === 'kids' ||
          prof === 'none'
        ? prof
        : 'none';
  // :79 — pihole-client.sh add "${ECS%/32}" "$GRP" "$USR/$PROF"
  const api = piApi(ctx, deps.piFetch ?? fetch);
  try {
    await api.addClient(ecs.slice(0, -3), grp, `${usr}/${prof}`);
  } catch (err) {
    io.err.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return 1;
  } finally {
    await api.close();
  }
  // :81-82 — [ "$(own_link_profile …)" = 0 ] || pihole reloadlists:
  // a failed own_link_profile prints nothing → "" ≠ "0" → reloadlists
  // still runs; only reloadlists' own failure exits (set -e post-trap)
  let linked: number;
  try {
    linked = await ownLinkProfile(ctx, usr, prof);
  } catch (err) {
    if (!(err instanceof ExecError)) {
      throw err;
    }
    linked = 1;
  }
  if (linked !== 0) {
    try {
      await reloadLists(ctx);
    } catch (err) {
      if (err instanceof ExecError) {
        return execCode(err);
      }
      throw err;
    }
  }
  // :84-90
  io.out.write(`profile ${prof} added to user ${usr} (ECS ${ecs})\n`);
  io.out.write(`Pi-hole group: ${grp}\n`);
  io.out.write(`DoH test: HTTP ${httpCode} (expected 200)\n`);
  io.out.write(`DoT test: ${dot === '' ? 'FAIL' : dot}\n`);
  io.out.write(`DoH:     https://${domain}/${dohPath}\n`);
  io.out.write(`DoT:     ${sniHost}\n`);
  io.out.write(`profile: https://${domain}/${dl}/nxd_doh.mobileconfig\n`);
  return 0;
};

export const main = (ctx: ServerContext, args: string[], io: Io) =>
  addProfile(ctx, args, io);

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
