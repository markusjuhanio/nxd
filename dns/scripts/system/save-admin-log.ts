#!/usr/bin/env node
// save-admin-log.ts — archive SSH, sudo and login entries from journald
// to a longer-lived file (ports save-admin-log.sh). Runs from
// save-admin-log.service every hour; the journald cursor makes each run
// append only new entries.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../../../core/context.ts';

import { bin } from '../../../core/bin.ts';
import { isMainModule, runEntry } from '../../../core/cli.ts';
import { run } from '../../../core/exec.ts';

export async function main(ctx: ServerContext): Promise<number> {
  const dir = ctx.adminAuditDir;
  // save-admin-log.sh:4
  mkdirSync(dir, { recursive: true });
  // save-admin-log.sh:5-7 — journalctl --cursor-file … >> auth.log;
  // stderr is not redirected in the bash, so it stays inherited here.
  const r = await run(
    [
      bin.journalctl,
      `--cursor-file=${join(dir, 'cursor')}`,
      '-o',
      'short-iso',
      '_SYSTEMD_UNIT=ssh.service',
      '+',
      '_COMM=sudo',
      '+',
      '_COMM=su',
      '+',
      '_COMM=login',
    ],
    { allowFail: true, runner: ctx.runner },
  );
  appendFileSync(join(dir, 'auth.log'), r.stdout);
  return r.code ?? 1;
}

if (isMainModule(import.meta.url)) {
  // save-admin-log.sh has no EUID line — the unit runs as root anyway
  await runEntry({ main, needsRoot: false });
}
