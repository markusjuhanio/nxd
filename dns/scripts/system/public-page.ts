#!/usr/bin/env node
// public-page.ts — publish or remove the built public info page at the
// domain root (ports public-page.sh; no set -e).
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { parseEnvFile } from '../../../core/runtime/config.ts';
import { run } from '../../../core/runtime/exec.ts';
import { isFile, readIfExists, rmForce } from '../../../core/runtime/fsx.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // public-page.sh:6 — . config.env; only DOMAIN is used
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const dir = dirname(ctx.publicIndex);
  const arg = args[0];
  if (arg === 'on') {
    // public-page.sh:11 — the built page must exist first
    const built = join(ctx.publicBuiltDir, 'index.html');
    if (!isFile(built)) {
      io.err.write('build the page first: build-public-page\n');
      return 1;
    }
    // public-page.sh:12-14 — mkdir -p, install -m 644, chmod 755; no
    // set -e so each failure is tolerated and the echo still prints
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      /* tolerated */
    }
    try {
      await run([bin.install, '-m', '644', built, join(dir, 'index.html')], {
        runner: ctx.runner,
      });
    } catch {
      /* tolerated */
    }
    try {
      chmodSync(dir, 0o755);
    } catch {
      /* tolerated */
    }
    io.out.write(`public page on: https://${domain}/\n`);
    return 0;
  }
  if (arg === 'off') {
    // public-page.sh:17-18 — rm -f the live page; no set -e so an rm
    // failure prints its diagnostic but the echo still runs
    const target = join(dir, 'index.html');
    const reason = rmForce(target);
    if (reason !== null) {
      io.err.write(`rm: cannot remove '${target}': ${reason}\n`);
    }
    io.out.write(`public page off: https://${domain}/ now aborts\n`);
    return 0;
  }
  // public-page.sh:19-20
  io.err.write('usage: public-page.sh on|off\n');
  return 1;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
