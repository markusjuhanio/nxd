// core/system/backups.ts — the merged USB age backup (backup-disk.sh +
// backup-infra.sh `auto` in one process, run by cron
// /etc/cron.d/nxd 03:30): mount <backupMountDir> when needed, collect system state +
// files.tgz in a mktemp workdir, age-encrypt to
// <mnt>/infra/infra-backup-<D>.tgz.age, mirror admin-audit, prune
// archives older than 7 days, refresh backup.status
// (TS/SIZE/COUNT/FREE — the format `check` reads). The disk is
// unmounted on every exit like the bash EXIT trap: success, failure
// or signal.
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

import { cmpStr, localYmd } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { pipe, run } from '../runtime/exec.ts';
import { atomicWrite } from '../runtime/fsx.ts';
import { trapSignals } from '../runtime/signals.ts';
import { snapshotStore } from '../store/db.ts';

// backup-infra.sh:23-31 — the backup path table, verbatim order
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

// backup-infra.sh:35-36 — the tar excludes, verbatim order
const EXCLUDES = ['--exclude=usr/local/bin/dnsproxy'];

// backup-infra.sh:32 — `[ -e "/$p" ] && LIST="$LIST $p"` (bash -e
// follows symlinks; existsSync does too)
export const infraList = (root: string): string[] => {
  return LIST_PATHS.filter((p) => existsSync(join(root, p)));
};

// `head -n1` of merged output — first line with its newline
const head1 = (s: string): string => {
  const i = s.indexOf('\n');
  return i < 0 ? s : s.slice(0, i + 1);
};

// backup-infra.sh:9-20 — the state/* writers in bash order. dir is the
// mktemp workdir (bash cd'd into it); state/ is created inside it.
export const collectState = async (
  ctx: ServerContext,
  dir: string,
): Promise<void> => {
  const stateDir = join(dir, 'state');
  mkdirSync(stateDir, { recursive: true });
  // `cmd > state/<name> [2>/dev/null] [|| true]`: stdout lands in the
  // file even when a `|| true` command exits non-zero; the bash
  // 2>/dev/null lines become stderr 'ignore', the rest inherit.
  const put = async (
    name: string,
    argv: string[],
    allowFail: boolean,
  ): Promise<void> => {
    const r = await run(argv, {
      allowFail,
      runner: ctx.runner,
      stderr: allowFail ? 'ignore' : 'inherit',
    });
    writeFileSync(join(stateDir, name), r.stdout);
  };
  await put('ufw.txt', [bin.ufw, 'status', 'numbered'], false);
  await put('root-crontab.txt', [bin.crontab, '-l', '-u', 'root'], true);
  await put('markus-crontab.txt', [bin.crontab, '-l', '-u', 'markus'], true);
  await put('packages.txt', [bin.dpkg, '--get-selections'], false);
  await put('hold.txt', [bin.aptMark, 'showhold'], true);
  await put('network.txt', [bin.ip, '-br', 'addr'], true);
  await put(
    'connections.txt',
    [bin.nmcli, '-f', 'NAME,TYPE,DEVICE', 'connection', 'show'],
    true,
  );
  await put(
    'services.txt',
    [bin.systemctl, 'list-unit-files', '--state=enabled,masked', '--no-legend'],
    true,
  );
  writeFileSync(join(stateDir, 'hostname.txt'), `${hostname()}\n`);
  // backup-infra.sh:18-19 — the brace group: every command's stderr
  // joins the file too (group 2>&1); dnsdist/unbound keep only their
  // first line like `| head -n1`
  const v = async (argv: string[]): Promise<string> => {
    const r = await run(argv, {
      allowFail: true,
      runner: ctx.runner,
      stderr: 'merge',
    });
    return r.stdout;
  };
  // `unbound -V | head -n1` — stdout through head, but its stderr
  // bypasses head and lands in the file unfiltered (group 2>&1)
  const ub = async (): Promise<string> => {
    const r = await run([bin.unbound, '-V'], {
      allowFail: true,
      runner: ctx.runner,
      stderr: 'capture',
    });
    return head1(r.stdout) + r.stderr;
  };
  const versions =
    (await v([bin.uname, '-a'])) +
    (await v([bin.caddy, 'version'])) +
    head1(await v([bin.dnsdist, '--version'])) +
    (await ub());
  writeFileSync(join(stateDir, 'versions.txt'), versions);
};

// Roadmap 2b1 — a consistent node:sqlite snapshot of the store lands in
// state/ next to the .lua files. Degrades on its own: the note records
// snapshot/absent/failed and the backup continues either way.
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
  // backup-disk.sh:5 — a mount failure exits before the trap exists
  const mp = await run([bin.mountpoint, '-q', mnt], {
    allowFail: true,
    runner: ctx.runner,
  });
  if (mp.code !== 0) {
    await run([bin.mount, mnt], { runner: ctx.runner });
  }
  const nowMs = ctx.nowMs ?? Date.now();
  const d = localYmd(nowMs);
  const w = mkdtempSync(join(tmpdir(), 'backup-'));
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
    // backup-infra.sh:9-20 — state/* + files.tgz in the workdir
    await collectState(ctx, w);
    await snapshotDataDb(ctx, join(w, 'state'));
    const list = infraList(ctx.backupRoot);
    // backup-infra.sh:34-37
    await run(
      [
        bin.tar,
        'czf',
        join(w, 'files.tgz'),
        '-C',
        ctx.backupRoot,
        ...EXCLUDES,
        ...list,
      ],
      { runner: ctx.runner },
    );
    // backup-infra.sh:41-43 — mkdir -p + tar | age -R into <mnt>/infra/
    mkdirSync(join(mnt, 'infra'), { recursive: true });
    const out = join(mnt, 'infra', `infra-backup-${d}.tgz.age`);
    await pipe(
      [
        [bin.tar, 'czf', '-', '.'],
        [bin.age, '-R', ctx.backupRecipient, '-o', out],
      ],
      {
        cwd: w,
        last: { stdout: 'ignore' },
        pipefail: true,
        runner: ctx.runner,
      },
    );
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
    const dfLine =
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
        dfLine,
        errLine: `ls: cannot access '${join(mnt, 'infra')}/infra-backup-*.tgz.age': No such file or directory`,
        kind: 'empty',
        out,
      };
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
