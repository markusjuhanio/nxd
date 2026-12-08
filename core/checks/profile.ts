// core/checks/profile.ts — one user's users.cdb records: the
// per-profile data dnsdist will enforce. getInspect resolves the
// account/user pair, takes its profile rows and looks each up in the
// bundle; a profile missing from users.cdb reports `record: null` —
// a missing record is data here, not an error.
import type { UserRecord } from '../cdb/records.ts';
import type { ServerContext } from '../runtime/context.ts';

import { openCurrentCdb } from '../cdb/bundle.ts';
import { lookupUserRecord } from '../cdb/decide.ts';
import { profileKey, userKey } from '../pure/format.ts';
import { isValidName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readProfiles, requireUser } from '../users/users.ts';

export interface InspectedProfile {
  profile: string;
  record: UserRecord | null;
}

export interface InspectData {
  profiles: InspectedProfile[];
  user: string; // "acct/user"
}

export const getInspect = (
  context: ServerContext,
  spec: { account: string; profile?: string; user: string },
): InspectData => {
  const userPair = requireUser(context, spec.account, spec.user);
  if (spec.profile !== undefined && !isValidName(spec.profile)) {
    throw new NxdError('invalid', `invalid name: ${spec.profile}`);
  }

  const profileRows = readProfiles(
    context,
    userPair.acct,
    userPair.user,
  ).filter(
    (profileRow) =>
      spec.profile === undefined || profileRow.profile === spec.profile,
  );
  if (spec.profile !== undefined && profileRows.length === 0) {
    throw new NxdError(
      'not-found',
      `profile not found: ${profileKey(userPair.acct, userPair.user, spec.profile)}`,
    );
  }

  const usersCdb = openCurrentCdb(context, 'users.cdb');
  return {
    profiles: profileRows.map((row) => {
      const record = lookupUserRecord(usersCdb, row);
      return {
        profile: row.profile,
        record,
      };
    }),
    user: userKey(userPair.acct, userPair.user),
  };
};
