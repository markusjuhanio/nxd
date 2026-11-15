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
  tty?: boolean; // bash [ -t 1 ] — true when stdout is a terminal
}

export const stdio: Io = {
  err: process.stderr,
  out: process.stdout,
  tty: process.stdout.isTTY,
};

export type Main = (
  ctx: ServerContext,
  args: string[],
  io: Io,
) => number | Promise<number>;

// argv[1] may be a symlink (/usr/local/bin/x → /opt/nxd/dns/scripts/…/x.ts);
// compare realpaths so both invocation forms count as "the main module".
export const isMainModule = (moduleUrl: string): boolean => {
  const entry = process.argv.at(1);
  if (entry === undefined) {
    return false;
  }
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
};

export const runEntry = async (opts: {
  main: Main;
  needsRoot: boolean;
}): Promise<void> => {
  assertNodeMajor();
  // bash parity: a closed pipe (`file-check | head -n1` in check-all.sh)
  // kills the writer with SIGPIPE silently; Node reports it as an async
  // 'error' on stdout → exit quietly instead of an uncaught stack trace
  process.stdout.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EPIPE') {
      process.exit(0);
    }
    throw err;
  });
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
};
