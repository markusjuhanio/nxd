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
import { badLines, VALID_ACTION, walkSuffix } from './deploy-scan.ts';

export interface MergedActions {
  actions: string[];
  touched: (prefix: string) => boolean;
}

// every file under root, recursively — the set restorePrev copies back
const walkPrevFiles = (root: string): string[] => {
  const found: string[] = [];
  const rec = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        rec(p);
      } else if (e.isFile()) {
        found.push(p);
      }
    }
  };
  if (existsSync(root)) {
    rec(root);
  }
  return found;
};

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
  for (const f of walkPrevFiles(prevDir)) {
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
  for (const f of [
    ...walkSuffix(`${ctx.repoDir}/server`, '.ts'),
    ...walkSuffix(`${ctx.repoDir}/commands`, '.ts'),
    ...walkSuffix(`${ctx.repoDir}/core`, '.ts'),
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

  for (const row of changedRows) {
    if (row.serverPath.startsWith('/etc/sudoers.d/')) {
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
  }

  const LIST_RE =
    /^(!.*|\|\|[a-z0-9-]+(\.[a-z0-9-]+)+\^|[a-z0-9-]+(\.[a-z0-9-]+)+)?$/;
  const listsDir = `${ctx.repoDir}/core/lists/custom`;
  if (existsSync(listsDir)) {
    for (const name of readdirSync(listsDir).sort()) {
      if (!name.endsWith('.txt')) {
        continue;
      }
      const bad = badLines(readFileSync(join(listsDir, name), 'utf8'), LIST_RE);
      if (bad.length > 0) {
        io.stdout.write(`invalid list line in core/lists/custom/${name}:\n`);
        for (const b of bad) {
          io.stdout.write(`${b}\n`);
        }
        return 1;
      }
    }
  }
  return null;
};

// empty prev so this deploy's backups start clean
export const snapshotPrev = (prevDir: string): void => {
  rmSync(prevDir, { force: true, recursive: true });
  mkdirSync(prevDir);
};

// this deploy's post-actions plus whatever a previous failed deploy
// left in the pending file (the Set + sort dedupes overlaps). They are
// computed before the copy loop, so a mid-copy stop keeps them queued
// for the next deploy.
export const recordPendingActions = (
  pendingPath: string,
  changedRows: ManifestRow[],
  pending: string[],
): MergedActions => {
  const actionList: string[] = [];
  for (const row of changedRows) {
    // systemd unit rows imply daemon-reload; drop-in dirs and timers
    // also restart the affected unit
    if (row.serverPath.startsWith('/etc/systemd/system/')) {
      if (row.serverPath.includes('.service.d/')) {
        actionList.push(
          'daemon-reload',
          `restart:${basename(dirname(row.serverPath), '.d')}`,
        );
      } else if (row.serverPath.endsWith('.timer')) {
        actionList.push('daemon-reload', `restart:${basename(row.serverPath)}`);
      } else {
        actionList.push('daemon-reload');
      }
    }
    if (row.postAction !== 'none' && row.postAction !== '') {
      actionList.push(row.postAction);
    }
  }

  actionList.push(...pending);
  const actions = [...new Set(actionList)].sort();

  // the linter gate keys off the changed files' server paths, not the
  // action text — a config row with `after: none` still gets its
  // syntax check
  const touched = (prefix: string): boolean =>
    changedRows.some((row) => row.serverPath.startsWith(prefix));

  // save the merged post-actions before copying: any stop — a copy
  // error, an action failure, a kill — leaves the file for the next
  // deploy. An empty file still marks links-step work.
  atomicWrite(
    pendingPath,
    actions.length === 0 ? '' : `${actions.join('\n')}\n`,
    0o644,
  );
  return { actions, touched };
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
    const src = `${ctx.repoDir}/${row.repoPath}`;
    if (row.mode === 'dir') {
      const before = new Set(
        existsSync(row.serverPath)
          ? readdirSync(row.serverPath, { encoding: 'utf8', recursive: true })
          : [],
      );
      const target = row.serverPath.replace(/\/+$/, '');
      const missing: string[] = [];
      for (let p = target; p !== dirname(p) && !existsSync(p); p = dirname(p)) {
        missing.push(p);
      }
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
        return 1;
      }

      for (const p of readdirSync(row.serverPath, {
        encoding: 'utf8',
        recursive: true,
      })) {
        if (!before.has(p)) {
          added.push(join(row.serverPath, p));
        }
      }
      added.push(...missing);
    } else {
      if (existsSync(row.serverPath)) {
        const prevFile = `${prevDir}${row.serverPath}`;
        mkdirSync(dirname(prevFile), { recursive: true });
        await run([programPaths.cp, '-p', row.serverPath, prevFile], {
          runner: ctx.dependencies.runner,
          stdout: 'inherit',
        });
      } else {
        added.push(row.serverPath);
        for (
          let p = dirname(row.serverPath);
          p !== dirname(p) && !existsSync(p);
          p = dirname(p)
        ) {
          added.push(p);
        }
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
    }
  }
  return { added };
};

// linter gate; any failure restores prev first.
export const linterGate = async (
  ctx: ServerContext,
  io: CommandStreams,
  prevDir: string,
  added: string[],
  touched: (prefix: string) => boolean,
): Promise<number | null> => {
  if (touched('/etc/caddy/')) {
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

  if (touched('/etc/dnsdist/')) {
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

  if (touched('/etc/unbound/')) {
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

  if (touched('/etc/ssh/')) {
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

// post-actions in sorted order.
export const runPostActions = async (
  ctx: ServerContext,
  io: CommandStreams,
  actions: string[],
  prevDir: string,
  added: string[],
): Promise<number | null> => {
  try {
    for (const action of actions) {
      // a hand-made pending line is not manifest-checked — re-check
      // the merged action so an option-shaped payload (restart:--force)
      // lands on the unknown-action throw instead of systemctl/apt-get
      if (!VALID_ACTION.test(action)) {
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
        } catch {
          io.stdout.write(
            `apt update/install failed: ${pkg}; recorded pending — the next deploy retries it\n`,
          );
          return 1;
        }
      } else if (action === 'daemon-reload') {
        await run([programPaths.systemctl, 'daemon-reload'], {
          runner: ctx.dependencies.runner,
          stdout: 'inherit',
        });
      } else if (action === 'ufw-reload') {
        const r = await run([programPaths.ufw, 'reload'], {
          allowFail: true,
          runner: ctx.dependencies.runner,
          stdout: 'ignore',
        });
        if (r.code !== 0) {
          await restorePrev(ctx, prevDir, added);
          await run([programPaths.ufw, 'reload'], {
            allowFail: true,
            runner: ctx.dependencies.runner,
            stdout: 'ignore',
          });
          io.stdout.write('ufw reload failed, previous rules restored\n');
          return 1;
        }
      } else if (action.startsWith('reload:')) {
        await run(
          [programPaths.systemctl, 'reload', action.slice('reload:'.length)],
          {
            runner: ctx.dependencies.runner,
            stdout: 'inherit',
          },
        );
      } else if (action.startsWith('restart:')) {
        await run(
          [programPaths.systemctl, 'restart', action.slice('restart:'.length)],
          {
            runner: ctx.dependencies.runner,
            stdout: 'inherit',
          },
        );
      } else if (action === 'npm-ci') {
        await run([programPaths.npm, 'ci', '--omit=dev'], {
          cwd: dirname(ctx.repoDir),
          runner: ctx.dependencies.runner,
          stdout: 'inherit',
        });
      } else {
        // a pending line outside the vocabulary (hand-made or from an
        // older deploy) fails loudly — the pending file survives
        throw new NxdError('invalid', `unknown post-action: ${action}`);
      }
    }
  } catch (err) {
    io.stdout.write(
      'pending actions recorded — the next deploy retries them\n',
    );
    throw err;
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
