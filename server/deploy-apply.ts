// deploy-apply.ts — deploy.ts's write side: pre-flight checks, the prev
// snapshot, the copy loop, linter gate, post-actions, links apply and
// the deploy record. deploy-scan.ts holds the read side; deploy.ts
// orchestrates.

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

import type { CommandStreams } from '../core/runtime/cli.ts';
import type { ServerContext } from '../core/runtime/context.ts';
import type { ManifestRow, PendingLink } from './deploy-scan.ts';

import { formatLocalDateTime } from '../core/pure/format.ts';
import { programPaths } from '../core/runtime/bin.ts';
import { caddyEnvironment } from '../core/runtime/config.ts';
import { NxdError } from '../core/runtime/errors.ts';
import { run } from '../core/runtime/exec.ts';
import { atomicWrite } from '../core/runtime/fsx.ts';
import { badLines, VALID_ACTION, walkEntries } from './deploy-scan.ts';

// undo a failed deploy: copy each prev file back over its server
// path. --delete can remove whole trees, so parents are recreated;
// per-file copy failures are ignored so one bad file does not stop
// the rest. Then the files and dirs this copy added go deepest first,
// so the rollback leaves nothing behind.
const restorePrev = async (
  ctx: ServerContext,
  prevDir: string,
  added: string[],
): Promise<void> => {
  for (const f of walkEntries(prevDir, (entry) => entry.isFile())) {
    const target = `/${relative(prevDir, f)}`;
    try {
      mkdirSync(dirname(target), { recursive: true });
      await run([programPaths.cp, '-p', f, target], {
        allowFail: true,
        runner: ctx.dependencies.runner,
        stdout: 'inherit',
      });
    } catch {
      /* one file's failure must not stop restoring the rest */
    }
  }
  for (const p of [...added].sort(
    (a, b) => b.split('/').length - a.split('/').length,
  )) {
    rmSync(p, { force: true, recursive: true });
  }
};

// a failed check reports it, restores prev, reloads systemd, exits 1
const failValidation = async (
  ctx: ServerContext,
  io: CommandStreams,
  prevDir: string,
  added: string[],
  name: string,
): Promise<number> => {
  io.stdout.write(`validation failed: ${name} - restoring previous files\n`);
  await restorePrev(ctx, prevDir, added);
  await run([programPaths.systemctl, 'daemon-reload'], {
    allowFail: true,
    runner: ctx.dependencies.runner,
    stdout: 'inherit',
  });
  return 1;
};

// checks that must pass before anything is copied
export const preflight = async (
  ctx: ServerContext,
  io: CommandStreams,
  changedRows: ManifestRow[],
): Promise<number | null> => {
  const isTypeScriptEntry = (entry: { name: string }): boolean =>
    entry.name.endsWith('.ts');
  for (const f of [
    ...walkEntries(`${ctx.repoDir}/server`, isTypeScriptEntry),
    ...walkEntries(`${ctx.repoDir}/commands`, isTypeScriptEntry),
    ...walkEntries(`${ctx.repoDir}/core`, isTypeScriptEntry),
  ]) {
    try {
      await run([process.execPath, '--check', f], {
        runner: ctx.dependencies.runner,
        stdout: 'inherit',
      });
    } catch {
      io.stdout.write(`syntax error: ${f}\n`);
      return 1;
    }
  }

  const sudoersRows = changedRows.filter((row) =>
    row.serverPath.startsWith('/etc/sudoers.d/'),
  );
  for (const row of sudoersRows) {
    try {
      await run(
        [programPaths.visudo, '-cf', `${ctx.repoDir}/${row.repoPath}`],
        {
          runner: ctx.dependencies.runner,
          stdout: 'ignore',
        },
      );
    } catch {
      io.stdout.write(`sudoers invalid: ${row.repoPath}\n`);
      return 1;
    }
  }

  const LIST_RE =
    /^(!.*|\|\|[a-z0-9-]+(\.[a-z0-9-]+)+\^|[a-z0-9-]+(\.[a-z0-9-]+)+)?$/;
  const listsDir = `${ctx.repoDir}/core/lists/custom`;
  if (!existsSync(listsDir)) {
    return null;
  }
  const listFiles = readdirSync(listsDir)
    .filter((name) => name.endsWith('.txt'))
    .sort();
  for (const name of listFiles) {
    const bad = badLines(readFileSync(join(listsDir, name), 'utf8'), LIST_RE);
    if (bad.length > 0) {
      io.stdout.write(
        `invalid list line in core/lists/custom/${name}:\n${bad.join('\n')}\n`,
      );
      return 1;
    }
  }
  return null;
};

// empty prev so this deploy's backups start clean
export const snapshotPrev = (prevDir: string): void => {
  rmSync(prevDir, { force: true, recursive: true });
  mkdirSync(prevDir);
};

// systemd unit rows imply daemon-reload; drop-in dirs and timers
// also restart the affected unit
const systemdActionsFor = (serverPath: string): string[] => {
  if (!serverPath.startsWith('/etc/systemd/system/')) {
    return [];
  }
  if (serverPath.includes('.service.d/')) {
    return ['daemon-reload', `restart:${basename(dirname(serverPath), '.d')}`];
  }
  if (serverPath.endsWith('.timer')) {
    return ['daemon-reload', `restart:${basename(serverPath)}`];
  }
  return ['daemon-reload'];
};

// this deploy's post-actions plus whatever a previous failed deploy
// left in the pending file (the Set + sort dedupes overlaps). They are
// computed before the copy loop, so a mid-copy stop keeps them queued
// for the next deploy.
export const recordPendingActions = (
  pendingPath: string,
  changedRows: ManifestRow[],
  pending: string[],
): string[] => {
  const actionList: string[] = [];
  for (const row of changedRows) {
    actionList.push(...systemdActionsFor(row.serverPath));
    if (row.postAction !== 'none' && row.postAction !== '') {
      actionList.push(row.postAction);
    }
  }

  actionList.push(...pending);
  const actions = [...new Set(actionList)].sort();

  // save the merged post-actions before copying: any stop — a copy
  // error, an action failure, a kill — leaves the file for the next
  // deploy. An empty file still marks links-step work.
  atomicWrite(
    pendingPath,
    actions.length === 0 ? '' : `${actions.join('\n')}\n`,
    0o644,
  );
  return actions;
};

const missingAncestorDirs = (startPath: string): string[] => {
  const missing: string[] = [];
  for (let p = startPath; p !== dirname(p) && !existsSync(p); p = dirname(p)) {
    missing.push(p);
  }
  return missing;
};

const copyDirRow = async (
  ctx: ServerContext,
  io: CommandStreams,
  row: ManifestRow,
  prevDir: string,
): Promise<string[] | null> => {
  const src = `${ctx.repoDir}/${row.repoPath}`;
  const before = new Set(
    existsSync(row.serverPath)
      ? readdirSync(row.serverPath, { encoding: 'utf8', recursive: true })
      : [],
  );
  const missing = missingAncestorDirs(row.serverPath.replace(/\/+$/, ''));
  try {
    mkdirSync(row.serverPath, { recursive: true });
    await run(
      [
        programPaths.rsync,
        '-rlpc',
        '--delete',
        '--backup',
        `--backup-dir=${prevDir}${row.serverPath}`,
        src,
        row.serverPath,
      ],
      { runner: ctx.dependencies.runner, stdout: 'inherit' },
    );
  } catch {
    io.stdout.write(
      `copy failed: ${row.repoPath}, deploy stopped (not marked as deployed)\n`,
    );
    return null;
  }

  const added: string[] = [];
  for (const p of readdirSync(row.serverPath, {
    encoding: 'utf8',
    recursive: true,
  })) {
    if (!before.has(p)) {
      added.push(join(row.serverPath, p));
    }
  }
  added.push(...missing);
  return added;
};

const copyFileRow = async (
  ctx: ServerContext,
  row: ManifestRow,
  prevDir: string,
): Promise<string[]> => {
  const src = `${ctx.repoDir}/${row.repoPath}`;
  const added: string[] = [];
  if (existsSync(row.serverPath)) {
    const prevFile = `${prevDir}${row.serverPath}`;
    mkdirSync(dirname(prevFile), { recursive: true });
    await run([programPaths.cp, '-p', row.serverPath, prevFile], {
      runner: ctx.dependencies.runner,
      stdout: 'inherit',
    });
  } else {
    added.push(row.serverPath, ...missingAncestorDirs(dirname(row.serverPath)));
  }

  const [owner, group] = row.owner.split(':');
  await run(
    [
      programPaths.install,
      '-D',
      '-o',
      owner,
      '-g',
      group,
      '-m',
      row.mode,
      src,
      row.serverPath,
    ],
    { runner: ctx.dependencies.runner, stdout: 'inherit' },
  );
  return added;
};

// copy loop; --backup moves overwritten AND deleted
// files into prev/<abs server path>, the layout restorePrev() walks.
// `added` records what the copy creates so a linter-gate or
// ufw-reload rollback removes it again.
export const copyChanges = async (
  ctx: ServerContext,
  io: CommandStreams,
  changedRows: ManifestRow[],
  prevDir: string,
): Promise<number | { added: string[] }> => {
  const added: string[] = [];
  for (const row of changedRows) {
    const rowAdded =
      row.mode === 'dir'
        ? await copyDirRow(ctx, io, row, prevDir)
        : await copyFileRow(ctx, row, prevDir);
    if (rowAdded === null) {
      return 1;
    }
    added.push(...rowAdded);
  }
  return { added };
};

// linter gate; any failure restores prev first.
// the gate keys off the changed files' server paths, not the action text —
// a config row with `after: none` still gets its syntax check.
export const linterGate = async (
  ctx: ServerContext,
  io: CommandStreams,
  prevDir: string,
  added: string[],
  changedRows: ManifestRow[],
): Promise<number | null> => {
  const touches = (prefix: string): boolean =>
    changedRows.some((row) => row.serverPath.startsWith(prefix));
  if (touches('/etc/caddy/')) {
    // the service env (config.env + ovh.env, later wins — caddyEnvironment):
    // adapt must see the files the unit's EnvironmentFile lines load
    const env = caddyEnvironment(ctx);
    try {
      await run([programPaths.caddy, 'adapt', '--config', ctx.caddyfile], {
        env,
        runner: ctx.dependencies.runner,
        stderr: 'ignore',
        stdout: 'ignore',
      });
    } catch {
      return failValidation(ctx, io, prevDir, added, 'caddy');
    }
  }

  if (touches('/etc/dnsdist/')) {
    try {
      await run(
        [programPaths.dnsdist, '--check-config', '-C', ctx.dnsdistConf],
        {
          runner: ctx.dependencies.runner,
          stderr: 'ignore',
          stdout: 'ignore',
        },
      );
    } catch {
      return failValidation(ctx, io, prevDir, added, 'dnsdist');
    }
  }

  if (touches('/etc/unbound/')) {
    try {
      await run([programPaths.unboundCheckconf], {
        runner: ctx.dependencies.runner,
        stderr: 'ignore',
        stdout: 'ignore',
      });
    } catch {
      return failValidation(ctx, io, prevDir, added, 'unbound');
    }
  }

  if (touches('/etc/ssh/')) {
    try {
      await run([programPaths.sshd, '-t'], {
        runner: ctx.dependencies.runner,
        stderr: 'ignore',
        stdout: 'inherit',
      });
    } catch {
      return failValidation(ctx, io, prevDir, added, 'sshd');
    }
  }
  return null;
};

const buildPostActionCommand = (
  ctx: ServerContext,
  action: string,
): { argv: string[]; cwd?: string } | null => {
  if (action === 'daemon-reload') {
    return { argv: [programPaths.systemctl, 'daemon-reload'] };
  }
  if (action.startsWith('reload:')) {
    return {
      argv: [programPaths.systemctl, 'reload', action.slice('reload:'.length)],
    };
  }
  if (action.startsWith('restart:')) {
    return {
      argv: [
        programPaths.systemctl,
        'restart',
        action.slice('restart:'.length),
      ],
    };
  }
  if (action === 'npm-ci') {
    return {
      argv: [programPaths.npm, 'ci', '--omit=dev'],
      cwd: dirname(ctx.repoDir),
    };
  }
  return null;
};

const runSinglePostAction = async (
  ctx: ServerContext,
  io: CommandStreams,
  action: string,
  prevDir: string,
  added: string[],
): Promise<number | null> => {
  // a hand-made pending line is not manifest-checked — re-check the
  // merged action so an option-shaped payload (restart:--force) or
  // `none` lands on the unknown-action throw instead of systemctl/apt-get
  if (!VALID_ACTION.test(action) || action === 'none') {
    io.stdout.write(
      'pending actions recorded — the next deploy retries them\n',
    );
    throw new NxdError('invalid', `unknown post-action: ${action}`);
  }

  if (action.startsWith('apt-install:')) {
    const pkg = action.slice('apt-install:'.length);
    try {
      await run([programPaths.aptGet, 'update'], {
        runner: ctx.dependencies.runner,
        stdout: 'inherit',
      });
      await run([programPaths.aptGet, 'install', '-y', pkg], {
        runner: ctx.dependencies.runner,
        stdout: 'inherit',
      });
      return null;
    } catch {
      io.stdout.write(
        `apt update/install failed: ${pkg}; recorded pending — the next deploy retries it\n`,
      );
      return 1;
    }
  }

  if (action === 'ufw-reload') {
    const r = await run([programPaths.ufw, 'reload'], {
      allowFail: true,
      runner: ctx.dependencies.runner,
      stdout: 'ignore',
    });
    if (r.code === 0) {
      return null;
    }
    await restorePrev(ctx, prevDir, added);
    await run([programPaths.ufw, 'reload'], {
      allowFail: true,
      runner: ctx.dependencies.runner,
      stdout: 'ignore',
    });
    io.stdout.write('ufw reload failed, previous rules restored\n');
    return 1;
  }

  const command = buildPostActionCommand(ctx, action);
  if (command === null) {
    io.stdout.write(
      'pending actions recorded — the next deploy retries them\n',
    );
    throw new NxdError('invalid', `unknown post-action: ${action}`);
  }

  try {
    await run(command.argv, {
      cwd: command.cwd,
      runner: ctx.dependencies.runner,
      stdout: 'inherit',
    });
  } catch (err) {
    io.stdout.write(
      'pending actions recorded — the next deploy retries them\n',
    );
    throw err;
  }
  return null;
};

// post-actions in sorted order.
export const runPostActions = async (
  ctx: ServerContext,
  io: CommandStreams,
  actions: string[],
  prevDir: string,
  added: string[],
): Promise<number | null> => {
  for (const action of actions) {
    const code = await runSinglePostAction(ctx, io, action, prevDir, added);
    if (code !== null) {
      return code;
    }
  }
  return null;
};

// create or repoint command links.
export const applyLinks = (
  io: CommandStreams,
  linkChanges: PendingLink[],
  stale: string[],
): void => {
  for (const { linkPath, targetPath } of linkChanges) {
    rmSync(linkPath, { force: true });
    symlinkSync(targetPath, linkPath);
    io.stdout.write(`link: ${linkPath}\n`);
  }

  // remove stale /opt/nxd/ links not in server/links
  for (const p of stale) {
    rmSync(p, { force: true });
    io.stdout.write(`remove link: ${p}\n`);
  }
};

// post-copy work finished; drop the rerun record
export const dropPendingRecord = (pendingPath: string): void => {
  rmSync(pendingPath, { force: true });
};

// record the deploy and report.
export const recordDeploy = (
  ctx: ServerContext,
  io: CommandStreams,
  lastPath: string,
  headId: string,
  changed: number,
): void => {
  atomicWrite(lastPath, `${headId}\n`, 0o644);
  appendFileSync(
    ctx.deployLog,
    `${formatLocalDateTime(ctx.dependencies.nowMilliseconds ?? Date.now())} deployed ${headId}: ${changed} changed\n`,
  );
  io.stdout.write(`deployed ${headId}. run file-check accept, then check\n`);
};
