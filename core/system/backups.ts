// core/system/backups.ts — the encrypted USB backup, run by cron
// (/etc/cron.d/nxd 03:30). A run mounts <backupMountDir> when needed,
// collects system state and files.tgz in a mktemp workdir,
// age-encrypts them to <mnt>/infra/infra-backup-<D>.tgz.age, mirrors
// admin-audit, prunes archives older than 7 days, and refreshes
// backup.status (TS/SIZE/COUNT/FREE — the format `check` reads). The
// disk is unmounted on every exit path: success, failure or signal.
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
const LIST_PATHS = [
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
export const infraList = (root: string): string[] => {
  return LIST_PATHS.filter((p) => existsSync(join(root, p)));
};

// first line with its newline
const head1 = (s: string): string => {
  const i = s.indexOf('\n');
  return i < 0 ? s : s.slice(0, i + 1);
};

// the state/* writers. dir is the temp workdir; state/ is created
// inside it.
export const collectState = async (
  ctx: ServerContext,
  dir: string,
): Promise<void> => {
  const stateDir = join(dir, 'state');
  mkdirSync(stateDir, { recursive: true });
  // stdout lands in the file even when an allow-fail command exits
  // non-zero; allow-fail commands get stderr 'ignore', the rest
  // inherit.
  const put = async (
    name: string,
    argv: string[],
    allowFail: boolean,
  ): Promise<void> => {
    const r = await run(argv, {
      allowFail,
      runner: ctx.dependencies.runner,
      stderr: allowFail ? 'ignore' : 'inherit',
    });
    writeFileSync(join(stateDir, name), r.stdout);
  };
  await put('ufw.txt', [programPaths.ufw, 'status', 'numbered'], false);
  await put(
    'root-crontab.txt',
    [programPaths.crontab, '-l', '-u', 'root'],
    true,
  );
  await put(
    'markus-crontab.txt',
    [programPaths.crontab, '-l', '-u', 'markus'],
    true,
  );
  await put('packages.txt', [programPaths.dpkg, '--get-selections'], false);
  await put('hold.txt', [programPaths.aptMark, 'showhold'], true);
  await put('network.txt', [programPaths.ip, '-br', 'addr'], true);
  await put(
    'connections.txt',
    [programPaths.nmcli, '-f', 'NAME,TYPE,DEVICE', 'connection', 'show'],
    true,
  );
  await put(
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
  const v = async (argv: string[]): Promise<string> => {
    const r = await run(argv, {
      allowFail: true,
      runner: ctx.dependencies.runner,
      stderr: 'merge',
    });
    return r.stdout;
  };
  // unbound: first stdout line, but its stderr lands in the file
  // unfiltered
  const ub = async (): Promise<string> => {
    const r = await run([programPaths.unbound, '-V'], {
      allowFail: true,
      runner: ctx.dependencies.runner,
      stderr: 'capture',
    });
    return head1(r.stdout) + r.stderr;
  };

  const versions =
    (await v([programPaths.uname, '-a'])) +
    (await v([programPaths.caddy, 'version'])) +
    head1(await v([programPaths.dnsdist, '--version'])) +
    (await ub());
  writeFileSync(join(stateDir, 'versions.txt'), versions);
};

// a consistent node:sqlite snapshot of the store lands in state/.
// Degrades on its own: the note records snapshot/absent/failed and
// the backup continues either way.
export const snapshotDataDb = async (
  ctx: ServerContext,
  stateDir: string,
): Promise<void> => {
  mkdirSync(stateDir, { recursive: true });
  const note = join(stateDir, 'data-db.txt');
  if (!existsSync(ctx.dataDb)) {
    writeFileSync(note, 'absent\n');
    return;
  }
  try {
    await snapshotStore(ctx.dataDb, join(stateDir, 'data.sqlite'));
    writeFileSync(note, 'snapshot\n');
  } catch {
    // backup() creates the dest before it can fail — a partial file must
    // not ship in the archive (restore-test reads presence as a snapshot)
    rmSync(join(stateDir, 'data.sqlite'), { force: true });
    writeFileSync(note, 'failed\n');
  }
};

export interface BackupResult {
  dfLine: string; // df's last line
  errLine: string | null; // the empty-glob diagnostic — null when none
  kind: 'empty' | 'ok';
  out: string; // <mnt>/infra/infra-backup-<D>.tgz.age
}

export const backup = async (ctx: ServerContext): Promise<BackupResult> => {
  const mnt = ctx.backupMountDir;
  // a mount failure exits before the trap exists
  const mp = await run([programPaths.mountpoint, '-q', mnt], {
    allowFail: true,
    runner: ctx.dependencies.runner,
  });
  if (mp.code !== 0) {
    await run([programPaths.mount, mnt], { runner: ctx.dependencies.runner });
  }

  const nowMs = ctx.dependencies.nowMilliseconds ?? Date.now();
  const d = formatLocalDate(nowMs);
  const w = mkdtempSync(join(tmpdir(), 'backup-'));

  // the umount below is unconditional: a disk that was already
  // mounted before the run is unmounted too
  let umounted = false;
  const umount = async () => {
    if (umounted) {
      return;
    }
    umounted = true;
    // a failing umount becomes the run's failure (exit 1);
    // trapSignals still swallows it on the signal path where 128+n
    // must win
    await run([programPaths.umount, mnt], { runner: ctx.dependencies.runner });
  };
  const cleanup = async () => {
    // the workdir goes even when umount fails — it holds state/* +
    // files.tgz (host keys, .ssh); umount's error still propagates
    try {
      await umount();
    } finally {
      rmSync(w, { force: true, recursive: true });
    }
  };

  const unhook = trapSignals(cleanup);
  try {
    // state/* + files.tgz in the workdir
    await collectState(ctx, w);
    await snapshotDataDb(ctx, join(w, 'state'));
    const list = infraList(ctx.backupRoot);
    await run(
      [
        programPaths.tar,
        'czf',
        join(w, 'files.tgz'),
        '-C',
        ctx.backupRoot,
        ...list,
      ],
      { runner: ctx.dependencies.runner },
    );

    // mkdir -p + tar | age -R into <mnt>/infra
    mkdirSync(join(mnt, 'infra'), { recursive: true });
    const out = join(mnt, 'infra', `infra-backup-${d}.tgz.age`);
    await pipe(
      [
        [programPaths.tar, 'czf', '-', '.'],
        [programPaths.age, '-R', ctx.backupRecipient, '-o', out],
      ],
      {
        cwd: w,
        last: { stdout: 'ignore' },
        pipefail: true,
        runner: ctx.dependencies.runner,
        timeoutMs: 600_000,
      },
    );

    // mirror admin-audit onto the disk
    mkdirSync(join(mnt, 'admin-audit'), { recursive: true });
    await run(
      [
        programPaths.rsync,
        '-a',
        '--delete',
        `${ctx.adminAuditDir}/`,
        `${join(mnt, 'admin-audit')}/`,
      ],
      { runner: ctx.dependencies.runner },
    );

    // prune archives older than 7 days
    await run(
      [
        programPaths.find,
        join(mnt, 'infra'),
        '-name',
        'infra-backup-*.tgz.age',
        '-mtime',
        '+7',
        '-delete',
      ],
      { runner: ctx.dependencies.runner },
    );

    const df = await run([programPaths.df, '-h', mnt], {
      runner: ctx.dependencies.runner,
    });
    const dfLine =
      df.stdout
        .split('\n')
        .filter((l) => l !== '')
        .at(-1) ?? '';
    // no match reports the ls-shaped diagnostic and the run fails
    const names = readdirSync(join(mnt, 'infra'))
      .filter((n) => /^infra-backup-.*\.tgz\.age$/.test(n))
      .sort(compareStrings);
    if (names.length === 0) {
      return {
        dfLine,
        errLine: `ls: cannot access '${join(mnt, 'infra')}/infra-backup-*.tgz.age': No such file or directory`,
        kind: 'empty',
        out,
      };
    }

    // SIZE from the newest archive, COUNT the archives, FREE the
    // df --output=avail last line with spaces stripped
    const last = names.at(-1) ?? '';
    const size = statSync(join(mnt, 'infra', last)).size;
    const dfFree = await run([programPaths.df, '-h', '--output=avail', mnt], {
      runner: ctx.dependencies.runner,
    });
    const free = (
      dfFree.stdout
        .split('\n')
        .filter((l) => l !== '')
        .at(-1) ?? ''
    ).replace(/ /g, '');
    atomicWrite(
      join(ctx.adminAuditDir, 'backup.status'),
      `TS=${Math.floor(nowMs / 1000)}\nSIZE=${size}\nCOUNT=${names.length}\nFREE=${free}\n`,
      0o644,
    );
    return { dfLine, errLine: null, kind: 'ok', out };
  } finally {
    unhook();
    await cleanup();
  }
};
