#!/usr/bin/env node
// bundle-build.ts — rebuild the dnsdist cdb bundle by hand:
// blocklist.cdb from the downloaded lists, users.cdb and config.cdb
// from the store land as the next /var/lib/nxd/bundle/v<n>/ and
// `current` flips to it — or `bundle: unchanged` when the inputs are
// byte-identical. The cron lists-update and every store write already
// keep the bundle fresh; this is the manual path.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  blocklistSummary,
  formatBundleStatus,
} from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { publishFullCdbBundle } from '../../core/store/publish.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): Promise<number> => {
  const r = await publishFullCdbBundle(ctx);

  io.stdout.write(`${blocklistSummary(r.blocklist)}\n`);
  io.stdout.write(`users.cdb: ${r.users.keys} keys\n`);
  io.stdout.write(`config.cdb: ${r.config.keys} keys\n`);
  io.stdout.write(
    `bundle: ${formatBundleStatus(r.result.status, r.result.version)}\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
