#!/usr/bin/env node
// build-public-page.ts — build the public info page for a user (logic in
// core/system/build-public-page.ts): default user nxd_public; prints the
// publish hint, or the live-update line when the page is on.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { buildPublicPage } from '../../core/system/build-public-page.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // build-public-page.sh:6 — USR=${1:-nxd_public} (extra args ignored)
  const r = await buildPublicPage(ctx, args[0] || 'nxd_public');
  io.out.write(
    r.live
      ? `built and updated the live page: https://${r.domain}/\n`
      : 'built. publish with: public-page on\n',
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
