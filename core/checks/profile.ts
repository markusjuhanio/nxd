// core/checks/profile.ts — one user's users.cdb records per profile.
// getInspect resolves the account/user pair and looks each row up in
// the bundle; a missing record reports `record: null` — data, not an
// error.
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
