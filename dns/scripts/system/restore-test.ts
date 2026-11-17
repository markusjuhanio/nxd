#!/usr/bin/env node
// restore-test.ts — port of restore-test.sh: decrypt a backup into a
// temp dir and check that a restore has everything it needs.
// usage: restore-test.ts [--key <age-identity-file>] <backup-file>
// mac-side only: .gpg decrypts via gpg's own passphrase prompt, .age
// needs --key. Prints PASS/FAIL/INFO per item, never file contents or
// secrets, deletes the temp copy. gpg/age/tar/unzip are bare names
// resolved via PATH (Homebrew prefixes) — the deliberate exception to
// the bin.ts absolute-path convention; the deployed copy on mini is
// inert.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';
import type { Runner } from '../../../core/runtime/exec.ts';

import { cmpStr } from '../../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { run } from '../../../core/runtime/exec.ts';
import { isFile } from '../../../core/runtime/fsx.ts';
import { trapSignals } from '../../../core/runtime/signals.ts';

const usage = (io: Io): number => {
  io.err.write(
    'usage: restore-test.ts [--key <age-identity-file>] <backup-file>\n',
  );
  return 2;
};

const isDir = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

const splitLines = (text: string): string[] => {
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
};

// restore-test.sh:48-125 — every PASS/FAIL/INFO check the §4 runbook
// and manual/05-recovery.md consume. Returns the script exit code.
export const checkTree = async (
  root: string,
  rootfs: string,
  io: Io,
  runner?: Runner,
): Promise<number> => {
  let pass = 0;
  let fail = 0;
  const ok = (label: string) => {
    io.out.write(`PASS ${label}\n`);
    pass++;
  };
  const bad = (label: string, consumer: string) => {
    io.out.write(`FAIL ${label} (needed by ${consumer})\n`);
    fail++;
  };
  const inf = (label: string, note: string) => {
    io.out.write(`INFO ${label}: ${note}\n`);
  };
  const needDir = (label: string, p: string, consumer: string) => {
    if (isDir(join(rootfs, p))) {
      ok(label);
    } else {
      bad(label, consumer);
    }
  };
  const needFile = (label: string, p: string, consumer: string) => {
    if (isFile(join(rootfs, p))) {
      ok(label);
    } else {
      bad(label, consumer);
    }
  };
  const infoOuter = (label: string, p: string, note: string) => {
    inf(label, existsSync(join(root, p)) ? 'present' : `absent (${note})`);
  };
  const infoPath = (label: string, p: string, note: string) => {
    inf(label, existsSync(join(rootfs, p)) ? 'present' : `absent (${note})`);
  };
  const silent = {
    allowFail: true,
    runner,
    stderr: 'ignore',
    stdin: 'ignore',
    stdout: 'ignore',
  } as const;

  // restore-test.sh:49-53 — files.tgz exists and reads as a tgz
  // (consumer: docs/manual/05-recovery.md:40)
  const filesTgz = join(root, 'files.tgz');
  let tgzOk = false;
  if (isFile(filesTgz)) {
    const r = await run(['tar', 'tzf', filesTgz], silent);
    tgzOk = r.code === 0;
  }
  if (tgzOk) {
    ok('files.tgz');
  } else {
    bad('files.tgz', 'manual/05-recovery.md:40');
  }

  // restore-test.sh:55-61 — the first zip must test clean
  const zips = readdirSync(root)
    .filter((n) => n.endsWith('.zip'))
    .sort(cmpStr);
  let zipOk = false;
  if (zips.length > 0) {
    const r = await run(['unzip', '-t', join(root, zips[0] ?? '')], silent);
    zipOk = r.code === 0;
    if (zipOk) {
      ok(`teleporter zip (${zips.length} found)`);
    }
  }
  if (!zipOk) {
    bad('teleporter zip', '04-operations-and-deploy.md:136');
  }

  // restore-test.sh:64-66 — extract files.tgz for the path checks
  if (isFile(filesTgz)) {
    await run(['tar', 'xzf', filesTgz, '-C', rootfs], silent);
  }

  // restore runbook wholesale copies: docs/manual/05-recovery.md:61
  for (const p of [
    'etc',
    'opt',
    'srv',
    'usr/local',
    'var/lib/caddy',
    'var/lib/admin-audit',
    'home/markus',
  ]) {
    needDir(`${p}/`, p, 'manual/05-recovery.md:61');
  }

  // items named by restore steps
  needDir('opt/nxd/dns/', 'opt/nxd/dns', 'manual/05-recovery.md:71');
  needDir(
    'opt/nxd/dns/data/',
    'opt/nxd/dns/data',
    '04-operations-and-deploy.md:148-152',
  );
  needFile(
    'opt/nxd/dns/data/users.lua',
    'opt/nxd/dns/data/users.lua',
    '04-operations-and-deploy.md:148-152',
  );
  needFile(
    'opt/nxd/dns/data/limits.lua',
    'opt/nxd/dns/data/limits.lua',
    '04-operations-and-deploy.md:148-152',
  );
  needFile(
    'opt/nxd/dns/backup-recipient.txt',
    'opt/nxd/dns/backup-recipient.txt',
    'backup-infra.ts:233',
  );
  needFile('etc/caddy/Caddyfile', 'etc/caddy/Caddyfile', 'deploy.ts:625');
  needDir('etc/pihole/', 'etc/pihole', 'manual/05-recovery.md:63');
  needFile(
    'etc/dnsdist/dnsdist.conf',
    'etc/dnsdist/dnsdist.conf',
    'deploy.ts:637',
  );
  needDir('etc/unbound/', 'etc/unbound', 'deploy.ts:648');
  needDir(
    'etc/systemd/system/',
    'etc/systemd/system',
    '04-operations-and-deploy.md:129-130',
  );
  needDir('etc/ufw/', 'etc/ufw', 'manual/05-recovery.md:73');
  needFile(
    'etc/ufw/before.rules',
    'etc/ufw/before.rules',
    'manual/05-recovery.md:73',
  );
  needFile('etc/cron.d/nxd', 'etc/cron.d/nxd', 'manual/05-recovery.md:73');
  needFile('etc/resolv.conf', 'etc/resolv.conf', 'manual/05-recovery.md:73');

  // caddy-side wildcard certs consumed by sync-dnsdist-cert.ts:32 —
  // count only, never print names
  let certs = 0;
  try {
    const certRoot = join(
      rootfs,
      'var/lib/caddy/.local/share/caddy/certificates',
    );
    for (const l1 of readdirSync(certRoot)) {
      const d1 = join(certRoot, l1);
      if (!isDir(d1)) {
        continue;
      }
      for (const l2 of readdirSync(d1)) {
        if (isDir(join(d1, l2))) {
          certs++;
        }
      }
    }
  } catch {
    /* missing certificates dir counts as 0 */
  }
  if (certs > 0) {
    ok(`caddy wildcard certs (${certs})`);
  } else {
    bad('caddy wildcard certs', 'sync-dnsdist-cert.ts:32');
  }

  // produced but no restore-step consumer: reported, not failed
  // (state/ is in the outer archive)
  infoOuter(
    'state/packages.txt',
    'state/packages.txt',
    'rebuild reference, backup-infra.ts:131',
  );
  infoOuter(
    'state/versions.txt',
    'state/versions.txt',
    'rebuild reference, backup-infra.ts:172',
  );
  infoOuter(
    'state/hostname.txt',
    'state/hostname.txt',
    'rebuild reference, backup-infra.ts:144',
  );
  infoOuter(
    'state/ufw.txt',
    'state/ufw.txt',
    'rebuild reference, backup-infra.ts:128',
  );
  infoPath(
    'etc/ssh/',
    'etc/ssh',
    'sshd_config.d via manifest:14, not in restore docs',
  );
  infoPath(
    'etc/NetworkManager/system-connections/',
    'etc/NetworkManager/system-connections',
    'not in restore docs',
  );
  infoPath(
    'home/markus/configs/',
    'home/markus/configs',
    'not in restore docs',
  );
  infoPath('home/markus/.ssh/', 'home/markus/.ssh', 'not in restore docs');
  infoPath(
    'var/spool/cron/crontabs/root',
    'var/spool/cron/crontabs/root',
    'not in restore docs',
  );
  infoPath(
    'etc/apt/apt.conf.d/20auto-upgrades',
    'etc/apt/apt.conf.d/20auto-upgrades',
    'not in restore docs',
  );
  infoPath(
    'etc/apt/sources.list.d/',
    'etc/apt/sources.list.d',
    'apt repo lists, dns/manifest:34,37; older backups lack it',
  );
  infoPath(
    'etc/apt/preferences.d/',
    'etc/apt/preferences.d',
    'apt repo pinning, dns/manifest:35,38; older backups lack it',
  );
  infoPath(
    'etc/apt/keyrings/',
    'etc/apt/keyrings',
    'apt repo keys, dns/apt/dnsdist-21.list:1 + dns/apt/nodejs.list:1; older backups lack them, fetch per manual/05-recovery.md:65,67',
  );
  infoPath(
    'etc/dnsdist/tls/',
    'etc/dnsdist/tls',
    'recreated by sync-dnsdist-cert.ts:39',
  );
  infoPath(
    'usr/local/bin/',
    'usr/local/bin',
    'links recreated by deploy.ts:743-757',
  );
  infoPath(
    'usr/local/sbin/',
    'usr/local/sbin',
    'deploy creates no links here since S12 — kept for foreign content',
  );
  infoPath('srv/profile/', 'srv/profile', 'covered by srv/ check');

  io.out.write('---\n');
  io.out.write(`result: ${pass} passed, ${fail} failed\n`);
  return fail === 0 ? 0 : 1;
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // restore-test.sh:10-18 — the arg parse: --key takes a value, a
  // second positional or a missing/non-file backup is a usage error
  let key = '';
  let bak = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--key') {
      if (i + 1 >= args.length) {
        return usage(io);
      }
      key = args[++i];
    } else if (a === '-h' || a === '--help') {
      return usage(io);
    } else {
      if (bak !== '') {
        return usage(io);
      }
      bak = a;
    }
  }
  if (bak === '' || !isFile(bak)) {
    return usage(io);
  }

  const w = mkdtempSync(join(tmpdir(), 'restore-test-'));
  const cleanup = () => {
    rmSync(w, { force: true, recursive: true });
  };
  const unhook = trapSignals(cleanup);
  try {
    const root = join(w, 'root');
    const rootfs = join(w, 'rootfs');
    mkdirSync(root, { recursive: true });
    mkdirSync(rootfs, { recursive: true });
    const outer = join(w, 'outer.tar');

    // restore-test.sh:32-41 — decrypt the outer tar (the tool writes
    // the plaintext tar itself: binary output cannot pass through a
    // utf8 capture — bash's `>` redirect becomes `-o`)
    if (bak.endsWith('.gpg')) {
      const r = await run(['gpg', '-d', '-o', outer, bak], {
        allowFail: true,
        runner: ctx.runner,
        stderr: 'capture',
        stdin: 'inherit',
      });
      if (r.code !== 0) {
        io.out.write(`FAIL decrypt: gpg could not decrypt ${bak}\n`);
        // bash: sed 's/^/  /' gpg.err | grep -v 'passphrase\|Pinentry' | head -5
        for (const l of splitLines(r.stderr)
          .filter((l) => !/passphrase|Pinentry/.test(l))
          .slice(0, 5)) {
          io.out.write(`  ${l}\n`);
        }
        return 1;
      }
    } else if (bak.endsWith('.age')) {
      if (key === '' || !isFile(key)) {
        io.out.write('FAIL decrypt: .age backup needs --key <identity-file>\n');
        return 1;
      }
      const r = await run(['age', '-d', '-i', key, '-o', outer, bak], {
        allowFail: true,
        runner: ctx.runner,
        stderr: 'capture',
        stdin: 'ignore',
      });
      if (r.code !== 0) {
        io.out.write(`FAIL decrypt: age could not decrypt ${bak}\n`);
        // bash: head -3 age.err (raw, unfiltered)
        for (const l of splitLines(r.stderr).slice(0, 3)) {
          io.out.write(`${l}\n`);
        }
        return 1;
      }
    } else {
      io.out.write(
        'FAIL decrypt: unknown backup type (expected .gpg or .age)\n',
      );
      return 1;
    }

    // restore-test.sh:43-46
    const ext = await run(['tar', 'xf', outer, '-C', root], {
      allowFail: true,
      runner: ctx.runner,
      stderr: 'ignore',
      stdin: 'ignore',
    });
    if (ext.code !== 0) {
      io.out.write('FAIL extract: outer archive is not a readable tar\n');
      return 1;
    }
    return await checkTree(root, rootfs, io, ctx.runner);
  } finally {
    unhook();
    cleanup();
  }
};

if (isMainModule(import.meta.url)) {
  // restore-test.sh has no EUID line — a Mac-side tool needing no sudo
  await runEntry({ main, needsRoot: false });
}
