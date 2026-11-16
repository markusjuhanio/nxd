#!/usr/bin/env node
// sync-pihole-clients.ts — recreate the Pi-hole client rows (comment =
// user/profile) for every users.lua row (ports
// sync-pihole-clients.sh; NO set -e): per-row failures are reported and
// skipped, own-domain groups are re-linked, the reload's status is the
// exit status.
import { constants } from 'node:os';

import type { PiFetch } from '../../../core/pihole/api.ts';
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { piApi } from '../../../core/pihole/api.ts';
import { piholeQuery } from '../../../core/pihole/db.ts';
import { ownLinkProfile } from '../../../core/pihole/own-domains.ts';
import { reloadLists } from '../../../core/pihole/reload.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { parseUsersLua } from '../../../core/users/users.ts';

// sync-pihole-clients.sh:13-14 — the filter group is the client's only
// non-own group; plain sqlite3 (no -bail), non-strict $( ) semantics
const groupSql = (ip: string): string =>
  `select g.name from client c join client_by_group cg on cg.client_id=c.id join "group" g on g.id=cg.group_id where c.ip='${ip}' and g.name not glob 'p_*' and g.name not glob 'u[ad]_*' and g.name not glob 'a[ad]_*' limit 1;`;

const errText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

export const syncClients = async (
  ctx: ServerContext,
  io: Io,
  fetchFn: PiFetch = fetch,
): Promise<number> => {
  // sync-pihole-clients.sh:9 — grep 'user=' lines, file order
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const rows = parseUsersLua(usersText);
  const api = piApi(ctx, fetchFn);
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
      // :15 — `$P add … && echo`: a failure skips only the echo
      try {
        await api.addClient(ip, group, `${row.user}/${row.profile}`);
        io.out.write(`named ${row.user}/${row.profile} (${ip})\n`);
      } catch (err) {
        io.err.write(`${errText(err)}\n`);
      }
      // :16 — own_link_profile runs unconditionally; its stdout is
      // /dev/null'd in bash, sqlite stderr still surfaces
      try {
        await ownLinkProfile(ctx, row.user, row.profile);
      } catch (err) {
        io.err.write(`${errText(err)}\n`);
      }
    }
  } finally {
    // the per-invocation trap 'curl … DELETE /auth' EXIT collapses to
    // one logout for the shared session
    await api.close();
  }
  // :18 — `pihole reloadlists >/dev/null` is the last command: its
  // status is the script's exit status (no set -e to catch it)
  try {
    await reloadLists(ctx);
  } catch (err) {
    if (err instanceof ExecError) {
      return (
        err.code ??
        (err.signal === null ? 1 : 128 + constants.signals[err.signal])
      );
    }
    throw err;
  }
  return 0;
};

export const main = (ctx: ServerContext, _args: string[], io: Io) =>
  syncClients(ctx, io);

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
