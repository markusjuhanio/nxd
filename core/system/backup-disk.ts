// backup-disk.ts — port of backup-disk.sh (runs from backup-disk.timer,
// 03:30): mount <backupMountDir> when needed, run `backup-infra auto`
// into <mnt>/infra/, mirror admin-audit, prune archives older than 7
// days, refresh backup.status (TS/SIZE/COUNT/FREE — the format `check`
// reads — plus TELEPORTER=missing when the child ended on the
// teleporter-missing marker). The disk is unmounted on every exit like
// the bash EXIT trap: success, failure or signal.
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { cmpStr } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';
import { atomicWrite } from '../runtime/fsx.ts';
import { trapSignals } from '../runtime/signals.ts';
import { TELEPORTER_MISSING } from './backup-infra.ts';

export interface BackupDiskResult {
  // the backup-infra child result — the command maps it via execCode on
  // every non-ok kind
  child: { code: number | null; signal: NodeJS.Signals | null };
  childOutput: string; // the child's stdout, forwarded verbatim
  dfLine: string | null; // df's last line — null when the child failed
  errLine: string | null; // the empty-glob diagnostic — null when none
  kind: 'empty' | 'failed' | 'ok' | 'teleporter';
}

export const backupDisk = async (
  ctx: ServerContext,
): Promise<BackupDiskResult> => {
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
    // backup-disk.sh:7 — backup-infra as a child process, its stdout
    // re-emitted verbatim by the command; a failed or signalled child
    // ends the run like set -e (the finally below still umounts, like
    // the EXIT trap) — unless the marker line says only the teleporter
    // export failed, then the post-steps still run (option b).
    const script = join(ctx.binDir, 'backup-infra');
    const child = await run([process.execPath, script, 'auto'], {
      allowFail: true,
      runner: ctx.runner,
      stdin: 'inherit',
    });
    // the result carries only what the command maps/prints
    const childR = { code: child.code, signal: child.signal };
    const teleporterMissing =
      child.signal === null &&
      child.code !== 0 &&
      child.stdout.split('\n').includes(TELEPORTER_MISSING);
    if (child.signal !== null || (child.code !== 0 && !teleporterMissing)) {
      return {
        child: childR,
        childOutput: child.stdout,
        dfLine: null,
        errLine: null,
        kind: 'failed',
      };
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
    // backup-disk.sh:12 — `ls -1 <glob> | tail -n 1` under pipefail: no
    // match prints the ls diagnostic and fails the whole script
    const names = readdirSync(join(mnt, 'infra'))
      .filter((n) => /^infra-backup-.*\.tgz\.age$/.test(n))
      .sort(cmpStr);
    if (names.length === 0) {
      return {
        child: childR,
        childOutput: child.stdout,
        dfLine: lastDfLine,
        errLine: `ls: cannot access '${join(mnt, 'infra')}/infra-backup-*.tgz.age': No such file or directory`,
        kind: 'empty',
      };
    }
    // backup-disk.sh:15-17 — SIZE from the newest archive, COUNT the
    // glob, FREE the df --output=avail last line with spaces stripped;
    // option b adds TELEPORTER=missing on the degraded path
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
      `TS=${Math.floor(nowMs / 1000)}\nSIZE=${size}\nCOUNT=${names.length}\nFREE=${free}\n${teleporterMissing ? 'TELEPORTER=missing\n' : ''}`,
      0o644,
    );
    return {
      child: childR,
      childOutput: child.stdout,
      dfLine: lastDfLine,
      errLine: null,
      kind: teleporterMissing ? 'teleporter' : 'ok',
    };
  } finally {
    unhook();
    await umount();
  }
};
