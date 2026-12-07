#!/usr/bin/env node
// build-public-page.ts — build the public info page for a user (logic in
// core/system/status-page.ts): no args builds for nxd public, otherwise
// exactly '<account> <user>'; the (nxd, public) pair is the only
// non-confirmed target. Prints the publish hint, or the live-update
// line when the page is on.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  confirmOrCancel,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { buildPublicPage } from '../../core/system/status-page.ts';

const USAGE = 'usage: build-public-page [<account> <user>]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  let acct = 'nxd';
  let user = 'public';
  if (args.length === 2) {
    acct = args[0] ?? '';
    user = args[1] ?? '';
  } else if (args.length !== 0) {
    throw new NxdError('usage', USAGE);
  }
  if (acct === '' || user === '') {
    throw new NxdError('usage', USAGE);
  }
  // building for a pair other than nxd public asks first
  if (
    !(acct === 'nxd' && user === 'public') &&
    !(await confirmOrCancel(
      io,
      `build the public page for ${acct} ${user}? (y/n) `,
    ))
  ) {
    return 1;
  }
  const r = await buildPublicPage(ctx, acct, user);
  io.stdout.write(
    r.live
      ? `built and updated the live page: https://${r.domain}/\n`
      : 'built. publish with: public-page on\n',
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
