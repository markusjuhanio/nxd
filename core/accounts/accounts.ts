// core/accounts/accounts.ts — accounts.lua field extraction.
// Rows look like `{ id="x", contact="y", max_users=5, max_profiles=20 },`
// (ab3a165:dns/scripts/users/add-account.sh:30). The bash scripts grep the
// raw text, so these helpers mirror that: substring line matching and
// grep -oP-style "all matches in order" extraction.
import type { ServerContext } from '../runtime/context.ts';

import { limitValue, parseLimitsLua } from '../dnsdist/limits.ts';
import { NxdError } from '../runtime/errors.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { accountRowStats, acctLines, luaField } from '../users/users.ts';

export interface AccountFields {
  contact: string; // all contact="..." values across matching lines, \n-joined
  maxProfiles: string; // all max_profiles=N values, \n-joined
  maxUsers: string; // all max_users=N values, \n-joined
}

// Every `{ id="..."` occurrence in file order — show-accounts.sh:10's
// `grep -oP '\{ id="\K[^"]+'` (duplicates preserved, like the bash loop).
export const accountIds = (text: string): string[] => {
  return [...text.matchAll(/\{ id="([^"]+)"/g)].map((m) => m[1]);
};

// The `row=$(grep "id=\"$ID\"" "$A")` + field greps of show-account.sh:9-14
// and show-accounts.sh:11-14: every line containing id="<id>", fields
// extracted as all matches joined by newline (empty string fields stay ''
// because grep -oP '[^"]+' requires at least one char — mirrored by +).
export const findAccount = (text: string, id: string): AccountFields | null => {
  const lines = text.split('\n').filter((l) => l.includes(`id="${id}"`));
  if (lines.length === 0) {
    return null;
  }
  const grab = (re: RegExp): string[] =>
    lines.flatMap((l) => [...l.matchAll(re)].map((m) => m[1]));
  return {
    contact: grab(/contact="([^"]+)"/g).join('\n'),
    maxProfiles: grab(/max_profiles=([0-9]+)/g).join('\n'),
    maxUsers: grab(/max_users=([0-9]+)/g).join('\n'),
  };
};

// set-quota.sh:20 — sed -i '/id="ACCT"/{s/max_users=[0-9]*/max_users=MU/;
// s/max_profiles=[0-9]*/max_profiles=MP/}': on every line containing
// id="acct", the FIRST max_users=[0-9]* becomes max_users=mu, then the
// first max_profiles=[0-9]* becomes max_profiles=mp ([0-9]* matches empty,
// so a bare 'max_users=' is rewritten too — sed parity).
export const setQuotaLimits = (
  text: string,
  acct: string,
  mu: string,
  mp: string,
): string => {
  const needle = `id="${acct}"`;
  return text
    .split('\n')
    .map((line) => {
      if (!line.includes(needle)) {
        return line;
      }
      return line
        .replace(/max_users=[0-9]*/, `max_users=${mu}`)
        .replace(/max_profiles=[0-9]*/, `max_profiles=${mp}`);
    })
    .join('\n');
};

// add-account.sh:29-30 — sed -i '$d' drops the last line, then printf
// appends the new row and the closing brace. A trailing newline does not
// add a sed record, so "…\n" loses its last real line; an empty file has
// no lines and is unchanged by $d (bug-compatible).
export const appendAccountRow = (
  text: string,
  id: string,
  contact: string,
): string => {
  let body = text;
  if (body.endsWith('\n')) {
    body = body.slice(0, -1);
  }
  const lines = body === '' ? [] : body.split('\n');
  lines.pop(); // $d — the last line
  const kept = lines.length === 0 ? '' : `${lines.join('\n')}\n`;
  return `${kept}{ id="${id}", contact="${contact}", max_users=5, max_profiles=20 },\n}\n`;
};

// ---------- typed read functions (core/commands split, step 1) ----------

export interface AccountSummary {
  account: string;
  contact: string; // as stored (\n-joined on hand-edited multi-rows)
  limit: string | undefined; // the @account shared limit
  maxProfiles: string;
  maxUsers: string;
  profileCount: number;
  userCount: number;
}

// show-accounts.sh's data: one summary per `accountIds` entry in file
// order — quota/contact fields verbatim, counts via accountRowStats.
export const listAccounts = (ctx: ServerContext): AccountSummary[] => {
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  const out: AccountSummary[] = [];
  for (const id of accountIds(accountsText)) {
    const f = findAccount(accountsText, id);
    if (f === null) {
      continue;
    }
    const stats = accountRowStats(usersText, id);
    out.push({
      account: id,
      contact: f.contact,
      limit: limitValue(limits, `@${id}`),
      maxProfiles: f.maxProfiles,
      maxUsers: f.maxUsers,
      profileCount: stats.profiles,
      userCount: stats.users,
    });
  }
  return out;
};

export interface AccountDetails extends AccountSummary {
  rows: {
    ecs: string;
    profile: string;
    user: string;
    userLimit: string | undefined;
  }[];
}

// show-account.sh's data: the account summary plus one row per acctLines
// match (luaField per field, file order). [a-z0-9]+ rejects other id
// shapes; an absent id throws 'not-found'.
export const getAccount = (
  ctx: ServerContext,
  acct: string,
): AccountDetails => {
  // show-account.sh:8 — [[ "$ACCT" =~ ^[a-z0-9]+$ ]]
  if (!/^[a-z0-9]+$/.test(acct)) {
    throw new NxdError('invalid', 'account must be a-z0-9');
  }
  const accountsText = readIfExists(ctx.accountsLua) ?? '';
  const f = findAccount(accountsText, acct);
  if (f === null) {
    throw new NxdError('not-found', `unknown account: ${acct}`);
  }
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const limits = parseLimitsLua(readIfExists(ctx.limitsLua) ?? '');
  const stats = accountRowStats(usersText, acct);
  return {
    account: acct,
    contact: f.contact,
    limit: limitValue(limits, `@${acct}`),
    maxProfiles: f.maxProfiles,
    maxUsers: f.maxUsers,
    profileCount: stats.profiles,
    rows: acctLines(usersText, acct).map((l) => {
      const user = luaField(l, 'user');
      return {
        ecs: luaField(l, 'ecs'),
        profile: luaField(l, 'profile'),
        user,
        userLimit: limitValue(limits, user),
      };
    }),
    userCount: stats.users,
  };
};
