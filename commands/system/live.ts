#!/usr/bin/env node
// live.ts — command logic lives in core/system/events.ts
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { streamLiveEvents } from '../../core/system/events.ts';

const USAGE = 'usage: live [seconds, min 5]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const raw = args[0] || '30';
  const iv = Number(raw);
  if (!/^[0-9]+$/.test(raw) || !Number.isFinite(iv) || iv < 5) {
    throw new NxdError('usage', USAGE);
  }
  await streamLiveEvents(ctx, (line) => io.stdout.write(`${line}\n`), iv);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
