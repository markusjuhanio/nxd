// core/pihole/own-domains.ts — read side of own-domains.inc: resolving a
// <user> <profile> | <user> all | @<account> target (own_args,
// own-domains.inc:24-51) and listing a level's rules (own_list,
// own-domains.inc:141-144 + own_show_name :64). The write functions land
// with the domain commands (S6).
import type { ServerContext } from '../context.ts';
import type { OwnDomain } from '../pure/validate.ts';

import { parseUsersLua, resolveUser } from '../data/users.ts';
import { readIfExists } from '../fsx.ts';
import { parseOwnDomain, validName } from '../pure/validate.ts';
import { piholeQuery } from './db.ts';

export type OwnLevel = 'account' | 'profile' | 'user';

export interface OwnTarget {
  acct: string;
  domain?: OwnDomain; // OWN_DOMAIN/OWN_KIND — the parsed domain arg
  domainArg?: string; // OWN_ARG — the domain as given on the command line
  hasDomain: boolean; // OWN_HAS_DOMAIN
  label: string; // LABEL — "@acct" | "user/profile" | "user (all profiles)"
  level: OwnLevel;
  prof: string;
  usr: string;
}

export type OwnTargetResult =
  { message: string; ok: false } | { ok: true; target: OwnTarget };

// own_args (own-domains.inc:24-51): same checks in the same order, same
// messages. `usage` is the caller's USAGE string printed on argument-count
// errors.
export const resolveOwnTarget = (
  ctx: ServerContext,
  args: string[],
  usage: string,
): OwnTargetResult => {
  if (args.length < 1) {
    return { message: usage, ok: false };
  }
  const target: OwnTarget = {
    acct: '',
    hasDomain: false,
    label: '',
    level: 'user',
    prof: '',
    usr: '',
  };
  let rest: string[];
  if (args[0].startsWith('@')) {
    const acct = args[0].slice(1);
    if (!validName(acct)) {
      return { message: `invalid name: ${acct}`, ok: false };
    }
    const accountsText = readIfExists(ctx.accountsLua) ?? '';
    // own-domains.inc:32 — grep -q 'id="ACCT"' (substring, any line)
    if (!accountsText.includes(`id="${acct}"`)) {
      return { message: `unknown account: ${acct}`, ok: false };
    }
    target.level = 'account';
    target.acct = acct;
    target.label = `@${acct}`;
    rest = args.slice(1);
  } else {
    if (args.length < 2) {
      return { message: usage, ok: false };
    }
    const usersText = readIfExists(ctx.usersLua) ?? '';
    const users = parseUsersLua(usersText);
    const r = resolveUser(users, args[0]);
    if (!r.ok) {
      return { message: r.message, ok: false };
    }
    const usr = r.user;
    const prof = args[1];
    rest = args.slice(2);
    // own-domains.inc:40 — grep -q 'user="USR"'
    if (!usersText.includes(`user="${usr}"`)) {
      return { message: `user not found: ${usr}`, ok: false };
    }
    if (prof === 'all') {
      target.level = 'user';
      target.label = `${usr} (all profiles)`;
    } else {
      if (!validName(prof)) {
        return { message: `invalid name: ${prof}`, ok: false };
      }
      // own-domains.inc:45 — grep -q 'user="USR", profile="PROF"'
      if (!usersText.includes(`user="${usr}", profile="${prof}"`)) {
        return {
          message: `profile not found: ${usr}/${prof}`,
          ok: false,
        };
      }
      target.level = 'profile';
      target.label = `${usr}/${prof}`;
    }
    target.usr = usr;
    target.prof = prof;
  }
  if (rest.length > 1) {
    return { message: usage, ok: false };
  }
  if (rest.length === 1) {
    const d = parseOwnDomain(rest[0]);
    if (d === null) {
      return { message: `invalid domain: ${rest[0]}`, ok: false };
    }
    target.hasDomain = true;
    target.domain = d;
    target.domainArg = rest[0];
  }
  return { ok: true, target };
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
export const ownList = async (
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
// 's/ \(\\\.\|\^\)(.*)\$$/ *.\1/; s/\\\././g' — regex-kind rows stored as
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
