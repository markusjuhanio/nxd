#!/usr/bin/env node
// inspect.ts — prints one user's users.cdb records: the per-profile
// data dnsdist will enforce. getInspect collects, this
// renders the blocks; secrets (DoH paths, DoT names) are never shown.
import type { OwnDomainRule, UserRecord } from '../../core/cdb/records.ts';
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { decodeCategoryMask } from '../../core/cdb/records.ts';
import { getInspect } from '../../core/checks/profile.ts';
import { readWhitelistRules } from '../../core/lists/whitelist.ts';
import {
  formatLocalTime,
  formatQpsLimit,
  joinOrDash,
} from '../../core/pure/format.ts';
import { formatOwnDomain } from '../../core/pure/validate.ts';
import {
  createRowWriter,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: inspect <account> <user> [profile]';

const catsText = (mask: number): string => {
  return joinOrDash(decodeCategoryMask(mask), ', ');
};

const qps = (n: number): string =>
  formatQpsLimit(n === 0 ? undefined : String(n));

const ruleKey = (r: OwnDomainRule): string =>
  `${r.below ? 'regex' : 'exact'}:${r.name}`;

const profileBlock = (
  io: CommandStreams,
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
    io.stdout.write(
      `    ${r.action} ${formatOwnDomain(r.below ? 'regex' : 'exact', r.name)}\n`,
    );
  }

  row('account', rec.acct);
  row(
    'limits',
    `user ${qps(rec.userLimit)} · account ${qps(rec.accountLimit)}`,
  );
  row(
    'debug',
    rec.debugUntil === 0
      ? 'off'
      : `until ${formatLocalTime(rec.debugUntil * 1000)}`,
  );
  row('stats', rec.statsOff ? 'off' : 'on');
  row('threats', rec.threatlogOff ? 'off' : 'on');
};

export const main = (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): number => {
  // account and user required, profile optional but non-empty when given
  if (
    args.length < 2 ||
    args.length > 3 ||
    args[0] === '' ||
    args[1] === '' ||
    args[2] === ''
  ) {
    throw new NxdError('usage', USAGE);
  }

  const d = getInspect(ctx, {
    account: args[0],
    profile: args[2],
    user: args[1],
  });
  const wl = readWhitelistRules(ctx);
  const wlKeys = new Set(wl.map(ruleKey));

  const row = createRowWriter(io, 10);
  io.stdout.write(`inspect ${d.user}\n`);
  for (const p of d.profiles) {
    io.stdout.write(`\n${p.profile}\n`);
    if (p.record === null) {
      row('record', 'missing');
      continue;
    }
    profileBlock(io, p.record, row, wlKeys);
  }

  io.stdout.write(`\nwhitelist · ${wl.length} domains\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
