#!/usr/bin/env node
// public-page.ts — publish or remove the built public info page at the
// domain root (logic in core/system/public-page.ts): `public-page on`
// serves the built page at the domain root, `off` removes it.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { setPublicPage } from '../../core/system/public-page.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // public-page.sh:10,19-20 — case "$1" (extra args ignored)
  const arg = args[0];
  if (arg !== 'on' && arg !== 'off') {
    throw new NxdError('usage', 'usage: public-page on|off');
  }
  const r = await setPublicPage(ctx, arg === 'on');
  io.out.write(
    arg === 'on'
      ? `public page on: https://${r.domain}/\n`
      : `public page off: https://${r.domain}/ now aborts\n`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
