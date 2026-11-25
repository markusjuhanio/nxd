#!/usr/bin/env node
// inspect.ts — prints one user's users.cdb records: the per-profile
// data dnsdist will enforce (roadmap 2b A5). getInspect collects, this
// renders the blocks; secrets (DoH paths, DoT names) are never shown.
import type { OwnRule, UserRecord } from '../../core/cdb/records.ts';
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { maskCategories } from '../../core/cdb/records.ts';
import { getInspect } from '../../core/checks/profile.ts';
import { whitelistRules } from '../../core/lists/whitelist.ts';
import { localHm, padRight, qpsText } from '../../core/pure/format.ts';
import { ownDomainShown } from '../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: inspect <user> [profile]';

const catsText = (mask: number): string => {
  const cats = maskCategories(mask);
  return cats.length === 0 ? '-' : cats.join(', ');
};

const qps = (n: number): string => qpsText(n === 0 ? undefined : String(n));

const ruleKey = (r: OwnRule): string =>
  `${r.below ? 'regex' : 'exact'}:${r.name}`;

const profileBlock = (
  io: Io,
  rec: UserRecord,
  row: (l: string, v: string) => void,
  whitelistKeys: ReadonlySet<string>,
): void => {
  row('categories', catsText(rec.categories));
  // whitelist allows merge into ownRules untagged — match on below+name
  const own = rec.ownRules.filter(
    (r) => r.action !== 'allow' || !whitelistKeys.has(ruleKey(r)),
  );
  row('own rules', String(own.length));
  for (const r of own) {
    io.out.write(
      `    ${r.action} ${ownDomainShown(r.below ? 'regex' : 'exact', r.name)}\n`,
    );
  }
  row('account', rec.acct);
  row(
    'limits',
    `user ${qps(rec.userLimit)} · account ${qps(rec.accountLimit)}`,
  );
  row(
    'debug',
    rec.debugUntil === 0 ? 'off' : `until ${localHm(rec.debugUntil * 1000)}`,
  );
  row('stats', rec.statsOff ? 'off' : 'on');
  row('threats', rec.threatlogOff ? 'off' : 'on');
};

export const main = (ctx: ServerContext, args: string[], io: Io): number => {
  // ${1:?} style: user required, profile optional but non-empty when given
  if (args.length < 1 || args.length > 2 || args[0] === '' || args[1] === '') {
    throw new NxdError('usage', USAGE);
  }
  const d = getInspect(ctx, { profile: args[1], user: args[0] });
  const wl = whitelistRules(ctx);
  const wlKeys = new Set(wl.map(ruleKey));
  const row = (label: string, value: string) => {
    io.out.write(`  ${padRight(label, 10)} · ${value}\n`);
  };
  io.out.write(`inspect ${d.user}\n`);
  for (const p of d.profiles) {
    io.out.write(`\n${p.profile}\n`);
    if (p.record === null) {
      row('record', 'missing');
      continue;
    }
    profileBlock(io, p.record, row, wlKeys);
  }
  io.out.write(`\nwhitelist · ${wl.length}\n`);
  for (const r of wl) {
    io.out.write(
      `    allow ${ownDomainShown(r.below ? 'regex' : 'exact', r.name)}\n`,
    );
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
