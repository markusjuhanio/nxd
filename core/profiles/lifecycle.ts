// core/profiles/lifecycle.ts — the profile write side of the core/commands
// split (decision 2026-11-17, step 2): add/delete profile and the three
// secret rotations as typed functions — data out, NxdError/ExecError on
// failure, no io, no prompts, no exit codes. Commands print and confirm.
import { randomBytes } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import type { ServerContext } from '../runtime/context.ts';

import { accountRow } from '../accounts/accounts.ts';
import { checkDnsdistConfigRoot } from '../dnsdist/dnsdist.ts';
import { statsDrop } from '../dnsdist/stats.ts';
import { piApi } from '../pihole/api.ts';
import {
  ownDrop,
  ownHasGroups,
  ownLinkProfile,
} from '../pihole/own-domains.ts';
import { reloadLists } from '../pihole/reload.ts';
import { nextProfileOctet, nextUserEcsXY } from '../pure/model.ts';
import { bashTestInt, validName, validUserId } from '../pure/validate.ts';
import { bin } from '../runtime/bin.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { errText, NxdError } from '../runtime/errors.ts';
import { ExecError, run } from '../runtime/exec.ts';
import { atomicRewrite, readIfExists, rmForce } from '../runtime/fsx.ts';
import {
  accountRowStats,
  deleteProfileRows,
  firstProfileRowLine,
  insertProfileRow,
  luaField,
  parseUsersLua,
  profileRowNeedle,
  replaceProfileField,
  resolveUser,
} from '../users/users.ts';
import { updateProfile } from './mobileconfig.ts';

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
// transport failure. The argv embedded in the ExecError carries the
// secret DoH path — callers inside the restore region wrap it.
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

export interface AddedProfile {
  acct: string;
  dlPath: string;
  dohPath: string;
  domain: string;
  dotResult: string;
  ecs: string;
  group: string;
  httpCode: number;
  profile: string;
  sniHost: string;
  user: string;
}

// add-profile.sh — everything after the command's arg parsing: the DoH
// path, DoT name, download path and ECS allocation, the protected
// users.lua write + dnsdist check + re-render + probes, the Pi-hole
// client and own-domain link. The :58-73 ERR-trap region becomes the
// failed() wrapper: any failure inside restores users.lua from the
// pre-edit snapshot and throws 'failed, restoring old files' — the
// DoH-probe ExecError's argv carries the secret path and must not
// surface, so every region failure collapses to that message.
export const addProfile = async (
  ctx: ServerContext,
  usrArg: string,
  prof: string,
  acctArg: string,
): Promise<AddedProfile> => {
  const probe = ctx.dohProbe ?? dohProbeHttps;
  const nap = ctx.sleep ?? delay;
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const rows = parseUsersLua(usersText);
  // add-profile.sh:2 — . config.env; export DOMAIN (used for sni + URLs)
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  // :9-11 — resolve_user
  const r = resolveUser(rows, usrArg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  // :12-21 — charset check, 'all' reserved, duplicate
  if (!(validUserId(usr) && validName(prof))) {
    throw new NxdError('invalid', 'use only a-z and 0-9 in names');
  }
  if (prof === 'all') {
    throw new NxdError('invalid', '"all" is reserved (user-level own domains)');
  }
  if (usersText.includes(profileRowNeedle(usr, prof))) {
    throw new NxdError('conflict', `profile ${prof} already exists`);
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
  if (acct === '') {
    acct = acctArg;
    if (acct === '') {
      throw new NxdError(
        'invalid',
        'new user: give the account as third argument',
      );
    }
  } else if (acctArg !== '' && acctArg !== acct) {
    throw new NxdError('conflict', `user ${usr} belongs to account ${acct}`);
  }
  // :30-31 — the account exists (store row since b2-2) and the profile
  // quota is not reached; maxProfiles stays verbatim text like the Lua
  // field was ('08' keeps its leading zero in the error echo)
  const acctRow = accountRow(ctx, acct);
  if (acctRow === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  const mp = acctRow.maxProfiles;
  const np = accountRowStats(usersText, acct).profiles;
  const mpN = bashTestInt(mp);
  if (mpN === null || BigInt(np) >= mpN) {
    throw new NxdError(
      'limit',
      `profile limit reached for ${acct} (${np}/${mp})`,
    );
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
      throw new NxdError('limit', 'out of users');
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
    throw new NxdError('limit', 'out of addresses for this user');
  }
  const ecs = `10.${x}.${y}.${z}/32`;
  // :51-53 — three random hexes (openssl rand -hex 8 → randomBytes,
  // decision fold #7; pre-trap: generated before anything is written)
  const dohPath = `dns-${randomBytes(8).toString('hex')}`;
  const sniHost = `${randomBytes(8).toString('hex')}.${domain}`;
  const dl = `p-${randomBytes(8).toString('hex')}`;
  // :55-73 — the ERR-trap region: bash snapshots users.lua into a mktemp
  // dir; here the pre-edit text IS the snapshot. Any failure inside
  // restores the snapshot and throws 'failed, restoring old files'
  // (exit 1 — uniform, so the DoH probe's secret-bearing argv never
  // reaches stderr).
  const restore = (): void => {
    try {
      writeFileSync(ctx.usersLua, usersText);
    } catch {
      /* restore is best-effort like cp inside the trap */
    }
  };
  const failed = (): never => {
    restore();
    throw new NxdError('failed', 'failed, restoring old files');
  };
  // sed -i re-reads the file at write time — insert into a FRESH read so
  // an external edit between our first read and now is kept (the
  // restore() snapshot stays usersText, like the mktemp copy)
  const insertText = readIfExists(ctx.usersLua);
  if (insertText === null) {
    throw new NxdError('failed', `cannot read ${ctx.usersLua}`);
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
    failed();
  }
  // :63 — dnsdist --check-config as root, output discarded
  if (!(await checkDnsdistConfigRoot(ctx))) {
    failed();
  }
  // :66 — sleep 4 (dnsdist re-reads users.lua by itself within 3 s)
  try {
    await nap(4000);
  } catch {
    failed();
  }
  // :67 — update-profile.sh >/dev/null: output muted; a failure is fatal
  try {
    await updateProfile(ctx, usr, prof);
  } catch {
    failed();
  }
  // :69-70 — DoH probe; a transport failure is curl's non-zero exit
  const httpCode = await probe(domain, dohPath).catch(failed);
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
  const api = piApi(ctx, ctx.piFetch);
  try {
    await api.addClient(ecs.slice(0, -3), grp, `${usr}/${prof}`);
  } catch (err) {
    throw new NxdError('failed', errText(err));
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
    await reloadLists(ctx);
  }
  return {
    acct,
    dlPath: dl,
    dohPath,
    domain,
    dotResult: dot,
    ecs,
    group: grp,
    httpCode,
    profile: prof,
    sniHost,
    user: usr,
  };
};

// del-profile.sh:21-35 — everything after the confirm (the command owns
// it): users.lua row removal gated by dnsdist --check-config with .bak
// restore, mobileconfig dir + uuid state removal, Pi-hole client delete,
// stats rows drop, own-domain group cleanup. The row is re-checked here
// (the API path has no prior prompt).
export const deleteProfile = async (
  ctx: ServerContext,
  usrArg: string,
  prof: string,
): Promise<void> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  if (!validName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }
  // :14-18 — first matching row; dl/ecs extracted
  const rowLine = firstProfileRowLine(usersText, usr, prof);
  if (rowLine === null) {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }
  const dl = luaField(rowLine, 'dl');
  const ecs = luaField(rowLine, 'ecs');
  const bak = `${ctx.usersLua}.bak`;
  // :21-22 — cp -p "$U" "$U.bak", then sed -i '/ROWRE/d' re-reads the
  // file at write time: a fresh read keeps edits made during the confirm
  await run([bin.cp, '-p', ctx.usersLua, bak], { runner: ctx.runner });
  const fresh = readIfExists(ctx.usersLua);
  if (fresh === null) {
    throw new NxdError('failed', `cannot read ${ctx.usersLua}`);
  }
  atomicRewrite(ctx.usersLua, deleteProfileRows(fresh, usr, prof));
  // :23-26 — dnsdist --check-config as root; on failure restore the .bak
  // (it is KEPT, like bash)
  if (!(await checkDnsdistConfigRoot(ctx))) {
    await run([bin.cp, '-p', bak, ctx.usersLua], { runner: ctx.runner });
    throw new NxdError('failed', 'config check failed, old file restored');
  }
  // :27 — rm -rf "/srv/profile/$DL" "$STATEDIR/$USR-$PROF.uuid". The dl
  // value is guarded: bash would delete /srv/profile itself on an empty
  // or crafted dl in a hand-edited row.
  if (/^p-[0-9a-f]{16}$/.test(dl)) {
    rmSync(join(ctx.profileRoot, dl), { force: true, recursive: true });
  }
  rmSync(join(ctx.profileStateDir, `${usr}-${prof}.uuid`), {
    force: true,
    recursive: true,
  });
  // :28 — pihole-client.sh del "${ECS%/32}" (its failures exit 1)
  const api = piApi(ctx, ctx.piFetch);
  try {
    await api.delClient(ecs.endsWith('/32') ? ecs.slice(0, -3) : ecs);
  } catch (err) {
    throw new NxdError('failed', errText(err));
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
    label: `${usr}/${prof}`,
    level: 'profile' as const,
    prof,
    usr,
  };
  if (await ownHasGroups(ctx, t)) {
    await ownDrop(ctx, t);
    await reloadLists(ctx);
  }
  // :34-35 — rm -f "$U.bak" (reported and fatal, like bash)
  const rmErr = rmForce(bak);
  if (rmErr !== null) {
    throw new NxdError('failed', `rm: cannot remove '${bak}': ${rmErr}`);
  }
};

// The shared rotate shape (rotate-*.sh): cp -p .bak → replace one field
// on a fresh read (sed -i re-reads at write time) → optional dnsdist
// check with .bak restore → optional updateProfile. Callers pass the
// RESOLVED user id, do their own post-render steps and then removeBak —
// rotate-download-path removes the old profile dir BEFORE `rm -f .bak`
// like bash, so the .bak removal can't live inside the shared part.
const rotateField = async (
  ctx: ServerContext,
  usr: string,
  prof: string,
  key: string,
  oldValue: string,
  newValue: string,
  opts: { check: boolean; render: boolean },
): Promise<{ bak: string; enddate: string | null }> => {
  const bak = `${ctx.usersLua}.bak`;
  await run([bin.cp, '-p', ctx.usersLua, bak], { runner: ctx.runner });
  // sed -i re-reads the file at write time but keeps the OLD value the
  // caller captured at check time (a concurrent edit fails to match,
  // like bash)
  const fresh = readIfExists(ctx.usersLua);
  if (fresh === null) {
    throw new NxdError('failed', `cannot read ${ctx.usersLua}`);
  }
  atomicRewrite(
    ctx.usersLua,
    replaceProfileField(fresh, usr, prof, key, oldValue, newValue),
  );
  if (opts.check && !(await checkDnsdistConfigRoot(ctx))) {
    await run([bin.cp, '-p', bak, ctx.usersLua], { runner: ctx.runner });
    throw new NxdError('failed', 'config check failed, old file restored');
  }
  let enddate: string | null = null;
  if (opts.render) {
    enddate = (await updateProfile(ctx, usr, prof)).enddate;
  }
  return { bak, enddate };
};

// rotate-*.sh `rm -f "$U.bak"` — a failure is reported and fatal.
const removeBak = (bak: string): void => {
  const rmErr = rmForce(bak);
  if (rmErr !== null) {
    throw new NxdError('failed', `rm: cannot remove '${bak}': ${rmErr}`);
  }
};

// rotate-doh-path.sh — new random DoH path for one profile, re-rendering
// the mobileconfig; returns its cert enddate for the command's two lines.
// `onRendered` fires right after the re-render (bash printed those lines
// BEFORE `rm -f "$U.bak"` — a rm failure must not swallow them).
export const rotateDohPath = async (
  ctx: ServerContext,
  usrArg: string,
  prof: string,
  onRendered?: (enddate: string) => void,
): Promise<{ enddate: string }> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  if (!validName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }
  // :12-14 — the row's path; bash's `path="/\K[^"]+` needs at least one
  // char after the slash, so a bare `path="/"` or missing field reads
  // as 'profile not found'
  const rowLine = firstProfileRowLine(usersText, usr, prof);
  const oldPath = rowLine === null ? '' : luaField(rowLine, 'path');
  if (!/^\/.+/.test(oldPath)) {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }
  const res = await rotateField(
    ctx,
    usr,
    prof,
    'path',
    oldPath,
    `/dns-${randomBytes(8).toString('hex')}`,
    { check: true, render: true },
  );
  const enddate = res.enddate ?? '';
  onRendered?.(enddate);
  removeBak(res.bak);
  return { enddate };
};

// rotate-dot-name.sh — new random DoT SNI for one profile. NO
// update-profile call (the DoT name is not in the mobileconfig) and NO
// profile-name validation (bash checks neither).
export const rotateDotName = async (
  ctx: ServerContext,
  usrArg: string,
  prof: string,
): Promise<void> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  // :14-16 — the row's sni; bash `sni="\K[^"]+` needs ≥1 char
  const rowLine = firstProfileRowLine(usersText, usr, prof);
  const oldSni = rowLine === null ? '' : luaField(rowLine, 'sni');
  if (oldSni === '') {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }
  const res = await rotateField(
    ctx,
    usr,
    prof,
    'sni',
    oldSni,
    `${randomBytes(8).toString('hex')}.${domain}`,
    { check: true, render: false },
  );
  removeBak(res.bak);
};

// rotate-download-path.sh — new random download path for one profile.
// NO dnsdist check and NO profile-name validation in bash; the old
// /srv/profile/<dl> dir is removed after a successful re-render.
// `onRendered` fires right after the re-render like rotateDohPath.
export const rotateDownloadPath = async (
  ctx: ServerContext,
  usrArg: string,
  prof: string,
  onRendered?: (enddate: string) => void,
): Promise<{ enddate: string }> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const r = resolveUser(parseUsersLua(usersText), usrArg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  // :14-16 — the row's dl; bash `dl="\K[^"]+` needs ≥1 char
  const rowLine = firstProfileRowLine(usersText, usr, prof);
  const oldDl = rowLine === null ? '' : luaField(rowLine, 'dl');
  if (oldDl === '') {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }
  const res = await rotateField(
    ctx,
    usr,
    prof,
    'dl',
    oldDl,
    `p-${randomBytes(8).toString('hex')}`,
    { check: false, render: true },
  );
  const enddate = res.enddate ?? '';
  onRendered?.(enddate);
  // :21 — rm -rf "/srv/profile/$OLD" — same dl guard as del-profile
  if (/^p-[0-9a-f]{16}$/.test(oldDl)) {
    rmSync(join(ctx.profileRoot, oldDl), { force: true, recursive: true });
  }
  removeBak(res.bak);
  return { enddate };
};
