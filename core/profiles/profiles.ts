// core/profiles/profiles.ts — profile record reads: the typed data behind
// show-profile's install view (core/commands split, step 1; profile logic
// lives in core/profiles/ per the decision's naming rules).
import type { ServerContext } from '../runtime/context.ts';

import { clientGroups } from '../pihole/db.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import {
  firstProfileRowLine,
  luaField,
  parseUsersLua,
  resolveUser,
} from '../users/users.ts';

export interface ProfileInstall {
  account: string;
  dlPath: string; // dl= field — the mobileconfig download path element
  dohPath: string; // path= field, leading slash kept
  domain: string; // DOMAIN from config.env
  dotName: string; // sni= field
  ecs: string;
  group: string; // Pi-hole group; '' from the db becomes 'Default'
  profile: string;
  user: string;
}

// show-profile.sh's data: the resolved <user>/<profile> row's fields plus
// the domain and the Pi-hole group of the row's ECS ip ('Default' when the
// db returns ''; a failed query throws — who-ecs got the same at step 0).
// 'profile not found' also covers an unknown user (the bash row grep).
export const getProfile = async (
  ctx: ServerContext,
  userArg: string,
  profArg: string,
): Promise<ProfileInstall> => {
  // show-profile.sh:2 — . config.env; export DOMAIN (only DOMAIN is used)
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const text = readIfExists(ctx.usersLua) ?? '';
  const r = resolveUser(parseUsersLua(text), userArg);
  if (!r.ok) {
    throw new NxdError('invalid', r.message);
  }
  const usr = r.user;
  // show-profile.sh:10 — grep 'user="USR", profile="PROF"'
  const row = firstProfileRowLine(text, usr, profArg);
  if (row === null) {
    throw new NxdError('not-found', `profile not found: ${usr}/${profArg}`);
  }
  const ecs = luaField(row, 'ecs');
  const ip = ecs.split('/')[0]; // show-profile.sh:18 — cut -d/ -f1
  const grp = await clientGroups(ctx, ip, { strict: true });
  return {
    account: luaField(row, 'acct'),
    dlPath: luaField(row, 'dl'),
    dohPath: luaField(row, 'path'),
    domain,
    dotName: luaField(row, 'sni'),
    ecs,
    group: grp === '' ? 'Default' : grp,
    profile: profArg,
    user: usr,
  };
};
