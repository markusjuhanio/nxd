#!/usr/bin/env node
// why.ts — explains a profile's answer for a domain; getWhy collects,
// this prints the rows. `categories`/`lists` are the bundle's
// blocklist categories, `sources` their downloaded list URLs,
// `reason` its decision.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getWhy } from '../../core/checks/domain.ts';
import {
  createRowWriter,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: why <account> <user> <profile> <domain>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // each arg must be present and non-empty
  if (
    args.length < 4 ||
    args[0] === '' ||
    args[1] === '' ||
    args[2] === '' ||
    args[3] === ''
  ) {
    throw new NxdError('usage', USAGE);
  }
  const d = await getWhy(ctx, {
    account: args[0],
    domain: args[3],
    profile: args[2],
    user: args[1],
  });
  // answer stays the live result; reason states the
  // bundle's decision (allow → deny → blocklist → allowed), so a
  // bundle/live disagreement shows as answer and reason contradicting
  // each other. SafeSearch still wins for kids: dnsdist answers before
  // any blocking.
  let answer: string;
  let reason: string;
  if (d.liveAnswer === '') {
    answer = 'no answer';
    reason = 'no address (name does not exist, or the query failed)';
  } else if (d.safeSearch) {
    answer = d.liveAnswer;
    reason = 'SafeSearch';
  } else {
    answer = d.liveAnswer === '0.0.0.0' ? '0.0.0.0 (blocked)' : d.liveAnswer;
    // the decision in precedence order: own allow beats own deny beats
    // the blocklist beats the default allow
    if (d.ownAllow !== '-') {
      reason = 'own allow rule';
    } else if (d.ownDeny !== '-') {
      reason = 'own deny rule';
    } else if (d.lists !== '-') {
      reason = 'blocklist';
    } else {
      reason = 'allowed (no rule matches)';
    }
  }

  const row = createRowWriter(io, 10);
  io.stdout.write(`why ${d.user}/${d.profile} ${d.domain}\n`);
  row('categories', d.categories);
  row('own allow', d.ownAllow);
  row('own deny', d.ownDeny);
  row('lists', d.lists);
  row('list urls', d.sources.length === 0 ? '-' : String(d.sources.length));
  for (const source of d.sources) {
    io.stdout.write(`    ${source.category} · ${source.url}\n`);
  }
  row('safesearch', d.safeSearch ? 'yes (answered by dnsdist)' : '-');
  row('answer', answer);
  row('reason', reason);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
