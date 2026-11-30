#!/usr/bin/env node
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

// deploy.ts — sync the repo clone to the server, validate, restart only what
// changed (ports deploy). S11 additions (owner-decided Q13/Q14):
// dir manifest entries delete files that left the repo — each moved to prev
// first — stale /opt/nxd/ symlinks not in server/links are removed, every
// pending removal prints before the (y/n) prompt, and --itemize-changes
// catches mode-only diffs the old %n check missed. A checked-out commit
// without server/deploy.ts re-execs its dns/deploy.ts — the pre-S14
// rollback path; that file exists only inside old commits. The deploy
// link points at the deployed copy
// /opt/nxd/dns/deploy.ts (its own manifest file row), not this clone path:
// the entry point must exist in every checkout state, including a parked
// old rollback. 4d D4: the merged post-actions are written to
// /var/lib/nxd-deploy/pending before the copy loop — a mid-copy stop or a
// failed action leaves it for the next deploy, which lists it, reruns it
// and the links step, then deletes the file.
import type { Io } from '../core/runtime/cli.ts';
import type { ServerContext } from '../core/runtime/context.ts';

import { localYmdHms } from '../core/pure/format.ts';
import { bin } from '../core/runtime/bin.ts';
import { confirm, isMainModule, runEntry } from '../core/runtime/cli.ts';
import { caddyEnv } from '../core/runtime/config.ts';
import { NxdError } from '../core/runtime/errors.ts';
import { execCode, ExecError, run } from '../core/runtime/exec.ts';
import {
  acquireFileLock,
  atomicWrite,
  readIfExists,
} from '../core/runtime/fsx.ts';

interface ManifestRow {
  a: string;
  m: string;
  o: string;
  r: string;
  s: string;
}

interface LinkRow {
  l: string;
  t: string;
}

interface PendingLink extends LinkRow {
  replacesFile: boolean;
}

// `IFS='|' read -r r s o m a`: a keeps any further `|`
// rows with empty or #-leading r are skipped.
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

// the post-action vocabulary (server/manifest's header comment + KI-04
// §1); an empty field stays tolerated — anything else fails the deploy.
// Payloads are unit/package-shaped: the first char can never be '-', so
// an option like `restart:--force` or `apt-install:-oDpkg::…` fails.
const VALID_ACTION =
  /^(none|daemon-reload|ufw-reload|reload:[a-zA-Z0-9_.@][a-zA-Z0-9_.@-]*|restart:[a-zA-Z0-9_.@][a-zA-Z0-9_.@-]*|apt-install:[a-z0-9][a-z0-9+.-]*|npm-ci)$/;

// `IFS='|' read -r l t`: t keeps the rest of the line. Lines starting
// with # are comments, same as parseManifest.
const parseLinks = (text: string): LinkRow[] => {
  const rows: LinkRow[] = [];
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const i = line.indexOf('|');
    if (i === 0) {
      continue; // bash `[ -n "$l" ] || continue` — empty link path
    }
    rows.push(
      i < 0
        ? { l: line, t: '' }
        : { l: line.slice(0, i), t: line.slice(i + 1) },
    );
  }
  return rows;
};

// server/links rows feed root-run rm + symlink: the link name must sit
// directly under binDir/sbinDir (the work order's
// ^/usr/local/s?bin/[^/]+$ — ctx-derived like staleLinkList's prefix)
// and the target under the deploy root dirname(repoDir) (/opt/nxd/);
// dot-names and `..` target segments are rejected too. A bad row fails
// the deploy like a bad manifest post-action (4e scan).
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
// A bad row fails the deploy like a bad post-action (4e scan).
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

// find <root> -name '<suffix>' parity: every non-directory entry whose name
// ends with the suffix (files and symlinks alike); a missing root yields [].
const walkSuffix = (root: string, suffix: string): string[] => {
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

// find <root> -type f parity for the prev snapshot walk.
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

// rsync -i %L suffix: ' -> target' for a symlink, ' => target' for a
// hardlink (--hard-links is not used, kept for completeness).
const deletionPath = (line: string): string => {
  const rest = line.slice('*deleting'.length).trimStart();
  const i = rest.search(/ (?:->|=>) /);
  return i < 0 ? rest : rest.slice(0, i);
};

// dir-row detection, upgraded to --itemize-changes: every
// itemize line marks the row changed — including *deleting lines, which
// also become pending removals. A deletion-only row must stay "changed" or
// the apply rsync --delete would never run for it.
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
    // the bash scan had 2>/dev/null, but the TS aborts on a failed scan
    // inherit so rsync's own error reaches the user instead of a silent exit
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

// file-row detection: !cmp -s || mode || owner — a missing
// side counts as differ; the mode/owner half is stat -c '%a|%U:%G'.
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
    allowFail: true, // a failed stat gave '' → row differs
    runner: ctx.deps.runner,
    stderr: 'ignore', // stat ... 2>/dev/null
  });
  return st.stdout.trim() !== `${row.m}|${row.o}`;
};

// Q13 stale links: symlinks in binDir/sbinDir whose target starts with the
// repo parent's path (/opt/nxd/) and whose link path is not in server/links.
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

// grep -vnE '<re>' | head -n 3, emitted as '<lineno>:<line>'.
const badLines = (text: string, re: RegExp): string[] => {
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

// restore(): cp -p each prev file back over '/' + its
// path relative to prev. --delete can remove whole trees, so parents are
// recreated; per-file failures are ignored like the bash loop (no set -e).
// Then the files and dirs this copy added go deepest first — the bash
// rollback had no counterpart and left them behind (4e S1).
const restorePrev = async (
  ctx: ServerContext,
  prevDir: string,
  added: string[],
): Promise<void> => {
  for (const f of walkPrevFiles(prevDir)) {
    const target = `/${relative(prevDir, f)}`;
    try {
      mkdirSync(dirname(target), { recursive: true });
      await run([bin.cp, '-p', f, target], {
        allowFail: true,
        runner: ctx.deps.runner,
        stdout: 'inherit',
      });
    } catch {
      /* bash restore() ignores per-file cp errors */
    }
  }
  for (const p of [...added].sort(
    (a, b) => b.split('/').length - a.split('/').length,
  )) {
    rmSync(p, { force: true, recursive: true });
  }
};

// fail(): echo + restore + daemon-reload + exit 1.
const failValidation = async (
  ctx: ServerContext,
  io: Io,
  prevDir: string,
  added: string[],
  name: string,
): Promise<number> => {
  io.out.write(`validation failed: ${name} - restoring previous files\n`);
  await restorePrev(ctx, prevDir, added);
  await run([bin.systemctl, 'daemon-reload'], {
    allowFail: true,
    runner: ctx.deps.runner,
    stdout: 'inherit',
  });
  return 1;
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const mode = args[0] ?? 'apply';
  const prevDir = join(ctx.deployStateDir, 'prev');
  const lastPath = join(ctx.deployStateDir, 'last');
  const pendingPath = join(ctx.deployStateDir, 'pending');
  // 4e S2 — non-status modes hold a pid lock for the whole run; the
  // re-exec'd child skips it because the parent keeps it across the
  // child it awaits below
  let releaseLock: (() => void) | undefined;
  try {
    mkdirSync(ctx.deployStateDir, { recursive: true });
    if (mode !== 'status' && !process.env.NXD_DEPLOY_REEXEC) {
      releaseLock = await acquireFileLock(
        ctx,
        join(ctx.deployStateDir, 'deploy.lock'),
        { busy: 'another deploy is running', waitMs: 1000 },
      );
    }
    try {
      process.chdir(ctx.repoDir);
    } catch (err) {
      // `cd || exit 1` still printed the cd diagnostic
      io.err.write(`${(err as Error).message}\n`);
      return 1;
    }

    // fetch + checkout; status skips both.
    if (mode !== 'status') {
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
      } else {
        // a leading '-' would be parsed as a git option — reject it with
        // the same message the failed checkout prints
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
      }
    }

    // re-exec the checked-out deploy script once. The
    // candidates track every TypeScript layout a checkout can have:
    // server/deploy.ts (S14+), dns/deploy.ts (S11–S13). A pre-S11
    // checkout has neither — rollback that far is no longer supported
    // (owner 2026-11-23).
    if (!process.env.NXD_DEPLOY_REEXEC && mode !== 'status') {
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
    }

    // status header + pending-commit list.
    const head = await run([bin.git, 'rev-parse', '--short', 'HEAD'], {
      runner: ctx.deps.runner,
    });
    const headId = head.stdout.trim();
    const last = (readIfExists(lastPath) ?? '').replace(/\n+$/, '');
    io.out.write(
      `repo: ${headId} · deployed: ${last === '' ? 'none' : last}\n`,
    );
    if (last !== '' && last !== headId) {
      const log = await run(
        [bin.git, 'log', '--oneline', `${last}..${headId}`],
        { allowFail: true, runner: ctx.deps.runner, stderr: 'ignore' },
      );
      const lines = log.stdout.split('\n');
      if (lines.at(-1) === '') {
        lines.pop();
      }
      for (const l of lines.slice(0, 10)) {
        io.out.write(`${l}\n`);
      }
    }

    // manifest scan (dir rows via itemize rsync, file
    // rows via content + stat).
    const manifestRows = parseManifest(
      readIfExists(`${ctx.repoDir}/server/manifest`) ?? '',
    );
    // a bad path or a post-action outside the vocabulary fails before
    // any copy, in apply, status and dry-run alike (same style as
    // `sudoers invalid`)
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
    // a link row outside the allowed shapes fails before the scan and
    // any copy, in apply, status and dry-run alike (same style as the
    // manifest post-action check above — 4e scan)
    for (const r of linkRows) {
      if (!validLinkRow(ctx, r.l, r.t)) {
        io.out.write(`invalid link row in server/links:\n${r.l}|${r.t}\n`);
        return 1;
      }
    }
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

    // 4d D4 — post-copy work a failed deploy left behind: the file's
    // lines plus the links step. Present ⇔ there is work to rerun —
    // an empty file still marks links-step work.
    const pendingExists = existsSync(pendingPath);
    const pending = (readIfExists(pendingPath) ?? '')
      .split('\n')
      .filter((l) => l !== '');

    // in-sync exit; apply/<commit> still records `last`.
    if (
      ch.length === 0 &&
      stale.length === 0 &&
      linkChanges.length === 0 &&
      !pendingExists
    ) {
      io.out.write('server is in sync with the repo\n');
      if (mode !== 'status' && mode !== 'dry-run') {
        atomicWrite(lastPath, `${headId}\n`, 0o644);
      }
      return 0;
    }

    // diff list, then every pending removal (ACTION-SAFE).
    if (ch.length > 0) {
      io.out.write('files that differ:\n');
      for (const row of ch) {
        io.out.write(`  ${row.r}\n`);
      }
    }
    if (removals.length > 0 || stale.length > 0) {
      io.out.write('will be removed:\n');
      for (const p of removals) {
        io.out.write(`  ${p}\n`);
      }
      for (const p of stale) {
        io.out.write(`  link ${p}\n`);
      }
    }
    if (linkChanges.length > 0) {
      io.out.write('links to create or repoint:\n');
      for (const c of linkChanges) {
        io.out.write(
          `  ${c.l} -> ${c.t}${c.replacesFile ? ' (replaces an existing file)' : ''}\n`,
        );
      }
    }
    if (pendingExists) {
      io.out.write('pending actions from the last failed deploy:\n');
      for (const p of pending) {
        io.out.write(`  ${p}\n`);
      }
      io.out.write('  links\n');
    }
    if (mode === 'status' || mode === 'dry-run') {
      return 0;
    }

    // the (y/n) gate; deploy has no `set -e`, so a
    // `read` that fails on EOF still evaluates the partial line — an
    // unterminated 'y' confirms. confirm's eofPartial option matches
    // exactly (and accepts yes/YES like every other command —
    // input-side relaxation).
    const ans = await confirm(io, 'apply these changes? (y/n) ', {
      eofPartial: true,
    });
    if (ans !== 'yes') {
      io.out.write('cancelled\n');
      return 0;
    }

    // pre-flight checks (the node major check moved to
    // runEntry's assertNodeMajor, which runs earlier — see plan Limits).
    for (const f of [
      ...walkSuffix(`${ctx.repoDir}/server`, '.ts'),
      ...walkSuffix(`${ctx.repoDir}/commands`, '.ts'),
      ...walkSuffix(`${ctx.repoDir}/core`, '.ts'),
    ]) {
      try {
        await run([process.execPath, '--check', f], {
          runner: ctx.deps.runner,
          stdout: 'inherit',
        });
      } catch {
        io.out.write(`syntax error: ${f}\n`);
        return 1;
      }
    }
    for (const row of ch) {
      if (row.s.startsWith('/etc/sudoers.d/')) {
        try {
          await run([bin.visudo, '-cf', `${ctx.repoDir}/${row.r}`], {
            runner: ctx.deps.runner,
            stdout: 'ignore',
          });
        } catch {
          io.out.write(`sudoers invalid: ${row.r}\n`);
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
        const bad = badLines(
          readFileSync(join(listsDir, name), 'utf8'),
          LIST_RE,
        );
        if (bad.length > 0) {
          io.out.write(`invalid list line in core/lists/custom/${name}:\n`);
          for (const b of bad) {
            io.out.write(`${b}\n`);
          }
          return 1;
        }
      }
    }
    // fresh prev snapshot.
    rmSync(prevDir, { force: true, recursive: true });
    mkdirSync(prevDir);

    // the merged post-actions — this deploy's rows plus a previous
    // deploy's pending file (the Set + sort dedupes overlaps) — are
    // fully known before the copy loop; a mid-copy stop keeps them
    // queued for the next deploy.
    const act: string[] = [];
    for (const row of ch) {
      // systemd unit drop-in detection, same case order.
      if (row.s.startsWith('/etc/systemd/system/')) {
        if (row.s.includes('.service.d/')) {
          act.push(
            'daemon-reload',
            `restart:${basename(dirname(row.s), '.d')}`,
          );
        } else if (row.s.endsWith('.timer')) {
          act.push('daemon-reload', `restart:${basename(row.s)}`);
        } else {
          act.push('daemon-reload');
        }
      }
      if (row.a !== 'none' && row.a !== '') {
        act.push(row.a);
      }
    }
    act.push(...pending);
    const acts = [...new Set(act)].sort();
    // the linter gate keys off the changed files' server paths, not the
    // action text — a config row with `after: none` still gets its
    // syntax check (4e scan)
    const touched = (prefix: string): boolean =>
      ch.some((row) => row.s.startsWith(prefix));

    // 4d D4 — record the merged post-actions before copying: any stop
    // (copy throw, action failure, kill) leaves the file for the next
    // deploy. An empty file still marks links-step work.
    atomicWrite(
      pendingPath,
      acts.length === 0 ? '' : `${acts.join('\n')}\n`,
      0o644,
    );

    // copy loop; --backup moves overwritten AND deleted
    // files into prev/<abs server path>, the layout restorePrev() walks.
    // `added` records what the copy creates so a linter-gate or
    // ufw-reload rollback removes it again.
    const added: string[] = [];
    for (const row of ch) {
      const src = `${ctx.repoDir}/${row.r}`;
      if (row.m === 'dir') {
        const before = new Set(
          existsSync(row.s)
            ? readdirSync(row.s, { encoding: 'utf8', recursive: true })
            : [],
        );
        const target = row.s.replace(/\/+$/, '');
        const missing: string[] = [];
        for (
          let p = target;
          p !== dirname(p) && !existsSync(p);
          p = dirname(p)
        ) {
          missing.push(p);
        }
        try {
          mkdirSync(row.s, { recursive: true });
          await run(
            [
              bin.rsync,
              '-rlpc',
              '--delete',
              '--backup',
              `--backup-dir=${prevDir}${row.s}`,
              src,
              row.s,
            ],
            { runner: ctx.deps.runner, stdout: 'inherit' },
          );
        } catch {
          io.out.write(
            `copy failed: ${row.r}, deploy stopped (not marked as deployed)\n`,
          );
          return 1;
        }
        for (const p of readdirSync(row.s, {
          encoding: 'utf8',
          recursive: true,
        })) {
          if (!before.has(p)) {
            added.push(join(row.s, p));
          }
        }
        added.push(...missing);
      } else {
        if (existsSync(row.s)) {
          const prevFile = `${prevDir}${row.s}`;
          mkdirSync(dirname(prevFile), { recursive: true });
          await run([bin.cp, '-p', row.s, prevFile], {
            runner: ctx.deps.runner,
            stdout: 'inherit',
          });
        } else {
          added.push(row.s);
          for (
            let p = dirname(row.s);
            p !== dirname(p) && !existsSync(p);
            p = dirname(p)
          ) {
            added.push(p);
          }
        }
        const [owner, group] = row.o.split(':');
        await run(
          [
            bin.install,
            '-D',
            '-o',
            owner,
            '-g',
            group,
            '-m',
            row.m,
            src,
            row.s,
          ],
          { runner: ctx.deps.runner, stdout: 'inherit' },
        );
      }
    }

    // linter gate; any failure restores prev first.
    if (touched('/etc/caddy/')) {
      // the service env (config.env + ovh.env, later wins — caddyEnv):
      // adapt must see the files the unit's EnvironmentFile lines load
      const env = caddyEnv(ctx);
      try {
        await run([bin.caddy, 'adapt', '--config', ctx.caddyfile], {
          env,
          runner: ctx.deps.runner,
          stderr: 'ignore',
          stdout: 'ignore',
        });
      } catch {
        return await failValidation(ctx, io, prevDir, added, 'caddy');
      }
    }
    if (touched('/etc/dnsdist/')) {
      try {
        await run([bin.dnsdist, '--check-config', '-C', ctx.dnsdistConf], {
          runner: ctx.deps.runner,
          stderr: 'ignore',
          stdout: 'ignore',
        });
      } catch {
        return await failValidation(ctx, io, prevDir, added, 'dnsdist');
      }
    }
    if (touched('/etc/unbound/')) {
      try {
        await run([bin.unboundCheckconf], {
          runner: ctx.deps.runner,
          stderr: 'ignore',
          stdout: 'ignore',
        });
      } catch {
        return await failValidation(ctx, io, prevDir, added, 'unbound');
      }
    }
    if (touched('/etc/ssh/')) {
      try {
        await run([bin.sshd, '-t'], {
          runner: ctx.deps.runner,
          stderr: 'ignore',
          stdout: 'inherit', // sshd -t 2>/dev/null
        });
      } catch {
        return await failValidation(ctx, io, prevDir, added, 'sshd');
      }
    }

    // post-actions in sorted order.
    try {
      for (const x of acts) {
        // a hand-made pending line is not manifest-checked — re-check
        // the merged action so an option-shaped payload (restart:--force)
        // lands on the unknown-action throw instead of systemctl/apt-get
        if (!VALID_ACTION.test(x)) {
          throw new NxdError('invalid', `unknown post-action: ${x}`);
        }
        if (x.startsWith('apt-install:')) {
          const pkg = x.slice('apt-install:'.length);
          try {
            await run([bin.aptGet, 'update'], {
              runner: ctx.deps.runner,
              stdout: 'inherit',
            });
            await run([bin.aptGet, 'install', '-y', pkg], {
              runner: ctx.deps.runner,
              stdout: 'inherit',
            });
          } catch {
            io.out.write(
              `apt update/install failed: ${pkg}; recorded pending — the next deploy retries it\n`,
            );
            return 1;
          }
        } else if (x === 'daemon-reload') {
          await run([bin.systemctl, 'daemon-reload'], {
            runner: ctx.deps.runner,
            stdout: 'inherit',
          });
        } else if (x === 'ufw-reload') {
          const r = await run([bin.ufw, 'reload'], {
            allowFail: true,
            runner: ctx.deps.runner,
            stdout: 'ignore',
          });
          if (r.code !== 0) {
            await restorePrev(ctx, prevDir, added);
            await run([bin.ufw, 'reload'], {
              allowFail: true,
              runner: ctx.deps.runner,
              stdout: 'ignore',
            });
            io.out.write('ufw reload failed, previous rules restored\n');
            return 1;
          }
        } else if (x.startsWith('reload:')) {
          await run([bin.systemctl, 'reload', x.slice('reload:'.length)], {
            runner: ctx.deps.runner,
            stdout: 'inherit',
          });
        } else if (x.startsWith('restart:')) {
          await run([bin.systemctl, 'restart', x.slice('restart:'.length)], {
            runner: ctx.deps.runner,
            stdout: 'inherit',
          });
        } else if (x === 'npm-ci') {
          await run([bin.npm, 'ci', '--omit=dev'], {
            cwd: dirname(ctx.repoDir),
            runner: ctx.deps.runner,
            stdout: 'inherit',
          });
        } else {
          // a pending line outside the vocabulary (hand-made or from an
          // older deploy) fails loudly — the pending file survives
          throw new NxdError('invalid', `unknown post-action: ${x}`);
        }
      }
    } catch (err) {
      io.out.write('pending actions recorded — the next deploy retries them\n');
      throw err;
    }

    // create or repoint command links.
    for (const { l, t } of linkChanges) {
      rmSync(l, { force: true });
      symlinkSync(t, l);
      io.out.write(`link: ${l}\n`);
    }
    // Q13 — remove stale /opt/nxd/ links not in server/links.
    for (const p of stale) {
      rmSync(p, { force: true });
      io.out.write(`remove link: ${p}\n`);
    }

    // 4d D4 — post-copy work finished; drop the rerun record.
    rmSync(pendingPath, { force: true });

    // record the deploy and report.
    atomicWrite(lastPath, `${headId}\n`, 0o644);
    appendFileSync(
      ctx.deployLog,
      `${localYmdHms(ctx.deps.nowMs ?? Date.now())} deployed ${headId}: ${ch.length} changed\n`,
    );
    io.out.write(`deployed ${headId}. run file-check accept, then check\n`);
    return 0;
  } catch (err) {
    if (err instanceof ExecError) {
      // set -e parity for the unguarded calls (install, cp -p, systemctl):
      // exit with the failed command's status
      return execCode(err);
    }
    throw err;
  } finally {
    releaseLock?.();
  }
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
