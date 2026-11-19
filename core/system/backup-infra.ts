// backup-infra.ts — port of backup-infra.sh: collect system state and a
// fixed file list into a workdir (state/* + files.tgz + the pihole
// teleporter zip), then encrypt the workdir into a tarball. `auto`
// (spawned by backup-disk.ts) age-encrypts to
// <backupMountDir>/infra/infra-backup-<D>.tgz.age; `manual`
// gpg-encrypts to <backupOutDir>/infra-backup-<D>.tgz.gpg — the
// passphrase is asked at gpg's own /dev/tty prompt while stdin carries
// the tar stream — and records manual-backup.status for `check`.
// A failed teleporter export no longer hides: the run returns
// teleporterMissing, the command prints the marker backup-disk reads
// back, and a manual run records TELEPORTER=missing in
// manual-backup.status (decision 2026-11-17 option b).
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { localYmd } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { NxdError } from '../runtime/errors.ts';
import { pipe, run } from '../runtime/exec.ts';
import { atomicWrite } from '../runtime/fsx.ts';
import { trapSignals } from '../runtime/signals.ts';
import { snapshotStore } from '../store/db.ts';

// The stdout marker line commands/system/backup-infra.ts prints in `auto`
// mode when the teleporter export failed; core/system/backup-disk.ts reads
// it back from the child's stdout (Repo checklist coupling).
export const TELEPORTER_MISSING = 'teleporter: missing';

export interface BackupInfraResult {
  out: string; // the written archive path — the command's `backup:` line
  teleporterMissing: boolean;
}

// backup-infra.sh:23-31 — the backup path table, verbatim order
const LIST_PATHS = [
  'etc/caddy',
  'etc/ovh-dynhost.env',
  'opt/nxd/dns',
  'etc/systemd/system',
  'etc/unbound',
  'etc/wireguard',
  'etc/pivpn',
  'etc/pihole',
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
  'etc/logrotate.d/pihole',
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
const EXCLUDES = [
  '--exclude=etc/pihole/pihole-FTL.db*',
  '--exclude=etc/pihole/gravity*.db',
  '--exclude=etc/pihole/listsCache',
  '--exclude=usr/local/bin/dnsproxy',
];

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
// Returns the teleporter flag — the command turns it into the stderr line
// backup-infra.sh:20 printed here.
export const collectState = async (
  ctx: ServerContext,
  dir: string,
): Promise<boolean> => {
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
    (await ub()) +
    (await v([bin.pihole, '-v']));
  writeFileSync(join(stateDir, 'versions.txt'), versions);
  // backup-infra.sh:20 — the teleporter zip lands in the workdir
  const tel = await run([bin.piholeFtl, '--teleporter'], {
    allowFail: true,
    cwd: dir,
    runner: ctx.runner,
    stderr: 'ignore',
    stdout: 'ignore',
  });
  return tel.code !== 0;
};

// Roadmap 2b1 — a consistent node:sqlite snapshot of the store lands in
// state/ next to the .lua files. Degrades like the teleporter: the note
// records snapshot/absent/failed and the backup continues either way.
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

export const backupInfra = async (
  ctx: ServerContext,
  mode: 'auto' | 'manual',
  opts: { onTeleporterMissing?: () => void } = {},
): Promise<BackupInfraResult> => {
  const nowMs = ctx.nowMs ?? Date.now();
  const d = localYmd(nowMs);
  const w = mkdtempSync(join(tmpdir(), 'backup-infra-'));
  const cleanup = () => {
    rmSync(w, { force: true, recursive: true });
  };
  const unhook = trapSignals(cleanup);
  try {
    const teleporterMissing = await collectState(ctx, w);
    // backup-infra.sh:20's stderr line fired here, before the mount and
    // encrypt steps — the hook keeps that timing so a later throw still
    // leaves the diagnostic in the run's journal
    if (teleporterMissing) {
      opts.onTeleporterMissing?.();
    }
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
    if (mode === 'auto') {
      // backup-infra.sh:40-43
      const mp = await run([bin.mountpoint, '-q', ctx.backupMountDir], {
        allowFail: true,
        runner: ctx.runner,
      });
      if (mp.code !== 0) {
        throw new NxdError('failed', 'backup disk not mounted');
      }
      mkdirSync(join(ctx.backupMountDir, 'infra'), { recursive: true });
      const out = join(
        ctx.backupMountDir,
        'infra',
        `infra-backup-${d}.tgz.age`,
      );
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
      return { out, teleporterMissing };
    }
    // backup-infra.sh:44-48 — the manual gpg path
    const out = join(ctx.backupOutDir, `infra-backup-${d}.tgz.gpg`);
    await pipe(
      [
        [bin.tar, 'czf', '-', '.'],
        [
          bin.gpg,
          '--pinentry-mode',
          'loopback',
          '--symmetric',
          '--cipher-algo',
          'AES256',
          '-o',
          out,
        ],
      ],
      {
        cwd: w,
        last: { stdout: 'ignore' },
        pipefail: true,
        runner: ctx.runner,
      },
    );
    await run([bin.chown, 'markus:', out], { runner: ctx.runner });
    atomicWrite(
      join(ctx.adminAuditDir, 'manual-backup.status'),
      `TS=${Math.floor(nowMs / 1000)}\n${teleporterMissing ? 'TELEPORTER=missing\n' : ''}`,
      0o644,
    );
    return { out, teleporterMissing };
  } finally {
    unhook();
    cleanup();
  }
};
