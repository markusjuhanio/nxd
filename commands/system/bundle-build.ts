#!/usr/bin/env node
// bundle-build.ts — rebuild the dnsdist cdb bundle by hand (roadmap
// 2b stage A task A4 + stage C1): blocklist.cdb from the downloaded
// lists, users.cdb and config.cdb from the store land as the next
// /var/lib/nxd/bundle/v<n>/ and `current` flips to it — or
// `bundle: unchanged` when the inputs are byte-identical. The cron
// lists-update and every store write already keep the bundle fresh;
// this is the manual path.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { blocklistSummary } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { bundleBuild } from '../../core/system/bundle-build.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const r = await bundleBuild(ctx);
  io.out.write(`${blocklistSummary(r.blocklist)}\n`);
  io.out.write(`users.cdb: ${r.users.keys} keys\n`);
  io.out.write(`config.cdb: ${r.config.keys} keys\n`);
  io.out.write(
    `bundle: ${r.result.status === 'unchanged' ? 'unchanged' : `v${r.result.version}`}\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
