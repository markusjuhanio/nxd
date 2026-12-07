// core/profiles/lifecycle.ts — the profile write side: add/delete
// profile and the three secret rotations as typed functions — data
// out, NxdError/ExecError on failure, no io, no prompts, no exit
// codes. Commands print and confirm. Every mutation is one writeStore
// transaction — the duplicate/quota checks run on the transaction's
// own rows and each write appends a data.log audit line; the bundle
// republish is the only publish.
import type { DatabaseSync } from 'node:sqlite';

import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import type { ServerContext } from '../runtime/context.ts';

import { dohHttpStatus } from '../dnsdist/doh.ts';
import { dotQuery } from '../dnsdist/dot.ts';
import { statsDrop, threatDrop } from '../dnsdist/stats.ts';
import { buildDohUrl, DOH_PATH } from '../pure/doh.ts';
import { profileKey, userKey } from '../pure/format.ts';
import {
  isValidAccountId,
  isValidDownloadPath,
  isValidName,
  isValidUserName,
  parseInt64,
} from '../pure/validate.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { ExecError } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { readStore } from '../store/db.ts';
import {
  deleteOwnDomainRows,
  deleteProfilelessUserRow,
  deleteProfileRows,
  getAccountRow,
  getProfileRow,
  getUserRow,
  insertProfileRow,
  insertUserRow,
  listProfileRows,
  type OwnDomainKey,
  updateProfileCredentialField,
} from '../store/entities.ts';
import { writeStore } from '../store/publish.ts';
import { requireStoreUser } from '../users/users.ts';
import { updateProfile } from './mobileconfig.ts';

// curl's exit codes for the transport failures the DoH probe can hit;
// the probe failure surfaces as a curl-shaped ExecError.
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

// the DoH probe through the public endpoint
// (127.0.0.1:443 — Caddy's wildcard route proxies h2 to dnsdist): TCP
// to loopback, SNI and :authority for the profile's DoT name — the
// credential. dnsdist's DoH is HTTP/2-only (h1 gets 505), so this
// goes through the shared node:http2 helper.
// Resolves the HTTP status; rejects with a curl-mapped code on
// transport failure. The argv embedded in the ExecError carries the
// secret SNI — callers inside the restore region wrap it.
const dohProbeHttps = async (sni: string): Promise<number> => {
  try {
    return await dohHttpStatus({
      path: `${DOH_PATH}?dns=AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE`,
      sni,
      timeoutMs: 10000,
    });
  } catch (err) {
    throw new ExecError({
      argv: [
        'curl',
        '--http2',
        '-s',
        '-o',
        '/dev/null',
        '-w',
        '%{http_code}',
        '--resolve',
        `${sni}:443:127.0.0.1`,
        `${buildDohUrl(sni)}?dns=AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE`,
      ],
      code: curlCode(err as NodeJS.ErrnoException),
      signal: null,
    });
  }
};

export interface AddedProfile {
  acct: string;
  dlPath: string;
  domain: string;
  dotResult: string;
  httpCode: number;
  profile: string;
  sniHost: string;
  user: string;
}

// add-profile — everything after the command's arg parsing: the DoT
// name and download path, the profiles/users store write +
// bundle publish, the mobileconfig re-render and the probes. The
// (acct, user) pair is already split; a missing users row is created
// under acct. opts.checks is the addUser hook: its quota/duplicate
// checks run inside the same transaction, before the
// duplicate-profile check, so the user-level errors come first.
export const addProfile = async (
  ctx: ServerContext,
  acct: string,
  user: string,
  prof: string,
  opts?: { checks?: (db: DatabaseSync) => void },
): Promise<AddedProfile> => {
  const probe = ctx.dependencies.dohProbe ?? dohProbeHttps;
  const nap = ctx.dependencies.sleep ?? delay;

  // DOMAIN from config.env, used for sni + URLs
  const domain =
    parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';

  // charset checks; the duplicate check runs inside the transaction
  // where it cannot race
  if (!(isValidAccountId(acct) && isValidUserName(user) && isValidName(prof))) {
    throw new NxdError('invalid', 'use only a-z and 0-9 in names');
  }
  if (prof === 'all') {
    throw new NxdError('invalid', '"all" is reserved (user-level own domains)');
  }

  // two random hexes, generated before anything is written
  const sniHost = `${randomBytes(8).toString('hex')}.${domain}`;
  const dl = `p-${randomBytes(8).toString('hex')}`;

  const added = await writeStore(
    ctx,
    (db) => {
      opts?.checks?.(db);

      // duplicate profile
      if (getProfileRow(db, acct, user, prof) !== null) {
        throw new NxdError('conflict', `profile ${prof} already exists`);
      }

      // the account exists and the profile quota is not
      // reached; maxProfiles stays verbatim text ('08' keeps its
      // leading zero in the error echo)
      const acctRow = getAccountRow(db, acct);
      if (acctRow === null) {
        throw new NxdError('not-found', `unknown account: ${acct}`);
      }

      const profRows = listProfileRows(db, acct);
      const np = profRows.length;
      const mp = acctRow.maxProfiles;
      const mpN = parseInt64(mp);
      if (mpN === null || BigInt(np) >= mpN) {
        throw new NxdError(
          'limit',
          `profile limit reached for ${acct} (${np}/${mp})`,
        );
      }

      const urow = getUserRow(db, acct, user);
      if (urow === null) {
        insertUserRow(db, { acct, user });
      }

      insertProfileRow(db, {
        acct,
        dl,
        profile: prof,
        sni: sniHost,
        statsOff: false,
        threatlogOff: true,
        user,
      });
      return { acct, user };
    },
    { audit: `add-profile ${userKey(acct, user)} ${prof}` },
  );

  // The protected region: sleep → update-profile → DoH probe.
  // Any failure deletes the just-written row (and the users row when it
  // became profile-less) in a second transaction and republishes —
  // 'failed, restoring old files' stays uniform so the probe's
  // secret-bearing argv never reaches stderr.
  const rollback = async (): Promise<never> => {
    try {
      await writeStore(
        ctx,
        (db) => {
          deleteProfileRows(db, acct, user, prof);
          deleteProfilelessUserRow(db, acct, user);
        },
        { audit: `add-profile ${userKey(acct, user)} ${prof} rollback` },
      );
    } catch {
      /* best-effort rollback */
    }

    throw new NxdError('failed', 'failed, restoring old files');
  };
  try {
    // sleep 4 (dnsdist picks up the published bundle ~1 s after
    // the store write, inside this wait)
    await nap(4000);

    // update-profile; a failure is fatal
    await updateProfile(ctx, acct, user, prof);
  } catch {
    await rollback();
  }

  // DoH probe against the profile's SNI (the credential);
  // a transport failure surfaces as the curl-mapped exit code
  const httpCode = await probe(sniHost).catch(rollback);

  // DoT probe runs in-process so the sni (the credential) never sits
  // in a child's argv; any error or an empty answer reads as ''.
  let dot = '';
  try {
    dot =
      (
        await (ctx.dependencies.dotQuery ?? dotQuery)({
          name: 'example.com',
          servername: sniHost,
          timeoutMs: 5000,
        })
      )[0] ?? '';
  } catch {
    /* failure-tolerant */
  }
  // the protected section is over, the row stays from here on
  return {
    acct: added.acct,
    dlPath: dl,
    domain,
    dotResult: dot,
    httpCode,
    profile: prof,
    sniHost,
    user,
  };
};

// delete guard for dnsdist.conf binds. When the deployed dnsdist.conf
// binds a profile's `u/<acct>/<user>/<profile>` alias to a plain-DNS
// source range (e.g. the TV box's /32), the profile must not be
// deleted — the bind would outlive the record it resolves. Text check
// on the deployed conf; the alias cannot collide with a longer key
// because a `u/` alias ends at the profile name. deleteUser calls
// this for every profile up front, so one bound profile refuses the
// whole delete before any row is touched.
export const checkProfileBind = (
  ctx: ServerContext,
  acct: string,
  user: string,
  profile: string,
): void => {
  const conf = readIfExists(ctx.dnsdistConf) ?? '';
  const alias = `u/${acct}/${user}/${profile}`;
  if (new RegExp(`${alias}(?![0-9a-z_/])`).test(conf)) {
    throw new NxdError(
      'conflict',
      `profile ${profileKey(acct, user, profile)} is bound in dnsdist.conf`,
    );
  }
};

// everything after the confirm (the command owns
// it): the users/profiles row removal commits in one transaction (the
// users row goes when its last profile does) together with the level's
// own-domain rows — the profile-level rows always, the user-level rows
// when the users row went too. Then mobileconfig dir + uuid state
// removal and the stats rows drop run after commit. The row is
// re-checked inside the transaction (the API path has no prior
// prompt).
export const deleteProfile = async (
  ctx: ServerContext,
  acct: string,
  user: string,
  prof: string,
): Promise<void> => {
  requireStoreUser(ctx, acct, user);
  if (!isValidName(prof)) {
    throw new NxdError('invalid', `invalid name: ${prof}`);
  }

  checkProfileBind(ctx, acct, user, prof);

  const row = await writeStore(
    ctx,
    (db) => {
      const prow = getProfileRow(db, acct, user, prof);
      if (prow === null) {
        throw new NxdError(
          'not-found',
          `profile not found: ${profileKey(acct, user, prof)}`,
        );
      }

      deleteProfileRows(db, acct, user, prof);

      // the level's own-domain rows drop in the same commit — a crash
      // cannot leave the rules of a deleted target behind; the
      // user-level rows go only when the users row went too
      const pkey: OwnDomainKey = {
        acct,
        level: 'profile',
        profile: prof,
        user,
      };
      deleteOwnDomainRows(db, pkey);
      if (deleteProfilelessUserRow(db, acct, user) > 0) {
        deleteOwnDomainRows(db, {
          acct,
          level: 'user',
          profile: '',
          user,
        });
      }
      return { dl: prow.dl };
    },
    { audit: `del-profile ${profileKey(acct, user, prof)}` },
  );
  const { dl } = row;

  // the download dir and the uuid state file. The dl value is
  // guarded: an empty or crafted dl in a hand-edited row would delete
  // the profile root itself.
  if (isValidDownloadPath(dl)) {
    rmSync(join(ctx.profileRoot, dl), { force: true, recursive: true });
  }
  // the uuid state file in both name forms: the pre-split
  // '<acct>_<user>-<prof>.uuid' can still sit there when the profile
  // was never re-rendered after the split
  for (const f of [
    `${acct}-${user}-${prof}.uuid`,
    `${acct}_${user}-${prof}.uuid`,
  ]) {
    rmSync(join(ctx.profileStateDir, f), { force: true, recursive: true });
  }

  // stats drop for user/profile (past days' files only)
  statsDrop(
    ctx,
    acct,
    user,
    ctx.dependencies.nowMilliseconds ?? Date.now(),
    prof,
  );
  threatDrop(
    ctx,
    acct,
    user,
    ctx.dependencies.nowMilliseconds ?? Date.now(),
    prof,
  );
};

// The shared rotate shape (rotate-*): one transaction updates the
// field only while it still equals the caller's expected-old value — a
// secret that already rotated fails 'conflict'. The mobileconfig
// re-render stays with the callers (rotate-download-path also removes
// the old profile dir after it).
const rotateField = async (
  ctx: ServerContext,
  acct: string,
  user: string,
  prof: string,
  key: 'dl' | 'sni',
  audit: string,
  oldValue: string,
  newValue: string,
  opts: { render: boolean },
): Promise<{ enddate: string | null }> => {
  requireStoreUser(ctx, acct, user);

  await writeStore(
    ctx,
    (db) => {
      if (
        updateProfileCredentialField(
          db,
          acct,
          user,
          prof,
          key,
          oldValue,
          newValue,
        ) === 0
      ) {
        if (getProfileRow(db, acct, user, prof) === null) {
          throw new NxdError(
            'not-found',
            `profile not found: ${profileKey(acct, user, prof)}`,
          );
        }
        throw new NxdError(
          'conflict',
          `profile ${profileKey(acct, user, prof)} changed since it was read`,
        );
      }
      return userKey(acct, user);
    },
    { audit: `${audit} ${profileKey(acct, user, prof)}` },
  );

  let enddate: string | null = null;
  if (opts.render) {
    enddate = (await updateProfile(ctx, acct, user, prof)).enddate;
  }

  return { enddate };
};

// rotate-sni — new random DoH/DoT SNI for one profile, re-rendering
// the mobileconfig: the SNI is inside the DoH URL, so the profile must
// be installed again. Returns the cert enddate for the command's two
// lines; `onRendered` fires right after the re-render.
export const rotateSni = async (
  ctx: ServerContext,
  acct: string,
  user: string,
  prof: string,
  onRendered?: (enddate: string) => void,
): Promise<{ enddate: string }> => {
  const domain =
    parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  requireStoreUser(ctx, acct, user);

  // the row's sni; an empty value counts as not-found
  const row = readStore(ctx.dataDb, (db) =>
    getProfileRow(db, acct, user, prof),
  );
  const oldSni = row?.sni ?? '';
  if (oldSni === '') {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(acct, user, prof)}`,
    );
  }

  const res = await rotateField(
    ctx,
    acct,
    user,
    prof,
    'sni',
    'rotate-sni',
    oldSni,
    `${randomBytes(8).toString('hex')}.${domain}`,
    { render: true },
  );

  const enddate = res.enddate ?? '';
  onRendered?.(enddate);

  return { enddate };
};

// rotate-download-path — new random download path for one profile.
// No dnsdist check and no profile-name validation; the old
// download dir is removed after a successful re-render.
// `onRendered` fires right after the re-render like rotateSni.
export const rotateDownloadPath = async (
  ctx: ServerContext,
  acct: string,
  user: string,
  prof: string,
  onRendered?: (enddate: string) => void,
): Promise<{ enddate: string }> => {
  requireStoreUser(ctx, acct, user);

  // the row's dl; an empty value counts as not-found
  const row = readStore(ctx.dataDb, (db) =>
    getProfileRow(db, acct, user, prof),
  );
  const oldDl = row?.dl ?? '';
  if (oldDl === '') {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(acct, user, prof)}`,
    );
  }

  const res = await rotateField(
    ctx,
    acct,
    user,
    prof,
    'dl',
    'rotate-download-path',
    oldDl,
    `p-${randomBytes(8).toString('hex')}`,
    { render: true },
  );

  const enddate = res.enddate ?? '';
  onRendered?.(enddate);

  // remove the old download dir — same dl guard as del-profile
  if (isValidDownloadPath(oldDl)) {
    rmSync(join(ctx.profileRoot, oldDl), { force: true, recursive: true });
  }

  return { enddate };
};
