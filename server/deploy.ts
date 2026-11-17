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
import { constants } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';

// deploy.ts — sync the repo clone to the server, validate, restart only what
// changed (ports deploy.sh:1-137). S11 additions (owner-decided Q13/Q14):
// dir manifest entries delete files that left the repo — each moved to prev
// first — stale /opt/nxd/ symlinks not in server/links are removed, every
// pending removal prints before the (y/n) prompt, and --itemize-changes
// catches mode-only diffs the old %n check missed. A checked-out commit
// without server/deploy.ts re-execs its dns/deploy.ts or dns/deploy.sh —
// the pre-S14 and pre-S11 rollback paths; those files exist only inside
// old commits. The deploy link points at the deployed copy
// /opt/nxd/dns/deploy.ts (its own manifest file row), not this clone path:
// the entry point must exist in every checkout state, including a parked
// old rollback.
import type { Io } from '../core/runtime/cli.ts';
import type { ServerContext } from '../core/runtime/context.ts';

import { localYmdHms } from '../core/pure/format.ts';
import { bin } from '../core/runtime/bin.ts';
import { confirmPartial, isMainModule, runEntry } from '../core/runtime/cli.ts';
import { parseEnvFile } from '../core/runtime/config.ts';
import { ExecError, run } from '../core/runtime/exec.ts';
import { atomicWrite, readIfExists } from '../core/runtime/fsx.ts';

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

// deploy.sh:31-39 — `IFS='|' read -r r s o m a`: a keeps any further `|`;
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

// deploy.sh:130-133 — `IFS='|' read -r l t`: t keeps the rest of the line.
const parseLinks = (text: string): LinkRow[] => {
  const rows: LinkRow[] = [];
  for (const line of text.split('\n')) {
    if (line === '') {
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

// find <root> -type f parity for the prev snapshot walk (deploy.sh:100).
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

// deploy.sh:34-35 dir-row detection, upgraded to --itemize-changes: every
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
    // deploy.sh:35 had 2>/dev/null, but the TS aborts on a failed scan —
    // inherit so rsync's own error reaches the user instead of a silent exit
    { runner: ctx.runner, stderr: 'inherit' },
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

// deploy.sh:36 file-row detection: !cmp -s || mode || owner — a missing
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
    allowFail: true, // deploy.sh:36 — a failed stat gave '' → row differs
    runner: ctx.runner,
    stderr: 'ignore', // deploy.sh:36 stat ... 2>/dev/null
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

// deploy.sh:121-123 — grep -vE '^(#|$)' + `read k v`: k is the first
// field, v the rest of the line with trailing IFS stripped.
const piholeSettings = (ctx: ServerContext): [string, string][] => {
  const text = readIfExists(`${ctx.repoDir}/server/pihole/settings`);
  if (text === null) {
    return [];
  }
  const rows: [string, string][] = [];
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const m = /^[ \t]*(\S+)(?:[ \t]+(.*))?$/.exec(line);
    if (m !== null) {
      const [, k, v = ''] = m;
      rows.push([k, v.replace(/[ \t]+$/, '')]);
    }
  }
  return rows;
};

// deploy.sh:70-79 — grep -vnE '<re>' | head -n 3, emitted as '<lineno>:<line>'.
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

// deploy.sh:99-101 restore(): cp -p each prev file back over '/' + its
// path relative to prev. --delete can remove whole trees, so parents are
// recreated; per-file failures are ignored like the bash loop (no set -e).
const restorePrev = async (
  ctx: ServerContext,
  prevDir: string,
): Promise<void> => {
  for (const f of walkPrevFiles(prevDir)) {
    const target = `/${relative(prevDir, f)}`;
    try {
      mkdirSync(dirname(target), { recursive: true });
      await run([bin.cp, '-p', f, target], {
        allowFail: true,
        runner: ctx.runner,
        stdout: 'inherit',
      });
    } catch {
      /* bash restore() ignores per-file cp errors (deploy.sh:5,100) */
    }
  }
};

// deploy.sh:102-105 fail(): echo + restore + daemon-reload + exit 1.
const failValidation = async (
  ctx: ServerContext,
  io: Io,
  prevDir: string,
  name: string,
): Promise<number> => {
  io.out.write(`validation failed: ${name} - restoring previous files\n`);
  await restorePrev(ctx, prevDir);
  await run([bin.systemctl, 'daemon-reload'], {
    allowFail: true,
    runner: ctx.runner,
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
  try {
    mkdirSync(ctx.deployStateDir, { recursive: true });
    try {
      process.chdir(ctx.repoDir);
    } catch (err) {
      // deploy.sh:11 `cd || exit 1` still printed the cd diagnostic
      io.err.write(`${(err as Error).message}\n`);
      return 1;
    }

    // deploy.sh:13-19 — fetch + checkout; status skips both.
    if (mode !== 'status') {
      try {
        await run([bin.git, 'fetch', '-q'], {
          runner: ctx.runner,
          stdout: 'inherit',
        });
      } catch {
        io.out.write('git fetch failed\n');
        return 1;
      }
      if (mode === 'apply' || mode === 'dry-run') {
        try {
          await run([bin.git, 'checkout', '-q', 'main'], {
            runner: ctx.runner,
            stdout: 'inherit',
          });
          await run([bin.git, 'merge', '-q', '--ff-only', 'origin/main'], {
            runner: ctx.runner,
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
            runner: ctx.runner,
            stdout: 'inherit',
          });
        } catch {
          io.out.write(`unknown commit: ${mode}\n`);
          return 1;
        }
      }
    }

    // deploy.sh:20-23 — re-exec the checked-out deploy script once. The
    // candidates track every layout a checkout can have: server/deploy.ts
    // (S14+), dns/deploy.ts (S11–S13), dns/deploy.sh (pre-S11, direct exec,
    // no allowShell).
    if (!process.env.NXD_DEPLOY_REEXEC && mode !== 'status') {
      const tsPath = `${ctx.repoDir}/server/deploy.ts`;
      const dnsTsPath = `${ctx.repoDir}/dns/deploy.ts`;
      const shPath = `${ctx.repoDir}/dns/deploy.sh`;
      let argv: string[] | null = null;
      if (existsSync(tsPath)) {
        argv = [process.execPath, tsPath, ...args];
      } else if (existsSync(dnsTsPath)) {
        argv = [process.execPath, dnsTsPath, ...args];
      } else if (existsSync(shPath)) {
        argv = [shPath, ...args];
      }
      if (argv === null) {
        io.err.write('no deploy script in checkout\n');
        return 1;
      }
      const r = await run(argv, {
        allowFail: true,
        env: { NXD_DEPLOY_REEXEC: '1' },
        runner: ctx.runner,
        stderr: 'inherit',
        stdin: 'inherit',
        stdout: 'inherit',
      });
      return (
        r.code ?? (r.signal === null ? 1 : 128 + constants.signals[r.signal])
      );
    }

    // deploy.sh:25-28 — status header + pending-commit list.
    const head = await run([bin.git, 'rev-parse', '--short', 'HEAD'], {
      runner: ctx.runner,
    });
    const headId = head.stdout.trim();
    const last = (readIfExists(lastPath) ?? '').replace(/\n+$/, '');
    io.out.write(
      `repo: ${headId} · deployed: ${last === '' ? 'none' : last}\n`,
    );
    if (last !== '' && last !== headId) {
      const log = await run(
        [bin.git, 'log', '--oneline', `${last}..${headId}`],
        { allowFail: true, runner: ctx.runner, stderr: 'ignore' },
      );
      const lines = log.stdout.split('\n');
      if (lines.at(-1) === '') {
        lines.pop();
      }
      for (const l of lines.slice(0, 10)) {
        io.out.write(`${l}\n`);
      }
    }

    // deploy.sh:30-39 — manifest scan (dir rows via itemize rsync, file
    // rows via content + stat).
    const manifestRows = parseManifest(
      readIfExists(`${ctx.repoDir}/server/manifest`) ?? '',
    );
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
    const linkRows = parseLinks(
      readIfExists(`${ctx.repoDir}/server/links`) ?? '',
    );
    const stale = staleLinkList(ctx, new Set(linkRows.map((r) => r.l)));

    // deploy.sh:41-45 — in-sync exit; apply/<commit> still records `last`.
    if (ch.length === 0 && stale.length === 0) {
      io.out.write('server is in sync with the repo\n');
      if (mode !== 'status' && mode !== 'dry-run') {
        atomicWrite(lastPath, `${headId}\n`, 0o644);
      }
      return 0;
    }

    // deploy.sh:46-48 — diff list, then every pending removal (ACTION-SAFE).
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
    if (mode === 'status' || mode === 'dry-run') {
      return 0;
    }

    // deploy.sh:5,50-51 — the (y/n) gate; deploy.sh has no `set -e`, so a
    // `read` that fails on EOF still evaluates the partial line — an
    // unterminated 'y' confirms. confirmPartial matches exactly (and
    // accepts yes/YES like every other command — input-side relaxation).
    const ans = await confirmPartial(io, 'apply these changes? (y/n) ');
    if (ans !== 'yes') {
      io.out.write('cancelled\n');
      return 0;
    }

    // deploy.sh:53-79 — pre-flight checks (the node major check moved to
    // runEntry's assertNodeMajor, which runs earlier — see plan Limits).
    for (const f of [
      ...walkSuffix(`${ctx.repoDir}/server`, '.ts'),
      ...walkSuffix(`${ctx.repoDir}/commands`, '.ts'),
      ...walkSuffix(`${ctx.repoDir}/core`, '.ts'),
    ]) {
      try {
        await run([process.execPath, '--check', f], {
          runner: ctx.runner,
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
            runner: ctx.runner,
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
    const SETTINGS_RE = /^(#.*|[A-Za-z0-9_.]+ [^ ]+)?$/;
    const listsDir = `${ctx.repoDir}/server/lists`;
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
          io.out.write(`invalid list line in server/lists/${name}:\n`);
          for (const b of bad) {
            io.out.write(`${b}\n`);
          }
          return 1;
        }
      }
    }
    const settingsPath = `${ctx.repoDir}/server/pihole/settings`;
    if (existsSync(settingsPath)) {
      const bad = badLines(readFileSync(settingsPath, 'utf8'), SETTINGS_RE);
      if (bad.length > 0) {
        io.out.write('invalid line in server/pihole/settings:\n');
        for (const b of bad) {
          io.out.write(`${b}\n`);
        }
        return 1;
      }
    }

    // deploy.sh:80 — fresh prev snapshot.
    rmSync(prevDir, { force: true, recursive: true });
    mkdirSync(prevDir);

    // deploy.sh:82-97 — copy loop; --backup moves overwritten AND deleted
    // files into prev/<abs server path>, the layout restorePrev() walks.
    const act: string[] = [];
    for (const row of ch) {
      const src = `${ctx.repoDir}/${row.r}`;
      if (row.m === 'dir') {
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
            { runner: ctx.runner, stdout: 'inherit' },
          );
        } catch {
          io.out.write(
            `copy failed: ${row.r}, deploy stopped (not marked as deployed)\n`,
          );
          return 1;
        }
      } else {
        if (existsSync(row.s)) {
          const prevFile = `${prevDir}${row.s}`;
          mkdirSync(dirname(prevFile), { recursive: true });
          await run([bin.cp, '-p', row.s, prevFile], {
            runner: ctx.runner,
            stdout: 'inherit',
          });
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
          { runner: ctx.runner, stdout: 'inherit' },
        );
      }
      // deploy.sh:91-95 — systemd unit drop-in detection, same case order.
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

    // deploy.sh:99-114 — linter gate; any failure restores prev first.
    const acts = [...new Set(act)].sort();
    const actText = acts.join('\n');
    const has = (needle: string): boolean => actText.includes(needle);
    if (has('caddy')) {
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(
        parseEnvFile(readIfExists(ctx.configEnv) ?? ''),
      )) {
        if (v !== undefined) {
          env[k] = v;
        }
      }
      try {
        await run([bin.caddy, 'adapt', '--config', ctx.caddyfile], {
          env,
          runner: ctx.runner,
          stderr: 'ignore',
          stdout: 'ignore',
        });
      } catch {
        return await failValidation(ctx, io, prevDir, 'caddy');
      }
    }
    if (has('dnsdist')) {
      try {
        await run([bin.dnsdist, '--check-config', '-C', ctx.dnsdistConf], {
          runner: ctx.runner,
          stderr: 'ignore',
          stdout: 'ignore',
        });
      } catch {
        return await failValidation(ctx, io, prevDir, 'dnsdist');
      }
    }
    if (has('unbound')) {
      try {
        await run([bin.unboundCheckconf], {
          runner: ctx.runner,
          stderr: 'ignore',
          stdout: 'ignore',
        });
      } catch {
        return await failValidation(ctx, io, prevDir, 'unbound');
      }
    }
    if (has('ssh')) {
      try {
        await run([bin.sshd, '-t'], {
          runner: ctx.runner,
          stderr: 'ignore',
          stdout: 'inherit', // deploy.sh:114 sshd -t 2>/dev/null
        });
      } catch {
        return await failValidation(ctx, io, prevDir, 'sshd');
      }
    }

    // deploy.sh:116-128 — post-actions in sorted order.
    for (const x of acts) {
      if (x.startsWith('apt-install:')) {
        const pkg = x.slice('apt-install:'.length);
        try {
          await run([bin.aptGet, 'update'], {
            runner: ctx.runner,
            stdout: 'inherit',
          });
          await run([bin.aptGet, 'install', '-y', pkg], {
            runner: ctx.runner,
            stdout: 'inherit',
          });
        } catch {
          io.out.write(
            `apt update/install failed: ${pkg}; rerun: apt-get update && apt-get install -y ${pkg}\n`,
          );
          return 1;
        }
      } else if (x === 'daemon-reload') {
        await run([bin.systemctl, 'daemon-reload'], {
          runner: ctx.runner,
          stdout: 'inherit',
        });
      } else if (x === 'gravity') {
        const r = await run([bin.pihole, '-g'], {
          allowFail: true,
          runner: ctx.runner,
          stdout: 'ignore',
        });
        if (r.code !== 0) {
          io.out.write('gravity update failed\n');
        }
      } else if (x === 'pihole-config') {
        for (const [k, v] of piholeSettings(ctx)) {
          const r = await run([bin.piholeFtl, '--config', k, v], {
            allowFail: true,
            runner: ctx.runner,
            stderr: 'ignore',
            stdout: 'ignore',
          });
          if (r.code !== 0) {
            io.out.write(`pihole setting failed: ${k}\n`);
          }
        }
      } else if (x === 'ufw-reload') {
        const r = await run([bin.ufw, 'reload'], {
          allowFail: true,
          runner: ctx.runner,
          stdout: 'ignore',
        });
        if (r.code !== 0) {
          await restorePrev(ctx, prevDir);
          await run([bin.ufw, 'reload'], {
            allowFail: true,
            runner: ctx.runner,
            stdout: 'ignore',
          });
          io.out.write('ufw reload failed, previous rules restored\n');
          return 1;
        }
      } else if (x.startsWith('reload:')) {
        await run([bin.systemctl, 'reload', x.slice('reload:'.length)], {
          runner: ctx.runner,
          stdout: 'inherit',
        });
      } else if (x.startsWith('restart:')) {
        await run([bin.systemctl, 'restart', x.slice('restart:'.length)], {
          runner: ctx.runner,
          stdout: 'inherit',
        });
      }
    }

    // deploy.sh:130-133 — create or repoint command links.
    for (const { l, t } of linkRows) {
      let cur = '';
      try {
        cur = readlinkSync(l);
      } catch {
        cur = '';
      }
      if (cur === t) {
        continue;
      }
      rmSync(l, { force: true });
      symlinkSync(t, l);
      io.out.write(`link: ${l}\n`);
    }
    // Q13 — remove stale /opt/nxd/ links not in server/links.
    for (const p of stale) {
      rmSync(p, { force: true });
      io.out.write(`remove link: ${p}\n`);
    }

    // deploy.sh:135-137 — record the deploy and report.
    atomicWrite(lastPath, `${headId}\n`, 0o644);
    appendFileSync(
      ctx.deployLog,
      `${localYmdHms(ctx.nowMs ?? Date.now())} deployed ${headId}: ${ch.length} changed\n`,
    );
    io.out.write(`deployed ${headId}. run file-check accept, then check\n`);
    return 0;
  } catch (err) {
    if (err instanceof ExecError) {
      // set -e parity for the unguarded calls (install, cp -p, systemctl):
      // exit with the failed command's status
      return (
        err.code ??
        (err.signal === null ? 1 : 128 + constants.signals[err.signal])
      );
    }
    throw err;
  }
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
