// core/system/restore.ts — decrypt a backup into a temp dir and check
// that a restore has everything it needs. The command owns the usage
// and arg parsing and renders the outcome. Mac-side only: a .gpg
// backup decrypts via gpg's own passphrase prompt, a .age backup
// needs --key. The check items never carry file contents or secrets,
// and the temp copy is deleted. gpg/age/tar are bare names resolved
// via PATH — the deliberate exception to the bin.ts absolute-path
// convention; the deployed copy on mini is inert.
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
import { isPreSplitStoreShape } from '../store/db.ts';

// The table set STORE_SCHEMA (core/store/schema.ts) creates — the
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
  'users',
];

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

// a symlink anywhere in the path escapes the archive root
// (`etc -> /etc`), so statSync/existsSync would check the host's
// files instead of the backup's. A missing part reads as not-linked
// and the caller's own exists check reports it.
const hasSymlinkInPath = (base: string, relativePath: string): boolean => {
  let currentPath = base;
  for (const part of relativePath.split('/')) {
    currentPath = join(currentPath, part);
    try {
      if (lstatSync(currentPath).isSymbolicLink()) {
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
const isUnsafeArchiveMemberName = (name: string): boolean => {
  return (
    name.startsWith('/') ||
    /^[a-zA-Z]:[\\/]/.test(name) ||
    name.split('/').includes('..')
  );
};

// member names come one per line from `tar tf`/`tar tzf` stdout.
const hasUnsafeArchiveMemberNames = (list: string): boolean => {
  return splitOutputLines(list).some(isUnsafeArchiveMemberName);
};

const splitOutputLines = (text: string): string[] => {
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
export const verifyRestoreTree = async (
  root: string,
  rootfs: string,
  runner?: Runner,
): Promise<RestoreTreeResult> => {
  const items: RestoreItem[] = [];
  let pass = 0;
  let fail = 0;
  const addPassItem = (label: string) => {
    items.push({ kind: 'pass', label });
    pass++;
  };
  const addFailItem = (label: string, consumer: string) => {
    items.push({ kind: 'fail', label, note: consumer });
    fail++;
  };
  const addInfoItem = (label: string, note: string) => {
    items.push({ kind: 'info', label, note });
  };
  const requireArchivePath = (
    probe: (path: string) => boolean,
    label: string,
    relativePath: string,
    consumer: string,
  ) => {
    if (hasSymlinkInPath(rootfs, relativePath)) {
      addFailItem(label, 'symlinked path in archive');
    } else if (probe(join(rootfs, relativePath))) {
      addPassItem(label);
    } else {
      addFailItem(label, consumer);
    }
  };
  const requireArchiveDirectory = (
    label: string,
    relativePath: string,
    consumer: string,
  ) => {
    requireArchivePath(isDirectory, label, relativePath, consumer);
  };
  const requireArchiveFile = (
    label: string,
    relativePath: string,
    consumer: string,
  ) => {
    requireArchivePath(isFile, label, relativePath, consumer);
  };
  const reportInfoAt = (
    base: string,
    label: string,
    relativePath: string,
    note: string,
  ) => {
    if (hasSymlinkInPath(base, relativePath)) {
      addInfoItem(label, 'symlinked (not followed)');
      return;
    }
    addInfoItem(
      label,
      existsSync(join(base, relativePath)) ? 'present' : `absent (${note})`,
    );
  };
  const reportOuterArchiveInfo = (
    label: string,
    relativePath: string,
    note: string,
  ) => {
    reportInfoAt(root, label, relativePath, note);
  };
  const reportExtractedPathInfo = (
    label: string,
    relativePath: string,
    note: string,
  ) => {
    reportInfoAt(rootfs, label, relativePath, note);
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
  const filesArchiveLinked = hasSymlinkInPath(root, 'files.tgz');
  let filesArchiveReadable = false;
  let filesArchiveUnsafe = false;
  if (!filesArchiveLinked && isFile(filesTgz)) {
    // the tzf listing doubles as the member pre-scan — stdout is the
    // member names, one per line
    const result = await run(['tar', 'tzf', filesTgz], {
      ...silent,
      stdout: 'capture',
    });
    filesArchiveReadable = result.code === 0;
    filesArchiveUnsafe =
      filesArchiveReadable && hasUnsafeArchiveMemberNames(result.stdout);
  }
  if (filesArchiveReadable && !filesArchiveUnsafe) {
    addPassItem('files.tgz');
  } else {
    addFailItem(
      'files.tgz',
      filesArchiveLinked
        ? 'symlinked path in archive'
        : filesArchiveUnsafe
          ? 'unsafe member name in archive'
          : 'manual/05-recovery.md:42',
    );
  }

  // extract files.tgz for the path checks — never one with unsafe
  // member names
  if (!filesArchiveLinked && !filesArchiveUnsafe && isFile(filesTgz)) {
    await run(['tar', 'xzf', filesTgz, '-C', rootfs], silent);
  }

  // restore runbook wholesale copies: docs/manual/05-recovery.md:59
  for (const relativePath of [
    'etc',
    'opt',
    'srv',
    'usr/local',
    'var/lib/caddy',
    'var/lib/admin-audit',
    'home/markus',
  ]) {
    requireArchiveDirectory(
      `${relativePath}/`,
      relativePath,
      'manual/05-recovery.md:59',
    );
  }

  // items named by restore steps
  requireArchiveDirectory(
    'opt/nxd/dns/',
    'opt/nxd/dns',
    'manual/05-recovery.md:69',
  );
  requireArchiveDirectory(
    'opt/nxd/dns/data/',
    'opt/nxd/dns/data',
    '04-operations-and-deploy.md:149-153',
  );
  // backup's consistent snapshot of the store; a backup without it
  // simply lacks the file → INFO, not FAIL
  const dataDb = join(root, 'state', 'data.sqlite');
  if (hasSymlinkInPath(root, 'state/data.sqlite')) {
    addFailItem('state/data.sqlite', 'symlinked path in archive');
  } else if (!isFile(dataDb)) {
    addInfoItem(
      'state/data.sqlite',
      'absent (backup predates the store snapshot)',
    );
  } else {
    const tables = new Set<string>();
    let readable = true;
    let preSplit = false;
    try {
      const db = new DatabaseSync(dataDb, { readOnly: true });
      try {
        preSplit = isPreSplitStoreShape(db);
        for (const row of db
          .prepare("SELECT name FROM sqlite_master WHERE type='table'")
          .all()) {
          tables.add(String(row.name));
        }
      } finally {
        db.close();
      }
    } catch {
      readable = false;
    }

    // a pre-split snapshot carries all eight table names but the old
    // columns — the service would refuse it, so the check fails it here
    if (readable && preSplit) {
      addFailItem('state/data.sqlite', 'pre-split store layout');
    } else if (
      readable &&
      STORE_TABLES.every((tableName) => tables.has(tableName))
    ) {
      addPassItem('state/data.sqlite');
    } else {
      addFailItem('state/data.sqlite', 'core/store/schema.ts STORE_SCHEMA');
    }
  }
  requireArchiveFile(
    'opt/nxd/dns/backup-recipient.txt',
    'opt/nxd/dns/backup-recipient.txt',
    'core/system/backups.ts:256',
  );
  requireArchiveFile(
    'etc/caddy/Caddyfile',
    'etc/caddy/Caddyfile',
    'deploy.ts:625',
  );
  requireArchiveFile(
    'etc/dnsdist/dnsdist.conf',
    'etc/dnsdist/dnsdist.conf',
    'deploy.ts:637',
  );
  requireArchiveDirectory('etc/unbound/', 'etc/unbound', 'deploy.ts:648');
  requireArchiveDirectory(
    'etc/systemd/system/',
    'etc/systemd/system',
    '04-operations-and-deploy.md:130-131',
  );
  requireArchiveDirectory('etc/ufw/', 'etc/ufw', 'manual/05-recovery.md:71');
  requireArchiveFile(
    'etc/ufw/before.rules',
    'etc/ufw/before.rules',
    'manual/05-recovery.md:71',
  );
  requireArchiveFile(
    'etc/cron.d/nxd',
    'etc/cron.d/nxd',
    'manual/05-recovery.md:71',
  );
  requireArchiveFile(
    'etc/resolv.conf',
    'etc/resolv.conf',
    'manual/05-recovery.md:71',
  );

  // caddy-side wildcard certs consumed by core/dnsdist/dnsdist.ts:51 —
  // count only, never print names. The walk root is guarded too:
  // dirent.isDirectory() below only keeps entries from being followed.
  const certificateRelativePath =
    'var/lib/caddy/.local/share/caddy/certificates';
  if (hasSymlinkInPath(rootfs, certificateRelativePath)) {
    addFailItem('caddy wildcard certs', 'symlinked path in archive');
  } else {
    let certs = 0;
    try {
      const certRoot = join(rootfs, certificateRelativePath);
      // dirent.isDirectory() is false for a symlink — a linked dir
      // counts as absent instead of being followed out of the tree
      for (const issuerEntry of readdirSync(certRoot, {
        withFileTypes: true,
      })) {
        if (!issuerEntry.isDirectory()) {
          continue;
        }
        const issuerPath = join(certRoot, issuerEntry.name);
        for (const certificateEntry of readdirSync(issuerPath, {
          withFileTypes: true,
        })) {
          if (certificateEntry.isDirectory()) {
            certs++;
          }
        }
      }
    } catch {
      /* missing certificates dir counts as 0 */
    }
    if (certs > 0) {
      addPassItem(`caddy wildcard certs (${certs})`);
    } else {
      addFailItem('caddy wildcard certs', 'core/dnsdist/dnsdist.ts:51');
    }
  }

  // produced but no restore-step consumer: reported, not failed
  // (state/ is in the outer archive)
  reportOuterArchiveInfo(
    'state/packages.txt',
    'state/packages.txt',
    'rebuild reference, core/system/backups.ts:124',
  );
  reportOuterArchiveInfo(
    'state/versions.txt',
    'state/versions.txt',
    'rebuild reference, core/system/backups.ts:164',
  );
  reportOuterArchiveInfo(
    'state/hostname.txt',
    'state/hostname.txt',
    'rebuild reference, core/system/backups.ts:137',
  );
  reportOuterArchiveInfo(
    'state/ufw.txt',
    'state/ufw.txt',
    'rebuild reference, core/system/backups.ts:121',
  );
  reportExtractedPathInfo(
    'etc/ssh/',
    'etc/ssh',
    'sshd_config.d via manifest:14, not in restore docs',
  );
  reportExtractedPathInfo(
    'etc/NetworkManager/system-connections/',
    'etc/NetworkManager/system-connections',
    'not in restore docs',
  );
  reportExtractedPathInfo(
    'home/markus/configs/',
    'home/markus/configs',
    'not in restore docs',
  );
  reportExtractedPathInfo(
    'home/markus/.ssh/',
    'home/markus/.ssh',
    'not in restore docs',
  );
  reportExtractedPathInfo(
    'var/spool/cron/crontabs/root',
    'var/spool/cron/crontabs/root',
    'not in restore docs',
  );
  reportExtractedPathInfo(
    'etc/apt/apt.conf.d/20auto-upgrades',
    'etc/apt/apt.conf.d/20auto-upgrades',
    'not in restore docs',
  );
  reportExtractedPathInfo(
    'etc/apt/sources.list.d/',
    'etc/apt/sources.list.d',
    'apt repo lists, server/manifest:37,40; older backups lack it',
  );
  reportExtractedPathInfo(
    'etc/apt/preferences.d/',
    'etc/apt/preferences.d',
    'apt repo pinning, server/manifest:38,41; older backups lack it',
  );
  reportExtractedPathInfo(
    'etc/apt/keyrings/',
    'etc/apt/keyrings',
    'apt repo keys, server/apt/dnsdist-21.list:1 + server/apt/nodejs.list:1; older backups lack them, fetch per manual/05-recovery.md:63,65',
  );
  reportExtractedPathInfo(
    'etc/dnsdist/tls/',
    'etc/dnsdist/tls',
    'recreated by core/dnsdist/dnsdist.ts:54',
  );
  reportExtractedPathInfo(
    'usr/local/bin/',
    'usr/local/bin',
    'links recreated by deploy.ts:687-701',
  );
  reportExtractedPathInfo(
    'usr/local/sbin/',
    'usr/local/sbin',
    'deploy creates no links here since S12 — kept for foreign content',
  );
  reportExtractedPathInfo(
    'srv/profile/',
    'srv/profile',
    'covered by srv/ check',
  );

  return { fail, items, pass };
};

export const testBackupRestore = async (
  context: ServerContext,
  options: { backup: string; key?: string },
): Promise<RestoreOutcome> => {
  const { backup, key } = options;
  const workDirectory = mkdtempSync(join(tmpdir(), 'restore-test-'));
  const cleanup = () => {
    rmSync(workDirectory, { force: true, recursive: true });
  };
  const unhook = trapSignals(cleanup);
  try {
    const root = join(workDirectory, 'root');
    const rootfs = join(workDirectory, 'rootfs');
    mkdirSync(root, { recursive: true });
    mkdirSync(rootfs, { recursive: true });
    const outer = join(workDirectory, 'outer.tar');

    // decrypt the outer tar (the tool writes the plaintext tar
    // itself: binary output cannot pass through a utf8 capture, so
    // the output goes to a file with `-o`)
    if (backup.endsWith('.gpg')) {
      const result = await run(['gpg', '-d', '-o', outer, backup], {
        allowFail: true,
        runner: context.dependencies.runner,
        stderr: 'capture',
        stdin: 'inherit',
      });
      if (result.code !== 0) {
        // gpg stderr indented two spaces, passphrase/Pinentry lines
        // dropped, at most 5 lines
        const lines = [`FAIL decrypt: gpg could not decrypt ${backup}`];
        for (const line of splitOutputLines(result.stderr)
          .filter((line) => !/passphrase|Pinentry/.test(line))
          .slice(0, 5)) {
          lines.push(`  ${line}`);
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
      const result = await run(['age', '-d', '-i', key, '-o', outer, backup], {
        allowFail: true,
        runner: context.dependencies.runner,
        stderr: 'capture',
        stdin: 'ignore',
      });
      if (result.code !== 0) {
        // the first 3 age stderr lines, raw and unfiltered
        const lines = [`FAIL decrypt: age could not decrypt ${backup}`];
        for (const line of splitOutputLines(result.stderr).slice(0, 3)) {
          lines.push(line);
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
      runner: context.dependencies.runner,
      stderr: 'ignore',
      stdin: 'ignore',
    });
    if (list.code !== 0) {
      return {
        kind: 'early',
        lines: ['FAIL extract: outer archive is not a readable tar'],
      };
    }
    if (hasUnsafeArchiveMemberNames(list.stdout)) {
      return {
        kind: 'early',
        lines: ['FAIL extract: outer archive has unsafe member names'],
      };
    }

    const extractResult = await run(['tar', 'xf', outer, '-C', root], {
      allowFail: true,
      runner: context.dependencies.runner,
      stderr: 'ignore',
      stdin: 'ignore',
    });
    if (extractResult.code !== 0) {
      return {
        kind: 'early',
        lines: ['FAIL extract: outer archive is not a readable tar'],
      };
    }

    const treeResult = await verifyRestoreTree(
      root,
      rootfs,
      context.dependencies.runner,
    );
    return {
      fail: treeResult.fail,
      items: treeResult.items,
      kind: 'report',
      pass: treeResult.pass,
    };
  } finally {
    unhook();
    cleanup();
  }
};
