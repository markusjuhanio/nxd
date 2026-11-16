#!/usr/bin/env node
// backup-disk.ts — port of backup-disk.sh (runs from backup-disk.timer,
// 03:30): mount <backupMountDir> when needed, run `backup-infra auto`
// into <mnt>/infra/, mirror admin-audit, prune archives older than 7
// days, refresh backup.status (TS/SIZE/COUNT/FREE — the format `check`
// reads). The disk is unmounted on every exit like the bash EXIT trap:
// success, failure or signal.
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { constants } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { cmpStr } from '../../../core/pure/format.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { run } from '../../../core/runtime/exec.ts';
import { atomicWrite } from '../../../core/runtime/fsx.ts';
import { trapSignals } from '../../../core/runtime/signals.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const mnt = ctx.backupMountDir;
  // backup-disk.sh:5 — a mount failure exits before the trap exists
  const mp = await run([bin.mountpoint, '-q', mnt], {
    allowFail: true,
    runner: ctx.runner,
  });
  if (mp.code !== 0) {
    await run([bin.mount, mnt], { runner: ctx.runner });
  }
  let umounted = false;
  const umount = async () => {
    if (umounted) {
      return;
    }
    umounted = true;
    // backup-disk.sh:6 — a failing EXIT-trap umount replaces the
    // script's status (exit 1); trapSignals still swallows it on the
    // signal path where 128+n must win
    await run([bin.umount, mnt], { runner: ctx.runner });
  };
  const unhook = trapSignals(umount);
  try {
    // backup-disk.sh:7 — backup-infra as a child process, its `backup:`
    // stdout re-emitted; a failed or signalled child ends the run like
    // set -e (the finally below still umounts, like the EXIT trap)
    const script = fileURLToPath(new URL('./backup-infra.ts', import.meta.url));
    const child = await run([process.execPath, script, 'auto'], {
      allowFail: true,
      runner: ctx.runner,
      stdin: 'inherit',
    });
    io.out.write(child.stdout);
    if (child.signal !== null) {
      return 128 + constants.signals[child.signal];
    }
    if (child.code !== 0) {
      return child.code ?? 1;
    }
    // backup-disk.sh:8-11
    mkdirSync(join(mnt, 'admin-audit'), { recursive: true });
    await run(
      [
        bin.rsync,
        '-a',
        '--delete',
        `${ctx.adminAuditDir}/`,
        `${join(mnt, 'admin-audit')}/`,
      ],
      { runner: ctx.runner },
    );
    await run(
      [
        bin.find,
        join(mnt, 'infra'),
        '-name',
        'infra-backup-*.tgz.age',
        '-mtime',
        '+7',
        '-delete',
      ],
      { runner: ctx.runner },
    );
    const df = await run([bin.df, '-h', mnt], { runner: ctx.runner });
    const lastDfLine =
      df.stdout
        .split('\n')
        .filter((l) => l !== '')
        .at(-1) ?? '';
    io.out.write(`${lastDfLine}\n`);
    // backup-disk.sh:12 — `ls -1 <glob> | tail -n 1` under pipefail: no
    // match prints the ls diagnostic and fails the whole script
    const names = readdirSync(join(mnt, 'infra'))
      .filter((n) => /^infra-backup-.*\.tgz\.age$/.test(n))
      .sort(cmpStr);
    if (names.length === 0) {
      io.err.write(
        `ls: cannot access '${join(mnt, 'infra')}/infra-backup-*.tgz.age': No such file or directory\n`,
      );
      return 2;
    }
    // backup-disk.sh:15-17 — SIZE from the newest archive, COUNT the
    // glob, FREE the df --output=avail last line with spaces stripped
    const last = names.at(-1) ?? '';
    const size = statSync(join(mnt, 'infra', last)).size;
    const dfFree = await run([bin.df, '-h', '--output=avail', mnt], {
      runner: ctx.runner,
    });
    const free = (
      dfFree.stdout
        .split('\n')
        .filter((l) => l !== '')
        .at(-1) ?? ''
    ).replace(/ /g, '');
    const nowMs = ctx.nowMs ?? Date.now();
    atomicWrite(
      join(ctx.adminAuditDir, 'backup.status'),
      `TS=${Math.floor(nowMs / 1000)}\nSIZE=${size}\nCOUNT=${names.length}\nFREE=${free}\n`,
      0o644,
    );
    return 0;
  } finally {
    unhook();
    await umount();
  }
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
