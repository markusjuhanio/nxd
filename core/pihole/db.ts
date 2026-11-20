// core/pihole/db.ts — pihole-FTL sqlite3 queries against gravity.db.
// Every caller's argv mirrors its bash line exactly (flags differ per call
// site: the own-domains.inc:18 own_db adds -bail, the group lookups in
// show-user.sh:19 / show-profile.sh:19 / who-ecs.sh:15 do not).
import type { ServerContext } from '../runtime/context.ts';
import type { RunResult } from '../runtime/exec.ts';

import { bin } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';

// The shared hex-armored row protocol (moved out of own-import.ts at
// roadmap 2b A3 — one wire format, two users: own-import's domainlist
// queries and lists-import's adlist queries). Each row is ONE
// expression — the fields joined by char(31), wrapped in hex().
// char(31) cannot appear in a domain, group name or comment, so '|'
// inside a regex or comment can never shift the fields the way the
// default -list separator would. But the sqlite3 CLI prints control
// characters in caret notation (^_) — a bare char(31) separator would
// never reach the parser — so hex() carries each row as printable
// text and it is decoded back before splitting (hex output itself
// can never contain '\n', so one output line is one row).
export const SEP = '\x1f';

// one output line → the char(31)-joined row text; a malformed line
// decodes to truncated bytes and falls into a skip counter in the
// importer
export const unhex = (line: string): string => {
  return Buffer.from(line, 'hex').toString('utf8');
};

export interface PiholeQueryOpts {
  bail?: boolean; // own_db variant: -bail (own-domains.inc:18)
  strict?: boolean; // set -e callers: non-zero exit throws ExecError;
  // default mirrors `$(...)` command substitution — stdout is returned
  // even on failure (partial output included), stderr passes through.
}

export const piholeQuery = async (
  ctx: ServerContext,
  sql: string,
  opts: PiholeQueryOpts = {},
): Promise<string> => {
  const argv = [bin.piholeFtl, 'sqlite3', '-noheader', '-list'];
  if (opts.bail === true) {
    argv.push('-bail');
  }
  argv.push('-cmd', '.timeout 10000', ctx.gravityDb, sql);
  const r = await run(argv, {
    allowFail: opts.strict !== true,
    runner: ctx.runner,
  });
  // bash $(...) strips trailing newlines
  return r.stdout.replace(/\n+$/, '');
};

// The own_db <<SQL heredoc form (own-domains.inc:18 + the transaction
// call sites like :108,:130,:150): same argv as piholeQuery minus the
// sql argument — the statement text goes to the child's stdin, then EOF.
// Returns the full RunResult: own_del inspects the exit code itself.
export const piholeExec = async (
  ctx: ServerContext,
  sql: string,
  opts: PiholeQueryOpts = {},
): Promise<RunResult> => {
  const argv = [bin.piholeFtl, 'sqlite3', '-noheader', '-list'];
  if (opts.bail === true) {
    argv.push('-bail');
  }
  argv.push('-cmd', '.timeout 10000', ctx.gravityDb);
  return run(argv, {
    allowFail: opts.strict !== true,
    input: sql,
    runner: ctx.runner,
  });
};

// The Pi-hole client group lookup shared by show-user.sh:19-20,
// show-profile.sh:19 and who-ecs.sh:15 — group_concat of the client row's
// groups, "" when the client or its groups are absent (${GRP:-Default}).
export const clientGroups = async (
  ctx: ServerContext,
  ip: string,
  opts: PiholeQueryOpts = {},
): Promise<string> => {
  return piholeQuery(
    ctx,
    'select group_concat(g.name) from client c join client_by_group cg on cg.client_id=c.id join "group" g on g.id=cg.group_id ' +
      `where c.ip='${ip}';`,
    opts,
  );
};
