// core/cli.ts — the entry-point convention every dns/scripts/*.ts command
// copies (docs/plans/ts-core.md → core layout):
//
//   if (isMainModule(import.meta.url)) {
//     await runEntry({ needsRoot: true, main });
//   }
//
// runEntry does the shared preamble: Node major check, sudo re-exec for
// root-only commands, then main(ctx, args, io) and process.exit(code).
// isMainModule keeps `main` importable by tests without running the command.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { ServerContext } from './context.ts';

import { serverContext } from './context.ts';
import { elevate } from './elevate.ts';
import { assertNodeMajor } from './node.ts';

export interface Io {
  err: { write(chunk: string): unknown };
  out: { write(chunk: string): unknown };
}

export const stdio: Io = { err: process.stderr, out: process.stdout };

export type Main = (
  ctx: ServerContext,
  args: string[],
  io: Io,
) => number | Promise<number>;

// argv[1] may be a symlink (/usr/local/bin/x → /opt/nxd/dns/scripts/…/x.ts);
// compare realpaths so both invocation forms count as "the main module".
export function isMainModule(moduleUrl: string): boolean {
  const entry = process.argv.at(1);
  if (entry === undefined) {
    return false;
  }
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

export async function runEntry(opts: {
  main: Main;
  needsRoot: boolean;
}): Promise<void> {
  assertNodeMajor();
  try {
    if (
      opts.needsRoot &&
      typeof process.getuid === 'function' &&
      process.getuid() !== 0
    ) {
      await elevate();
    }
    const code = await opts.main(serverContext, process.argv.slice(2), stdio);
    process.exit(code);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${msg}\n`);
    process.exit(1);
  }
}
