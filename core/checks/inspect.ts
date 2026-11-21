// inspect.ts — one user's users.cdb records: the per-profile data
// dnsdist will enforce (roadmap 2b A5). getInspect resolves the user,
// takes its profile rows (one when a profile is given) and looks each
// up in the bundle; a profile missing from users.cdb reports
// `missing` — drift is data here, not an error (unlike why, which
// needs the record to answer).
import type { UserRecord } from '../cdb/records.ts';
import type { ServerContext } from '../runtime/context.ts';

import { currentCdb } from '../cdb/bundle.ts';
import { userRecordFor } from '../cdb/decide.ts';
import { validName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { requireStoreUser, storeProfiles } from '../users/users.ts';

export interface InspectProfile {
  missing: boolean;
  profile: string;
  record: UserRecord | null;
}

export interface InspectData {
  profiles: InspectProfile[];
  user: string;
}

export const getInspect = (
  ctx: ServerContext,
  spec: { profile?: string; user: string },
): InspectData => {
  const usr = requireStoreUser(ctx, spec.user);
  if (spec.profile !== undefined && !validName(spec.profile)) {
    throw new NxdError('invalid', `invalid name: ${spec.profile}`);
  }
  const rows = storeProfiles(ctx, usr).filter(
    (r) => spec.profile === undefined || r.profile === spec.profile,
  );
  if (spec.profile !== undefined && rows.length === 0) {
    throw new NxdError(
      'not-found',
      `profile not found: ${usr}/${spec.profile}`,
    );
  }
  const users = currentCdb(ctx, 'users.cdb');
  return {
    profiles: rows.map((row) => {
      const record = userRecordFor(users, row);
      return {
        missing: record === null,
        profile: row.profile,
        record,
      };
    }),
    user: usr,
  };
};
