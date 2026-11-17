// core/users/ecs.ts — the typed ECS-address owner lookup shared by the
// who-ecs command and (later) the API. Ports who-ecs.sh:6-16; the Pi-hole
// group is queried once for the address (the bash per-row query loop is a
// dropped quirk).
import type { ServerContext } from '../runtime/context.ts';

import { clientGroups } from '../pihole/db.ts';
import { parseEcsAddress } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { parseUsersLua } from './users.ts';

export interface EcsOwner {
  account: string;
  group: string; // Pi-hole group; '' from the db becomes 'Default'
  profile: string;
  user: string;
}

export const findEcsOwners = async (
  ctx: ServerContext,
  address: string,
): Promise<EcsOwner[]> => {
  const ip = parseEcsAddress(address);
  if (ip === null) {
    throw new NxdError(
      'invalid',
      `not an ECS address: ${address.replace(/\/32$/, '')}`,
    );
  }
  const rows = parseUsersLua(readIfExists(ctx.usersLua) ?? '').filter((p) =>
    p.ecs.startsWith(`${ip}/`),
  );
  if (rows.length === 0) {
    throw new NxdError('not-found', `no profile owns ${ip}`);
  }
  const grp = await clientGroups(ctx, ip, { strict: true });
  const group = grp === '' ? 'Default' : grp;
  return rows.map((p) => ({
    account: p.acct,
    group,
    profile: p.profile,
    user: p.user,
  }));
};
