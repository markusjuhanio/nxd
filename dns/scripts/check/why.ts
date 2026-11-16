#!/usr/bin/env node
import type { PiFetch } from '../../../core/pihole/api.ts';
// why.ts — explains a profile's answer for a domain (ports why.sh;
// set -e): own rules and blocklists from the Pi-hole API (only the
// profile's groups), SafeSearch, and the live answer through Caddy and
// dnsdist (DoT).
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { piApi } from '../../../core/pihole/api.ts';
import { piholeQuery } from '../../../core/pihole/db.ts';
import { padRight } from '../../../core/pure/format.ts';
import { validDomain, validName } from '../../../core/pure/validate.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { run } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import {
  luaField,
  parseUsersLua,
  resolveUser,
} from '../../../core/users/users.ts';

const USAGE = 'usage: why <user> <profile> <domain>';

// The search payload why.sh:38 fetches — only the two arrays the four
// pick() selects read (everything else ignored).
interface SearchResult {
  search?: {
    domains?: {
      domain?: unknown;
      enabled?: unknown;
      groups?: unknown;
      kind?: unknown;
      type?: unknown;
    }[];
    gravity?: {
      address?: unknown;
      enabled?: unknown;
      groups?: unknown;
      type?: unknown;
    }[];
  };
}

// why.sh:39-41 — jq select + the awk collector: first 2 joined ", ",
// " (+N-2)" past that, "-" when empty. awk NF skips blank/whitespace-only
// records.
const pick = (items: string[]): string => {
  const kept = items.filter((i) => i.trim() !== '');
  if (kept.length === 0) {
    return '-';
  }
  const s = kept.slice(0, 2).join(', ');
  return kept.length > 2 ? `${s} (+${kept.length - 2})` : s;
};

// jq truthiness: only false and null are falsy (0 and "" are truthy).
const jqTruthy = (v: unknown): boolean => {
  return v !== false && v !== null && v !== undefined;
};

const hasGroup = (groups: unknown, gids: ReadonlySet<number>): boolean => {
  return Array.isArray(groups) && groups.some((g) => gids.has(g as number));
};

// jq "\(...)" interpolation of a JSON value: strings verbatim, null →
// 'null', objects → their JSON text.
const jtext = (v: unknown): string => {
  if (v === null || v === undefined) {
    return 'null';
  }
  if (typeof v === 'object') {
    return JSON.stringify(v);
  }
  if (typeof v === 'string') {
    return v;
  }
  if (
    typeof v === 'number' ||
    typeof v === 'boolean' ||
    typeof v === 'bigint'
  ) {
    return String(v);
  }
  return 'null'; // symbol/function cannot arrive via JSON
};

// why.sh:44-45 — gravity address basename: strip the scheme, split on
// '/', last element when the split produced more than one. jq sub()
// needs a string — a non-string address selects nothing like a '' pick.
const addressBase = (address: unknown): string => {
  const a = (typeof address === 'string' ? address : '').replace(
    /^[a-z]+:\/\//,
    '',
  );
  const parts = a.split('/');
  return parts.length > 1 ? parts[parts.length - 1] : parts[0];
};

// piFetch is the Pi-hole REST client (add-profile.ts deps pattern).
export interface WhyDeps {
  piFetch?: PiFetch;
}

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
  deps: WhyDeps = {},
): Promise<number> => {
  // why.sh:11-12 — ${1:?}/…/:? each arg must be present and non-empty
  if (args.length < 3 || args[0] === '' || args[1] === '' || args[2] === '') {
    io.err.write(`${USAGE}\n`);
    return 1;
  }
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const resolved = resolveUser(parseUsersLua(usersText), args[0]);
  if (!resolved.ok) {
    io.err.write(`${resolved.message}\n`);
    return 1;
  }
  const usr = resolved.user;
  const prof = args[1];
  if (!validName(prof)) {
    io.err.write(`invalid name: ${prof}\n`);
    return 1;
  }
  // why.sh:16-17 — lowercase, strip one trailing dot, then the domain re
  const dom = args[2].toLowerCase().replace(/\.$/, '');
  if (!validDomain(dom)) {
    io.err.write(`invalid domain: ${dom}\n`);
    return 1;
  }
  // why.sh:18-19 — the users.lua row for this user+profile pair
  const row = usersText
    .split('\n')
    .find((l) => l.includes(`user="${usr}", profile="${prof}"`));
  if (row === undefined) {
    io.err.write(`profile not found: ${usr}/${prof}\n`);
    return 1;
  }
  // why.sh:21-22 — ecs minus the /32 suffix must be a bare IPv4
  const ecs = luaField(row, 'ecs');
  const ip = ecs.replace(/\/32$/, '');
  const sni = luaField(row, 'sni');
  if (!/^[0-9.]+$/.test(ip)) {
    io.err.write(`bad ECS address for ${usr}/${prof}\n`);
    return 1;
  }

  // why.sh:26-28 — the profile's Pi-hole groups (no client row → Default)
  const gidRows = await piholeQuery(
    ctx,
    `select cg.group_id from client c join client_by_group cg on cg.client_id=c.id where c.ip='${ip}';`,
    { strict: true },
  );
  let gids = gidRows === '' ? '' : gidRows.split('\n').join(','); // paste -sd,
  let gnames = await piholeQuery(
    ctx,
    `select group_concat(g.name, ', ') from client c join client_by_group cg on cg.client_id=c.id join "group" g on g.id=cg.group_id where c.ip='${ip}';`,
    { strict: true },
  );
  if (gids === '') {
    gids = '0';
    gnames = 'Default';
  }
  const gidSet = new Set(gids.split(',').map(Number));

  // why.sh:31-45 — own rules + blocklists matching the domain, limited
  // to the profile's groups; the API session closes like the EXIT trap.
  const api = piApi(ctx, deps.piFetch ?? fetch);
  let search: SearchResult | null;
  try {
    search = (await api.search(dom)) as SearchResult | null;
  } finally {
    await api.close();
  }
  const domains = search?.search?.domains ?? [];
  const gravity = search?.search?.gravity ?? [];
  const ownAllow = pick(
    domains
      .filter(
        (d) =>
          jqTruthy(d.enabled) &&
          d.type === 'allow' &&
          hasGroup(d.groups, gidSet),
      )
      .map((d) => `${jtext(d.kind)} ${jtext(d.domain)}`),
  );
  const ownDeny = pick(
    domains
      .filter(
        (d) =>
          jqTruthy(d.enabled) &&
          d.type === 'deny' &&
          hasGroup(d.groups, gidSet),
      )
      .map((d) => `${jtext(d.kind)} ${jtext(d.domain)}`),
  );
  const lists = pick(
    gravity
      .filter(
        (g) =>
          jqTruthy(g.enabled) &&
          g.type === 'block' &&
          hasGroup(g.groups, gidSet),
      )
      .map((g) => addressBase(g.address)),
  );
  const listAllow = pick(
    gravity
      .filter(
        (g) =>
          jqTruthy(g.enabled) &&
          g.type === 'allow' &&
          hasGroup(g.groups, gidSet),
      )
      .map((g) => addressBase(g.address)),
  );

  // why.sh:48 — the live DoT answer with the profile's sni (counts as one
  // query in the profile's stats)
  let live: string;
  try {
    const r = await run(
      [
        bin.dig,
        '+tls',
        `+tls-hostname=${sni}`,
        '@127.0.0.1',
        '-p',
        '853',
        '+short',
        '+time=3',
        '+tries=1',
        dom,
        'A',
      ],
      { allowFail: true, runner: ctx.runner, stderr: 'ignore' },
    );
    // tail -n1 then $( ): drop one trailing newline, take the last line
    const s = r.stdout.endsWith('\n') ? r.stdout.slice(0, -1) : r.stdout;
    live = s.split('\n').at(-1) ?? '';
  } catch {
    live = '';
  }

  // why.sh:49-50 — SafeSearch answers come from dnsdist for the kids
  // profile; LIVE must equal one whole address token of safesearch.lua
  let ss = '-';
  if (prof === 'kids' && live !== '') {
    const safeText = readIfExists(ctx.safesearchLua) ?? '';
    const tokens = new Set(
      [...safeText.matchAll(/[0-9a-f.:]+/g)].map((m) => m[0]),
    );
    if (tokens.has(live)) {
      ss = 'yes (answered by dnsdist)';
    }
  }

  // why.sh:52-63 — the answer/reason decision tree verbatim
  let answer: string;
  let reason: string;
  if (live === '') {
    answer = 'no answer';
    reason = 'no address (name does not exist, or the query failed)';
  } else if (ss !== '-') {
    answer = live;
    reason = 'SafeSearch';
  } else if (live === '0.0.0.0') {
    answer = '0.0.0.0 (blocked)';
    if (ownDeny !== '-') {
      reason = 'own deny rule';
    } else if (lists !== '-') {
      reason = 'blocklist';
    } else {
      reason = 'blocked, cause not found in Pi-hole';
    }
  } else {
    answer = live;
    reason =
      ownAllow !== '-' || listAllow !== '-'
        ? 'allowed by an allow rule'
        : 'allowed (no rule matches)';
  }

  // why.sh:65-74 — the row format verbatim
  const rowOut = (label: string, value: string) => {
    io.out.write(`  ${padRight(label, 10)} · ${value}\n`);
  };
  io.out.write(`why ${usr}/${prof} ${dom}\n`);
  rowOut('group', gnames);
  rowOut('own allow', ownAllow);
  rowOut('own deny', ownDeny);
  rowOut('lists', lists);
  if (listAllow !== '-') {
    rowOut('list allow', listAllow);
  }
  rowOut('safesearch', ss);
  rowOut('answer', answer);
  rowOut('reason', reason);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
