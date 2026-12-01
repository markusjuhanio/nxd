// deploy-scan.ts — deploy.ts's read side: manifest/links parsing and
// validation, the change scan and the phases up to the (y/n) gate.
// deploy-apply.ts holds the apply phases; deploy.ts orchestrates.

import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { Io } from '../core/runtime/cli.ts';
import type { ServerContext } from '../core/runtime/context.ts';

import { bin } from '../core/runtime/bin.ts';
import { confirm } from '../core/runtime/cli.ts';
import { execCode, run } from '../core/runtime/exec.ts';
import { atomicWrite, readIfExists } from '../core/runtime/fsx.ts';

export interface LinkRow {
  l: string;
  t: string;
}

export interface ManifestLinks {
  linkRows: LinkRow[];
  manifestRows: ManifestRow[];
}

export interface ManifestRow {
  a: string;
  m: string;
  o: string;
  r: string;
  s: string;
}

export interface PendingLink extends LinkRow {
  replacesFile: boolean;
}

export interface PendingState {
  exists: boolean;
  lines: string[];
}

export interface ScanResult {
  ch: ManifestRow[];
  linkChanges: PendingLink[];
  removals: string[];
  stale: string[];
}

// one row per line, fields split on `|`; the action field keeps any
// further `|`. Rows with an empty or #-leading repo path are skipped.
const parseManifest = (text: string): ManifestRow[] => {
  const rows: ManifestRow[] = [];
  for (const line of text.split('\n')) {
    const [r = '', s = '', o = '', m = '', ...rest] = line.split('|');
    if (r === '' || r.startsWith('#')) {
      continue;
    }
    rows.push({ a: rest.join('|'), m, o, r, s });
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
        ? { l: line, t: '' }
        : { l: line.slice(0, i), t: line.slice(i + 1) },
    );
  }
  return rows;
};

// server/links rows feed root-run rm + symlink, so each row is
// checked: the link name must sit directly under binDir/sbinDir and
// the target under the deploy root dirname(repoDir) (/opt/nxd/);
// dot-names and `..` target segments are rejected too. A bad row fails
// the deploy like a bad manifest post-action.
const validLinkRow = (ctx: ServerContext, l: string, t: string): boolean => {
  const dir = dirname(l);
  const name = basename(l);
  const nameOk =
    (dir === ctx.binDir || dir === ctx.sbinDir) &&
    name !== '' &&
    name !== '.' &&
    name !== '..';
  return (
    nameOk &&
    t.startsWith(`${dirname(ctx.repoDir)}/`) &&
    !t.split('/').includes('..')
  );
};

// server/manifest rows feed root-run rsync + install: r is the repo
// source (must stay inside the checkout — relative, no `..` segment)
// and s the server target (absolute, no `..` segment — a
// `/etc/../etc/sudoers.d/x` would slip past the visudo prefix check).
// A bad row fails the deploy like a bad post-action.
const validManifestRow = (r: string, s: string): boolean =>
  !r.startsWith('/') &&
  !r.split('/').includes('..') &&
  s.startsWith('/') &&
  !s.split('/').includes('..');

// rows whose live link differs — a missing path or a non-symlink file
// at the link path counts (the apply replaces it); replacesFile marks
// the destructive case for the pre-prompt list.
const pendingLinks = (rows: LinkRow[]): PendingLink[] => {
  const out: PendingLink[] = [];
  for (const { l, t } of rows) {
    let cur = '';
    let replacesFile = false;
    try {
      cur = readlinkSync(l);
    } catch {
      replacesFile = existsSync(l);
    }
    if (cur !== t) {
      out.push({ l, replacesFile, t });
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
      bin.rsync,
      '-rlpc',
      '--delete',
      '--dry-run',
      '--itemize-changes',
      `${ctx.repoDir}/${row.r}`,
      row.s,
    ],
    // show rsync's stderr: its own error reaches the user instead of
    // a silent exit
    { runner: ctx.deps.runner, stderr: 'inherit' },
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
        removals.push(`${row.s}${p}`);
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
  if (!existsSync(row.s)) {
    return true;
  }
  let same = false;
  try {
    same = readFileSync(`${ctx.repoDir}/${row.r}`).equals(readFileSync(row.s));
  } catch {
    /* a missing/unreadable side counts as differ — same stays false */
  }
  if (!same) {
    return true;
  }

  const st = await run([bin.stat, '-c', '%a|%U:%G', row.s], {
    allowFail: true, // a failed stat leaves '' → the row differs
    runner: ctx.deps.runner,
    stderr: 'ignore',
  });
  return st.stdout.trim() !== `${row.m}|${row.o}`;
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
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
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
  io: Io,
  mode: string,
): Promise<number | null> => {
  if (mode === 'status') {
    return null;
  }
  try {
    await run([bin.git, 'fetch', '-q'], {
      runner: ctx.deps.runner,
      stdout: 'inherit',
    });
  } catch {
    io.out.write('git fetch failed\n');
    return 1;
  }
  if (mode === 'apply' || mode === 'dry-run') {
    try {
      await run([bin.git, 'checkout', '-q', 'main'], {
        runner: ctx.deps.runner,
        stdout: 'inherit',
      });

      await run([bin.git, 'merge', '-q', '--ff-only', 'origin/main'], {
        runner: ctx.deps.runner,
        stdout: 'inherit',
      });
    } catch {
      io.out.write('cannot fast-forward main\n');
      return 1;
    }
    return null;
  }

  // a leading '-' would be parsed as a git option, so reject it here
  // with the same `unknown commit` message a failed checkout prints
  if (mode.startsWith('-')) {
    io.out.write(`unknown commit: ${mode}\n`);
    return 1;
  }
  try {
    await run([bin.git, 'checkout', '-q', mode], {
      runner: ctx.deps.runner,
      stdout: 'inherit',
    });
  } catch {
    io.out.write(`unknown commit: ${mode}\n`);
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
  io: Io,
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
    io.err.write('no deploy script in checkout\n');
    return 1;
  }
  const r = await run(argv, {
    allowFail: true,
    env: { NXD_DEPLOY_REEXEC: '1' },
    runner: ctx.deps.runner,
    stderr: 'inherit',
    stdin: 'inherit',
    stdout: 'inherit',
  });
  return execCode(r);
};

// tags pointing at a commit, joined for display; no tags or an
// unresolvable rev yields '' — the lookup never fails the header.
const tagsAt = async (ctx: ServerContext, rev: string): Promise<string> => {
  const t = await run([bin.git, 'tag', '--points-at', rev], {
    allowFail: true,
    runner: ctx.deps.runner,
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
  io: Io,
  lastPath: string,
): Promise<string> => {
  const head = await run([bin.git, 'rev-parse', '--short', 'HEAD'], {
    runner: ctx.deps.runner,
  });
  const headId = head.stdout.trim();
  const last = (readIfExists(lastPath) ?? '').replace(/\n+$/, '');
  const headTags = await tagsAt(ctx, 'HEAD');
  // same commit → same tags, no second lookup
  const lastTags =
    last === '' || last === headId ? headTags : await tagsAt(ctx, last);
  const deployed = last === '' ? 'none' : `${last}${tagSuffix(lastTags)}`;
  io.out.write(
    `repo: ${headId}${tagSuffix(headTags)} · deployed: ${deployed}\n`,
  );
  if (last !== '' && last !== headId) {
    const log = await run([bin.git, 'log', '--oneline', `${last}..${headId}`], {
      allowFail: true,
      runner: ctx.deps.runner,
      stderr: 'ignore',
    });
    const lines = log.stdout.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }
    for (const l of lines.slice(0, 10)) {
      io.out.write(`${l}\n`);
    }
  }
  return headId;
};

// a bad path or a post-action outside the vocabulary fails before
// any copy, in apply, status and dry-run alike; a link row outside
// the allowed shapes fails the same way
export const loadManifestLinks = (
  ctx: ServerContext,
  io: Io,
): number | ManifestLinks => {
  const manifestRows = parseManifest(
    readIfExists(`${ctx.repoDir}/server/manifest`) ?? '',
  );
  for (const row of manifestRows) {
    if (!validManifestRow(row.r, row.s)) {
      io.out.write(
        `invalid path in server/manifest:\n${row.r}|${row.s}|${row.o}|${row.m}|${row.a}\n`,
      );
      return 1;
    }
    if (row.a !== '' && !VALID_ACTION.test(row.a)) {
      io.out.write(
        `invalid post-action in server/manifest:\n${row.r}|${row.s}|${row.o}|${row.m}|${row.a}\n`,
      );
      return 1;
    }
  }
  const linkRows = parseLinks(
    readIfExists(`${ctx.repoDir}/server/links`) ?? '',
  );
  for (const r of linkRows) {
    if (!validLinkRow(ctx, r.l, r.t)) {
      io.out.write(`invalid link row in server/links:\n${r.l}|${r.t}\n`);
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
  const ch: ManifestRow[] = [];
  const removals: string[] = [];
  for (const row of manifestRows) {
    if (row.m === 'dir') {
      const d = await scanDirRow(ctx, row);
      if (d.changed) {
        ch.push(row);
        removals.push(...d.removals);
      }
    } else if (await scanFileRow(ctx, row)) {
      ch.push(row);
    }
  }

  const stale = staleLinkList(ctx, new Set(linkRows.map((r) => r.l)));
  // links needing work feed the in-sync check, the pre-prompt list
  // and the apply loop alike — a links-only commit is real work.
  const linkChanges = pendingLinks(linkRows);
  return { ch, linkChanges, removals, stale };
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
  io: Io,
  scan: ScanResult,
  pending: PendingState,
  mode: string,
  lastPath: string,
  headId: string,
): number | null => {
  if (
    scan.ch.length === 0 &&
    scan.stale.length === 0 &&
    scan.linkChanges.length === 0 &&
    !pending.exists
  ) {
    io.out.write('server is in sync with the repo\n');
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
  io: Io,
  scan: ScanResult,
  pending: PendingState,
): void => {
  if (scan.ch.length > 0) {
    io.out.write('files that differ:\n');
    for (const row of scan.ch) {
      io.out.write(`  ${row.r}\n`);
    }
  }
  if (scan.removals.length > 0 || scan.stale.length > 0) {
    io.out.write('will be removed:\n');
    for (const p of scan.removals) {
      io.out.write(`  ${p}\n`);
    }
    for (const p of scan.stale) {
      io.out.write(`  link ${p}\n`);
    }
  }
  if (scan.linkChanges.length > 0) {
    io.out.write('links to create or repoint:\n');
    for (const c of scan.linkChanges) {
      io.out.write(
        `  ${c.l} -> ${c.t}${c.replacesFile ? ' (replaces an existing file)' : ''}\n`,
      );
    }
  }
  if (pending.exists) {
    io.out.write('pending actions from the last failed deploy:\n');
    for (const p of pending.lines) {
      io.out.write(`  ${p}\n`);
    }
    io.out.write('  links\n');
  }
};

// the (y/n) gate; eofPartial counts an unterminated 'y' at EOF as a
// yes, and confirm accepts yes/YES like every other command
export const confirmApply = async (io: Io): Promise<boolean> =>
  (await confirm(io, 'apply these changes? (y/n) ', {
    eofPartial: true,
  })) === 'yes';
