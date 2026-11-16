#!/usr/bin/env node
// trim-caddy-log.ts — keep at most 24h of DNS query data in the logs
// (ports trim-caddy-log.sh): rotated Caddy logs older than a day are
// deleted, the open log is never shortened (a hole of NUL bytes once
// appeared), and the log2ram disk copies are rm -f'd.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { cmpStr } from '../../../core/pure/format.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { run } from '../../../core/runtime/exec.ts';
import { rmForce } from '../../../core/runtime/fsx.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  // trim-caddy-log.sh:8 — rotated Caddy logs older than 1440 min
  await run(
    [
      bin.find,
      ctx.caddyLogDir,
      '-name',
      'access-*.log.gz',
      '-mmin',
      '+1440',
      '-delete',
    ],
    // the bash ignores this line's exit status (no set -e)
    { allowFail: true, runner: ctx.runner },
  );
  // trim-caddy-log.sh:11 — rm -f of the log2ram disk copies; unmatched
  // globs are literal missing paths → silent; a failure is reported per
  // path and the exit status is rm's.
  let failed = false;
  // the two bash globs: /var/hdd.log/caddy/access* and
  // /var/hdd.log/pihole/pihole.log*
  for (const [dir, glob] of [
    [`${ctx.log2ramDir}/caddy`, 'access'],
    [`${ctx.log2ramDir}/pihole`, 'pihole.log'],
  ] as const) {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      continue; // glob unmatched → rm -f of the literal path: silent
    }
    for (const name of names.filter((n) => n.startsWith(glob)).sort(cmpStr)) {
      const path = join(dir, name);
      const reason = rmForce(path);
      if (reason !== null) {
        failed = true;
        io.err.write(`rm: cannot remove '${path}': ${reason}\n`);
      }
    }
  }
  return failed ? 1 : 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
