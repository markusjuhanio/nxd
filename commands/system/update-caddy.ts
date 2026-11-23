#!/usr/bin/env node
// update-caddy.ts — rebuild Caddy with the ovh + layer4 plugins; command
// logic lives in core/system/caddy.ts
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { updateCaddy } from '../../core/system/caddy.ts';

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
  if (r === 'failed') {
    throw new NxdError(
      'failed',
      'new caddy failed to start; previous binary restored',
    );
  }
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
