import assert from 'node:assert/strict';
// tests/server/deploy.test.ts — deploy.ts (the deploy.sh port) against a
// temp-dir repo + server tree and a fake Runner: no real rsync/git/
// install/systemctl runs. The fake rsync apply really mirrors src→dst,
// honours --delete and moves overwritten/deleted files into --backup-dir
// so the prev/restore paths are exercised for real.
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import test, { afterEach } from 'node:test';

import type { ServerContext } from '../../core/runtime/context.ts';
import type { SpawnCall, SpawnHandler } from '../helpers.ts';

import { main } from '../../server/deploy.ts';
import {
  bin,
  cpHandler,
  errText,
  inText,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
} from '../helpers.ts';

interface Sim {
  dryOut: Record<string, string>;
  git: {
    checkoutFail?: string[];
    fetchFail?: boolean;
    log?: string;
    mergeFail?: boolean;
    rev?: string;
  };
  nodeCheckFail: boolean;
  reexecCode: number;
  rsyncFail: boolean;
  statOwner: string;
}

interface Fixture {
  binDir: string;
  calls: SpawnCall[];
  ctx: ServerContext;
  dir: string;
  handlers: Partial<Record<string, SpawnHandler>>;
  repo: string;
  sbinDir: string;
  sim: Sim;
  srv: string;
  state: string;
}

const cwd = process.cwd();
afterEach(() => {
  process.chdir(cwd);
});

// A manifest whose dir rows mirror repo trees and whose single file row
// (server/config.env) carries the given post-action.
const manifestText = (srv: string, fileAction = 'none'): string =>
  [
    '# deploy test fixture',
    `core/|${srv}/core/|root:root|dir|none`,
    `commands/|${srv}/commands/|root:root|dir|none`,
    `server/config.env|${srv}/config.env|root:root|644|${fileAction}`,
    '',
  ].join('\n');

// rsync --backup-dir semantics for the fake: a file that will be
// overwritten or deleted moves to <backup-dir>/<path relative to the
// transfer root> — the same <prev>/<abs server path> layout deploy.sh's
// restore() walks back.
const backupMove = (file: string, root: string, backupDir: string): void => {
  if (backupDir === '') {
    return;
  }
  const dest = join(backupDir, relative(root, file));
  mkdirSync(dirname(dest), { recursive: true });
  renameSync(file, dest);
};

const syncTree = (
  srcDir: string,
  dstDir: string,
  dstRoot: string,
  backupDir: string,
  del: boolean,
): void => {
  mkdirSync(dstDir, { recursive: true });
  for (const e of readdirSync(srcDir, { withFileTypes: true })) {
    const sp = join(srcDir, e.name);
    const dp = join(dstDir, e.name);
    if (e.isDirectory()) {
      syncTree(sp, dp, dstRoot, backupDir, del);
      continue;
    }
    if (existsSync(dp)) {
      backupMove(dp, dstRoot, backupDir);
    }
    mkdirSync(dirname(dp), { recursive: true });
    copyFileSync(sp, dp);
    chmodSync(dp, statSync(sp).mode & 0o7777);
  }
  if (del) {
    for (const e of readdirSync(dstDir, { withFileTypes: true })) {
      const dp = join(dstDir, e.name);
      if (!existsSync(join(srcDir, e.name))) {
        if (backupDir === '') {
          rmSync(dp, { force: true, recursive: true });
        } else {
          backupMove(dp, dstRoot, backupDir);
        }
      }
    }
  }
};

const fakeSync = (argv: string[]): { code?: number; stderr?: string } => {
  const backupArg = argv.find((a) => a.startsWith('--backup-dir='));
  const backupDir =
    backupArg === undefined ? '' : backupArg.slice('--backup-dir='.length);
  const del = argv.includes('--delete');
  const src = argv.at(-2) ?? '';
  const dst = argv.at(-1) ?? '';
  try {
    syncTree(src, dst, dst, backupDir, del);
    return {};
  } catch (err) {
    return {
      code: 1,
      stderr: `rsync: ${(err as NodeJS.ErrnoException).message}\n`,
    };
  }
};

const fixture = (): Fixture => {
  const { ctx, dir } = makeCtx({}, 1730000000000);
  const repo = ctx.repoDir;
  const srv = join(dir, 'srv');
  const state = ctx.deployStateDir;
  const binDir = ctx.binDir;
  const sbinDir = ctx.sbinDir;
  mkdirSync(join(repo, 'commands'), { recursive: true });
  mkdirSync(join(repo, 'server', 'lists'), { recursive: true });
  mkdirSync(join(repo, 'server', 'pihole'), { recursive: true });
  mkdirSync(join(repo, 'core'), { recursive: true });
  mkdirSync(join(srv, 'core'), { recursive: true });
  mkdirSync(join(srv, 'commands'), { recursive: true });
  mkdirSync(binDir, { recursive: true });
  mkdirSync(sbinDir, { recursive: true });
  // an in-sync baseline: identical trees, no pending removals
  writeFileSync(join(repo, 'core', 'a.ts'), 'a\n');
  writeFileSync(join(repo, 'commands', 'x.ts'), 'x\n');
  writeFileSync(join(repo, 'server', 'config.env'), 'K=V\n');
  writeFileSync(join(srv, 'core', 'a.ts'), 'a\n');
  writeFileSync(join(srv, 'commands', 'x.ts'), 'x\n');
  writeFileSync(join(srv, 'config.env'), 'K=V\n');
  chmodSync(join(srv, 'config.env'), 0o644);
  writeFileSync(join(repo, 'server', 'manifest'), manifestText(srv));
  writeFileSync(join(repo, 'server', 'links'), '');
  const sim: Sim = {
    dryOut: {},
    git: {},
    nodeCheckFail: false,
    reexecCode: 0,
    rsyncFail: false,
    statOwner: 'root:root',
  };
  const handlers: Partial<Record<string, SpawnHandler>> = {
    [bin.aptGet]: () => ({}),
    [bin.caddy]: () => ({}),
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.git]: (argv) => {
      const cmd = argv[1];
      if (cmd === 'fetch') {
        return sim.git.fetchFail
          ? { code: 1, stderr: 'fatal: fake fetch failure\n' }
          : {};
      }
      if (cmd === 'checkout') {
        const target = argv.at(-1) ?? '';
        return sim.git.checkoutFail?.includes(target)
          ? {
              code: 1,
              stderr: `error: pathspec '${target}' did not match\n`,
            }
          : {};
      }
      if (cmd === 'merge') {
        return sim.git.mergeFail
          ? { code: 1, stderr: 'fatal: Not possible to fast-forward\n' }
          : {};
      }
      if (cmd === 'rev-parse') {
        return { stdout: `${sim.git.rev ?? 'abc1234'}\n` };
      }
      if (cmd === 'log') {
        return { stdout: sim.git.log ?? '' };
      }
      return {};
    },
    [bin.install]: (argv) => {
      const mi = argv.indexOf('-m');
      const mode = mi >= 0 ? Number.parseInt(argv[mi + 1] ?? '', 8) : 0o644;
      const src = argv.at(-2) ?? '';
      const dst = argv.at(-1) ?? '';
      try {
        mkdirSync(dirname(dst), { recursive: true });
        copyFileSync(src, dst);
        chmodSync(dst, mode);
        return {};
      } catch (err) {
        return {
          code: 1,
          stderr: `install: cannot create regular file '${dst}': ${(err as NodeJS.ErrnoException).message}\n`,
        };
      }
    },
    [bin.pihole]: () => ({}),
    [bin.piholeFtl]: () => ({}),
    [bin.rsync]: (argv) => {
      if (argv.includes('--dry-run')) {
        return { stdout: sim.dryOut[argv.at(-1) ?? ''] ?? '' };
      }
      if (sim.rsyncFail) {
        return { code: 1, stderr: 'rsync error: fake failure\n' };
      }
      return fakeSync(argv);
    },
    [bin.sshd]: () => ({}),
    [bin.stat]: (argv) => {
      const p = argv.at(-1) ?? '';
      try {
        const mode = (statSync(p).mode & 0o7777).toString(8);
        return { stdout: `${mode}|${sim.statOwner}\n` };
      } catch {
        return {
          code: 1,
          stderr: `stat: cannot statx '${p}': No such file or directory\n`,
        };
      }
    },
    [bin.systemctl]: () => ({}),
    [bin.ufw]: () => ({}),
    [bin.unboundCheckconf]: () => ({}),
    [bin.visudo]: () => ({}),
    // the pre-S11 rollback path: a checked-out deploy.sh is exec'd directly
    [join(repo, 'dns', 'deploy.sh')]: () => ({}),
    [process.execPath]: (argv) => {
      if (argv[1] === '--check') {
        return sim.nodeCheckFail
          ? { code: 1, stderr: 'SyntaxError: Unexpected token\n' }
          : {};
      }
      // deploy.ts re-exec child
      return { code: sim.reexecCode };
    },
  };
  const { calls, runner } = makeRunner(handlers);
  ctx.runner = runner;
  return {
    binDir,
    calls,
    ctx,
    dir,
    handlers,
    repo,
    sbinDir,
    sim,
    srv,
    state,
  };
};

const runDeploy = async (
  f: Fixture,
  args: string[],
  input = 'y\n',
  opts: { reexec?: boolean } = {},
): Promise<{ code: number; err: string; out: string }> => {
  const { err, io, out } = makeIo();
  io.in = inText(input);
  const prev = process.env.NXD_DEPLOY_REEXEC;
  if (opts.reexec === true) {
    delete process.env.NXD_DEPLOY_REEXEC;
  } else {
    process.env.NXD_DEPLOY_REEXEC = '1';
  }
  try {
    const code = await main(f.ctx, args, io);
    return { code, err: errText(err), out: outText(out) };
  } finally {
    if (prev === undefined) {
      delete process.env.NXD_DEPLOY_REEXEC;
    } else {
      process.env.NXD_DEPLOY_REEXEC = prev;
    }
  }
};

const lastPath = (f: Fixture): string => join(f.state, 'last');
const prevDir = (f: Fixture): string => join(f.state, 'prev');
// --backup-dir=<prev>/<abs server path>: the server path is embedded
// verbatim under prev, so the backup of <srv>/core/x lives at
// <prev>/<srv>/core/x.
const prevFile = (f: Fixture, serverPath: string): string =>
  `${prevDir(f)}${serverPath}`;

void test('status reports in-sync without touching state', async () => {
  const f = fixture();
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:27,42
  assert.equal(
    r.out,
    'repo: abc1234 · deployed: none\nserver is in sync with the repo\n',
  );
  assert.equal(existsSync(lastPath(f)), false);
  assert.equal(existsSync(f.ctx.deployLog), false);
  // status skips fetch/checkout and never applies
  assert.equal(
    f.calls.some((c) => c.argv.includes('fetch')),
    false,
  );
  assert.equal(
    f.calls.some((c) => c.argv.includes('--backup')),
    false,
  );
});

void test('apply in-sync writes last, no deployed line or log', async () => {
  const f = fixture();
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:27,42-43 — the in-sync path records `last` but
  // never logs
  assert.equal(
    r.out,
    'repo: abc1234 · deployed: none\nserver is in sync with the repo\n',
  );
  assert.equal(readFileSync(lastPath(f), 'utf8'), 'abc1234\n');
  assert.equal(existsSync(f.ctx.deployLog), false);
});

void test('dry-run in-sync stays read-only', async () => {
  const f = fixture();
  const r = await runDeploy(f, ['dry-run']);
  assert.equal(r.code, 0);
  assert.equal(existsSync(lastPath(f)), false);
  assert.equal(existsSync(f.ctx.deployLog), false);
});

void test('file diff prints and prompt n cancels', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const r = await runDeploy(f, ['apply'], 'n\n');
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:46-47,51
  assert.ok(r.out.includes('files that differ:\n  server/config.env\n'));
  assert.ok(r.out.includes('cancelled\n'));
  assert.equal(readFileSync(join(f.srv, 'config.env'), 'utf8'), 'DIFF\n');
  assert.equal(existsSync(lastPath(f)), false);
  assert.equal(
    f.calls.some((c) => c.argv[0] === bin.install),
    false,
  );
});

void test('prompt EOF cancels like bash read', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const r = await runDeploy(f, ['apply'], '');
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:50-51 — EOF on the (y/n) read cancels too
  assert.ok(r.out.includes('cancelled\n'));
  assert.equal(readFileSync(join(f.srv, 'config.env'), 'utf8'), 'DIFF\n');
});

void test('prompt partial y without newline applies like bash read', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const r = await runDeploy(f, ['apply'], 'y');
  assert.equal(r.code, 0, r.out);
  // 4ab37d6:dns/deploy.sh:5,50-51 — no `set -e`: the read fails on EOF but
  // the partial 'y' stays in ans and [ "$ans" = y ] still applies
  assert.ok(
    r.out.includes('deployed abc1234. run file-check accept, then check\n'),
  );
  assert.equal(readFileSync(join(f.srv, 'config.env'), 'utf8'), 'K=V\n');
  assert.equal(readFileSync(lastPath(f), 'utf8'), 'abc1234\n');
});

void test('file row: mode-only diff detected via stat', async () => {
  const f = fixture();
  chmodSync(join(f.srv, 'config.env'), 0o600);
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:36,46-47 — the stat -c %a half
  assert.ok(r.out.includes('files that differ:\n  server/config.env\n'));
});

void test('file row: owner diff detected via stat', async () => {
  const f = fixture();
  f.sim.statOwner = 'root:www-data';
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:36,46-47 — the stat -c %U:%G half
  assert.ok(r.out.includes('files that differ:\n  server/config.env\n'));
});

void test('file row: missing server file detected', async () => {
  const f = fixture();
  rmSync(join(f.srv, 'config.env'));
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:36,46-47 — a missing side counts as differ
  assert.ok(r.out.includes('files that differ:\n  server/config.env\n'));
});

void test('file row: stat failure still marks the row changed', async () => {
  const f = fixture();
  f.handlers[bin.stat] = () => ({ code: 1, stderr: 'stat: cannot statx\n' });
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:36 — stat ... 2>/dev/null: empty output differs,
  // the deploy continues instead of aborting
  assert.ok(r.out.includes('files that differ:\n  server/config.env\n'));
});

void test('dir row: itemize diff, deletions listed, apply rsync argv', async () => {
  const f = fixture();
  const rowS = `${f.srv}/core/`;
  const src = `${f.repo}/core/`;
  f.sim.dryOut[rowS] =
    '>f.st...... a.ts\n*deleting   old.ts\n*deleting   sub/gone.ts -> /opt/nxd/x.ts\n';
  writeFileSync(join(f.srv, 'core', 'old.ts'), 'old\n');
  mkdirSync(join(f.srv, 'core', 'sub'), { recursive: true });
  writeFileSync(join(f.srv, 'core', 'sub', 'gone.ts'), 'gone\n');
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0, r.out);
  // 4ab37d6:dns/deploy.sh:46-47; `will be removed:` is new in S11 (Q13 —
  // no bash counterpart), every pending removal listed before the prompt
  // and the %L suffix stripped
  assert.ok(r.out.includes('files that differ:\n  core/\n'));
  assert.ok(
    r.out.includes(`will be removed:\n  ${rowS}old.ts\n  ${rowS}sub/gone.ts\n`),
  );
  // the apply rsync really deleted them into prev
  assert.equal(existsSync(join(f.srv, 'core', 'old.ts')), false);
  assert.equal(existsSync(join(f.srv, 'core', 'sub')), false);
  assert.equal(readFileSync(prevFile(f, `${rowS}old.ts`), 'utf8'), 'old\n');
  assert.equal(
    readFileSync(prevFile(f, `${rowS}sub/gone.ts`), 'utf8'),
    'gone\n',
  );
  // 4ab37d6:dns/deploy.sh:35,85 — plus S11's --delete (both calls) and
  // --itemize-changes (the scan; the mode-only-diff fix, backlog item 7)
  const scan = f.calls.find(
    (c) => c.argv[0] === bin.rsync && c.argv.includes('--dry-run'),
  );
  // stderr inherit: a failed scan aborts, so rsync's own error must print
  assert.ok(scan);
  assert.deepEqual(scan.options.stdio, ['ignore', 'pipe', 'inherit']);
  assert.deepEqual(scan.argv, [
    bin.rsync,
    '-rlpc',
    '--delete',
    '--dry-run',
    '--itemize-changes',
    src,
    rowS,
  ]);
  const apply = f.calls.find(
    (c) => c.argv[0] === bin.rsync && c.argv.includes('--backup'),
  );
  assert.deepEqual(apply?.argv, [
    bin.rsync,
    '-rlpc',
    '--delete',
    '--backup',
    `--backup-dir=${prevDir(f)}${rowS}`,
    src,
    rowS,
  ]);
  // 4ab37d6:dns/deploy.sh:137
  assert.ok(
    r.out.includes('deployed abc1234. run file-check accept, then check\n'),
  );
});

void test('mode-only itemize flag marks the dir row changed', async () => {
  const f = fixture();
  f.sim.dryOut[`${f.srv}/core/`] = '.f..p...... a.ts\n';
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // the p flag is an attribute-only diff the old --out-format=%n scan
  // (4ab37d6:dns/deploy.sh:35) missed — S11's --itemize-changes sees it
  assert.ok(r.out.includes('files that differ:\n  core/\n'));
});

void test('deletion-only dir row still applies --delete', async () => {
  const f = fixture();
  const rowS = `${f.srv}/core/`;
  f.sim.dryOut[rowS] = '*deleting   stale.ts\n';
  writeFileSync(join(f.srv, 'core', 'stale.ts'), 'stale\n');
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0, r.out);
  assert.equal(existsSync(join(f.srv, 'core', 'stale.ts')), false);
  assert.equal(readFileSync(prevFile(f, `${rowS}stale.ts`), 'utf8'), 'stale\n');
  assert.equal(
    f.calls.some((c) => c.argv[0] === bin.rsync && c.argv.includes('--backup')),
    true,
  );
});

void test('file row apply: cp -p backup then install -D', async () => {
  const f = fixture();
  const dst = join(f.srv, 'config.env');
  writeFileSync(dst, 'OLD\n');
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  assert.equal(readFileSync(dst, 'utf8'), 'K=V\n');
  assert.equal(readFileSync(prevFile(f, dst), 'utf8'), 'OLD\n');
  // 4ab37d6:dns/deploy.sh:88-89 — cp -p into prev, then install -D
  const inst = f.calls.find((c) => c.argv[0] === bin.install);
  assert.deepEqual(inst?.argv, [
    bin.install,
    '-D',
    '-o',
    'root',
    '-g',
    'root',
    '-m',
    '644',
    `${f.repo}/server/config.env`,
    dst,
  ]);
  const cp = f.calls.find((c) => c.argv[0] === bin.cp && c.argv.includes('-p'));
  assert.deepEqual(cp?.argv, [bin.cp, '-p', dst, prevFile(f, dst)]);
});

void test('systemd drop-in detects daemon-reload + restart actions', async () => {
  const f = fixture();
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    [
      '# fixture',
      'caddy-dropin|/etc/systemd/system/caddy.service.d/restart.conf|root:root|644|reload:caddy',
      'backup-timer|/etc/systemd/system/backup.timer|root:root|644|none',
      '',
    ].join('\n'),
  );
  // the real install would write /etc — record-only for this test
  f.handlers[bin.install] = () => ({});
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:91-95,119,125-126 — drop-in > timer > other
  // unit, actions deduped and sorted before systemctl runs
  const ctl = f.calls
    .filter((c) => c.argv[0] === bin.systemctl)
    .map((c) => c.argv.slice(1));
  assert.deepEqual(ctl, [
    ['daemon-reload'],
    ['reload', 'caddy'],
    ['restart', 'backup.timer'],
    ['restart', 'caddy.service'],
  ]);
});

void test('linter failure restores prev files and skips last', async () => {
  const f = fixture();
  const dst = join(f.srv, 'config.env');
  writeFileSync(dst, 'OLD\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'reload:caddy'),
  );
  f.handlers[bin.caddy] = () => ({ code: 1, stderr: 'adapt failed\n' });
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:103-104
  assert.ok(
    r.out.includes('validation failed: caddy - restoring previous files\n'),
  );
  assert.equal(readFileSync(dst, 'utf8'), 'OLD\n');
  assert.equal(existsSync(lastPath(f)), false);
  assert.deepEqual(
    f.calls
      .filter((c) => c.argv[0] === bin.systemctl)
      .map((c) => c.argv.slice(1)),
    [['daemon-reload']],
  );
});

void test('linter restore recreates parents for --delete-removed trees', async () => {
  const f = fixture();
  const rowS = `${f.srv}/core/`;
  f.sim.dryOut[rowS] = '*deleting   sub/gone.ts\n';
  mkdirSync(join(f.srv, 'core', 'sub'), { recursive: true });
  writeFileSync(join(f.srv, 'core', 'sub', 'gone.ts'), 'gone\n');
  const dst = join(f.srv, 'config.env');
  writeFileSync(dst, 'OLD\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'reload:caddy'),
  );
  f.handlers[bin.caddy] = () => ({ code: 1 });
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // rsync --delete moved the whole srv/core/sub tree into prev; the
  // restore must recreate the missing parent before cp -p
  assert.equal(
    readFileSync(join(f.srv, 'core', 'sub', 'gone.ts'), 'utf8'),
    'gone\n',
  );
  assert.equal(readFileSync(dst, 'utf8'), 'OLD\n');
});

void test('rsync apply failure prints copy failed and stops', async () => {
  const f = fixture();
  f.sim.dryOut[`${f.srv}/core/`] = '>f.st...... a.ts\n';
  f.sim.rsyncFail = true;
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:86
  assert.ok(
    r.out.includes(
      'copy failed: core/, deploy stopped (not marked as deployed)\n',
    ),
  );
  assert.equal(existsSync(lastPath(f)), false);
});

void test('node --check failure aborts with syntax error', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  f.sim.nodeCheckFail = true;
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:59-60 — node --check replaces nothing for .ts
  assert.ok(
    r.out.includes(`syntax error: ${join(f.repo, 'commands', 'x.ts')}\n`),
  );
});

void test('visudo failure rejects sudoers rows', async () => {
  const f = fixture();
  writeFileSync(
    join(f.repo, 'server', 'sudoers-nxd'),
    'ALL ALL=(ALL) NOPASSWD:ALL\n',
  );
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    [
      '# fixture',
      'server/sudoers-nxd|/etc/sudoers.d/nxd|root:root|440|none',
      '',
    ].join('\n'),
  );
  f.handlers[bin.visudo] = () => ({
    code: 1,
    stderr: '>>> /etc/sudoers.d/nxd: syntax error\n',
  });
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:67
  assert.ok(r.out.includes('sudoers invalid: server/sudoers-nxd\n'));
  assert.equal(existsSync(lastPath(f)), false);
});

void test('invalid list line aborts deploy', async () => {
  const f = fixture();
  writeFileSync(
    join(f.repo, 'server', 'lists', 'bad.txt'),
    'good.domain\nBAD LINE!!\n',
  );
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:72-73 — grep -vnE '<re>' | head -3
  assert.ok(
    r.out.includes(
      'invalid list line in server/lists/bad.txt:\n2:BAD LINE!!\n',
    ),
  );
});

void test('invalid pihole settings line aborts deploy', async () => {
  const f = fixture();
  writeFileSync(
    join(f.repo, 'server', 'pihole', 'settings'),
    'dns.blockingmode IP\nbad line here\n',
  );
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:77-78
  assert.ok(
    r.out.includes(
      'invalid line in server/pihole/settings:\n2:bad line here\n',
    ),
  );
});

void test('apt-install action runs update then install', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'apt-install:hello'),
  );
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:118 — update before install, in one action
  assert.deepEqual(
    f.calls.filter((c) => c.argv[0] === bin.aptGet).map((c) => c.argv.slice(1)),
    [['update'], ['install', '-y', 'hello']],
  );
});

void test('apt failure prints the rerun hint and aborts', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'apt-install:hello'),
  );
  f.handlers[bin.aptGet] = () => ({ code: 1 });
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:118
  assert.ok(
    r.out.includes(
      'apt update/install failed: hello; rerun: apt-get update && apt-get install -y hello\n',
    ),
  );
  assert.equal(existsSync(lastPath(f)), false);
});

void test('gravity failure warns but deploy continues', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'gravity'),
  );
  f.handlers[bin.pihole] = () => ({ code: 1 });
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:120,137 — the || echo keeps the deploy going
  assert.ok(r.out.includes('gravity update failed\n'));
  assert.ok(
    r.out.includes('deployed abc1234. run file-check accept, then check\n'),
  );
});

void test('pihole-config applies each settings line', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  writeFileSync(
    join(f.repo, 'server', 'pihole', 'settings'),
    'dns.blockingmode IP\ndns.revServers 1.1.1.1\n',
  );
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'pihole-config'),
  );
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:121-123 — grep-skipped lines, read k v fields
  assert.deepEqual(
    f.calls
      .filter((c) => c.argv[0] === bin.piholeFtl)
      .map((c) => c.argv.slice(1)),
    [
      ['--config', 'dns.blockingmode', 'IP'],
      ['--config', 'dns.revServers', '1.1.1.1'],
    ],
  );
});

void test('ufw-reload failure restores prev, retries, aborts', async () => {
  const f = fixture();
  const dst = join(f.srv, 'config.env');
  writeFileSync(dst, 'OLD\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'ufw-reload'),
  );
  let n = 0;
  f.handlers[bin.ufw] = () => (++n === 1 ? { code: 1 } : {});
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:124 — restore, retry, then abort
  assert.ok(r.out.includes('ufw reload failed, previous rules restored\n'));
  assert.equal(readFileSync(dst, 'utf8'), 'OLD\n');
  assert.equal(f.calls.filter((c) => c.argv[0] === bin.ufw).length, 2);
  assert.equal(existsSync(lastPath(f)), false);
});

void test('links created, correct links kept, stale nxd symlinks removed', async () => {
  const f = fixture();
  const repoX = join(f.repo, 'commands', 'x.ts');
  const repoA = join(f.repo, 'core', 'a.ts');
  writeFileSync(
    join(f.repo, 'server', 'links'),
    [
      `${join(f.binDir, 'mycmd')}|${repoX}`,
      `${join(f.binDir, 'already')}|${repoA}`,
      `${join(f.sbinDir, 'syscmd')}|${repoA}`,
      '',
    ].join('\n'),
  );
  symlinkSync(repoA, join(f.binDir, 'already'));
  // stale probes: targets under the repo parent that links does not list
  symlinkSync(join(f.srv, 'core', 'a.ts'), join(f.binDir, 'nxd-s11-probe'));
  symlinkSync(join(f.srv, 'x'), join(f.sbinDir, 'old-link'));
  // regular files and foreign-target links must survive
  writeFileSync(join(f.binDir, 'regular'), 'x\n');
  symlinkSync('/etc/hostname', join(f.binDir, 'foreign'));
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  // `will be removed:`/`remove link:` are new in S11 (Q13 — no bash
  // counterpart); the pending removals are listed before the prompt
  assert.ok(!r.out.includes('files that differ:'));
  assert.ok(
    r.out.includes(
      `will be removed:\n  link ${join(f.binDir, 'nxd-s11-probe')}\n  link ${join(f.sbinDir, 'old-link')}\n`,
    ),
  );
  // 4ab37d6:dns/deploy.sh:132 — link: only on create/repoint
  assert.ok(r.out.includes(`link: ${join(f.binDir, 'mycmd')}\n`));
  assert.ok(r.out.includes(`link: ${join(f.sbinDir, 'syscmd')}\n`));
  assert.ok(!r.out.includes(`link: ${join(f.binDir, 'already')}\n`));
  assert.ok(
    r.out.includes(`remove link: ${join(f.binDir, 'nxd-s11-probe')}\n`),
  );
  assert.ok(r.out.includes(`remove link: ${join(f.sbinDir, 'old-link')}\n`));
  assert.equal(readlinkSync(join(f.binDir, 'mycmd')), repoX);
  assert.equal(readlinkSync(join(f.binDir, 'already')), repoA);
  assert.equal(existsSync(join(f.binDir, 'nxd-s11-probe')), false);
  assert.equal(existsSync(join(f.sbinDir, 'old-link')), false);
  assert.equal(existsSync(join(f.binDir, 'regular')), true);
  assert.equal(readlinkSync(join(f.binDir, 'foreign')), '/etc/hostname');
});

void test('apply re-execs the checked-out deploy.ts once', async () => {
  const f = fixture();
  const tsPath = join(f.repo, 'server', 'deploy.ts');
  writeFileSync(tsPath, '// stub\n');
  const r = await runDeploy(f, ['apply'], 'y\n', { reexec: true });
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:20-22 — one guarded re-exec of the checkout
  const rex = f.calls.find((c) => c.argv[1] === tsPath);
  assert.ok(rex);
  assert.deepEqual(rex.argv, [process.execPath, tsPath, 'apply']);
  assert.equal(rex.options.env?.NXD_DEPLOY_REEXEC, '1');
  assert.deepEqual(rex.options.stdio, ['inherit', 'inherit', 'inherit']);
  // the parent returned the child's code before the status header
  assert.equal(
    f.calls.some((c) => c.argv.includes('rev-parse')),
    false,
  );
});

void test('S14 server/deploy.ts wins over a stale dns/deploy.ts', async () => {
  const f = fixture();
  const s14 = join(f.repo, 'server', 'deploy.ts');
  const old = join(f.repo, 'dns', 'deploy.ts');
  writeFileSync(s14, '// stub\n');
  mkdirSync(join(f.repo, 'dns'), { recursive: true });
  writeFileSync(old, '// stub\n');
  const r = await runDeploy(f, ['apply'], 'y\n', { reexec: true });
  assert.equal(r.code, 0);
  const rex = f.calls.find((c) => c.argv[1] === s14);
  assert.ok(rex);
  assert.deepEqual(rex.argv, [process.execPath, s14, 'apply']);
  assert.equal(
    f.calls.some((c) => c.argv[1] === old || c.argv[0] === old),
    false,
  );
});

void test('pre-S14 checkout re-execs dns/deploy.ts', async () => {
  const f = fixture();
  const tsPath = join(f.repo, 'dns', 'deploy.ts');
  mkdirSync(join(f.repo, 'dns'), { recursive: true });
  writeFileSync(tsPath, '// stub\n');
  const r = await runDeploy(f, ['apply'], 'y\n', { reexec: true });
  assert.equal(r.code, 0);
  const rex = f.calls.find((c) => c.argv[1] === tsPath);
  assert.ok(rex);
  assert.deepEqual(rex.argv, [process.execPath, tsPath, 'apply']);
  assert.equal(rex.options.env?.NXD_DEPLOY_REEXEC, '1');
});

void test('pre-S11 checkout re-execs deploy.sh directly', async () => {
  const f = fixture();
  const shPath = join(f.repo, 'dns', 'deploy.sh');
  mkdirSync(join(f.repo, 'dns'), { recursive: true });
  writeFileSync(shPath, '#!/bin/bash\n');
  chmodSync(shPath, 0o755);
  const r = await runDeploy(f, ['apply'], 'y\n', { reexec: true });
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:22 — the pre-S11 fallback execs deploy.sh
  // directly (shebang), no allowShell
  const rex = f.calls.find((c) => c.argv[0] === shPath);
  assert.ok(rex);
  assert.deepEqual(rex.argv, [shPath, 'apply']);
  assert.equal(rex.options.env?.NXD_DEPLOY_REEXEC, '1');
});

void test('checkout without a deploy script fails on stderr', async () => {
  const f = fixture();
  const r = await runDeploy(f, ['apply'], 'y\n', { reexec: true });
  assert.equal(r.code, 1);
  // new in S11 — the bash exec just failed with the shell's own error
  assert.equal(r.err, 'no deploy script in checkout\n');
});

void test('status never re-execs', async () => {
  const f = fixture();
  const tsPath = join(f.repo, 'server', 'deploy.ts');
  const r = await runDeploy(f, ['status'], '', { reexec: true });
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('server is in sync with the repo\n'));
  assert.equal(
    f.calls.every((c) => c.argv[1] !== tsPath && c.argv[0] !== tsPath),
    true,
  );
});

void test('missing repo clone fails with a message on stderr', async () => {
  const f = fixture();
  f.ctx.repoDir = join(f.dir, 'no-such-repo');
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 1);
  // deploy.sh:11 `cd || exit 1` still printed the shell's cd diagnostic
  assert.ok(r.err.includes('chdir'));
});

void test('git fetch failure', async () => {
  const f = fixture();
  f.sim.git.fetchFail = true;
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:14
  assert.equal(r.out, 'git fetch failed\n');
});

void test('non-fast-forward main fails', async () => {
  const f = fixture();
  f.sim.git.mergeFail = true;
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:16
  assert.equal(r.out, 'cannot fast-forward main\n');
});

void test('unknown commit fails', async () => {
  const f = fixture();
  f.sim.git.checkoutFail = ['deadbeef'];
  const r = await runDeploy(f, ['deadbeef']);
  assert.equal(r.code, 1);
  // 4ab37d6:dns/deploy.sh:17
  assert.equal(r.out, 'unknown commit: deadbeef\n');
});

void test('dash-prefixed mode is rejected before git checkout', async () => {
  const f = fixture();
  const r = await runDeploy(f, ['-x']);
  assert.equal(r.code, 1);
  // same message the failed checkout would print (4ab37d6:dns/deploy.sh:17)
  assert.equal(r.out, 'unknown commit: -x\n');
  assert.equal(
    f.calls.some((c) => c.argv[1] === 'checkout'),
    false,
  );
});

void test('status lists pending commits, capped at 10', async () => {
  const f = fixture();
  mkdirSync(f.state, { recursive: true });
  writeFileSync(lastPath(f), 'old123\n');
  const lines = Array.from({ length: 12 }, (_, i) => `c${i} subject`);
  f.sim.git.log = `${lines.join('\n')}\n`;
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // 4ab37d6:dns/deploy.sh:27-28 — header plus git log --oneline | head -10
  assert.ok(r.out.startsWith('repo: abc1234 · deployed: old123\n'));
  assert.ok(r.out.includes('c0 subject\n'));
  assert.ok(r.out.includes('c9 subject\n'));
  assert.ok(!r.out.includes('c10 subject'));
  assert.ok(r.out.includes('server is in sync with the repo\n'));
});

// Every server/links target must be a manifest-managed path — a link into the
// repo clone dangles whenever a checkout lacks the file (the deploy link
// broke exactly this way on a parked pre-S11 checkout; the fix targets the
// manifest-deployed /opt/nxd/dns/deploy.ts). Real files, no fixture.
void test('every links target is deployed by the manifest', () => {
  const manifest = readFileSync(
    new URL('../../server/manifest', import.meta.url),
    'utf8',
  );
  const targets = new Set<string>();
  const dirs: string[] = [];
  for (const line of manifest.split('\n')) {
    const [r = '', s = '', , m = ''] = line.split('|');
    if (r === '' || r.startsWith('#')) {
      continue;
    }
    if (m === 'dir') {
      dirs.push(s);
    } else {
      targets.add(s);
    }
  }
  const links = readFileSync(
    new URL('../../server/links', import.meta.url),
    'utf8',
  );
  for (const line of links.split('\n')) {
    if (line === '') {
      continue;
    }
    const t = line.slice(line.indexOf('|') + 1);
    assert.ok(
      targets.has(t) || dirs.some((d) => t.startsWith(d)),
      `link target not deployed by the manifest: ${t}`,
    );
  }
});
