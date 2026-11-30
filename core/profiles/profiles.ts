// core/profiles/profiles.ts — profile record reads: the typed data
// behind show-profile's install view.
import type { ServerContext } from '../runtime/context.ts';

import { dohUrl } from '../pure/doh.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { resolveStoreUser, storeProfileRow } from '../users/users.ts';

export interface ProfileInstall {
  account: string;
  dlPath: string; // dl= field — the mobileconfig download path element
  dohUrl: string; // https://<sni>/dns-query — sni= is the credential
  domain: string; // DOMAIN from config.env
  dotName: string; // sni= field
  profile: string;
  user: string;
}

// show-profile's data: the resolved <user>/<profile> row's fields
// plus the domain. 'profile not found' also covers an unknown user.
export const getProfile = (
  ctx: ServerContext,
  userArg: string,
  profArg: string,
): ProfileInstall => {
  // DOMAIN from config.env
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const usr = resolveStoreUser(ctx, userArg);
  // the user+profile row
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
