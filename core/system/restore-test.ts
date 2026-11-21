// restore-test.ts — port of restore-test.sh: decrypt a backup into a
// temp dir and check that a restore has everything it needs. The
// command owns the usage/arg parsing and renders the outcome.
// mac-side only: .gpg decrypts via gpg's own passphrase prompt, .age
// needs --key. The check items never carry file contents or secrets,
// and the temp copy is deleted. gpg/age/tar/unzip are bare names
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
import { DatabaseSync } from 'node:sqlite';

import type { ServerContext } from '../runtime/context.ts';
import type { Runner } from '../runtime/exec.ts';

import { cmpStr } from '../pure/format.ts';
import { run } from '../runtime/exec.ts';
import { isFile } from '../runtime/fsx.ts';
import { trapSignals } from '../runtime/signals.ts';

// The table set STORE_SCHEMA (core/store/db.ts) creates — the
// state/data.sqlite check below verifies all of them (Repo checklist
// coupling: schema change → update this list).
const STORE_TABLES = [
  'accounts',
  'debug_expiries',
  'limits',
  'lists',
  'own_domains',
  'profiles',
  'users',
];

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

// One PASS/FAIL/INFO check row — the command renders it:
// PASS <label> / FAIL <label> (needed by <note>) / INFO <label>: <note>.
export interface RestoreItem {
  kind: 'fail' | 'info' | 'pass';
  label: string;
  note?: string; // fail: the citing consumer; info: 'present' | 'absent (<why>)'
}

export interface RestoreTreeResult {
  fail: number;
  items: RestoreItem[];
  pass: number;
}

// early: a preformatted diagnostic block (decrypt/extract failure — no
// summary, exit 1); report: the check items + counters.
export type RestoreOutcome =
  | { kind: 'early'; lines: string[] }
  | { fail: number; items: RestoreItem[]; kind: 'report'; pass: number };

// restore-test.sh:48-125 — every PASS/FAIL/INFO check the §4 runbook
// and manual/05-recovery.md consume.
export const checkRestoreTree = async (
  root: string,
  rootfs: string,
  runner?: Runner,
): Promise<RestoreTreeResult> => {
  const items: RestoreItem[] = [];
  let pass = 0;
  let fail = 0;
  const ok = (label: string) => {
    items.push({ kind: 'pass', label });
    pass++;
  };
  const bad = (label: string, consumer: string) => {
    items.push({ kind: 'fail', label, note: consumer });
    fail++;
  };
  const inf = (label: string, note: string) => {
    items.push({ kind: 'info', label, note });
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
    bad('teleporter zip', '04-operations-and-deploy.md:139');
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
    '04-operations-and-deploy.md:151-155',
  );
  // C2-2 — the generated users/limits/debug .lua files are gone; the
  // retained generated file is safesearch.lua (the store snapshot above
  // covers the profile state)
  needFile(
    'opt/nxd/dns/data/safesearch.lua',
    'opt/nxd/dns/data/safesearch.lua',
    'core/system/bundle-build.ts',
  );
  // roadmap 2b1 — backup-infra's consistent snapshot of the store; a
  // backup predating it simply lacks the file → INFO, not FAIL
  const dataDb = join(root, 'state', 'data.sqlite');
  if (!isFile(dataDb)) {
    inf('state/data.sqlite', 'absent (backup predates the store snapshot)');
  } else {
    const tables = new Set<string>();
    let readable = true;
    try {
      const db = new DatabaseSync(dataDb, { readOnly: true });
      try {
        for (const r of db
          .prepare("SELECT name FROM sqlite_master WHERE type='table'")
          .all()) {
          tables.add(String(r.name));
        }
      } finally {
        db.close();
      }
    } catch {
      readable = false;
    }
    if (readable && STORE_TABLES.every((t) => tables.has(t))) {
      ok('state/data.sqlite');
    } else {
      bad('state/data.sqlite', 'core/store/db.ts STORE_SCHEMA');
    }
  }
  needFile(
    'opt/nxd/dns/backup-recipient.txt',
    'opt/nxd/dns/backup-recipient.txt',
    'core/system/backup-infra.ts:249',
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
    '04-operations-and-deploy.md:132-133',
  );
  needDir('etc/ufw/', 'etc/ufw', 'manual/05-recovery.md:73');
  needFile(
    'etc/ufw/before.rules',
    'etc/ufw/before.rules',
    'manual/05-recovery.md:73',
  );
  needFile('etc/cron.d/nxd', 'etc/cron.d/nxd', 'manual/05-recovery.md:73');
  needFile('etc/resolv.conf', 'etc/resolv.conf', 'manual/05-recovery.md:73');

  // caddy-side wildcard certs consumed by core/system/sync-dnsdist-cert.ts:30 —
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
    bad('caddy wildcard certs', 'core/system/sync-dnsdist-cert.ts:30');
  }

  // produced but no restore-step consumer: reported, not failed
  // (state/ is in the outer archive)
  infoOuter(
    'state/packages.txt',
    'state/packages.txt',
    'rebuild reference, core/system/backup-infra.ts:144',
  );
  infoOuter(
    'state/versions.txt',
    'state/versions.txt',
    'rebuild reference, core/system/backup-infra.ts:185',
  );
  infoOuter(
    'state/hostname.txt',
    'state/hostname.txt',
    'rebuild reference, core/system/backup-infra.ts:157',
  );
  infoOuter(
    'state/ufw.txt',
    'state/ufw.txt',
    'rebuild reference, core/system/backup-infra.ts:141',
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
    'apt repo lists, server/manifest:37,40; older backups lack it',
  );
  infoPath(
    'etc/apt/preferences.d/',
    'etc/apt/preferences.d',
    'apt repo pinning, server/manifest:38,41; older backups lack it',
  );
  infoPath(
    'etc/apt/keyrings/',
    'etc/apt/keyrings',
    'apt repo keys, server/apt/dnsdist-21.list:1 + server/apt/nodejs.list:1; older backups lack them, fetch per manual/05-recovery.md:65,67',
  );
  infoPath(
    'etc/dnsdist/tls/',
    'etc/dnsdist/tls',
    'recreated by core/system/sync-dnsdist-cert.ts:37',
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

  return { fail, items, pass };
};

export const testRestore = async (
  ctx: ServerContext,
  opts: { backup: string; key?: string },
): Promise<RestoreOutcome> => {
  const { backup, key } = opts;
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
    if (backup.endsWith('.gpg')) {
      const r = await run(['gpg', '-d', '-o', outer, backup], {
        allowFail: true,
        runner: ctx.runner,
        stderr: 'capture',
        stdin: 'inherit',
      });
      if (r.code !== 0) {
        // bash: sed 's/^/  /' gpg.err | grep -v 'passphrase\|Pinentry' | head -5
        const lines = [`FAIL decrypt: gpg could not decrypt ${backup}`];
        for (const l of splitLines(r.stderr)
          .filter((l) => !/passphrase|Pinentry/.test(l))
          .slice(0, 5)) {
          lines.push(`  ${l}`);
        }
        return { kind: 'early', lines };
      }
    } else if (backup.endsWith('.age')) {
      if (key === undefined || !isFile(key)) {
        return {
          kind: 'early',
          lines: ['FAIL decrypt: .age backup needs --key <identity-file>'],
        };
      }
      const r = await run(['age', '-d', '-i', key, '-o', outer, backup], {
        allowFail: true,
        runner: ctx.runner,
        stderr: 'capture',
        stdin: 'ignore',
      });
      if (r.code !== 0) {
        // bash: head -3 age.err (raw, unfiltered)
        const lines = [`FAIL decrypt: age could not decrypt ${backup}`];
        for (const l of splitLines(r.stderr).slice(0, 3)) {
          lines.push(l);
        }
        return { kind: 'early', lines };
      }
    } else {
      return {
        kind: 'early',
        lines: ['FAIL decrypt: unknown backup type (expected .gpg or .age)'],
      };
    }

    // restore-test.sh:43-46
    const ext = await run(['tar', 'xf', outer, '-C', root], {
      allowFail: true,
      runner: ctx.runner,
      stderr: 'ignore',
      stdin: 'ignore',
    });
    if (ext.code !== 0) {
      return {
        kind: 'early',
        lines: ['FAIL extract: outer archive is not a readable tar'],
      };
    }
    const t = await checkRestoreTree(root, rootfs, ctx.runner);
    return { fail: t.fail, items: t.items, kind: 'report', pass: t.pass };
  } finally {
    unhook();
    cleanup();
  }
};
