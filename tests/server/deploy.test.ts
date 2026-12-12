import assert from 'node:assert/strict';
// tests/server/deploy.test.ts — deploy.ts (the deploy port) against a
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

import { NxdError } from '../../core/runtime/errors.ts';
import { main } from '../../server/deploy.ts';
import {
  cpHandler,
  inText,
  makeCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
} from '../helpers.ts';

interface Sim {
  dryOut: Record<string, string>;
  git: {
    checkoutFail?: string[];
    fetchFail?: boolean;
    log?: string;
    mergeFail?: boolean;
    rev?: string;
    tags?: Record<string, string>;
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
  assert.equal(process.cwd(), cwd);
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
// transfer root> — the same <prev>/<abs server path> layout deploy's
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
  mkdirSync(join(repo, 'core'), { recursive: true });
  mkdirSync(join(repo, 'core', 'lists', 'custom'), { recursive: true });
  mkdirSync(join(repo, 'server'), { recursive: true });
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
    [process.execPath]: (argv) => {
      if (argv[1] === '--check') {
        return sim.nodeCheckFail
          ? { code: 1, stderr: 'SyntaxError: Unexpected token\n' }
          : {};
      }
      // deploy.ts re-exec child
      return { code: sim.reexecCode };
    },
    [programPaths.aptGet]: () => ({}),
    [programPaths.caddy]: () => ({}),
    [programPaths.cp]: cpHandler,
    [programPaths.dnsdist]: () => ({}),
    [programPaths.git]: (argv) => {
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
      if (cmd === 'tag') {
        return { stdout: sim.git.tags?.[argv.at(-1) ?? ''] ?? '' };
      }
      return {};
    },
    [programPaths.install]: (argv) => {
      const mi = argv.indexOf('-m');
      const mode = mi >= 0 ? Number.parseInt(argv[mi + 1] ?? '', 8) : 0o644;
      const src = argv.at(-2) ?? '';
      const dst = argv.at(-1) ?? '';
      // a manifest row targeting real /etc is record-only — the test
      // host's /etc is never written
      if (dst.startsWith('/etc/')) {
        return {};
      }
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
    [programPaths.rsync]: (argv) => {
      if (argv.includes('--dry-run')) {
        return { stdout: sim.dryOut[argv.at(-1) ?? ''] ?? '' };
      }
      if (sim.rsyncFail) {
        return { code: 1, stderr: 'rsync error: fake failure\n' };
      }
      return fakeSync(argv);
    },
    [programPaths.sshd]: () => ({}),
    [programPaths.stat]: (argv) => {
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
    [programPaths.systemctl]: () => ({}),
    [programPaths.ufw]: () => ({}),
    [programPaths.unboundCheckconf]: () => ({}),
    [programPaths.visudo]: () => ({}),
  };
  const { calls, runner } = makeRunner(handlers);
  ctx.dependencies.runner = runner;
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
  io.stdin = inText(input);
  const prev = process.env.NXD_DEPLOY_REEXEC;
  if (opts.reexec === true) {
    delete process.env.NXD_DEPLOY_REEXEC;
  } else {
    process.env.NXD_DEPLOY_REEXEC = '1';
  }
  try {
    const code = await main(f.ctx, args, io);
    return { code, err: stderrText(err), out: stdoutText(out) };
  } finally {
    if (prev === undefined) {
      delete process.env.NXD_DEPLOY_REEXEC;
    } else {
      process.env.NXD_DEPLOY_REEXEC = prev;
    }
  }
};

const lastPath = (f: Fixture): string => join(f.state, 'last');
const pendingPath = (f: Fixture): string => join(f.state, 'pending');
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
  // the in-sync path records `last` but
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

void test('status shows the tag when HEAD is tagged', async () => {
  const f = fixture();
  f.sim.git.tags = { HEAD: 'v1.4\n' };
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  assert.ok(r.out.startsWith('repo: abc1234 (v1.4) · deployed: none\n'));
});

void test('status shows the tag on the deployed hash only', async () => {
  const f = fixture();
  mkdirSync(f.state, { recursive: true });
  writeFileSync(lastPath(f), 'old123\n');
  f.sim.git.tags = { old123: 'v1.3\n' };
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  assert.ok(r.out.startsWith('repo: abc1234 · deployed: old123 (v1.3)\n'));
});

void test('status reuses the repo tag lookup when hashes match', async () => {
  const f = fixture();
  mkdirSync(f.state, { recursive: true });
  writeFileSync(lastPath(f), 'abc1234\n');
  f.sim.git.tags = { HEAD: 'v1.4\nv1.4-hotfix\n' };
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  assert.ok(
    r.out.startsWith(
      'repo: abc1234 (v1.4, v1.4-hotfix) · deployed: abc1234 (v1.4, v1.4-hotfix)\n',
    ),
  );
  // one tag lookup total — the deployed side reuses HEAD's
  assert.equal(f.calls.filter((c) => c.argv[1] === 'tag').length, 1);
});

void test('file diff prints and prompt n cancels', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const r = await runDeploy(f, ['apply'], 'n\n');
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('files that differ:\n  server/config.env\n'));
  assert.ok(r.out.includes('cancelled\n'));
  assert.equal(readFileSync(join(f.srv, 'config.env'), 'utf8'), 'DIFF\n');
  assert.equal(existsSync(lastPath(f)), false);
  assert.equal(
    f.calls.some((c) => c.argv[0] === programPaths.install),
    false,
  );
});

void test('prompt EOF cancels like bash read', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const r = await runDeploy(f, ['apply'], '');
  assert.equal(r.code, 0);
  // EOF on the (y/n) read cancels too
  assert.ok(r.out.includes('cancelled\n'));
  assert.equal(readFileSync(join(f.srv, 'config.env'), 'utf8'), 'DIFF\n');
});

void test('prompt partial y without newline applies like bash read', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const r = await runDeploy(f, ['apply'], 'y');
  assert.equal(r.code, 0, r.out);
  // no `set -e`: the read fails on EOF but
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
  // the stat -c %a half
  assert.ok(r.out.includes('files that differ:\n  server/config.env\n'));
});

void test('file row: owner diff detected via stat', async () => {
  const f = fixture();
  f.sim.statOwner = 'root:www-data';
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // the stat -c %U:%G half
  assert.ok(r.out.includes('files that differ:\n  server/config.env\n'));
});

void test('file row: missing server file detected', async () => {
  const f = fixture();
  rmSync(join(f.srv, 'config.env'));
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // a missing side counts as differ
  assert.ok(r.out.includes('files that differ:\n  server/config.env\n'));
});

void test('file row: stat failure still marks the row changed', async () => {
  const f = fixture();
  f.handlers[programPaths.stat] = () => ({
    code: 1,
    stderr: 'stat: cannot statx\n',
  });
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // stat ... 2>/dev/null: empty output differs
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
  // `will be removed:` is new in S11 (Q13 —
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
  // plus S11's --delete (both calls) and
  // --itemize-changes (the scan; the mode-only-diff fix, backlog item 7)
  const scan = f.calls.find(
    (c) => c.argv[0] === programPaths.rsync && c.argv.includes('--dry-run'),
  );
  // stderr inherit: a failed scan aborts, so rsync's own error must print
  assert.ok(scan);
  assert.deepEqual(scan.options.stdio, ['ignore', 'pipe', 'inherit']);
  assert.deepEqual(scan.argv, [
    programPaths.rsync,
    '-rlpc',
    '--delete',
    '--dry-run',
    '--itemize-changes',
    src,
    rowS,
  ]);
  const apply = f.calls.find(
    (c) => c.argv[0] === programPaths.rsync && c.argv.includes('--backup'),
  );
  assert.deepEqual(apply?.argv, [
    programPaths.rsync,
    '-rlpc',
    '--delete',
    '--backup',
    `--backup-dir=${prevDir(f)}${rowS}`,
    src,
    rowS,
  ]);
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
  // missed — S11's --itemize-changes sees it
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
    f.calls.some(
      (c) => c.argv[0] === programPaths.rsync && c.argv.includes('--backup'),
    ),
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
  // cp -p into prev, then install -D
  const inst = f.calls.find((c) => c.argv[0] === programPaths.install);
  assert.deepEqual(inst?.argv, [
    programPaths.install,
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
  const cp = f.calls.find(
    (c) => c.argv[0] === programPaths.cp && c.argv.includes('-p'),
  );
  assert.deepEqual(cp?.argv, [programPaths.cp, '-p', dst, prevFile(f, dst)]);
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
  f.handlers[programPaths.install] = () => ({});
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  // drop-in > timer > other
  // unit, actions deduped and sorted before systemctl runs
  const ctl = f.calls
    .filter((c) => c.argv[0] === programPaths.systemctl)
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
  // the gate keys off the changed row's server path — an /etc/caddy/
  // file row fires the caddy check even with `after: none`
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    `${manifestText(f.srv)}server/caddy.conf|/etc/caddy/Caddyfile|root:root|644|none\n`,
  );
  f.handlers[programPaths.caddy] = () => ({
    code: 1,
    stderr: 'adapt failed\n',
  });
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  assert.ok(
    r.out.includes('validation failed: caddy - restoring previous files\n'),
  );
  assert.equal(readFileSync(dst, 'utf8'), 'OLD\n');
  assert.equal(existsSync(lastPath(f)), false);
  assert.deepEqual(
    f.calls
      .filter((c) => c.argv[0] === programPaths.systemctl)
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
    `${manifestText(f.srv)}server/caddy.conf|/etc/caddy/Caddyfile|root:root|644|none\n`,
  );
  f.handlers[programPaths.caddy] = () => ({ code: 1 });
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

void test('rollback removes a file the copy added', async () => {
  const f = fixture();
  rmSync(join(f.srv, 'config.env'));
  writeFileSync(join(f.srv, 'core', 'a.ts'), 'OLD\n');
  f.sim.dryOut[`${f.srv}/core/`] = '>f.st...... a.ts\n';
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    `${manifestText(f.srv)}server/caddy.conf|/etc/caddy/Caddyfile|root:root|644|none\n`,
  );
  f.handlers[programPaths.caddy] = () => ({ code: 1 });
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  assert.ok(
    r.out.includes('validation failed: caddy - restoring previous files\n'),
  );
  // 4e S1 — the added file is gone, the overwritten one restored
  assert.equal(existsSync(join(f.srv, 'config.env')), false);
  assert.equal(readFileSync(join(f.srv, 'core', 'a.ts'), 'utf8'), 'OLD\n');
});

void test('rollback removes entries a dir row added', async () => {
  const f = fixture();
  writeFileSync(join(f.repo, 'core', 'new.ts'), 'new\n');
  mkdirSync(join(f.repo, 'core', 'sub'), { recursive: true });
  writeFileSync(join(f.repo, 'core', 'sub', 'added.ts'), 's\n');
  writeFileSync(join(f.srv, 'config.env'), 'OLD\n');
  f.sim.dryOut[`${f.srv}/core/`] = '>f+++++++++ new.ts\n';
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    `${manifestText(f.srv)}server/caddy.conf|/etc/caddy/Caddyfile|root:root|644|none\n`,
  );
  f.handlers[programPaths.caddy] = () => ({ code: 1 });
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // the file and the directory rsync added are gone after restore
  assert.equal(existsSync(join(f.srv, 'core', 'new.ts')), false);
  assert.equal(existsSync(join(f.srv, 'core', 'sub')), false);
  assert.equal(readFileSync(join(f.srv, 'config.env'), 'utf8'), 'OLD\n');
});

// W23 — caddy adapt must see the same env the unit loads:
// config.env + ovh.env merged, ovh values winning (caddyEnvironment)
void test('linter caddy adapt gets config.env + ovh.env', async () => {
  const f = fixture();
  // the gate keys off the changed row's server path — the /etc/caddy/
  // row fires caddy adapt even though its action is `none`
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    'server/caddy.conf|/etc/caddy/Caddyfile|root:root|644|none\n',
  );
  writeFileSync(f.ctx.configEnv, 'DOMAIN=example.com\nOVH_ENDPOINT=stale\n');
  mkdirSync(dirname(f.ctx.caddyOvhEnv), { recursive: true });
  writeFileSync(
    f.ctx.caddyOvhEnv,
    'OVH_ENDPOINT=https://api.ovh.test/1.0\nOVH_APPLICATION_KEY=appkey\n',
  );
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  const adapt = f.calls.find(
    (c) => c.argv[0] === programPaths.caddy && c.argv[1] === 'adapt',
  );
  assert.ok(adapt);
  const env = adapt.options.env as Record<string, string>;
  assert.equal(env.DOMAIN, 'example.com');
  // ovh.env overrides config.env
  assert.equal(env.OVH_ENDPOINT, 'https://api.ovh.test/1.0');
  assert.equal(env.OVH_APPLICATION_KEY, 'appkey');
});

void test('rsync apply failure prints copy failed and stops', async () => {
  const f = fixture();
  f.sim.dryOut[`${f.srv}/core/`] = '>f.st...... a.ts\n';
  f.sim.rsyncFail = true;
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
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
  // node --check replaces nothing for .ts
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
  f.handlers[programPaths.visudo] = () => ({
    code: 1,
    stderr: '>>> /etc/sudoers.d/nxd: syntax error\n',
  });
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  assert.ok(r.out.includes('sudoers invalid: server/sudoers-nxd\n'));
  assert.equal(existsSync(lastPath(f)), false);
});

void test('invalid list line aborts deploy', async () => {
  const f = fixture();
  writeFileSync(
    join(f.repo, 'core', 'lists', 'custom', 'bad.txt'),
    'good.domain\nBAD LINE!!\n',
  );
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // grep -vnE '<re>' | head -3
  assert.ok(
    r.out.includes(
      'invalid list line in core/lists/custom/bad.txt:\n2:BAD LINE!!\n',
    ),
  );
});

void test('a manifest post-action outside the vocabulary fails before copying', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'bogus'),
  );
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // the bad row prints; status fails the same way (4e S1)
  assert.ok(
    r.out.includes(
      `invalid post-action in server/manifest:\nserver/config.env|${f.srv}/config.env|root:root|644|bogus\n`,
    ),
  );
  const rs = await runDeploy(f, ['status']);
  assert.equal(rs.code, 1);
  assert.ok(rs.out.includes('invalid post-action in server/manifest:'));
  // the failure lands before the scan and any copy — no rsync, no
  // install, no pending write
  assert.equal(
    f.calls.some(
      (c) =>
        c.argv[0] === programPaths.install || c.argv[0] === programPaths.rsync,
    ),
    false,
  );
  assert.equal(existsSync(pendingPath(f)), false);
});

// 4e scan — a payload's first char can never be '-': an option-shaped
// action would be read as flags by systemctl/apt-get
void test('option-shaped manifest payloads fail before copying', async () => {
  const f = fixture();
  const bad = [
    'apt-install:-oDpkg::Options::=--force-confold',
    'apt-install:--reinstall',
    'reload:--force',
    'restart:--force',
    'restart:-x',
  ];
  for (const a of bad) {
    writeFileSync(join(f.repo, 'server', 'manifest'), manifestText(f.srv, a));
    const r = await runDeploy(f, ['apply']);
    assert.equal(r.code, 1, a);
    assert.ok(
      r.out.includes(
        `invalid post-action in server/manifest:\nserver/config.env|${f.srv}/config.env|root:root|644|${a}\n`,
      ),
    );
    // the failure lands before the scan and any copy
    assert.equal(
      f.calls.some(
        (c) =>
          c.argv[0] === programPaths.install ||
          c.argv[0] === programPaths.rsync,
      ),
      false,
    );
    assert.equal(existsSync(pendingPath(f)), false);
  }
});

// 4e scan — the post-action loop re-checks each merged action: a
// hand-made pending line with an option-shaped payload hits the
// unknown-action throw instead of systemctl/apt-get
void test('an option-shaped pending line fails loudly', async () => {
  const f = fixture();
  mkdirSync(f.state, { recursive: true });
  writeFileSync(pendingPath(f), 'restart:--force\napt-install:-oX\n');
  await assert.rejects(runDeploy(f, ['apply']), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    // sorted order: apt-install:-oX runs into the check first
    assert.equal(err.message, 'unknown post-action: apt-install:-oX');
    return true;
  });
  // the file was rewritten sorted before the copy loop and survives
  // for the next deploy
  assert.equal(
    readFileSync(pendingPath(f), 'utf8'),
    'apt-install:-oX\nrestart:--force\n',
  );
  assert.equal(
    f.calls.some(
      (c) =>
        c.argv[0] === programPaths.systemctl ||
        c.argv[0] === programPaths.aptGet,
    ),
    false,
  );
});

// 4e scan — the linter gate keys off the changed row's server path, so
// a config row with `after: none` still gets its syntax check
void test('the linter gate fires on a changed /etc/ssh row with after: none', async () => {
  const f = fixture();
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    'server/sshd.conf|/etc/ssh/sshd_config.d/nxd.conf|root:root|644|none\n',
  );
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(
    f.calls
      .filter((c) => c.argv[0] === programPaths.sshd)
      .map((c) => c.argv.slice(1)),
    [['-t']],
  );
});

void test('the linter gate fires on a changed /etc/unbound row with after: none', async () => {
  const f = fixture();
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    'server/unbound.conf|/etc/unbound/unbound.conf.d/nxd.conf|root:root|644|none\n',
  );
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0, r.out);
  assert.equal(
    f.calls.some((c) => c.argv[0] === programPaths.unboundCheckconf),
    true,
  );
});

void test('the linter gate stays quiet for unrelated changes', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0, r.out);
  for (const b of [
    programPaths.caddy,
    programPaths.dnsdist,
    programPaths.sshd,
    programPaths.unboundCheckconf,
  ]) {
    assert.equal(
      f.calls.some((c) => c.argv[0] === b),
      false,
    );
  }
});

void test('a manifest path outside the allowed shapes fails before copying', async () => {
  const f = fixture();
  // r absolute or carrying `..`, s relative or carrying `..`
  const bad = [
    `../outside|${f.srv}/x|root:root|644|none`,
    `/etc/passwd|${f.srv}/x|root:root|644|none`,
    `server/config.env|etc/x|root:root|644|none`,
    `server/config.env|${f.srv}/../x|root:root|644|none`,
  ];
  for (const row of bad) {
    writeFileSync(join(f.repo, 'server', 'manifest'), `${row}\n`);
    const r = await runDeploy(f, ['apply']);
    assert.equal(r.code, 1);
    assert.ok(r.out.includes(`invalid path in server/manifest:\n${row}\n`));
    // status fails the same way, before the scan and any copy
    const rs = await runDeploy(f, ['status']);
    assert.equal(rs.code, 1);
    assert.ok(rs.out.includes('invalid path in server/manifest:'));
    assert.equal(
      f.calls.some(
        (c) =>
          c.argv[0] === programPaths.install ||
          c.argv[0] === programPaths.rsync,
      ),
      false,
    );
    assert.equal(existsSync(pendingPath(f)), false);
  }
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
  // update before install, in one action
  assert.deepEqual(
    f.calls
      .filter((c) => c.argv[0] === programPaths.aptGet)
      .map((c) => c.argv.slice(1)),
    [['update'], ['install', '-y', 'hello']],
  );
});

void test('apt failure records pending and aborts', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'apt-install:hello'),
  );
  f.handlers[programPaths.aptGet] = () => ({ code: 1 });
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // 4d D4 — the manual rerun hint is gone; the next deploy retries it
  assert.ok(
    r.out.includes(
      'apt update/install failed: hello; recorded pending — the next deploy retries it\n',
    ),
  );
  assert.equal(readFileSync(pendingPath(f), 'utf8'), 'apt-install:hello\n');
  assert.equal(existsSync(lastPath(f)), false);
});

void test('npm-ci action runs npm ci --omit=dev in the deploy root', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'npm-ci'),
  );
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  const calls = f.calls.filter((c) => c.argv[0] === programPaths.npm);
  assert.deepEqual(
    calls.map((c) => c.argv.slice(1)),
    [['ci', '--omit=dev']],
  );
  // the deploy root (dirname(repoDir) = /opt/nxd on mini), not the clone
  assert.equal(calls[0]?.options.cwd, dirname(f.ctx.repoDir));
});

// the action vocabulary is anchored at both ends: trailing garbage and
// payloads that merely end in a valid name must fail like any bad action
void test('trailing-garbage and suffix-shaped actions fail validation', async () => {
  const f = fixture();
  const bad = [
    'restart:x trailing garbage',
    'daemon-reloadjunk',
    'none evil',
    'apt-install:z --option',
    'xnpm-ci',
    'apt-install:-onpm-ci',
  ];
  for (const a of bad) {
    writeFileSync(join(f.repo, 'server', 'manifest'), manifestText(f.srv, a));
    const r = await runDeploy(f, ['apply']);
    assert.equal(r.code, 1, a);
    assert.ok(r.out.includes('invalid post-action in server/manifest:'));
    assert.equal(existsSync(pendingPath(f)), false);
  }
});

void test('ufw-reload failure restores prev, retries, keeps pending', async () => {
  const f = fixture();
  const dst = join(f.srv, 'config.env');
  writeFileSync(dst, 'OLD\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'ufw-reload'),
  );
  // an earlier deploy's unfinished action — it must survive this failure
  mkdirSync(f.state, { recursive: true });
  writeFileSync(pendingPath(f), 'restart:cron\n');
  let n = 0;
  f.handlers[programPaths.ufw] = () => (++n === 1 ? { code: 1 } : {});
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // restore, retry, then abort
  assert.ok(r.out.includes('ufw reload failed, previous rules restored\n'));
  assert.equal(readFileSync(dst, 'utf8'), 'OLD\n');
  assert.equal(f.calls.filter((c) => c.argv[0] === programPaths.ufw).length, 2);
  assert.equal(existsSync(lastPath(f)), false);
  // 4d D4 — the file was rewritten with the merged, sorted actions and
  // stays for the next deploy
  assert.equal(
    readFileSync(pendingPath(f), 'utf8'),
    'restart:cron\nufw-reload\n',
  );
});

void test('failed restart leaves pending; next deploy reruns it and links', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'OLD\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'restart:cron'),
  );
  const linkPath = join(f.binDir, 'xcmd');
  const linkTarget = join(f.repo, 'commands', 'x.ts');
  writeFileSync(join(f.repo, 'server', 'links'), `${linkPath}|${linkTarget}\n`);
  // first deploy: the restart fails after the copy — the links step and
  // the `last` write are never reached
  f.handlers[programPaths.systemctl] = (argv) =>
    argv[1] === 'restart' ? { code: 3, stderr: 'job failed\n' } : {};
  const r1 = await runDeploy(f, ['apply']);
  assert.equal(r1.code, 3); // ExecError → the child's own code
  assert.ok(
    r1.out.includes(
      'pending actions recorded — the next deploy retries them\n',
    ),
  );
  assert.equal(readFileSync(pendingPath(f), 'utf8'), 'restart:cron\n');
  assert.equal(existsSync(linkPath), false);
  assert.equal(existsSync(lastPath(f)), false);
  // second deploy: files now match, but the pending file blocks the
  // in-sync exit — the action and the links step rerun, then the file
  // is deleted
  const callsBefore = f.calls.length;
  f.handlers[programPaths.systemctl] = () => ({});
  const r2 = await runDeploy(f, ['apply']);
  assert.equal(r2.code, 0, r2.out);
  assert.ok(!r2.out.includes('server is in sync with the repo'));
  assert.ok(
    r2.out.includes(
      'pending actions from the last failed deploy:\n  restart:cron\n  links\n',
    ),
  );
  assert.deepEqual(
    f.calls
      .slice(callsBefore)
      .filter((c) => c.argv[0] === programPaths.systemctl)
      .map((c) => c.argv.slice(1)),
    [['restart', 'cron']],
  );
  assert.equal(readlinkSync(linkPath), linkTarget);
  assert.equal(existsSync(pendingPath(f)), false);
  assert.equal(readFileSync(lastPath(f), 'utf8'), 'abc1234\n');
  assert.ok(
    r2.out.includes('deployed abc1234. run file-check accept, then check\n'),
  );
});

void test('pending merges and dedupes into a fresh deploy', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'restart:cron'),
  );
  mkdirSync(f.state, { recursive: true });
  writeFileSync(pendingPath(f), 'restart:cron\nrestart:dnsdist\n');
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0, r.out);
  // pending lines print before the prompt in file order
  assert.ok(
    r.out.includes(
      'pending actions from the last failed deploy:\n  restart:cron\n  restart:dnsdist\n  links\n',
    ),
  );
  // restart:cron came from the manifest row AND pending — it runs once;
  // the linter gate keys off changed file paths now, so the pending
  // restart:dnsdist does not run the dnsdist check (4e scan)
  const ctl = f.calls
    .filter((c) => c.argv[0] === programPaths.systemctl)
    .map((c) => c.argv.slice(1));
  assert.deepEqual(ctl, [
    ['restart', 'cron'],
    ['restart', 'dnsdist'],
  ]);
  assert.equal(
    f.calls.some((c) => c.argv[0] === programPaths.dnsdist),
    false,
  );
  assert.equal(existsSync(pendingPath(f)), false);
});

void test('status lists pending actions without running them', async () => {
  const f = fixture();
  mkdirSync(f.state, { recursive: true });
  writeFileSync(pendingPath(f), 'restart:cron\n');
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  // the pending file alone blocks the in-sync exit
  assert.ok(!r.out.includes('server is in sync with the repo'));
  assert.ok(
    r.out.includes(
      'pending actions from the last failed deploy:\n  restart:cron\n  links\n',
    ),
  );
  assert.equal(
    f.calls.some((c) => c.argv[0] === programPaths.systemctl),
    false,
  );
  // status touches nothing
  assert.equal(readFileSync(pendingPath(f), 'utf8'), 'restart:cron\n');
  assert.equal(existsSync(lastPath(f)), false);
});

void test('empty pending file still reruns the links step', async () => {
  const f = fixture();
  const linkPath = join(f.binDir, 'xcmd');
  const linkTarget = join(f.repo, 'commands', 'x.ts');
  writeFileSync(join(f.repo, 'server', 'links'), `${linkPath}|${linkTarget}\n`);
  // review round 1 — an empty file marks links-only work: presence,
  // not line count, is the signal
  mkdirSync(f.state, { recursive: true });
  writeFileSync(pendingPath(f), '');
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0, r.out);
  assert.ok(!r.out.includes('server is in sync with the repo'));
  assert.ok(
    r.out.includes('pending actions from the last failed deploy:\n  links\n'),
  );
  assert.equal(readlinkSync(linkPath), linkTarget);
  assert.equal(existsSync(pendingPath(f)), false);
});

void test('a stray pending directory still blocks the in-sync exit', async () => {
  const f = fixture();
  // review round 2 — presence is the signal: an unreadable `pending`
  // (here a directory) is retried/flagged, not silently ignored
  mkdirSync(join(f.state, 'pending'), { recursive: true });
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  assert.ok(!r.out.includes('server is in sync with the repo'));
  assert.ok(
    r.out.includes('pending actions from the last failed deploy:\n  links\n'),
  );
});

void test('a mid-copy stop leaves the merged actions pending', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  writeFileSync(
    join(f.repo, 'server', 'manifest'),
    manifestText(f.srv, 'restart:cron'),
  );
  f.sim.dryOut[`${f.srv}/core/`] = '>f.st...... a.ts\n';
  f.sim.rsyncFail = true;
  const r1 = await runDeploy(f, ['apply']);
  assert.equal(r1.code, 1);
  assert.ok(
    r1.out.includes(
      'copy failed: core/, deploy stopped (not marked as deployed)\n',
    ),
  );
  // 4e S1 — pending is written before the copy loop, so the queued
  // actions survive a mid-copy stop
  assert.equal(readFileSync(pendingPath(f), 'utf8'), 'restart:cron\n');
  // the next deploy lists it, reruns it and deletes the file
  f.sim.rsyncFail = false;
  const r2 = await runDeploy(f, ['apply']);
  assert.equal(r2.code, 0, r2.out);
  assert.ok(
    r2.out.includes(
      'pending actions from the last failed deploy:\n  restart:cron\n  links\n',
    ),
  );
  assert.equal(existsSync(pendingPath(f)), false);
  assert.equal(readFileSync(lastPath(f), 'utf8'), 'abc1234\n');
});

void test('a pending line outside the vocabulary fails loudly', async () => {
  const f = fixture();
  mkdirSync(f.state, { recursive: true });
  writeFileSync(pendingPath(f), 'bogus\n');
  // the dispatch's final else throws — runMain prints it and exits 1;
  // the pending file survives for the next run (4e S1)
  await assert.rejects(runDeploy(f, ['apply']), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.message, 'unknown post-action: bogus');
    return true;
  });
  assert.equal(readFileSync(pendingPath(f), 'utf8'), 'bogus\n');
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
  // link: only on create/repoint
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

void test('a # line in server/links creates no symlink', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const linkPath = join(f.binDir, 'xcmd');
  const linkTarget = join(f.repo, 'commands', 'x.ts');
  writeFileSync(
    join(f.repo, 'server', 'links'),
    `# comment|${linkTarget}\n${linkPath}|${linkTarget}\n`,
  );
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0, r.out);
  // comment lines are skipped like in server/manifest — no link, no
  // stray file in the checkout (4e S1)
  assert.equal(readlinkSync(linkPath), linkTarget);
  assert.equal(existsSync(join(f.repo, '# comment')), false);
  assert.ok(!r.out.includes('link: # comment\n'));
});

void test('a link name outside bin/sbin fails before copying', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const target = join(f.repo, 'commands', 'x.ts');
  writeFileSync(join(f.repo, 'server', 'links'), `/etc/evil|${target}\n`);
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  // the bad row prints; status fails the same way (4e scan)
  assert.ok(
    r.out.includes(`invalid link row in server/links:\n/etc/evil|${target}\n`),
  );
  const rs = await runDeploy(f, ['status']);
  assert.equal(rs.code, 1);
  assert.ok(rs.out.includes('invalid link row in server/links:'));
  // the failure lands before any copy — no rsync, no install, no
  // pending write
  assert.equal(
    f.calls.some(
      (c) =>
        c.argv[0] === programPaths.install || c.argv[0] === programPaths.rsync,
    ),
    false,
  );
  assert.equal(existsSync(pendingPath(f)), false);
});

void test('a link target outside the deploy root fails', async () => {
  const f = fixture();
  const linkPath = join(f.binDir, 'xcmd');
  writeFileSync(join(f.repo, 'server', 'links'), `${linkPath}|/etc/passwd\n`);
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  assert.ok(
    r.out.includes(
      `invalid link row in server/links:\n${linkPath}|/etc/passwd\n`,
    ),
  );
});

void test('a .. segment in a link target fails', async () => {
  const f = fixture();
  const linkPath = join(f.binDir, 'xcmd');
  // join() would collapse the '..' — the row is built as a literal
  const row = `${linkPath}|${f.dir}/../escape`;
  writeFileSync(join(f.repo, 'server', 'links'), `${row}\n`);
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  assert.ok(r.out.includes(`invalid link row in server/links:\n${row}\n`));
});

void test('link changes list before the prompt; declining links nothing', async () => {
  const f = fixture();
  writeFileSync(join(f.srv, 'config.env'), 'DIFF\n');
  const linkPath = join(f.binDir, 'newcmd');
  const repoint = join(f.sbinDir, 'oldcmd');
  const oldTarget = join(f.repo, 'core', 'a.ts');
  const target = join(f.repo, 'commands', 'x.ts');
  symlinkSync(oldTarget, repoint);
  writeFileSync(
    join(f.repo, 'server', 'links'),
    `${linkPath}|${target}\n${repoint}|${target}\n`,
  );
  const r = await runDeploy(f, ['apply'], 'n\n');
  assert.equal(r.code, 0);
  // new and repointed links are listed; the prompt itself prints only
  // on a tty, so 'cancelled' is the proof the list ran before it (4e)
  assert.ok(
    r.out.includes(
      `links to create or repoint:\n  ${linkPath} -> ${target}\n  ${repoint} -> ${target}\n`,
    ),
  );
  assert.ok(r.out.includes('cancelled\n'));
  assert.equal(existsSync(linkPath), false);
  assert.equal(readlinkSync(repoint), oldTarget);
});

void test('a link path holding a real file is marked in the list', async () => {
  const f = fixture();
  const linkPath = join(f.binDir, 'realcmd');
  writeFileSync(linkPath, 'real\n');
  const target = join(f.repo, 'commands', 'x.ts');
  writeFileSync(join(f.repo, 'server', 'links'), `${linkPath}|${target}\n`);
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  // a links-only change is work: no in-sync exit, the file replace is
  // flagged before the prompt, then the apply swaps it for the link
  assert.ok(!r.out.includes('server is in sync with the repo'));
  assert.ok(
    r.out.includes(
      `links to create or repoint:\n  ${linkPath} -> ${target} (replaces an existing file)\n`,
    ),
  );
  assert.equal(readlinkSync(linkPath), target);
});

void test('a links-only change deploys without a manifest diff', async () => {
  const f = fixture();
  const linkPath = join(f.binDir, 'xcmd');
  const target = join(f.repo, 'commands', 'x.ts');
  writeFileSync(join(f.repo, 'server', 'links'), `${linkPath}|${target}\n`);
  const rs = await runDeploy(f, ['status']);
  assert.equal(rs.code, 0);
  assert.ok(!rs.out.includes('server is in sync with the repo'));
  assert.ok(
    rs.out.includes(
      `links to create or repoint:\n  ${linkPath} -> ${target}\n`,
    ),
  );
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  assert.equal(readlinkSync(linkPath), target);
});

void test('apply re-execs the checked-out deploy.ts once', async () => {
  const f = fixture();
  const tsPath = join(f.repo, 'server', 'deploy.ts');
  writeFileSync(tsPath, '// stub\n');
  const r = await runDeploy(f, ['apply'], 'y\n', { reexec: true });
  assert.equal(r.code, 0);
  // one guarded re-exec of the checkout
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

void test('re-exec child killed by a signal exits 128+n', async () => {
  const f = fixture();
  const tsPath = join(f.repo, 'server', 'deploy.ts');
  writeFileSync(tsPath, '// stub\n');
  f.handlers[process.execPath] = (argv) =>
    argv[1] === '--check' ? {} : { signal: 'SIGTERM' };
  const r = await runDeploy(f, ['apply'], 'y\n', { reexec: true });
  // exitCodeForChildResult parity — SIGTERM → 128 + 15
  assert.equal(r.code, 143);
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

void test('pre-S11 checkout fails — no deploy script is run', async () => {
  const f = fixture();
  const shPath = join(f.repo, 'dns', 'deploy.sh');
  mkdirSync(join(f.repo, 'dns'), { recursive: true });
  writeFileSync(shPath, '#!/bin/bash\n');
  // pre-S11 rollback dropped (owner 2026-11-23): a checkout whose only
  // engine is the bash script gets the same error as one with none
  const r = await runDeploy(f, ['apply'], 'y\n', { reexec: true });
  assert.equal(r.code, 1);
  assert.equal(r.err, 'no deploy script in checkout\n');
  assert.equal(
    f.calls.some((c) => c.argv[0] === shPath),
    false,
  );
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

// 4e S2 — a deploy.lock holding a live pid stops a second deploy
// before any work; the foreign lock file is left alone. Parent mode:
// the harness clears NXD_DEPLOY_REEXEC so the acquire gate runs.
void test('a deploy.lock held by a live pid stops the deploy', async () => {
  const f = fixture();
  mkdirSync(f.state, { recursive: true });
  writeFileSync(join(f.state, 'deploy.lock'), `${process.pid}\n`);
  await assert.rejects(
    runDeploy(f, ['apply'], 'y\n', { reexec: true }),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.message, 'another deploy is running');
      return true;
    },
  );
  // no fetch, no prompt, no state writes
  assert.equal(
    f.calls.some((c) => c.argv.includes('fetch')),
    false,
  );
  assert.equal(
    readFileSync(join(f.state, 'deploy.lock'), 'utf8'),
    `${process.pid}\n`,
  );
});

// 4e S2 — status is a reader: it never takes or removes the lock
void test('status ignores a deploy.lock left behind', async () => {
  const f = fixture();
  mkdirSync(f.state, { recursive: true });
  writeFileSync(join(f.state, 'deploy.lock'), `${process.pid}\n`);
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 0);
  assert.ok(r.out.includes('server is in sync with the repo\n'));
  assert.equal(existsSync(join(f.state, 'deploy.lock')), true);
});

// 4e S2 — a clean run takes the lock and releases it
void test('apply takes and releases deploy.lock', async () => {
  const f = fixture();
  writeFileSync(join(f.repo, 'server', 'deploy.ts'), '// stub\n');
  const r = await runDeploy(f, ['apply'], 'y\n', { reexec: true });
  assert.equal(r.code, 0);
  assert.equal(existsSync(join(f.state, 'deploy.lock')), false);
});

void test('missing repo clone fails with a message on stderr', async () => {
  const f = fixture();
  f.ctx.repoDir = join(f.dir, 'no-such-repo');
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 1);
  assert.ok(r.err.includes('repo directory unavailable'));
});

void test('non-directory repo path fails with a message on stderr', async () => {
  const f = fixture();
  const fileRepo = join(f.dir, 'repo-file');
  writeFileSync(fileRepo, 'not a dir\n');
  f.ctx.repoDir = fileRepo;
  const r = await runDeploy(f, ['status']);
  assert.equal(r.code, 1);
  assert.equal(r.err, `repo path is not a directory: ${fileRepo}\n`);
});

void test('git commands receive explicit cwd without changing process cwd', async () => {
  const f = fixture();
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 0);
  const gitCalls = f.calls.filter((c) => c.argv[0] === programPaths.git);
  assert.ok(gitCalls.length > 0);
  for (const call of gitCalls) {
    assert.equal(call.options.cwd, f.ctx.repoDir);
  }
  assert.equal(process.cwd(), cwd);
});

void test('a none line in pending throws unknown post-action: none', async () => {
  const f = fixture();
  mkdirSync(f.state, { recursive: true });
  writeFileSync(pendingPath(f), 'none\n');
  const { err, io, out } = makeIo();
  io.stdin = inText('y\n');
  await assert.rejects(
    async () => {
      const prev = process.env.NXD_DEPLOY_REEXEC;
      process.env.NXD_DEPLOY_REEXEC = '1';
      try {
        await main(f.ctx, ['apply'], io);
      } finally {
        if (prev === undefined) {
          delete process.env.NXD_DEPLOY_REEXEC;
        } else {
          process.env.NXD_DEPLOY_REEXEC = prev;
        }
      }
    },
    (error: unknown) => {
      assert.ok(error instanceof NxdError);
      assert.equal(error.message, 'unknown post-action: none');
      return true;
    },
  );
  assert.equal(stderrText(err), '');
  assert.ok(
    stdoutText(out).includes(
      'pending actions recorded — the next deploy retries them\n',
    ),
  );
});

void test('git fetch failure', async () => {
  const f = fixture();
  f.sim.git.fetchFail = true;
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  assert.equal(r.out, 'git fetch failed\n');
});

void test('non-fast-forward main fails', async () => {
  const f = fixture();
  f.sim.git.mergeFail = true;
  const r = await runDeploy(f, ['apply']);
  assert.equal(r.code, 1);
  assert.equal(r.out, 'cannot fast-forward main\n');
});

void test('unknown commit fails', async () => {
  const f = fixture();
  f.sim.git.checkoutFail = ['deadbeef'];
  const r = await runDeploy(f, ['deadbeef']);
  assert.equal(r.code, 1);
  assert.equal(r.out, 'unknown commit: deadbeef\n');
});

void test('dash-prefixed mode is rejected before git checkout', async () => {
  const f = fixture();
  const r = await runDeploy(f, ['-x']);
  assert.equal(r.code, 1);
  // same message the failed checkout would print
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
  // header plus git log --oneline | head -10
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
