#!/usr/bin/env node
// build-public-page.ts — build the public info page for a user (logic in
// core/system/status-page.ts): default user nxd_public; prints the
// publish hint, or the live-update line when the page is on.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { confirm, isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { buildPublicPage } from '../../core/system/status-page.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // USR=${1:-nxd_public} (extra args ignored)
  const usr = args[0] || 'nxd_public';
  // building for a user other than nxd_public asks first;
  // 'eof' exits silently like the bash read failure under
  // set -e, other non-yes prints cancelled
  if (usr !== 'nxd_public') {
    const ans = await confirm(io, `build the public page for ${usr}? (y/n) `);
    if (ans === 'eof') {
      return 1;
    }
    if (ans !== 'yes') {
      io.out.write('cancelled\n');
      return 1;
    }
  }
  const r = await buildPublicPage(ctx, usr);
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
