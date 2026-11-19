// core/pihole/own-domains.ts — own-domains.inc ported: resolving a
// <user> <profile> | <user> all | @<account> target (own_args,
// own-domains.inc:24-51), listing a level's rules (own_list,
// own-domains.inc:141-144 + own_show_name :64) and the write side —
// own_add/own_del/own_drop/own_has_groups/own_link_profile/own_ips
// (:66-100,:103-176) used by the domain commands, del-account and
// sync-pihole-clients (S6). Typed since the core/commands split step 3
// (docs/plans/decisions/2026-11-17-core-commands.md): resolveOwnTarget
// takes an OwnTargetSpec and throws NxdError, the write functions take
// the parsed domain and reload the lists themselves.
import type { OwnDomain } from '../pure/validate.ts';
import type { ServerContext } from '../runtime/context.ts';

import { accountRow } from '../accounts/accounts.ts';
import { parseOwnDomain, validName } from '../pure/validate.ts';
import { NxdError } from '../runtime/errors.ts';
import { ExecError } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { requireUser } from '../users/users.ts';
import { piholeExec, piholeQuery } from './db.ts';
import { reloadLists } from './reload.ts';

export type OwnLevel = 'account' | 'profile' | 'user';

export interface OwnTarget {
  acct: string;
  label: string; // "@acct" | "user/profile" | "user (all profiles)"
  level: OwnLevel;
  prof: string;
  usr: string;
}

// The argument pair own_args resolves (own-domains.inc:24-51): either an
// account id or a user id + profile/'all'. Commands build it from argv;
// resolveOwnTarget checks the names and existence.
export type OwnTargetSpec =
  { acct: string } | { profile: string; user: string };

// own_args (own-domains.inc:24-51): same checks in the same order, same
// messages, as NxdError — 'invalid' for bad/ambiguous names,
// 'not-found' for an unknown account, user or profile. The argument-count
// usage checks stay in the commands (they own 'usage').
export const resolveOwnTarget = (
  ctx: ServerContext,
  spec: OwnTargetSpec,
): OwnTarget => {
  const target: OwnTarget = {
    acct: '',
    label: '',
    level: 'user',
    prof: '',
    usr: '',
  };
  if ('acct' in spec) {
    const acct = spec.acct;
    if (!validName(acct)) {
      throw new NxdError('invalid', `invalid name: ${acct}`);
    }
    // own-domains.inc:32 — grep -q 'id="ACCT"'; the store row is the
    // account source since b2-2 (missing store = no row, like the
    // missing-file grep)
    if (accountRow(ctx, acct) === null) {
      throw new NxdError('not-found', `unknown account: ${acct}`);
    }
    target.level = 'account';
    target.acct = acct;
    target.label = `@${acct}`;
    return target;
  }
  const usersText = readIfExists(ctx.usersLua) ?? '';
  // the resolve_user + `grep 'user="USR"'` pair (own-domains.inc:38-40)
  const usr = requireUser(usersText, spec.user);
  const prof = spec.profile;
  if (prof === 'all') {
    target.level = 'user';
    target.label = `${usr} (all profiles)`;
  } else {
    if (!validName(prof)) {
      throw new NxdError('invalid', `invalid name: ${prof}`);
    }
    // own-domains.inc:45 — grep -q 'user="USR", profile="PROF"'
    if (!usersText.includes(`user="${usr}", profile="${prof}"`)) {
      throw new NxdError('not-found', `profile not found: ${usr}/${prof}`);
    }
    target.level = 'profile';
    target.label = `${usr}/${prof}`;
  }
  target.usr = usr;
  target.prof = prof;
  return target;
};

// own_parse (own-domains.inc:53-61) as a typed check: the domain argument
// every write command takes, 'invalid' when it does not parse.
export const requireOwnDomain = (raw: string): OwnDomain => {
  const d = parseOwnDomain(raw);
  if (d === null) {
    throw new NxdError('invalid', `invalid domain: ${raw}`);
  }
  return d;
};

// own_groups (own-domains.inc:82-88) — the SQL IN list for the level.
const ownGroups = (t: OwnTarget): string => {
  switch (t.level) {
    case 'account':
      return `'aa_${t.acct}', 'ad_${t.acct}'`;
    case 'profile':
      return `'p_${t.usr}_${t.prof}'`;
    case 'user':
      return `'ua_${t.usr}', 'ud_${t.usr}'`;
  }
};

// own_list (own-domains.inc:141-144): the level's allow/deny rows, "action
// domain" lines after the |→space and own_show_name transforms. NOT strict:
// the bash pipeline `own_db … | sed … | own_show_name` has no pipefail, so
// its exit status is the last stage's — a failing own_db still yields ""
// and the callers print `· 0` / `  none` sections and exit 0.
export const listOwnDomains = async (
  ctx: ServerContext,
  t: OwnTarget,
): Promise<string[]> => {
  const sql =
    "select case when d.type in (0, 2) then 'allow' else 'deny' end, d.domain " +
    'from domainlist d join domainlist_by_group dg on dg.domainlist_id = d.id ' +
    'join "group" g on g.id = dg.group_id ' +
    `where g.name in (${ownGroups(t)}) group by d.id order by d.type % 2, d.domain;`;
  const out = await piholeQuery(ctx, sql, { bail: true });
  return (
    out
      .split('\n')
      .filter((l) => l !== '')
      // own-domains.inc:143 — sed 's/|/ /' (first separator only) then
      // own_show_name
      .map((l) => ownShowName(l.replace('|', ' ')))
  );
};

// own_show_name (own-domains.inc:64): sed -E
// 's/ (\\\.|\^)(.*)\$$/ *.\1/; s/\\\././g' — regex-kind rows stored as
// "(\\.|^)name$" print as "*.name"; escaped dots unescape everywhere.
// The marker is matched literally (indexOf) to keep the escaping obvious.
const OWN_RE_MARK = ' (\\.|^)';

const ownShowName = (line: string): string => {
  const i = line.indexOf(OWN_RE_MARK);
  let shown = line;
  if (i >= 0) {
    const rest = line.slice(i + OWN_RE_MARK.length);
    // sed (.*)\$$ : everything up to a literal '$' at end of line
    if (rest.endsWith('$')) {
      shown = `${line.slice(0, i)} *.${rest.slice(0, -1)}`;
    }
  }
  return shown.replace(/\\\./g, '.');
};

// ---------- write side (own-domains.inc:66-176) ----------

export type OwnAction = 'allow' | 'deny';

// own-domains.inc:17 — OWN_MAX
const OWN_MAX = 200;

// own_type (own-domains.inc:66-70) — Pi-hole types: 0 exact allow,
// 1 exact deny, 2 regex allow, 3 regex deny.
const OWN_TYPES: Record<`${OwnAction}/${OwnDomain['kind']}`, number> = {
  'allow/exact': 0,
  'allow/regex': 2,
  'deny/exact': 1,
  'deny/regex': 3,
};

// own_group (own-domains.inc:73-79) — profile level shares ONE group for
// both actions; user/account split allow (ua_/aa_) from deny (ud_/ad_).
const ownGroup = (t: OwnTarget, action: OwnAction): string => {
  switch (t.level) {
    case 'account':
      return action === 'allow' ? `aa_${t.acct}` : `ad_${t.acct}`;
    case 'profile':
      return `p_${t.usr}_${t.prof}`;
    case 'user':
      return action === 'allow' ? `ua_${t.usr}` : `ud_${t.usr}`;
  }
};

// own_ips (own-domains.inc:91-100): the level's client ECS addresses as an
// SQL IN list. The row filter is the same substring grep own_args uses;
// allow at user/account level keeps only default/ads rows
// (grep -E 'profile="(default|ads)"'). Every ecs="…" match on a kept line
// contributes (grep -oP prints all of them), each quoted and comma-joined
// with no space; '' → callers emit IN ('') via ${ips:-''}.
export const ownIps = (
  ctx: ServerContext,
  t: OwnTarget,
  action: OwnAction,
): string => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  let rows: string[];
  switch (t.level) {
    case 'account':
      rows = usersText
        .split('\n')
        .filter((l) => l.includes(`acct="${t.acct}"`));
      break;
    case 'profile':
      rows = usersText
        .split('\n')
        .filter((l) => l.includes(`user="${t.usr}", profile="${t.prof}"`));
      break;
    case 'user':
      rows = usersText.split('\n').filter((l) => l.includes(`user="${t.usr}"`));
      break;
  }
  if (action === 'allow' && t.level !== 'profile') {
    rows = rows.filter(
      (l) => l.includes('profile="default"') || l.includes('profile="ads"'),
    );
  }
  const ips: string[] = [];
  for (const row of rows) {
    for (const m of row.matchAll(/ecs="([0-9.]+)/g)) {
      ips.push(`'${m[1]}'`);
    }
  }
  return ips.join(',');
};

// own_add + the callers' `pihole reloadlists` (own-domains.inc:103-122
// and allow-domain.sh:17-18 / deny-domain.sh:11-12). own_db is -bail and
// own_add runs under the callers' set -e → both queries strict
// (ExecError propagates with the child's exit code); the rule cap is
// 'limit'.
export const addOwnDomain = async (
  ctx: ServerContext,
  t: OwnTarget,
  action: OwnAction,
  dom: OwnDomain,
): Promise<void> => {
  const type = OWN_TYPES[`${action}/${dom.kind}`];
  const group = ownGroup(t, action);
  const ips = ownIps(ctx, t, action);
  const n = Number(
    await piholeQuery(
      ctx,
      `select count(*) from domainlist_by_group dg join "group" g on g.id = dg.group_id where g.name = '${group}';`,
      { bail: true, strict: true },
    ),
  );
  // own-domains.inc:107 — [ "$n" -lt 200 ] || limit message; a
  // non-numeric count errors the [ ] test the same way
  if (!(n < OWN_MAX)) {
    throw new NxdError(
      'limit',
      `rule limit reached (${OWN_MAX}) for ${t.label}`,
    );
  }
  const ipList = ips === '' ? "''" : ips;
  await piholeExec(
    ctx,
    `BEGIN;
INSERT OR IGNORE INTO "group" (name, enabled, description) VALUES ('${group}', 1, 'own domains: ${t.label}');
INSERT OR IGNORE INTO client_by_group (client_id, group_id)
  SELECT c.id, g.id FROM client c, "group" g WHERE c.ip IN (${ipList}) AND g.name = '${group}';
INSERT INTO domainlist (type, domain, enabled, comment)
  SELECT ${type}, '${dom.pattern}', 1, 'own'
  WHERE NOT EXISTS (SELECT 1 FROM domainlist WHERE type = ${type} AND domain = '${dom.pattern}');
DELETE FROM domainlist_by_group WHERE group_id = 0
  AND domainlist_id IN (SELECT id FROM domainlist WHERE type = ${type} AND domain = '${dom.pattern}' AND comment = 'own');
INSERT OR IGNORE INTO domainlist_by_group (domainlist_id, group_id)
  SELECT d.id, g.id FROM domainlist d, "group" g WHERE d.type = ${type} AND d.domain = '${dom.pattern}' AND g.name = '${group}';
COMMIT;
`,
    { bail: true, strict: true },
  );
  await reloadLists(ctx);
};

// own_del + the caller's conditional `pihole reloadlists`
// (own-domains.inc:125-138, del-domain.sh:10-14) — false when the level
// has no matching rule. The delete internals run in bash's `||` context
// WITHOUT set -e: both queries are non-strict, and a failing delete
// transaction reads as "no rule" exactly like bash's own_del || …; the
// reload runs only on success and its ExecError propagates like set -e.
export const deleteOwnDomain = async (
  ctx: ServerContext,
  t: OwnTarget,
  dom: OwnDomain,
): Promise<boolean> => {
  let removed = false;
  try {
    const gs = ownGroups(t);
    const n = Number(
      await piholeQuery(
        ctx,
        `select count(*) from domainlist_by_group dg join "group" g on g.id = dg.group_id join domainlist d on d.id = dg.domainlist_id where g.name in (${gs}) and d.domain = '${dom.pattern}';`,
        { bail: true },
      ),
    );
    if (n > 0) {
      const r = await piholeExec(
        ctx,
        `BEGIN;
DELETE FROM domainlist_by_group
  WHERE group_id IN (SELECT id FROM "group" WHERE name IN (${gs}))
  AND domainlist_id IN (SELECT id FROM domainlist WHERE domain = '${dom.pattern}');
DELETE FROM domainlist WHERE comment = 'own' AND id NOT IN (SELECT domainlist_id FROM domainlist_by_group);
COMMIT;
`,
        { bail: true },
      );
      removed = r.code === 0;
    }
  } catch (err) {
    // a spawn-level own_db failure reads as "no rule" like bash's 127
    if (err instanceof ExecError) {
      return false;
    }
    throw err;
  }
  if (!removed) {
    return false;
  }
  await reloadLists(ctx);
  return true;
};

// own_has_groups (own-domains.inc:161-163) — used in `if` conditions →
// non-strict; a failed/empty count reads as "no groups".
export const ownHasGroups = async (
  ctx: ServerContext,
  t: OwnTarget,
): Promise<boolean> => {
  try {
    const n = Number(
      await piholeQuery(
        ctx,
        `select count(*) from "group" where name in (${ownGroups(t)});`,
        { bail: true },
      ),
    );
    return n > 0;
  } catch (err) {
    // a spawn-level own_db failure reads as "no groups" like bash's ''
    if (err instanceof ExecError) {
      return false;
    }
    throw err;
  }
};

// own_drop (own-domains.inc:147-158) — removes the level's groups, their
// links and unused own rows. Callers run `own_drop && pihole reloadlists`:
// a failure must propagate as non-zero so the reload is skipped and the
// child's exit code survives → strict.
export const ownDrop = async (
  ctx: ServerContext,
  t: OwnTarget,
): Promise<void> => {
  const gs = ownGroups(t);
  await piholeExec(
    ctx,
    `BEGIN;
DELETE FROM domainlist_by_group WHERE group_id IN (SELECT id FROM "group" WHERE name IN (${gs}));
DELETE FROM client_by_group WHERE group_id IN (SELECT id FROM "group" WHERE name IN (${gs}));
DELETE FROM domainlist WHERE comment = 'own' AND id NOT IN (SELECT domainlist_id FROM domainlist_by_group);
DELETE FROM "group" WHERE name IN (${gs});
COMMIT;
`,
    { bail: true, strict: true },
  );
};

// own_link_profile (own-domains.inc:167-176) — links the profile's client
// to its existing own groups (profile + user-deny + account-deny always;
// user-allow + account-allow only for default/ads profiles). Returns the
// changes() count; 0 when the users.lua row has no ecs. Bash passes the
// two statements as ONE argv → piholeQuery, strict: add-profile.sh:82
// runs it under set -e, sync-pihole-clients.sh:16 tolerates the throw.
export const ownLinkProfile = async (
  ctx: ServerContext,
  usr: string,
  prof: string,
): Promise<number> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const row =
    usersText
      .split('\n')
      .find((l) => l.includes(`user="${usr}", profile="${prof}"`)) ?? '';
  const ip = /ecs="([0-9.]+)/.exec(row)?.[1] ?? '';
  if (ip === '') {
    return 0;
  }
  const acct = /acct="([^"]+)"/.exec(row)?.[1] ?? '';
  let gs = `'p_${usr}_${prof}', 'ud_${usr}', 'ad_${acct}'`;
  if (prof === 'default' || prof === 'ads') {
    gs += `, 'ua_${usr}', 'aa_${acct}'`;
  }
  const out = await piholeQuery(
    ctx,
    `INSERT OR IGNORE INTO client_by_group (client_id, group_id) SELECT c.id, g.id FROM client c, "group" g WHERE c.ip = '${ip}' AND g.name IN (${gs}); SELECT changes();`,
    { bail: true, strict: true },
  );
  return Number(out);
};
