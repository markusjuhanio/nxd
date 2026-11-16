#!/usr/bin/env node
// backup-infra.ts — port of backup-infra.sh: collect system state and a
// fixed file list into a workdir (state/* + files.tgz + the pihole
// teleporter zip), then encrypt the workdir into a tarball. `auto`
// (spawned by backup-disk.ts) age-encrypts to
// <backupMountDir>/infra/infra-backup-<D>.tgz.age; any other call
// gpg-encrypts to <backupOutDir>/infra-backup-<D>.tgz.gpg — the
// passphrase is asked at gpg's own /dev/tty prompt while stdin carries
// the tar stream — and records manual-backup.status for `check`.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { localYmd } from '../../../core/pure/format.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { pipe, run } from '../../../core/runtime/exec.ts';
import { atomicWrite } from '../../../core/runtime/fsx.ts';
import { trapSignals } from '../../../core/runtime/signals.ts';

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
  'etc/log2ram.conf',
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
export const collectState = async (
  ctx: ServerContext,
  dir: string,
  io: Io,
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
  if (tel.code !== 0) {
    io.err.write('teleporter failed: export it from the web UI\n');
  }
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const nowMs = ctx.nowMs ?? Date.now();
  const d = localYmd(nowMs);
  const w = mkdtempSync(join(tmpdir(), 'backup-infra-'));
  const cleanup = () => {
    rmSync(w, { force: true, recursive: true });
  };
  const unhook = trapSignals(cleanup);
  try {
    await collectState(ctx, w, io);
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
    if (args[0] === 'auto') {
      // backup-infra.sh:40-43
      const mp = await run([bin.mountpoint, '-q', ctx.backupMountDir], {
        allowFail: true,
        runner: ctx.runner,
      });
      if (mp.code !== 0) {
        io.err.write('backup disk not mounted\n');
        return 1;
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
      io.out.write(`backup: ${out}\n`);
      return 0;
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
      `TS=${Math.floor(nowMs / 1000)}\n`,
      0o644,
    );
    io.out.write(`backup: ${out}\n`);
    return 0;
  } finally {
    unhook();
    cleanup();
  }
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
