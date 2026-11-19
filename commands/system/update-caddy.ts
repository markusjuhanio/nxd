#!/usr/bin/env node
// update-caddy.ts — rebuild Caddy with the ovh + layer4 plugins; command
// logic lives in core/system/update-caddy.ts
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { updateCaddy } from '../../core/system/update-caddy.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // update-caddy.sh:20-23 — ${1:-} checks only the first arg
  const r = await updateCaddy(ctx, {
    buildOnly: args[0] === '--build-only',
    emit: (line, stream) => {
      (stream === 'err' ? io.err : io.out).write(`${line}\n`);
    },
  });
  return r === 'failed' ? 1 : 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
