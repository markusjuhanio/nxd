// core/checks/profile.ts — one user's users.cdb records: the
// per-profile data dnsdist will enforce. getInspect resolves the
// (acct, user) pair, takes its profile rows (one when a profile is
// given) and looks each up in the bundle; a profile missing from
// users.cdb reports `record: null` — drift is data here, not an
// error (unlike why, which needs the record to answer).
import type { UserRecord } from '../cdb/records.ts';
import type { ServerContext } from '../runtime/context.ts';

import { openCurrentCdb } from '../cdb/bundle.ts';
import { lookupUserRecord } from '../cdb/decide.ts';
import { profileKey, userKey } from '../pure/format.ts';
import { isValidName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { requireStoreUser, storeProfiles } from '../users/users.ts';

export interface InspectProfile {
  profile: string;
  record: UserRecord | null;
}

export interface InspectData {
  profiles: InspectProfile[];
  user: string; // "acct/user"
}

export const getInspect = (
  ctx: ServerContext,
  spec: { account: string; profile?: string; user: string },
): InspectData => {
  const pair = requireStoreUser(ctx, spec.account, spec.user);
  if (spec.profile !== undefined && !isValidName(spec.profile)) {
    throw new NxdError('invalid', `invalid name: ${spec.profile}`);
  }

  const rows = storeProfiles(ctx, pair.acct, pair.user).filter(
    (r) => spec.profile === undefined || r.profile === spec.profile,
  );
  if (spec.profile !== undefined && rows.length === 0) {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(pair.acct, pair.user, spec.profile)}`,
    );
  }

  const users = openCurrentCdb(ctx, 'users.cdb');
  return {
    profiles: rows.map((row) => {
      const record = lookupUserRecord(users, row);
      return {
        profile: row.profile,
        record,
      };
    }),
    user: userKey(pair.acct, pair.user),
  };
};
