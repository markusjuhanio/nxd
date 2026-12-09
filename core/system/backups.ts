// core/system/backups.ts — the encrypted USB backup, run by cron.
// A run mounts the backup disk when needed, collects system state
// and files.tgz in a temp workdir, age-encrypts them to
// <mount>/infra/infra-backup-<date>.tgz.age, mirrors admin-audit,
// prunes archives older than 7 days and refreshes backup.status
// (TS/SIZE/COUNT/FREE). The disk is unmounted on every exit path.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { compareStrings, formatLocalDate } from '../pure/format.ts';
import { programPaths } from '../runtime/bin.ts';
import { pipe } from '../runtime/exec-pipe.ts';
import { run } from '../runtime/exec.ts';
import { atomicWrite } from '../runtime/fsx.ts';
import { trapSignals } from '../runtime/signals.ts';
import { snapshotStore } from '../store/db.ts';

// the backup path table, verbatim order
const BACKUP_SOURCE_PATHS = [
  'etc/caddy',
  'etc/ovh-dynhost.env',
  'opt/nxd/dns',
  'etc/systemd/system',
  'etc/unbound',
  'etc/wireguard',
  'etc/pivpn',
  'etc/dnsmasq.d',
  'etc/ufw',
  'etc/rsyslog.d/00-nxd.conf',
  'etc/systemd/journald.conf.d',
  'etc/systemd/logind.conf',
  'etc/systemd/logind.conf.d',
  'etc/network/interfaces',
  'etc/dnsdist',
  'etc/motd',
  'etc/resolv.conf',
  'etc/apt/apt.conf.d/20auto-upgrades',
  'etc/apt/sources.list.d',
  'etc/apt/preferences.d',
  'etc/apt/keyrings',
  'etc/sysctl.d',
  'etc/default/cpufrequtils',
  'etc/default/ufw',
  'etc/default/grub',
  'etc/modprobe.d',
  'etc/logrotate.d/admin-audit',
  'etc/tmpfiles.d/dnsdist-stats.conf',
  'etc/sudoers.d/10-timeout',
  'etc/cron.d',
  'var/spool/cron/crontabs/root',
  'etc/tlp.conf',
  'etc/tlp.d',
  'etc/hostname',
  'etc/hosts',
  'etc/ssh',
  'etc/NetworkManager/system-connections',
  'usr/local/sbin',
  'usr/local/bin',
  'srv/profile',
  'home/markus/configs',
  'home/markus/test-dot.sh',
  'home/markus/.ssh',
  'home/markus/.bashrc',
  'home/markus/.hushlogin',
  'home/markus/.tmux.conf',
  'var/lib/caddy/.local/share/caddy',
  'var/lib/admin-audit',
];

// only paths that exist are collected (symlinks are followed)
export const listExistingBackupPaths = (root: string): string[] => {
  return BACKUP_SOURCE_PATHS.filter((path) => existsSync(join(root, path)));
};

// first line with its newline
const firstLineWithNewline = (text: string): string => {
  const newlineIndex = text.indexOf('\n');
  return newlineIndex < 0 ? text : text.slice(0, newlineIndex + 1);
};

// the state/* writers. dir is the temp workdir; state/ is created
// inside it.
export const collectBackupState = async (
  context: ServerContext,
  dir: string,
): Promise<void> => {
  const stateDir = join(dir, 'state');
  mkdirSync(stateDir, { recursive: true });
  // stdout lands in the file even when an allow-fail command exits
  // non-zero; allow-fail commands get stderr 'ignore', the rest
  // inherit.
  const writeCommandOutputFile = async (
    name: string,
    argv: string[],
    allowFail: boolean,
  ): Promise<void> => {
    const result = await run(argv, {
      allowFail,
      runner: context.dependencies.runner,
      stderr: allowFail ? 'ignore' : 'inherit',
    });
    writeFileSync(join(stateDir, name), result.stdout);
  };
  await writeCommandOutputFile(
    'ufw.txt',
    [programPaths.ufw, 'status', 'numbered'],
    false,
  );
  await writeCommandOutputFile(
    'root-crontab.txt',
    [programPaths.crontab, '-l', '-u', 'root'],
    true,
  );
  await writeCommandOutputFile(
    'markus-crontab.txt',
    [programPaths.crontab, '-l', '-u', 'markus'],
    true,
  );
  await writeCommandOutputFile(
    'packages.txt',
    [programPaths.dpkg, '--get-selections'],
    false,
  );
  await writeCommandOutputFile(
    'hold.txt',
    [programPaths.aptMark, 'showhold'],
    true,
  );
  await writeCommandOutputFile(
    'network.txt',
    [programPaths.ip, '-br', 'addr'],
    true,
  );
  await writeCommandOutputFile(
    'connections.txt',
    [programPaths.nmcli, '-f', 'NAME,TYPE,DEVICE', 'connection', 'show'],
    true,
  );
  await writeCommandOutputFile(
    'services.txt',
    [
      programPaths.systemctl,
      'list-unit-files',
      '--state=enabled,masked',
      '--no-legend',
    ],
    true,
  );

  writeFileSync(join(stateDir, 'hostname.txt'), `${hostname()}\n`);

  // every command's stderr joins the file too (stderr 'merge');
  // dnsdist/unbound keep only their first stdout line
  const readVersionOutput = async (argv: string[]): Promise<string> => {
    const result = await run(argv, {
      allowFail: true,
      runner: context.dependencies.runner,
      stderr: 'merge',
    });
    return result.stdout;
  };
  // unbound: first stdout line, but its stderr lands in the file
  // unfiltered
  const readUnboundVersionOutput = async (): Promise<string> => {
    const result = await run([programPaths.unbound, '-V'], {
      allowFail: true,
      runner: context.dependencies.runner,
      stderr: 'capture',
    });
    return firstLineWithNewline(result.stdout) + result.stderr;
  };

  const versions =
    (await readVersionOutput([programPaths.uname, '-a'])) +
    (await readVersionOutput([programPaths.caddy, 'version'])) +
    firstLineWithNewline(
      await readVersionOutput([programPaths.dnsdist, '--version']),
    ) +
    (await readUnboundVersionOutput());
  writeFileSync(join(stateDir, 'versions.txt'), versions);
};

// a consistent node:sqlite snapshot of the store lands in state/.
// A failure only marks the note (absent/failed); the backup
// continues either way, but the returned state lets the command
// warn — a 'failed' archive has no data recovery path.
export type SnapshotState = 'absent' | 'failed' | 'snapshot';

export const snapshotDatabaseIntoBackup = async (
  context: ServerContext,
  stateDir: string,
): Promise<SnapshotState> => {
  mkdirSync(stateDir, { recursive: true });
  const note = join(stateDir, 'data-db.txt');
  if (!existsSync(context.dataDb)) {
    writeFileSync(note, 'absent\n');
    return 'absent';
  }
  try {
    await snapshotStore(context.dataDb, join(stateDir, 'data.sqlite'));
    writeFileSync(note, 'snapshot\n');
    return 'snapshot';
  } catch {
    // a partial snapshot file must not ship in the archive —
    // restore-test reads presence as a snapshot
    rmSync(join(stateDir, 'data.sqlite'), { force: true });
    writeFileSync(note, 'failed\n');
    return 'failed';
  }
};

export interface BackupResult {
  diskFreeLine: string; // df's last line
  errorLine: string | null; // the empty-glob diagnostic — null when none
  kind: 'empty' | 'ok';
  outputPath: string; // <mount>/infra/infra-backup-<date>.tgz.age
  snapshotState: SnapshotState; // the data.sqlite snapshot note
}

export const runBackup = async (
  context: ServerContext,
): Promise<BackupResult> => {
  const mountDirectory = context.backupMountDir;
  // a mount failure exits before the trap exists
  const mountProbe = await run(
    [programPaths.mountpoint, '-q', mountDirectory],
    {
      allowFail: true,
      runner: context.dependencies.runner,
    },
  );
  if (mountProbe.code !== 0) {
    await run([programPaths.mount, mountDirectory], {
      runner: context.dependencies.runner,
    });
  }

  const nowMilliseconds = context.dependencies.nowMilliseconds ?? Date.now();
  const backupDate = formatLocalDate(nowMilliseconds);
  const workDirectory = mkdtempSync(join(tmpdir(), 'backup-'));

  // the unmount is unconditional: a disk that was already mounted
  // before the run is unmounted too
  let hasUnmounted = false;
  const unmountBackupDisk = async () => {
    if (hasUnmounted) {
      return;
    }
    hasUnmounted = true;
    // a failing umount becomes the run's failure (exit 1);
    // trapSignals still swallows it on the signal path where 128+n
    // must win
    await run([programPaths.umount, mountDirectory], {
      runner: context.dependencies.runner,
    });
  };
  const cleanup = async () => {
    // the workdir goes even when umount fails — it holds state/* +
    // files.tgz (host keys, .ssh); umount's error still propagates
    try {
      await unmountBackupDisk();
    } finally {
      rmSync(workDirectory, { force: true, recursive: true });
    }
  };

  const unhook = trapSignals(cleanup);
  try {
    // state/* + files.tgz in the workdir
    await collectBackupState(context, workDirectory);
    const snapshotState = await snapshotDatabaseIntoBackup(
      context,
      join(workDirectory, 'state'),
    );
    const backupPaths = listExistingBackupPaths(context.backupRoot);
    await run(
      [
        programPaths.tar,
        'czf',
        join(workDirectory, 'files.tgz'),
        '-C',
        context.backupRoot,
        ...backupPaths,
      ],
      { runner: context.dependencies.runner },
    );

    // mkdir -p + tar | age -R into <mount>/infra
    mkdirSync(join(mountDirectory, 'infra'), { recursive: true });
    const outputPath = join(
      mountDirectory,
      'infra',
      `infra-backup-${backupDate}.tgz.age`,
    );
    await pipe(
      [
        [programPaths.tar, 'czf', '-', '.'],
        [programPaths.age, '-R', context.backupRecipient, '-o', outputPath],
      ],
      {
        cwd: workDirectory,
        last: { stdout: 'ignore' },
        pipefail: true,
        runner: context.dependencies.runner,
        timeoutMs: 600_000,
      },
    );

    // mirror admin-audit onto the disk
    mkdirSync(join(mountDirectory, 'admin-audit'), { recursive: true });
    await run(
      [
        programPaths.rsync,
        '-a',
        '--delete',
        `${context.adminAuditDir}/`,
        `${join(mountDirectory, 'admin-audit')}/`,
      ],
      { runner: context.dependencies.runner },
    );

    // prune archives older than 7 days
    await run(
      [
        programPaths.find,
        join(mountDirectory, 'infra'),
        '-name',
        'infra-backup-*.tgz.age',
        '-mtime',
        '+7',
        '-delete',
      ],
      { runner: context.dependencies.runner },
    );

    const diskUsageResult = await run([programPaths.df, '-h', mountDirectory], {
      runner: context.dependencies.runner,
    });
    const diskFreeLine =
      diskUsageResult.stdout
        .split('\n')
        .filter((line) => line !== '')
        .at(-1) ?? '';
    // no match reports the ls-shaped diagnostic and the run fails
    const archiveNames = readdirSync(join(mountDirectory, 'infra'))
      .filter((name) => /^infra-backup-.*\.tgz\.age$/.test(name))
      .sort(compareStrings);
    if (archiveNames.length === 0) {
      return {
        diskFreeLine,
        errorLine: `ls: cannot access '${join(mountDirectory, 'infra')}/infra-backup-*.tgz.age': No such file or directory`,
        kind: 'empty',
        outputPath,
        snapshotState,
      };
    }

    // SIZE from the newest archive, COUNT the archives, FREE the
    // df --output=avail last line with spaces stripped
    const newestArchiveName = archiveNames.at(-1) ?? '';
    const size = statSync(
      join(mountDirectory, 'infra', newestArchiveName),
    ).size;
    const dfFree = await run(
      [programPaths.df, '-h', '--output=avail', mountDirectory],
      {
        runner: context.dependencies.runner,
      },
    );
    const freeSpaceText = (
      dfFree.stdout
        .split('\n')
        .filter((line) => line !== '')
        .at(-1) ?? ''
    ).replace(/ /g, '');
    atomicWrite(
      join(context.adminAuditDir, 'backup.status'),
      `TS=${Math.floor(nowMilliseconds / 1000)}\nSIZE=${size}\nCOUNT=${archiveNames.length}\nFREE=${freeSpaceText}\n`,
      0o644,
    );
    return {
      diskFreeLine,
      errorLine: null,
      kind: 'ok',
      outputPath,
      snapshotState,
    };
  } finally {
    unhook();
    await cleanup();
  }
};
