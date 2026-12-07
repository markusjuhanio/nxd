// core/system/restore.ts — decrypt a backup into a temp dir and check
// that a restore has everything it needs. The command owns the usage
// and arg parsing and renders the outcome. Mac-side only: a .gpg
// backup decrypts via gpg's own passphrase prompt, a .age backup
// needs --key. The check items never carry file contents or secrets,
// and the temp copy is deleted. gpg/age/tar are bare names resolved
// via PATH (Homebrew prefixes) — the deliberate exception to the
// bin.ts absolute-path convention; the deployed copy on mini is
// inert.
import {
  existsSync,
  lstatSync,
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
  'safesearch',
  'scan_entries',
  'users',
];

const isDir = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

// an extracted member that is a symlink — or sits under one — escapes
// the archive root (`etc -> /etc`), so statSync/existsSync would check
// the host's files instead of the backup's. Walked component
// by component; a missing part reads as not-linked and the caller's own
// exists check reports it.
const isLinked = (base: string, rel: string): boolean => {
  let cur = base;
  for (const part of rel.split('/')) {
    cur = join(cur, part);
    try {
      if (lstatSync(cur).isSymbolicLink()) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
};

// a member name that would escape the extract root: absolute
// ('/', a leading '//' or a Windows drive) or holding a '..' path
// segment. tar's own defaults already refuse these — the pre-scan
// flags the archive instead of relying on the extractor.
const unsafeMember = (name: string): boolean => {
  return (
    name.startsWith('/') ||
    /^[a-zA-Z]:[\\/]/.test(name) ||
    name.split('/').includes('..')
  );
};

// member names come one per line from `tar tf`/`tar tzf` stdout.
const unsafeMembers = (list: string): boolean => {
  return splitLines(list).some(unsafeMember);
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

// every PASS/FAIL/INFO check the §4 runbook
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
  const need = (
    probe: (path: string) => boolean,
    label: string,
    p: string,
    consumer: string,
  ) => {
    if (isLinked(rootfs, p)) {
      bad(label, 'symlinked path in archive');
    } else if (probe(join(rootfs, p))) {
      ok(label);
    } else {
      bad(label, consumer);
    }
  };
  const needDir = (label: string, p: string, consumer: string) => {
    need(isDir, label, p, consumer);
  };
  const needFile = (label: string, p: string, consumer: string) => {
    need(isFile, label, p, consumer);
  };
  const infoAt = (base: string, label: string, p: string, note: string) => {
    if (isLinked(base, p)) {
      inf(label, 'symlinked (not followed)');
      return;
    }
    inf(label, existsSync(join(base, p)) ? 'present' : `absent (${note})`);
  };
  const infoOuter = (label: string, p: string, note: string) => {
    infoAt(root, label, p, note);
  };
  const infoPath = (label: string, p: string, note: string) => {
    infoAt(rootfs, label, p, note);
  };

  const silent = {
    allowFail: true,
    runner,
    stderr: 'ignore',
    stdin: 'ignore',
    stdout: 'ignore',
  } as const;

  // files.tgz exists and reads as a tgz
  // (consumer: docs/manual/05-recovery.md:42); a linked member is not
  // probed or extracted — its target could be a host file
  const filesTgz = join(root, 'files.tgz');
  const tgzLinked = isLinked(root, 'files.tgz');
  let tgzOk = false;
  let tgzUnsafe = false;
  if (!tgzLinked && isFile(filesTgz)) {
    // the tzf listing doubles as the member pre-scan — stdout is the
    // member names, one per line
    const r = await run(['tar', 'tzf', filesTgz], {
      ...silent,
      stdout: 'capture',
    });
    tgzOk = r.code === 0;
    tgzUnsafe = tgzOk && unsafeMembers(r.stdout);
  }
  if (tgzOk && !tgzUnsafe) {
    ok('files.tgz');
  } else {
    bad(
      'files.tgz',
      tgzLinked
        ? 'symlinked path in archive'
        : tgzUnsafe
          ? 'unsafe member name in archive'
          : 'manual/05-recovery.md:42',
    );
  }

  // extract files.tgz for the path checks — never one with unsafe
  // member names
  if (!tgzLinked && !tgzUnsafe && isFile(filesTgz)) {
    await run(['tar', 'xzf', filesTgz, '-C', rootfs], silent);
  }

  // restore runbook wholesale copies: docs/manual/05-recovery.md:59
  for (const p of [
    'etc',
    'opt',
    'srv',
    'usr/local',
    'var/lib/caddy',
    'var/lib/admin-audit',
    'home/markus',
  ]) {
    needDir(`${p}/`, p, 'manual/05-recovery.md:59');
  }

  // items named by restore steps
  needDir('opt/nxd/dns/', 'opt/nxd/dns', 'manual/05-recovery.md:69');
  needDir(
    'opt/nxd/dns/data/',
    'opt/nxd/dns/data',
    '04-operations-and-deploy.md:149-153',
  );
  // backup's consistent snapshot of the store; a backup without it
  // simply lacks the file → INFO, not FAIL
  const dataDb = join(root, 'state', 'data.sqlite');
  if (isLinked(root, 'state/data.sqlite')) {
    bad('state/data.sqlite', 'symlinked path in archive');
  } else if (!isFile(dataDb)) {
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
    'core/system/backups.ts:256',
  );
  needFile('etc/caddy/Caddyfile', 'etc/caddy/Caddyfile', 'deploy.ts:625');
  needFile(
    'etc/dnsdist/dnsdist.conf',
    'etc/dnsdist/dnsdist.conf',
    'deploy.ts:637',
  );
  needDir('etc/unbound/', 'etc/unbound', 'deploy.ts:648');
  needDir(
    'etc/systemd/system/',
    'etc/systemd/system',
    '04-operations-and-deploy.md:130-131',
  );
  needDir('etc/ufw/', 'etc/ufw', 'manual/05-recovery.md:71');
  needFile(
    'etc/ufw/before.rules',
    'etc/ufw/before.rules',
    'manual/05-recovery.md:71',
  );
  needFile('etc/cron.d/nxd', 'etc/cron.d/nxd', 'manual/05-recovery.md:71');
  needFile('etc/resolv.conf', 'etc/resolv.conf', 'manual/05-recovery.md:71');

  // caddy-side wildcard certs consumed by core/dnsdist/dnsdist.ts:51 —
  // count only, never print names. The walk root is guarded too:
  // dirent.isDirectory() below only keeps entries from being followed.
  const certRel = 'var/lib/caddy/.local/share/caddy/certificates';
  if (isLinked(rootfs, certRel)) {
    bad('caddy wildcard certs', 'symlinked path in archive');
  } else {
    let certs = 0;
    try {
      const certRoot = join(rootfs, certRel);
      // dirent.isDirectory() is false for a symlink — a linked dir
      // counts as absent instead of being followed out of the tree
      for (const l1 of readdirSync(certRoot, { withFileTypes: true })) {
        if (!l1.isDirectory()) {
          continue;
        }
        const d1 = join(certRoot, l1.name);
        for (const l2 of readdirSync(d1, { withFileTypes: true })) {
          if (l2.isDirectory()) {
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
      bad('caddy wildcard certs', 'core/dnsdist/dnsdist.ts:51');
    }
  }

  // produced but no restore-step consumer: reported, not failed
  // (state/ is in the outer archive)
  infoOuter(
    'state/packages.txt',
    'state/packages.txt',
    'rebuild reference, core/system/backups.ts:124',
  );
  infoOuter(
    'state/versions.txt',
    'state/versions.txt',
    'rebuild reference, core/system/backups.ts:164',
  );
  infoOuter(
    'state/hostname.txt',
    'state/hostname.txt',
    'rebuild reference, core/system/backups.ts:137',
  );
  infoOuter(
    'state/ufw.txt',
    'state/ufw.txt',
    'rebuild reference, core/system/backups.ts:121',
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
    'apt repo keys, server/apt/dnsdist-21.list:1 + server/apt/nodejs.list:1; older backups lack them, fetch per manual/05-recovery.md:63,65',
  );
  infoPath(
    'etc/dnsdist/tls/',
    'etc/dnsdist/tls',
    'recreated by core/dnsdist/dnsdist.ts:54',
  );
  infoPath(
    'usr/local/bin/',
    'usr/local/bin',
    'links recreated by deploy.ts:687-701',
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

    // decrypt the outer tar (the tool writes the plaintext tar
    // itself: binary output cannot pass through a utf8 capture, so
    // the output goes to a file with `-o`)
    if (backup.endsWith('.gpg')) {
      const r = await run(['gpg', '-d', '-o', outer, backup], {
        allowFail: true,
        runner: ctx.dependencies.runner,
        stderr: 'capture',
        stdin: 'inherit',
      });
      if (r.code !== 0) {
        // gpg stderr indented two spaces, passphrase/Pinentry lines
        // dropped, at most 5 lines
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
        runner: ctx.dependencies.runner,
        stderr: 'capture',
        stdin: 'ignore',
      });
      if (r.code !== 0) {
        // the first 3 age stderr lines, raw and unfiltered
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

    // member pre-scan before extraction: a name that is absolute or
    // climbs out via '..' flags the archive as unsafe — tar's defaults
    // would refuse it, the check does not rely on them
    const list = await run(['tar', 'tf', outer], {
      allowFail: true,
      runner: ctx.dependencies.runner,
      stderr: 'ignore',
      stdin: 'ignore',
    });
    if (list.code !== 0) {
      return {
        kind: 'early',
        lines: ['FAIL extract: outer archive is not a readable tar'],
      };
    }
    if (unsafeMembers(list.stdout)) {
      return {
        kind: 'early',
        lines: ['FAIL extract: outer archive has unsafe member names'],
      };
    }

    const ext = await run(['tar', 'xf', outer, '-C', root], {
      allowFail: true,
      runner: ctx.dependencies.runner,
      stderr: 'ignore',
      stdin: 'ignore',
    });
    if (ext.code !== 0) {
      return {
        kind: 'early',
        lines: ['FAIL extract: outer archive is not a readable tar'],
      };
    }

    const t = await checkRestoreTree(root, rootfs, ctx.dependencies.runner);
    return { fail: t.fail, items: t.items, kind: 'report', pass: t.pass };
  } finally {
    unhook();
    cleanup();
  }
};
