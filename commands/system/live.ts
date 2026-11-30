#!/usr/bin/env node
// live.ts — command logic lives in core/system/events.ts
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { liveEvents } from '../../core/system/events.ts';

const USAGE = 'usage: live [seconds, min 5]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const raw = args[0] || '30'; // default 30 seconds
  const iv = Number(raw);
  if (!/^[0-9]+$/.test(raw) || !Number.isFinite(iv) || iv < 5) {
    throw new NxdError('usage', USAGE);
  }
  await liveEvents(ctx, (line) => io.out.write(`${line}\n`), iv);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
