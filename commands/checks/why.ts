#!/usr/bin/env node
// why.ts — explains a profile's answer for a domain; getWhy collects,
// this prints the rows. `categories`/`lists` are the bundle's
// blocklist categories (roadmap 2b A5), `reason` its decision.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getWhy } from '../../core/checks/why.ts';
import { padRight } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: why <user> <profile> <domain>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // why.sh:11-12 — ${1:?}/…/:? each arg must be present and non-empty
  if (args.length < 3 || args[0] === '' || args[1] === '' || args[2] === '') {
    throw new NxdError('usage', USAGE);
  }
  const d = await getWhy(ctx, {
    domain: args[2],
    profile: args[1],
    user: args[0],
  });
  const row = (label: string, value: string) => {
    io.out.write(`  ${padRight(label, 10)} · ${value}\n`);
  };
  io.out.write(`why ${d.usr}/${d.prof} ${d.dom}\n`);
  row('categories', d.categories);
  row('own allow', d.ownAllow);
  row('own deny', d.ownDeny);
  row('lists', d.lists);
  row('safesearch', d.safesearch);
  row('answer', d.answer);
  row('reason', d.reason);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
