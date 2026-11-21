// core/profiles/lifecycle.ts — the profile write side of the core/commands
// split (decision 2026-11-17, step 2): add/delete profile and the three
// secret rotations as typed functions — data out, NxdError/ExecError on
// failure, no io, no prompts, no exit codes. Commands print and confirm.
// Roadmap 2 b2-3: every mutation is one writeStore transaction — the
// duplicate/quota checks run on the transaction's own rows and each
// write appends a data.log audit line; C2-2 removed the ECS allocation
// and the generated .lua publish — the bundle republish is the only
// publish left.
import type { DatabaseSync } from 'node:sqlite';

import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { request } from 'node:https';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import type { ServerContext } from '../runtime/context.ts';

import { statsDrop } from '../dnsdist/stats.ts';
import { bashTestInt, validName, validUserId } from '../pure/validate.ts';
import { bin } from '../runtime/bin.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { ExecError, run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import {
  deleteProfileRows,
  deleteUserRowIfProfileless,
  getAccountRow,
  getProfileRow,
  getUserRow,
  insertProfileRow,
  insertUserRow,
  listProfileRows,
  listUserRows,
  readStore,
  setProfileField,
} from '../store/db.ts';
import { writeStore } from '../store/publish.ts';
import { ownStoreDrop } from '../users/own-domains.ts';
import { resolveStoreUser, resolveUser } from '../users/users.ts';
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
  httpCode: number;
  profile: string;
  sniHost: string;
  user: string;
}

// add-profile.sh — everything after the command's arg parsing: the DoH
// path, DoT name and download path, the profiles/users store write +
// bundle publish, the mobileconfig re-render and the probes. opts.checks
// is the addUser hook (roadmap 2 b2-3): its quota/duplicate checks run
// inside the same transaction, before the duplicate-profile check, so
// the user-level errors keep their old precedence.
export const addProfile = async (
  ctx: ServerContext,
  usrArg: string,
  prof: string,
  acctArg: string,
  opts?: { checks?: (db: DatabaseSync) => void },
): Promise<AddedProfile> => {
  const probe = ctx.dohProbe ?? dohProbeHttps;
  const nap = ctx.sleep ?? delay;
  // add-profile.sh:2 — . config.env; export DOMAIN (used for sni + URLs)
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  // :9-11 — resolve_user; the audit line needs the resolved id before
  // the transaction opens (the txn re-resolves over its own rows)
  const usr = resolveStoreUser(ctx, usrArg);
  // :12-21 — charset check and 'all' reserved; the duplicate check moved
  // into the transaction where it cannot race
  if (!(validUserId(usr) && validName(prof))) {
    throw new NxdError('invalid', 'use only a-z and 0-9 in names');
  }
  if (prof === 'all') {
    throw new NxdError('invalid', '"all" is reserved (user-level own domains)');
  }
  // :51-53 — three random hexes (openssl rand -hex 8 → randomBytes,
  // decision fold #7; generated before anything is written)
  const dohPath = `dns-${randomBytes(8).toString('hex')}`;
  const sniHost = `${randomBytes(8).toString('hex')}.${domain}`;
  const dl = `p-${randomBytes(8).toString('hex')}`;
  const added = await writeStore(
    ctx,
    (db) => {
      // :9-11 inside the txn — the authoritative resolution
      const r = resolveUser(listUserRows(db), usrArg);
      if (!r.ok) {
        throw new NxdError('invalid', r.message);
      }
      const u = r.user;
      opts?.checks?.(db);
      // :19-21 — duplicate profile
      if (getProfileRow(db, u, prof) !== null) {
        throw new NxdError('conflict', `profile ${prof} already exists`);
      }
      // :24-35 — account: the user's stored acct, else the third
      // argument (required for a new user); conflict when both are given
      // and differ
      const urow = getUserRow(db, u);
      let acct = urow !== null && urow.acct !== '' ? urow.acct : '';
      if (acct === '') {
        acct = acctArg;
        if (acct === '') {
          throw new NxdError(
            'invalid',
            'new user: give the account as third argument',
          );
        }
      } else if (acctArg !== '' && acctArg !== acct) {
        throw new NxdError('conflict', `user ${u} belongs to account ${acct}`);
      }
      // :30-31 — the account exists and the profile quota is not
      // reached; maxProfiles stays verbatim text like the Lua field was
      // ('08' keeps its leading zero in the error echo)
      const acctRow = getAccountRow(db, acct);
      if (acctRow === null) {
        throw new NxdError('not-found', `unknown account: ${acct}`);
      }
      const profRows = listProfileRows(db);
      const np = profRows.filter((p) => p.acct === acct).length;
      const mp = acctRow.maxProfiles;
      const mpN = bashTestInt(mp);
      if (mpN === null || BigInt(np) >= mpN) {
        throw new NxdError(
          'limit',
          `profile limit reached for ${acct} (${np}/${mp})`,
        );
      }
      if (urow === null) {
        // 'service' is the service-level own-domain target — the
        // literal would shadow a user id that is or ends with it via
        // resolveUser's suffix rule
        if (u === 'service' || u.endsWith('_service')) {
          throw new NxdError(
            'invalid',
            '"service" is reserved (service-wide own domains)',
          );
        }
        insertUserRow(db, { acct, user: u });
      }
      insertProfileRow(db, {
        acct,
        dl,
        path: `/${dohPath}`,
        profile: prof,
        sni: sniHost,
        statsOff: false,
        user: u,
      });
      return { acct, user: u };
    },
    { audit: `add-profile ${usr} ${prof}` },
  );
  const u = added.user;
  // The old ERR-trap region (:55-73): sleep → update-profile → DoH probe.
  // Any failure deletes the just-written row (and the users row when it
  // became profile-less) in a second transaction and republishes —
  // 'failed, restoring old files' stays uniform so the probe's
  // secret-bearing argv never reaches stderr.
  const rollback = async (): Promise<never> => {
    try {
      await writeStore(
        ctx,
        (db) => {
          deleteProfileRows(db, u, prof);
          deleteUserRowIfProfileless(db, u);
        },
        { audit: `add-profile ${u} ${prof} rollback` },
      );
    } catch {
      /* best-effort like the old snapshot restore */
    }
    throw new NxdError('failed', 'failed, restoring old files');
  };
  try {
    // :66 — sleep 4 (dnsdist picks up the published bundle ~1 s after
    // the store write, inside this wait)
    await nap(4000);
    // :67 — update-profile.sh >/dev/null: output muted; a failure is fatal
    await updateProfile(ctx, u, prof);
  } catch {
    await rollback();
  }
  // :69-70 — DoH probe; a transport failure is curl's non-zero exit
  const httpCode = await probe(domain, dohPath).catch(rollback);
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
  // :73 — the protected section is over, the row stays from here on
  return {
    acct: added.acct,
    dlPath: dl,
    dohPath,
    domain,
    dotResult: dot,
    httpCode,
    profile: prof,
    sniHost,
    user: u,
  };
};

// stage C1 — the dnsdist.conf BINDS guard, the Pi-hole MAC-client
// rule's replacement (KI-SERVER-01 §6): a profile whose `u/<user>/<p>`
// alias the deployed dnsdist.conf binds to a plain-DNS source range
// (e.g. the TV box's /32) must not be deleted — the bind would outlive
// the record it resolves. Text check on the deployed conf; the alias
// can't collide with a longer key because a `u/` alias ends at the
// profile name. deleteUser calls this for every profile up front so a
// bound profile refuses the whole delete before any row is touched.
export const checkProfileBind = (
  ctx: ServerContext,
  user: string,
  profile: string,
): void => {
  const conf = readIfExists(ctx.dnsdistConf) ?? '';
  if (new RegExp(`u/${user}/${profile}(?![0-9a-z_/])`).test(conf)) {
    throw new NxdError(
      'conflict',
      `profile ${user}/${profile} is bound in dnsdist.conf`,
    );
  }
};

// del-profile.sh:21-35 — everything after the confirm (the command owns
// it): the users/profiles row removal commits in one transaction (the
// users row goes when its last profile does), then mobileconfig dir +
// uuid state removal, stats rows drop and the profile-level own-domain
// row drop run after commit like the old post-check steps. The row is
// re-checked inside the transaction (the API path has no prior prompt).
export const deleteProfile = async (
  ctx: ServerContext,
  usrArg: string,
  prof: string,
): Promise<void> => {
  const usr = resolveStoreUser(ctx, usrArg);
  if (!validName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }
  checkProfileBind(ctx, usr, prof);
  const row = await writeStore(
    ctx,
    (db) => {
      const r = resolveUser(listUserRows(db), usrArg);
      if (!r.ok) {
        throw new NxdError('invalid', r.message);
      }
      const u = r.user;
      const prow = getProfileRow(db, u, prof);
      if (prow === null) {
        throw new NxdError('not-found', `profile not found: ${u}/${prof}`);
      }
      deleteProfileRows(db, u, prof);
      deleteUserRowIfProfileless(db, u);
      return { dl: prow.dl, usr: u };
    },
    { audit: `del-profile ${usr} ${prof}` },
  );
  const { dl } = row;
  const u = row.usr;
  // :27 — rm -rf "/srv/profile/$DL" "$STATEDIR/$USR-$PROF.uuid". The dl
  // value is guarded: bash would delete /srv/profile itself on an empty
  // or crafted dl in a hand-edited row.
  if (/^p-[0-9a-f]{16}$/.test(dl)) {
    rmSync(join(ctx.profileRoot, dl), { force: true, recursive: true });
  }
  rmSync(join(ctx.profileStateDir, `${u}-${prof}.uuid`), {
    force: true,
    recursive: true,
  });
  // :29-30 — stats_drop "$USR" "$PROF" (past days' files only)
  statsDrop(ctx, u, ctx.nowMs ?? Date.now(), prof);
  // :31-33 — LEVEL=profile own domains: the level's store rows go
  // unconditionally (the Pi-hole group gate is gone since C2-1)
  const t = {
    acct: '',
    label: `${u}/${prof}`,
    level: 'profile' as const,
    prof,
    usr: u,
  };
  await ownStoreDrop(ctx, t);
};

// The shared rotate shape (rotate-*.sh): one transaction updates the
// field only while it still equals the caller's expected-old value — a
// secret that already rotated now fails 'conflict' where the old sed
// silently matched nothing. The mobileconfig re-render stays with the
// callers (rotate-download-path also removes the old profile dir after
// it, like bash did before `rm -f .bak`).
const rotateField = async (
  ctx: ServerContext,
  usrArg: string,
  prof: string,
  key: 'dl' | 'path' | 'sni',
  audit: string,
  oldValue: string,
  newValue: string,
  opts: { render: boolean },
): Promise<{ enddate: string | null }> => {
  const usr = resolveStoreUser(ctx, usrArg);
  const u = await writeStore(
    ctx,
    (db) => {
      const r = resolveUser(listUserRows(db), usrArg);
      if (!r.ok) {
        throw new NxdError('invalid', r.message);
      }
      const user = r.user;
      if (setProfileField(db, user, prof, key, oldValue, newValue) === 0) {
        if (getProfileRow(db, user, prof) === null) {
          throw new NxdError('not-found', `profile not found: ${user}/${prof}`);
        }
        throw new NxdError(
          'conflict',
          `profile ${user}/${prof} changed since it was read`,
        );
      }
      return user;
    },
    { audit: `${audit} ${usr} ${prof}` },
  );
  let enddate: string | null = null;
  if (opts.render) {
    enddate = (await updateProfile(ctx, u, prof)).enddate;
  }
  return { enddate };
};

// rotate-doh-path.sh — new random DoH path for one profile, re-rendering
// the mobileconfig; returns its cert enddate for the command's two lines.
// `onRendered` fires right after the re-render.
export const rotateDohPath = async (
  ctx: ServerContext,
  usrArg: string,
  prof: string,
  onRendered?: (enddate: string) => void,
): Promise<{ enddate: string }> => {
  const usr = resolveStoreUser(ctx, usrArg);
  if (!validName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }
  // :12-14 — the row's path; bash's `path="/\K[^"]+` needs at least one
  // char after the slash, so a bare `path="/"` or missing field reads
  // as 'profile not found'
  const row = readStore(ctx.dataDb, (db) => getProfileRow(db, usr, prof));
  const oldPath = row?.path ?? '';
  if (!/^\/.+/.test(oldPath)) {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }
  const res = await rotateField(
    ctx,
    usr,
    prof,
    'path',
    'rotate-doh-path',
    oldPath,
    `/dns-${randomBytes(8).toString('hex')}`,
    { render: true },
  );
  const enddate = res.enddate ?? '';
  onRendered?.(enddate);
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
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const usr = resolveStoreUser(ctx, usrArg);
  // :14-16 — the row's sni; bash `sni="\K[^"]+` needs ≥1 char
  const row = readStore(ctx.dataDb, (db) => getProfileRow(db, usr, prof));
  const oldSni = row?.sni ?? '';
  if (oldSni === '') {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }
  await rotateField(
    ctx,
    usr,
    prof,
    'sni',
    'rotate-dot-name',
    oldSni,
    `${randomBytes(8).toString('hex')}.${domain}`,
    { render: false },
  );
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
  const usr = resolveStoreUser(ctx, usrArg);
  // :14-16 — the row's dl; bash `dl="\K[^"]+` needs ≥1 char
  const row = readStore(ctx.dataDb, (db) => getProfileRow(db, usr, prof));
  const oldDl = row?.dl ?? '';
  if (oldDl === '') {
    throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
  }
  const res = await rotateField(
    ctx,
    usr,
    prof,
    'dl',
    'rotate-download-path',
    oldDl,
    `p-${randomBytes(8).toString('hex')}`,
    { render: true },
  );
  const enddate = res.enddate ?? '';
  onRendered?.(enddate);
  // :21 — rm -rf "/srv/profile/$OLD" — same dl guard as del-profile
  if (/^p-[0-9a-f]{16}$/.test(oldDl)) {
    rmSync(join(ctx.profileRoot, oldDl), { force: true, recursive: true });
  }
  return { enddate };
};
