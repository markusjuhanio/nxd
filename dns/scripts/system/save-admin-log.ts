#!/usr/bin/env node
// save-admin-log.ts — archive SSH, sudo and login entries from journald
// to a longer-lived file. Runs from save-admin-log.service every hour.
// The journald cursor is gone: journalctl's entry order is not reliable
// across boots (one shared seqnum_id, per-boot seqnum restart), so a
// cursor can wedge on an old tail. Instead each run queries a --since
// window (admin-log.status minus a 1 h overlap) and appends only lines
// not already in auth.log; every batch is sorted by its short-iso
// timestamp first so recovered history lands in order. A stalled run
// surfaces through check's admin-log warning.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../../../core/runtime/context.ts';

import { cmpStr, localYmdHms } from '../../../core/pure/format.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { run } from '../../../core/runtime/exec.ts';
import { atomicWrite, readIfExists } from '../../../core/runtime/fsx.ts';

const OVERLAP_S = 3600; // --since is second-precision; overlap + dedup cover the boundary

// journalctl -o short-iso emits "YYYY-MM-DDTHH:MM:SS+ZZ:ZZ host proc[pid]: msg";
// the first whitespace field is the timestamp and byte order is chronological.
const tsKey = (line: string): string => {
  const i = line.indexOf(' ');
  return i < 0 ? line : line.slice(0, i);
};

export const main = async (ctx: ServerContext): Promise<number> => {
  const dir = ctx.adminAuditDir;
  mkdirSync(dir, { recursive: true });
  const statusPath = join(dir, 'admin-log.status');
  const authPath = join(dir, 'auth.log');
  const prev = Number(readIfExists(statusPath)?.match(/^TS=(\d+)/m)?.[1] ?? 0);
  const argv = [
    bin.journalctl,
    '-o',
    'short-iso',
    '_SYSTEMD_UNIT=ssh.service',
    '+',
    '_COMM=sudo',
    '+',
    '_COMM=su',
    '+',
    '_COMM=login',
  ];
  if (prev > 0) {
    argv.push('--since', localYmdHms((prev - OVERLAP_S) * 1000));
  }
  const r = await run(argv, { allowFail: true, runner: ctx.runner });
  const code = r.code ?? 1;
  if (code !== 0) {
    return code;
  }
  const seen = new Set((readIfExists(authPath) ?? '').split('\n'));
  const fresh = r.stdout
    .split('\n')
    .filter((l) => l !== '' && l !== '-- No entries --' && !seen.has(l))
    .sort((a, b) => cmpStr(tsKey(a), tsKey(b)));
  if (fresh.length > 0) {
    appendFileSync(authPath, `${fresh.join('\n')}\n`);
  }
  const nowMs = ctx.nowMs ?? Date.now();
  atomicWrite(statusPath, `TS=${Math.floor(nowMs / 1000)}\n`, 0o644);
  return 0;
};

if (isMainModule(import.meta.url)) {
  // save-admin-log.sh has no EUID line — the unit runs as root anyway
  await runEntry({ main, needsRoot: false });
}
