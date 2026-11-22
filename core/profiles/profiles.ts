// core/profiles/profiles.ts — profile record reads: the typed data behind
// show-profile's install view (core/commands split, step 1; profile logic
// lives in core/profiles/ per the decision's naming rules).
import type { ServerContext } from '../runtime/context.ts';

import { dohUrl } from '../pure/doh.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { resolveStoreUser, storeProfileRow } from '../users/users.ts';

export interface ProfileInstall {
  account: string;
  dlPath: string; // dl= field — the mobileconfig download path element
  dohUrl: string; // https://<sni>:8443/dns-query — sni= is the credential
  domain: string; // DOMAIN from config.env
  dotName: string; // sni= field
  profile: string;
  user: string;
}

// show-profile.sh's data: the resolved <user>/<profile> row's fields
// plus the domain (the Pi-hole group of the row's ECS ip is gone since
// C2-1, the ECS address itself since C2-2). 'profile not found' also
// covers an unknown user (the bash row grep).
export const getProfile = (
  ctx: ServerContext,
  userArg: string,
  profArg: string,
): ProfileInstall => {
  // show-profile.sh:2 — . config.env; export DOMAIN (only DOMAIN is used)
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const usr = resolveStoreUser(ctx, userArg);
  // show-profile.sh:10 — the user+profile row (store since b3-1)
  const row = storeProfileRow(ctx, usr, profArg);
  if (row === null) {
    throw new NxdError('not-found', `profile not found: ${usr}/${profArg}`);
  }
  return {
    account: row.acct,
    dlPath: row.dl,
    dohUrl: dohUrl(row.sni),
    domain,
    dotName: row.sni,
    profile: profArg,
    user: usr,
  };
};
