// core/pihole/clients.ts — the Pi-hole client-rows concept: recreating
// the REST /clients rows (comment = user/profile) for every users.lua
// record and re-linking own-domain groups (ports
// sync-pihole-clients.sh; NO set -e). Typed since the core/commands
// split step 3 (docs/plans/decisions/2026-11-17-core-commands.md):
// per-row outcomes go through the onNamed/onError hooks (the
// onDeleted precedent — core cannot write io), row failures now count
// and surface as NxdError('failed') instead of stderr-only lines
// (hidden error #7), and reloadLists' ExecError keeps the child's exit
// code like the script's last command.
import type { ServerContext } from '../runtime/context.ts';

import { errText, NxdError } from '../runtime/errors.ts';
import { ExecError } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { parseUsersLua } from '../users/users.ts';
import { piApi } from './api.ts';
import { piholeQuery } from './db.ts';
import { ownLinkProfile } from './own-domains.ts';
import { reloadLists } from './reload.ts';

// sync-pihole-clients.sh:13-14 — the filter group is the client's only
// non-own group; plain sqlite3 (no -bail), non-strict $( ) semantics
const groupSql = (ip: string): string =>
  `select g.name from client c join client_by_group cg on cg.client_id=c.id join "group" g on g.id=cg.group_id where c.ip='${ip}' and g.name not glob 'p_*' and g.name not glob 'u[ad]_*' and g.name not glob 'a[ad]_*' limit 1;`;

// One successfully synced users.lua row — the data an API caller gets
// back (the command prints `named <user>/<profile> (<ip>)` from it).
export interface SyncedClient {
  group: string;
  ip: string;
  profile: string;
  user: string;
}

export interface SyncClientsOpts {
  onError?: (message: string) => void; // per-row failure text
  onNamed?: (client: SyncedClient) => void; // per successful addClient
}

export const syncClients = async (
  ctx: ServerContext,
  opts: SyncClientsOpts = {},
): Promise<SyncedClient[]> => {
  // sync-pihole-clients.sh:9 — grep 'user=' lines, file order
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const rows = parseUsersLua(usersText);
  const api = piApi(ctx, ctx.piFetch);
  const synced: SyncedClient[] = [];
  let failed = 0;
  try {
    for (const row of rows) {
      // :11 — get ecs | cut -d/ -f1
      const ip = row.ecs.split('/')[0];
      // :13-14 — the SQL only runs for a plausible ip (input validated
      // before SQL); an invalid ip reads as "no group" like bash's
      // empty result, then addClient rejects it 'bad ip' itself. A
      // spawn-level failure also reads as '' — bash's $( ) has no
      // set -e, so the row continues with group Default
      let grp = '';
      if (/^[0-9.]+$/.test(ip)) {
        try {
          grp = await piholeQuery(ctx, groupSql(ip));
        } catch (err) {
          if (!(err instanceof ExecError)) {
            throw err;
          }
        }
      }
      const group = grp === '' ? 'Default' : grp; // :15 ${GRP:-Default}
      // :15 — `$P add … && echo`: a failure skips only the echo; the row
      // counts as failed (hidden error #7) but the loop continues
      let rowFailed = false;
      try {
        await api.addClient(ip, group, `${row.user}/${row.profile}`);
        const client = {
          group,
          ip,
          profile: row.profile,
          user: row.user,
        };
        synced.push(client);
        opts.onNamed?.(client);
      } catch (err) {
        rowFailed = true;
        opts.onError?.(errText(err));
      }
      // :16 — own_link_profile runs unconditionally; its stdout is
      // /dev/null'd in bash, sqlite stderr still surfaces
      try {
        await ownLinkProfile(ctx, row.user, row.profile);
      } catch (err) {
        rowFailed = true;
        opts.onError?.(errText(err));
      }
      if (rowFailed) {
        failed++;
      }
    }
  } finally {
    // the per-invocation trap 'curl … DELETE /auth' EXIT collapses to
    // one logout for the shared session
    await api.close();
  }
  // :18 — `pihole reloadlists >/dev/null` is the last command: its
  // status is the script's exit status. A reload failure keeps the
  // child's exit code via ExecError and wins over the row summary.
  await reloadLists(ctx);
  if (failed > 0) {
    throw new NxdError('failed', `${failed} of ${rows.length} clients failed`);
  }
  return synced;
};
