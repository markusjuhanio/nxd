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

import { probeDohHttpStatus } from '../dnsdist/doh.ts';
import { dotQuery } from '../dnsdist/dot.ts';
import {
  deleteUserStatsRows,
  deleteUserThreatLogLines,
} from '../dnsdist/stats.ts';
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
import { writeStore } from '../store/publish.ts';
import { getAccountRow } from '../store/tables/accounts.ts';
import {
  deleteOwnDomainRows,
  type OwnDomainKey,
} from '../store/tables/own-domains.ts';
import {
  deleteProfilelessUserRow,
  deleteProfileRows,
  getProfileRow,
  getUserRow,
  insertProfileRow,
  insertUserRow,
  listProfileRows,
  updateProfileCredentialField,
} from '../store/tables/users.ts';
import { requireUser } from '../users/users.ts';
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

const curlExitCode = (err: NodeJS.ErrnoException): number => {
  const exitCode = CURL_CODES[err.code ?? ''];
  if (exitCode !== undefined) {
    return exitCode;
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
    return await probeDohHttpStatus({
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
      code: curlExitCode(err as NodeJS.ErrnoException),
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
// (account, user) pair is already split; a missing users row is created
// under account. opts.checks is the addUser hook: its quota/duplicate
// checks run inside the same transaction, before the
// duplicate-profile check, so the user-level errors come first.
export const addProfile = async (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
  opts?: { checks?: (db: DatabaseSync) => void },
): Promise<AddedProfile> => {
  const probe = ctx.dependencies.dohProbe ?? dohProbeHttps;
  const sleep = ctx.dependencies.sleep ?? delay;

  // DOMAIN from config.env, used for sni + URLs
  const domain =
    parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';

  // The name charsets are checked here; the duplicate check runs
  // inside the transaction where it cannot race.
  if (!(
    isValidAccountId(account) &&
    isValidUserName(user) &&
    isValidName(profile)
  )) {
    throw new NxdError('invalid', 'use only a-z and 0-9 in names');
  }
  if (profile === 'all') {
    throw new NxdError('invalid', '"all" is reserved (user-level own domains)');
  }
  if (profile === 'none') {
    throw new NxdError('invalid', '"none" is reserved');
  }

  // two random hexes, generated before anything is written
  const sniHost = `${randomBytes(8).toString('hex')}.${domain}`;
  const downloadPath = `p-${randomBytes(8).toString('hex')}`;

  const added = await writeStore(
    ctx,
    (db) => {
      opts?.checks?.(db);

      // duplicate profile
      if (getProfileRow(db, account, user, profile) !== null) {
        throw new NxdError('conflict', `profile ${profile} already exists`);
      }

      // the account exists and the profile quota is not
      // reached; maxProfiles stays verbatim text ('08' keeps its
      // leading zero in the error echo)
      const accountRow = getAccountRow(db, account);
      if (accountRow === null) {
        throw new NxdError('not-found', `unknown account: ${account}`);
      }

      const profileRows = listProfileRows(db, account);
      const profileCount = profileRows.length;
      const maxProfiles = accountRow.maxProfiles;
      const parsedMaxProfiles = parseInt64(maxProfiles);
      if (
        parsedMaxProfiles === null ||
        BigInt(profileCount) >= parsedMaxProfiles
      ) {
        throw new NxdError(
          'limit',
          `profile limit reached for ${account} (${profileCount}/${maxProfiles})`,
        );
      }

      const userRow = getUserRow(db, account, user);
      if (userRow === null) {
        insertUserRow(db, { acct: account, user });
      }

      insertProfileRow(db, {
        acct: account,
        dl: downloadPath,
        profile,
        sni: sniHost,
        statsOff: false,
        threatlogOff: true,
        user,
      });
      return { acct: account, user };
    },
    { audit: `add-profile ${userKey(account, user)} ${profile}` },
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
          deleteProfileRows(db, account, user, profile);
          deleteProfilelessUserRow(db, account, user);
        },
        { audit: `add-profile ${userKey(account, user)} ${profile} rollback` },
      );
    } catch {
      /* best-effort rollback */
    }

    throw new NxdError('failed', 'failed, restoring old files');
  };
  try {
    // sleep 4 (dnsdist picks up the published bundle ~1 s after
    // the store write, inside this wait)
    await sleep(4000);

    // update-profile; a failure is fatal
    await updateProfile(ctx, account, user, profile);
  } catch {
    await rollback();
  }

  // DoH probe against the profile's SNI (the credential);
  // a transport failure surfaces as the curl-mapped exit code
  const httpCode = await probe(sniHost).catch(rollback);

  // DoT probe runs in-process so the sni (the credential) never sits
  // in a child's argv; any error or an empty answer reads as ''.
  let dotAnswer = '';
  try {
    dotAnswer =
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
    dlPath: downloadPath,
    domain,
    dotResult: dotAnswer,
    httpCode,
    profile,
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
export const assertProfileUnbound = (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
): void => {
  const conf = readIfExists(ctx.dnsdistConf) ?? '';
  const alias = `u/${account}/${user}/${profile}`;
  if (new RegExp(`${alias}(?![0-9a-z_/])`).test(conf)) {
    throw new NxdError(
      'conflict',
      `profile ${profileKey(account, user, profile)} is bound in dnsdist.conf`,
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
  account: string,
  user: string,
  profile: string,
): Promise<void> => {
  requireUser(ctx, account, user);
  if (!isValidName(profile)) {
    throw new NxdError('invalid', `invalid name: ${profile}`);
  }

  assertProfileUnbound(ctx, account, user, profile);

  const row = await writeStore(
    ctx,
    (db) => {
      const profileRow = getProfileRow(db, account, user, profile);
      if (profileRow === null) {
        throw new NxdError(
          'not-found',
          `profile not found: ${profileKey(account, user, profile)}`,
        );
      }

      deleteProfileRows(db, account, user, profile);

      // the level's own-domain rows drop in the same commit — a crash
      // cannot leave the rules of a deleted target behind; the
      // user-level rows go only when the users row went too
      const profileOwnKey: OwnDomainKey = {
        acct: account,
        level: 'profile',
        profile,
        user,
      };
      deleteOwnDomainRows(db, profileOwnKey);
      if (deleteProfilelessUserRow(db, account, user) > 0) {
        deleteOwnDomainRows(db, {
          acct: account,
          level: 'user',
          profile: '',
          user,
        });
      }
      return { downloadPath: profileRow.dl };
    },
    { audit: `del-profile ${profileKey(account, user, profile)}` },
  );
  const { downloadPath } = row;

  // the download dir and the uuid state file. The dl value is
  // guarded: an empty or crafted dl in a hand-edited row would delete
  // the profile root itself.
  if (isValidDownloadPath(downloadPath)) {
    rmSync(join(ctx.profileRoot, downloadPath), {
      force: true,
      recursive: true,
    });
  }
  // the uuid state file in both name forms: the pre-split
  // '<account>_<user>-<profile>.uuid' can still sit there when the profile
  // was never re-rendered after the split
  for (const fileName of [
    `${account}-${user}-${profile}.uuid`,
    `${account}_${user}-${profile}.uuid`,
  ]) {
    rmSync(join(ctx.profileStateDir, fileName), {
      force: true,
      recursive: true,
    });
  }

  // stats drop for user/profile (past days' files only)
  deleteUserStatsRows(
    ctx,
    account,
    user,
    ctx.dependencies.nowMilliseconds ?? Date.now(),
    profile,
  );
  deleteUserThreatLogLines(
    ctx,
    account,
    user,
    ctx.dependencies.nowMilliseconds ?? Date.now(),
    profile,
  );
};

// The shared rotate shape (rotate-*): one transaction updates the
// field only while it still equals the caller's expected-old value — a
// secret that already rotated fails 'conflict'. The mobileconfig
// re-render stays with the callers (rotate-download-path also removes
// the old profile dir after it).
const rotateCredentialField = async (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
  field: 'dl' | 'sni',
  audit: string,
  oldValue: string,
  newValue: string,
  opts: { render: boolean },
): Promise<{ certificateEndDate: string | null }> => {
  requireUser(ctx, account, user);

  await writeStore(
    ctx,
    (db) => {
      if (
        updateProfileCredentialField(
          db,
          account,
          user,
          profile,
          field,
          oldValue,
          newValue,
        ) === 0
      ) {
        if (getProfileRow(db, account, user, profile) === null) {
          throw new NxdError(
            'not-found',
            `profile not found: ${profileKey(account, user, profile)}`,
          );
        }
        throw new NxdError(
          'conflict',
          `profile ${profileKey(account, user, profile)} changed since it was read`,
        );
      }
      return userKey(account, user);
    },
    { audit: `${audit} ${profileKey(account, user, profile)}` },
  );

  let certificateEndDate: string | null = null;
  if (opts.render) {
    certificateEndDate = (await updateProfile(ctx, account, user, profile))
      .certificateEndDate;
  }

  return { certificateEndDate };
};

// rotate-sni — new random DoH/DoT SNI for one profile, re-rendering
// the mobileconfig: the SNI is inside the DoH URL, so the profile must
// be installed again. Returns the certificate end date for the command's two
// lines; `onRendered` fires right after the re-render.
export const rotateSni = async (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
  onRendered?: (certificateEndDate: string) => void,
): Promise<{ certificateEndDate: string }> => {
  const domain =
    parseEnvironmentFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  requireUser(ctx, account, user);

  // the row's sni; an empty value counts as not-found
  const row = readStore(ctx.dataDb, (db) =>
    getProfileRow(db, account, user, profile),
  );
  const oldSni = row?.sni ?? '';
  if (oldSni === '') {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(account, user, profile)}`,
    );
  }

  const result = await rotateCredentialField(
    ctx,
    account,
    user,
    profile,
    'sni',
    'rotate-sni',
    oldSni,
    `${randomBytes(8).toString('hex')}.${domain}`,
    { render: true },
  );

  const certificateEndDate = result.certificateEndDate ?? '';
  onRendered?.(certificateEndDate);

  return { certificateEndDate };
};

// rotate-download-path — new random download path for one profile.
// No dnsdist check and no profile-name validation; the old
// download dir is removed after a successful re-render.
// `onRendered` fires right after the re-render like rotateSni.
export const rotateDownloadPath = async (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
  onRendered?: (certificateEndDate: string) => void,
): Promise<{ certificateEndDate: string }> => {
  requireUser(ctx, account, user);

  // the row's dl; an empty value counts as not-found
  const row = readStore(ctx.dataDb, (db) =>
    getProfileRow(db, account, user, profile),
  );
  const oldDownloadPath = row?.dl ?? '';
  if (oldDownloadPath === '') {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(account, user, profile)}`,
    );
  }

  const result = await rotateCredentialField(
    ctx,
    account,
    user,
    profile,
    'dl',
    'rotate-download-path',
    oldDownloadPath,
    `p-${randomBytes(8).toString('hex')}`,
    { render: true },
  );

  const certificateEndDate = result.certificateEndDate ?? '';
  onRendered?.(certificateEndDate);

  // remove the old download dir — same dl guard as del-profile
  if (isValidDownloadPath(oldDownloadPath)) {
    rmSync(join(ctx.profileRoot, oldDownloadPath), {
      force: true,
      recursive: true,
    });
  }

  return { certificateEndDate };
};
