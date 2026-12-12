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
import { DOH_PATH, DOH_PROBE_QUERY } from '../pure/doh.ts';
import { profileKey, userKey } from '../pure/format.ts';
import {
  isValidAccountId,
  isValidDownloadPath,
  isValidName,
  isValidUserName,
  parseInt64,
} from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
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
import { readRequiredDomain, updateProfile } from './mobileconfig.ts';

// the fixed wire query the DoH probe sends (a example.com A lookup)
const PROBE_QUERY = `dns=${DOH_PROBE_QUERY}`;

// the DoH probe through the public endpoint
// (127.0.0.1:443 — Caddy's wildcard route proxies h2 to dnsdist): TCP
// to loopback, SNI and :authority for the profile's DoT name — the
// credential. dnsdist's DoH is HTTP/2-only (h1 gets 505), so this
// goes through the shared node:http2 helper.
const dohProbeHttps = (sni: string): Promise<number> => {
  return probeDohHttpStatus({
    path: `${DOH_PATH}?${PROBE_QUERY}`,
    sni,
    timeoutMs: 10000,
  });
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

export const generateProfileCredentials = (
  domain: string,
): { downloadPath: string; sniHost: string } => {
  return {
    downloadPath: `p-${randomBytes(8).toString('hex')}`,
    sniHost: `${randomBytes(8).toString('hex')}.${domain}`,
  };
};

// checks account existence and profile quota, creates a missing users
// row, and inserts the profile row inside an active writeStore transaction.
export const insertProfileInStore = (
  database: DatabaseSync,
  account: string,
  user: string,
  profile: string,
  credentials: { downloadPath: string; sniHost: string },
): { acct: string; user: string } => {
  // the account exists and the profile quota is not reached;
  // maxProfiles stays verbatim text ('08' keeps its leading zero in the
  // error echo).
  const accountRow = getAccountRow(database, account);
  if (accountRow === null) {
    throw new NxdError('not-found', `unknown account: ${account}`);
  }

  const profileCount = listProfileRows(database, account).length;
  const maxProfiles = accountRow.maxProfiles;
  const parsedMaxProfiles = parseInt64(maxProfiles);
  if (parsedMaxProfiles === null || BigInt(profileCount) >= parsedMaxProfiles) {
    throw new NxdError(
      'limit',
      `profile limit reached for ${account} (${profileCount}/${maxProfiles})`,
    );
  }

  if (getUserRow(database, account, user) === null) {
    insertUserRow(database, { acct: account, user });
  }

  insertProfileRow(database, {
    acct: account,
    dl: credentials.downloadPath,
    profile,
    sni: credentials.sniHost,
    statsOff: false,
    threatlogOff: true,
    user,
  });
  return { acct: account, user };
};

const rollbackAddedProfile = async (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
): Promise<never> => {
  try {
    await writeStore(
      ctx,
      (database) => {
        deleteProfileRows(database, account, user, profile);
        deleteProfilelessUserRow(database, account, user);
      },
      { audit: `add-profile ${userKey(account, user)} ${profile} rollback` },
    );
  } catch {
    // best-effort rollback
  }

  throw new NxdError('failed', 'failed, restoring old files');
};

// the protected region after a profile row commits: sleep 4 s for
// dnsdist bundle pickup, render/sign the mobileconfig, and run the DoH
// probe. any failure deletes the just-written row (and the users row
// when it became profile-less) in a second transaction.
export const provisionAddedProfile = async (
  ctx: ServerContext,
  input: {
    account: string;
    domain: string;
    downloadPath: string;
    profile: string;
    sniHost: string;
    user: string;
  },
): Promise<AddedProfile> => {
  const { account, domain, downloadPath, profile, sniHost, user } = input;
  const probe = ctx.dependencies.dohProbe ?? dohProbeHttps;
  const sleep = ctx.dependencies.sleep ?? delay;

  const rollback = (): Promise<never> =>
    rollbackAddedProfile(ctx, account, user, profile);

  try {
    await sleep(4000);
    await updateProfile(ctx, account, user, profile);
  } catch {
    await rollback();
  }

  const httpCode = await probe(sniHost).catch(rollback);

  let dotAnswer = '';
  try {
    const addresses = await (ctx.dependencies.dotQuery ?? dotQuery)({
      name: 'example.com',
      servername: sniHost,
      timeoutMs: 5000,
    });
    dotAnswer = addresses[0] ?? '';
  } catch {
    // failure-tolerant
  }

  return {
    acct: account,
    dlPath: downloadPath,
    domain,
    dotResult: dotAnswer,
    httpCode,
    profile,
    sniHost,
    user,
  };
};

// add-profile — everything after the command's arg parsing: the DoT
// name and download path, the profiles/users store write +
// bundle publish, the mobileconfig re-render and the probes. the
// (account, user) pair is already split; a missing users row is created
// under account.
export const addProfile = async (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
): Promise<AddedProfile> => {
  // the name charsets are checked here; the duplicate check runs
  // inside the transaction where it cannot race.
  if (
    !isValidAccountId(account) ||
    !isValidUserName(user) ||
    !isValidName(profile)
  ) {
    throw new NxdError('invalid', 'use only a-z and 0-9 in names');
  }
  if (profile === 'all') {
    throw new NxdError('invalid', '"all" is reserved (user-level own domains)');
  }
  if (profile === 'none') {
    throw new NxdError('invalid', '"none" is reserved');
  }

  const domain = readRequiredDomain(ctx);
  const { downloadPath, sniHost } = generateProfileCredentials(domain);

  await writeStore(
    ctx,
    (database) => {
      if (getProfileRow(database, account, user, profile) !== null) {
        throw new NxdError('conflict', `profile ${profile} already exists`);
      }

      return insertProfileInStore(database, account, user, profile, {
        downloadPath,
        sniHost,
      });
    },
    { audit: `add-profile ${userKey(account, user)} ${profile}` },
  );

  return provisionAddedProfile(ctx, {
    account,
    domain,
    downloadPath,
    profile,
    sniHost,
    user,
  });
};

// delete guard for dnsdist.conf binds. when the deployed dnsdist.conf
// binds a profile's `u/<acct>/<user>/<profile>` alias to a plain-DNS
// source range (e.g. the TV box's /32), the profile must not be
// deleted — the bind would outlive the record it resolves. text check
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
// when the users row went too. then mobileconfig dir + uuid state
// removal and the stats rows drop run after commit. the row is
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
    (database) => {
      const profileRow = getProfileRow(database, account, user, profile);
      if (profileRow === null) {
        throw new NxdError(
          'not-found',
          `profile not found: ${profileKey(account, user, profile)}`,
        );
      }

      deleteProfileRows(database, account, user, profile);

      // the level's own-domain rows drop in the same commit — a crash
      // cannot leave the rules of a deleted target behind; the
      // user-level rows go only when the users row went too
      const profileOwnKey: OwnDomainKey = {
        acct: account,
        level: 'profile',
        profile,
        user,
      };
      deleteOwnDomainRows(database, profileOwnKey);
      if (deleteProfilelessUserRow(database, account, user) > 0) {
        deleteOwnDomainRows(database, {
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

  // the download dir and the uuid state file. the dl value is
  // guarded: an empty or crafted dl in a hand-edited row would delete
  // the profile root itself.
  if (isValidDownloadPath(downloadPath)) {
    rmSync(join(ctx.profileRoot, downloadPath), {
      force: true,
      recursive: true,
    });
  }
  // the uuid state file
  rmSync(join(ctx.profileStateDir, `${account}-${user}-${profile}.uuid`), {
    force: true,
    recursive: true,
  });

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

// the shared rotate shape (rotate-*): one transaction updates the
// field only while it still equals the caller's expected-old value — a
// secret that already rotated fails 'conflict'. the mobileconfig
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
): Promise<{ certificateEndDate: string }> => {
  await writeStore(
    ctx,
    (database) => {
      const updated = updateProfileCredentialField(
        database,
        account,
        user,
        profile,
        field,
        oldValue,
        newValue,
      );
      if (updated > 0) {
        return userKey(account, user);
      }

      if (getProfileRow(database, account, user, profile) === null) {
        throw new NxdError(
          'not-found',
          `profile not found: ${profileKey(account, user, profile)}`,
        );
      }
      throw new NxdError(
        'conflict',
        `profile ${profileKey(account, user, profile)} changed since it was read`,
      );
    },
    { audit: `${audit} ${profileKey(account, user, profile)}` },
  );

  return updateProfile(ctx, account, user, profile);
};

// rotate-sni — new random DoH/DoT SNI for one profile, re-rendering
// the mobileconfig: the SNI is inside the DoH URL, so the profile must
// be installed again. returns the certificate end date for the command's two
// lines; `onRendered` fires right after the re-render.
export const rotateSni = async (
  ctx: ServerContext,
  account: string,
  user: string,
  profile: string,
  onRendered?: (certificateEndDate: string) => void,
): Promise<{ certificateEndDate: string }> => {
  requireUser(ctx, account, user);

  // the row's sni; an empty value counts as not-found
  const row = readStore(ctx.dataDb, (database) =>
    getProfileRow(database, account, user, profile),
  );
  const oldSni = row?.sni ?? '';
  if (oldSni === '') {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(account, user, profile)}`,
    );
  }

  const domain = readRequiredDomain(ctx);
  const result = await rotateCredentialField(
    ctx,
    account,
    user,
    profile,
    'sni',
    'rotate-sni',
    oldSni,
    `${randomBytes(8).toString('hex')}.${domain}`,
  );

  onRendered?.(result.certificateEndDate);
  return result;
};

// rotate-download-path — new random download path for one profile.
// no dnsdist check and no profile-name validation; the old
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
  const row = readStore(ctx.dataDb, (database) =>
    getProfileRow(database, account, user, profile),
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
  );

  onRendered?.(result.certificateEndDate);

  // remove the old download dir — same dl guard as del-profile
  if (isValidDownloadPath(oldDownloadPath)) {
    rmSync(join(ctx.profileRoot, oldDownloadPath), {
      force: true,
      recursive: true,
    });
  }

  return result;
};
