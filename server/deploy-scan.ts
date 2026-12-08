// deploy-scan.ts — deploy.ts's read side: manifest/links parsing and
// validation, the change scan and the phases up to the (y/n) gate.
// deploy-apply.ts holds the apply phases; deploy.ts orchestrates.

import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { CommandStreams } from '../core/runtime/cli.ts';
import type { ServerContext } from '../core/runtime/context.ts';

import { splitOutputLines } from '../core/pure/format.ts';
import { programPaths } from '../core/runtime/bin.ts';
import { confirm } from '../core/runtime/cli.ts';
import { exitCodeForChildResult, run } from '../core/runtime/exec.ts';
import { atomicWrite, readIfExists } from '../core/runtime/fsx.ts';

export interface LinkRow {
  linkPath: string;
  targetPath: string;
}

export interface ManifestLinks {
  linkRows: LinkRow[];
  manifestRows: ManifestRow[];
}

export interface ManifestRow {
  mode: string;
  owner: string;
  postAction: string;
  repoPath: string;
  serverPath: string;
}

export interface PendingLink extends LinkRow {
  replacesFile: boolean;
}

export interface PendingState {
  exists: boolean;
  lines: string[];
}

export interface ScanResult {
  changedRows: ManifestRow[];
  linkChanges: PendingLink[];
  removals: string[];
  stale: string[];
}

// one row per line, fields split on `|`; the action field keeps any
// further `|`. Rows with an empty or #-leading repo path are skipped.
const parseManifest = (text: string): ManifestRow[] => {
  const rows: ManifestRow[] = [];
  for (const line of text.split('\n')) {
    const [repoPath = '', serverPath = '', owner = '', mode = '', ...rest] =
      line.split('|');
    if (repoPath === '' || repoPath.startsWith('#')) {
      continue;
    }
    rows.push({
      mode,
      owner,
      postAction: rest.join('|'),
      repoPath,
      serverPath,
    });
  }
  return rows;
};

// the post-action vocabulary (see server/manifest's header comment);
// an empty field stays tolerated — anything else fails the deploy.
// Payloads are unit/package-shaped: the first char can never be '-', so
// an option like `restart:--force` or `apt-install:-oDpkg::…` fails.
export const VALID_ACTION =
  /^(none|daemon-reload|ufw-reload|reload:[a-zA-Z0-9_.@][a-zA-Z0-9_.@-]*|restart:[a-zA-Z0-9_.@][a-zA-Z0-9_.@-]*|apt-install:[a-z0-9][a-z0-9+.-]*|npm-ci)$/;

// one row per line, split on the first `|`; the target keeps the rest
// of the line. Lines starting with # are comments, same as parseManifest.
const parseLinks = (text: string): LinkRow[] => {
  const rows: LinkRow[] = [];
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const i = line.indexOf('|');
    if (i === 0) {
      continue; // empty link path
    }

    rows.push(
      i < 0
        ? { linkPath: line, targetPath: '' }
        : { linkPath: line.slice(0, i), targetPath: line.slice(i + 1) },
    );
  }
  return rows;
};

// server/links rows feed root-run rm + symlink, so each row is
// checked: the link name must sit directly under binDir/sbinDir and
// the target under the deploy root dirname(repoDir) (/opt/nxd/);
// dot-names and `..` target segments are rejected too. A bad row fails
// the deploy like a bad manifest post-action.
const validLinkRow = (
  ctx: ServerContext,
  linkPath: string,
  targetPath: string,
): boolean => {
  const dir = dirname(linkPath);
  const name = basename(linkPath);
  const nameOk =
    (dir === ctx.binDir || dir === ctx.sbinDir) &&
    name !== '' &&
    name !== '.' &&
    name !== '..';
  return (
    nameOk &&
    targetPath.startsWith(`${dirname(ctx.repoDir)}/`) &&
    !targetPath.split('/').includes('..')
  );
};

// server/manifest rows feed root-run rsync + install: repoPath is the
// repo source (must stay inside the checkout — relative, no `..`
// segment) and serverPath the server target (absolute, no `..` segment — a
// `/etc/../etc/sudoers.d/x` would slip past the visudo prefix check).
// A bad row fails the deploy like a bad post-action.
const validManifestRow = (repoPath: string, serverPath: string): boolean =>
  !repoPath.startsWith('/') &&
  !repoPath.split('/').includes('..') &&
  serverPath.startsWith('/') &&
  !serverPath.split('/').includes('..');

// rows whose live link differs — a missing path or a non-symlink file
// at the link path counts (the apply replaces it); replacesFile marks
// the destructive case for the pre-prompt list.
const pendingLinks = (rows: LinkRow[]): PendingLink[] => {
  const out: PendingLink[] = [];
  for (const { linkPath, targetPath } of rows) {
    let cur = '';
    let replacesFile = false;
    try {
      cur = readlinkSync(linkPath);
    } catch {
      replacesFile = existsSync(linkPath);
    }
    if (cur !== targetPath) {
      out.push({ linkPath, replacesFile, targetPath });
    }
  }
  return out;
};

// every non-directory entry under root whose name ends with the
// suffix (files and symlinks alike); a missing root yields [].
export const walkSuffix = (root: string, suffix: string): string[] => {
  const found: string[] = [];
  const rec = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        rec(p);
      } else if (e.name.endsWith(suffix)) {
        found.push(p);
      }
    }
  };
  if (existsSync(root)) {
    rec(root);
  }
  return found;
};

// rsync -i %L suffix: ' -> target' for a symlink, ' => target' for a
// hardlink (--hard-links is not used, kept for completeness).
const deletionPath = (line: string): string => {
  const rest = line.slice('*deleting'.length).trimStart();
  const i = rest.search(/ (?:->|=>) /);
  return i < 0 ? rest : rest.slice(0, i);
};

// dir-row detection via rsync --itemize-changes: every itemize line
// marks the row changed — including *deleting lines, which also become
// pending removals. A deletion-only row must stay "changed" or the
// apply rsync --delete would never run for it.
const scanDirRow = async (
  ctx: ServerContext,
  row: ManifestRow,
): Promise<{ changed: boolean; removals: string[] }> => {
  const r = await run(
    [
      programPaths.rsync,
      '-rlpc',
      '--delete',
      '--dry-run',
      '--itemize-changes',
      `${ctx.repoDir}/${row.repoPath}`,
      row.serverPath,
    ],
    // show rsync's stderr: its own error reaches the user instead of
    // a silent exit
    { runner: ctx.dependencies.runner, stderr: 'inherit' },
  );
  const removals: string[] = [];
  let changed = false;
  for (const line of r.stdout.split('\n')) {
    if (line === '') {
      continue;
    }
    changed = true;
    if (line.startsWith('*deleting')) {
      const p = deletionPath(line);
      if (p !== '') {
        removals.push(`${row.serverPath}${p}`);
      }
    }
  }
  return { changed, removals };
};

// file-row detection: content compare, then mode and owner via
// stat -c '%a|%U:%G'. A missing side counts as differ.
const scanFileRow = async (
  ctx: ServerContext,
  row: ManifestRow,
): Promise<boolean> => {
  if (!existsSync(row.serverPath)) {
    return true;
  }
  let same = false;
  try {
    same = readFileSync(`${ctx.repoDir}/${row.repoPath}`).equals(
      readFileSync(row.serverPath),
    );
  } catch {
    /* a missing/unreadable side counts as differ — same stays false */
  }
  if (!same) {
    return true;
  }

  const st = await run([programPaths.stat, '-c', '%a|%U:%G', row.serverPath], {
    allowFail: true, // a failed stat leaves '' → the row differs
    runner: ctx.dependencies.runner,
    stderr: 'ignore',
  });
  return st.stdout.trim() !== `${row.mode}|${row.owner}`;
};

// stale links: symlinks in binDir/sbinDir whose target starts with the
// repo parent's path (/opt/nxd/) and whose link path is not in
// server/links.
const staleLinkList = (
  ctx: ServerContext,
  linkPaths: ReadonlySet<string>,
): string[] => {
  const prefix = `${dirname(ctx.repoDir)}/`;
  const stale: string[] = [];
  for (const dir of [ctx.binDir, ctx.sbinDir]) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isSymbolicLink()) {
        continue;
      }
      const p = join(dir, e.name);
      let target: string;
      try {
        target = readlinkSync(p);
      } catch {
        continue;
      }

      if (target.startsWith(prefix) && !linkPaths.has(p)) {
        stale.push(p);
      }
    }
  }
  return stale.sort();
};

// lines that fail the regex, first 3 only, emitted as '<lineno>:<line>'.
export const badLines = (text: string, re: RegExp): string[] => {
  const lines = splitOutputLines(text);
  const bad: string[] = [];
  for (const [i, line] of lines.entries()) {
    if (!re.test(line)) {
      bad.push(`${i + 1}:${line}`);
      if (bad.length === 3) {
        break;
      }
    }
  }
  return bad;
};

// fetch + checkout; status skips both.
export const fetchAndCheckout = async (
  ctx: ServerContext,
  io: CommandStreams,
  mode: string,
): Promise<number | null> => {
  if (mode === 'status') {
    return null;
  }
  try {
    await run([programPaths.git, 'fetch', '-q'], {
      runner: ctx.dependencies.runner,
      stdout: 'inherit',
    });
  } catch {
    io.stdout.write('git fetch failed\n');
    return 1;
  }
  if (mode === 'apply' || mode === 'dry-run') {
    try {
      await run([programPaths.git, 'checkout', '-q', 'main'], {
        runner: ctx.dependencies.runner,
        stdout: 'inherit',
      });

      await run([programPaths.git, 'merge', '-q', '--ff-only', 'origin/main'], {
        runner: ctx.dependencies.runner,
        stdout: 'inherit',
      });
    } catch {
      io.stdout.write('cannot fast-forward main\n');
      return 1;
    }
    return null;
  }

  // a leading '-' would be parsed as a git option, so reject it here
  // with the same `unknown commit` message a failed checkout prints
  if (mode.startsWith('-')) {
    io.stdout.write(`unknown commit: ${mode}\n`);
    return 1;
  }
  try {
    await run([programPaths.git, 'checkout', '-q', mode], {
      runner: ctx.dependencies.runner,
      stdout: 'inherit',
    });
  } catch {
    io.stdout.write(`unknown commit: ${mode}\n`);
    return 1;
  }
  return null;
};

// re-exec the checked-out deploy script once. The candidates cover
// the supported checkout layouts: server/deploy.ts (current) and
// dns/deploy.ts (old TypeScript commits). A checkout with neither —
// including one with only the old shell deploy script — fails: there
// is no deploy script to run.
export const reexecCheckout = async (
  ctx: ServerContext,
  io: CommandStreams,
  args: string[],
  mode: string,
): Promise<number | null> => {
  if (process.env.NXD_DEPLOY_REEXEC || mode === 'status') {
    return null;
  }
  const tsPath = `${ctx.repoDir}/server/deploy.ts`;
  const dnsTsPath = `${ctx.repoDir}/dns/deploy.ts`;
  let argv: string[] | null = null;
  if (existsSync(tsPath)) {
    argv = [process.execPath, tsPath, ...args];
  } else if (existsSync(dnsTsPath)) {
    argv = [process.execPath, dnsTsPath, ...args];
  }
  if (argv === null) {
    io.stderr.write('no deploy script in checkout\n');
    return 1;
  }
  const r = await run(argv, {
    allowFail: true,
    env: { NXD_DEPLOY_REEXEC: '1' },
    runner: ctx.dependencies.runner,
    stderr: 'inherit',
    stdin: 'inherit',
    stdout: 'inherit',
  });
  return exitCodeForChildResult(r);
};

// tags pointing at a commit, joined for display; no tags or an
// unresolvable rev yields '' — the lookup never fails the header.
const tagsAt = async (ctx: ServerContext, rev: string): Promise<string> => {
  const t = await run([programPaths.git, 'tag', '--points-at', rev], {
    allowFail: true,
    runner: ctx.dependencies.runner,
    stderr: 'ignore',
  });
  return t.stdout
    .split('\n')
    .filter((l) => l !== '')
    .join(', ');
};

const tagSuffix = (tags: string): string => (tags === '' ? '' : ` (${tags})`);

// status header + pending-commit list.
export const printStatusHeader = async (
  ctx: ServerContext,
  io: CommandStreams,
  lastPath: string,
): Promise<string> => {
  const head = await run([programPaths.git, 'rev-parse', '--short', 'HEAD'], {
    runner: ctx.dependencies.runner,
  });
  const headId = head.stdout.trim();
  const last = (readIfExists(lastPath) ?? '').replace(/\n+$/, '');
  const headTags = await tagsAt(ctx, 'HEAD');
  // same commit → same tags, no second lookup
  const lastTags =
    last === '' || last === headId ? headTags : await tagsAt(ctx, last);
  const deployed = last === '' ? 'none' : `${last}${tagSuffix(lastTags)}`;
  io.stdout.write(
    `repo: ${headId}${tagSuffix(headTags)} · deployed: ${deployed}\n`,
  );
  if (last !== '' && last !== headId) {
    const log = await run(
      [programPaths.git, 'log', '--oneline', `${last}..${headId}`],
      {
        allowFail: true,
        runner: ctx.dependencies.runner,
        stderr: 'ignore',
      },
    );
    const lines = splitOutputLines(log.stdout);
    for (const l of lines.slice(0, 10)) {
      io.stdout.write(`${l}\n`);
    }
  }
  return headId;
};

// a bad path or a post-action outside the vocabulary fails before
// any copy, in apply, status and dry-run alike; a link row outside
// the allowed shapes fails the same way
export const loadManifestLinks = (
  ctx: ServerContext,
  io: CommandStreams,
): number | ManifestLinks => {
  const manifestRows = parseManifest(
    readIfExists(`${ctx.repoDir}/server/manifest`) ?? '',
  );
  for (const row of manifestRows) {
    const line = `${row.repoPath}|${row.serverPath}|${row.owner}|${row.mode}|${row.postAction}`;
    if (!validManifestRow(row.repoPath, row.serverPath)) {
      io.stdout.write(`invalid path in server/manifest:\n${line}\n`);
      return 1;
    }
    if (row.postAction !== '' && !VALID_ACTION.test(row.postAction)) {
      io.stdout.write(`invalid post-action in server/manifest:\n${line}\n`);
      return 1;
    }
  }
  const linkRows = parseLinks(
    readIfExists(`${ctx.repoDir}/server/links`) ?? '',
  );
  for (const row of linkRows) {
    if (!validLinkRow(ctx, row.linkPath, row.targetPath)) {
      io.stdout.write(
        `invalid link row in server/links:\n${row.linkPath}|${row.targetPath}\n`,
      );
      return 1;
    }
  }
  return { linkRows, manifestRows };
};

// manifest scan (dir rows via itemize rsync, file
// rows via content + stat).
export const scanChanges = async (
  ctx: ServerContext,
  manifestRows: ManifestRow[],
  linkRows: LinkRow[],
): Promise<ScanResult> => {
  const changedRows: ManifestRow[] = [];
  const removals: string[] = [];
  for (const row of manifestRows) {
    if (row.mode === 'dir') {
      const d = await scanDirRow(ctx, row);
      if (d.changed) {
        changedRows.push(row);
        removals.push(...d.removals);
      }
    } else if (await scanFileRow(ctx, row)) {
      changedRows.push(row);
    }
  }

  const stale = staleLinkList(
    ctx,
    new Set(linkRows.map((row) => row.linkPath)),
  );
  // links needing work feed the in-sync check, the pre-prompt list
  // and the apply loop alike — a links-only commit is real work.
  const linkChanges = pendingLinks(linkRows);
  return { changedRows, linkChanges, removals, stale };
};

// post-copy work a failed deploy left behind: the file's lines plus
// the links step. A present file means there is work to rerun — an
// empty file still marks links-step work.
export const readPending = (pendingPath: string): PendingState => ({
  exists: existsSync(pendingPath),
  lines: (readIfExists(pendingPath) ?? '').split('\n').filter((l) => l !== ''),
});

// in-sync exit; apply/<commit> still records `last`.
export const inSyncExit = (
  io: CommandStreams,
  scan: ScanResult,
  pending: PendingState,
  mode: string,
  lastPath: string,
  headId: string,
): number | null => {
  if (
    scan.changedRows.length === 0 &&
    scan.stale.length === 0 &&
    scan.linkChanges.length === 0 &&
    !pending.exists
  ) {
    io.stdout.write('server is in sync with the repo\n');
    if (mode !== 'status' && mode !== 'dry-run') {
      atomicWrite(lastPath, `${headId}\n`, 0o644);
    }
    return 0;
  }
  return null;
};

// print what will change, including every pending removal, before the
// (y/n) prompt
export const printDiff = (
  io: CommandStreams,
  scan: ScanResult,
  pending: PendingState,
): void => {
  if (scan.changedRows.length > 0) {
    io.stdout.write('files that differ:\n');
    for (const row of scan.changedRows) {
      io.stdout.write(`  ${row.repoPath}\n`);
    }
  }
  if (scan.removals.length > 0 || scan.stale.length > 0) {
    io.stdout.write('will be removed:\n');
    for (const p of scan.removals) {
      io.stdout.write(`  ${p}\n`);
    }
    for (const p of scan.stale) {
      io.stdout.write(`  link ${p}\n`);
    }
  }
  if (scan.linkChanges.length > 0) {
    io.stdout.write('links to create or repoint:\n');
    for (const c of scan.linkChanges) {
      io.stdout.write(
        `  ${c.linkPath} -> ${c.targetPath}${c.replacesFile ? ' (replaces an existing file)' : ''}\n`,
      );
    }
  }
  if (pending.exists) {
    io.stdout.write('pending actions from the last failed deploy:\n');
    for (const p of pending.lines) {
      io.stdout.write(`  ${p}\n`);
    }
    io.stdout.write('  links\n');
  }
};

// the (y/n) gate; eofPartial counts an unterminated 'y' at EOF as a
// yes, and confirm accepts yes/YES like every other command
export const confirmApply = async (io: CommandStreams): Promise<boolean> =>
  (await confirm(io, 'apply these changes? (y/n) ', {
    eofPartial: true,
  })) === 'yes';
