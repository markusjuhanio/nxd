// core/checks/files.ts — sha256 drift detection over the watched
// paths (ctx.fileCheckPaths). snapshot() runs the
// find|xargs|sha256sum|awk and find -printf pipelines;
// diffSnapshots() compares base against now; checkFiles() drives
// accept/check/report. check-all.ts and check-details.ts call
// checkFiles() for their Files/security rows — the status via
// filesStatusText() and the change rows via `changes`; the diagnostics
// and a mid-run crash go to their stderr.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { compareStrings, formatLocalIsoDateTime } from '../pure/format.ts';
import { programPaths } from '../runtime/bin.ts';
import { pipe } from '../runtime/exec-pipe.ts';
import { ExecError, run } from '../runtime/exec.ts';
import { forceRemoveFile, isFile, readIfExists } from '../runtime/fsx.ts';

// awk '{h=$1; $1=""; sub(/^ /,""); print $0 "\t" h}'
// (the \t inside the awk string literal is what awk turns into a tab).
const HASH_AWK = '{h=$1; $1=""; sub(/^ /,""); print $0 "\\t" h}';

interface Snapshot {
  diagnostics: string; // stderr of the non-find stages (find's own is dropped)
  text: string; // sorted "path\thash" + "path\tlink:target" lines, \n-terminated
}

// the snapshot: regular files hashed through
// find -print0 | xargs -0 -r sha256sum | awk, symlinks through
// find -printf, everything sorted together. find's own stderr is
// dropped; the xargs/awk stages' stderr is returned for the caller to
// forward (buffered, not live).
const snapshot = async (ctx: ServerContext): Promise<Snapshot> => {
  const paths = ctx.fileCheckPaths;

  const files = await pipe(
    [
      [programPaths.find, ...paths, '-xdev', '-type', 'f', '-print0'],
      [programPaths.xargs, '-0', '-r', programPaths.sha256sum],
      [programPaths.awk, HASH_AWK],
    ],
    { runner: ctx.dependencies.runner, stderr: 'capture' },
  );

  const links = await run(
    [
      programPaths.find,
      ...paths,
      '-xdev',
      '-type',
      'l',
      '-printf',
      '%p\\tlink:%l\\n',
    ],
    // allowFail: a missing or unreadable root makes find exit 1 while
    // still printing the rest — the partial output is kept
    { allowFail: true, runner: ctx.dependencies.runner, stderr: 'ignore' },
  );

  const lines = `${files.last.stdout}${links.stdout}`.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  lines.sort(compareStrings);

  return {
    diagnostics: files.stages
      .slice(1)
      .map((s) => s.stderr)
      .join(''),
    text: lines.map((l) => `${l}\n`).join(''),
  };
};

// the compare of base against now: the key is the path up to the
// first tab, the value up to the second tab or end of line; a later
// duplicate overwrites. The "added|changed|removed <key>" lines come
// back sorted.
export const diffSnapshots = (base: string, now: string): string[] => {
  const parse = (text: string): Map<string, string> => {
    const map = new Map<string, string>();
    const lines = text.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }

    for (const line of lines) {
      const t = line.indexOf('\t');
      const key = t < 0 ? line : line.slice(0, t);
      let val = '';
      if (t >= 0) {
        const rest = line.slice(t + 1);
        const t2 = rest.indexOf('\t');
        val = t2 < 0 ? rest : rest.slice(0, t2);
      }
      map.set(key, val);
    }

    return map;
  };

  const b = parse(base);
  const n = parse(now);

  const out: string[] = [];
  for (const [k, v] of n) {
    if (!b.has(k)) {
      out.push(`added ${k}`);
    } else if (b.get(k) !== v) {
      out.push(`changed ${k}`);
    }
  }
  for (const k of b.keys()) {
    if (!n.has(k)) {
      out.push(`removed ${k}`);
    }
  }

  return out.sort(compareStrings);
};

// accept writes the baseline; check diffs against it and reports and
// logs. The result carries the stdout-equivalent `text` (the
// 'Files · …' block — the single writer every consumer reads), the
// stderr-equivalent `diagnostics` in write order, and `crash` for a
// mid-run exception — a crash only ever truncates the report; callers
// write diagnostics/crash to stderr. `text` is consumed by the
// file-check command alone; the checks commands read `kind`/`changes`
// and render the status through filesStatusText — keep both in sync.
export interface FileCheckResult {
  changes: string[]; // 'added|changed|removed <path>' rows, diff order
  crash: string | null; // exception message when the run died mid-way
  diagnostics: string; // stderr-equivalent, write order preserved
  kind: 'accept' | 'changed' | 'no-baseline' | 'ok';
  text: string; // stdout-equivalent, possibly crash-truncated
}
// The one Files-status mapping the readers share — the value after
// `Files · ` in `text` ('N changed' counts the change rows). Only the
// `file-check` command prints `text` itself.
export const filesStatusText = (result: FileCheckResult): string => {
  switch (result.kind) {
    case 'accept':
    case 'ok':
      return 'OK';
    case 'changed':
      return `${result.changes.length} changed`;
    case 'no-baseline':
      return 'no baseline yet. run: file-check accept';
  }
};

export const checkFiles = async (
  ctx: ServerContext,
  opts: { accept: boolean },
): Promise<FileCheckResult> => {
  const r: FileCheckResult = {
    changes: [],
    crash: null,
    diagnostics: '',
    kind: 'ok',
    text: '',
  };
  try {
    await checkFilesInto(ctx, opts, r);
  } catch (e) {
    r.crash = e instanceof Error ? e.message : String(e);
  }
  return r;
};

const checkFilesInto = async (
  ctx: ServerContext,
  opts: { accept: boolean },
  r: FileCheckResult,
): Promise<void> => {
  const dir = ctx.adminAuditDir;
  // failures print stderr noise and the run continues — a mkdir
  // failure falls into the baseline check, a dead snapshot leaves
  // files.now truncated so every baseline entry diffs as "removed".
  // The check/details callers get the same degraded output.
  const noise = (e: unknown): void => {
    r.diagnostics += `${e instanceof Error ? e.message : String(e)}\n`;
  };

  try {
    mkdirSync(dir, { recursive: true });
  } catch (e) {
    noise(e);
  }

  const base = join(dir, 'files.base');
  const now = join(dir, 'files.now');
  const reported = join(dir, 'files.reported');
  const log = join(dir, 'files.log');
  const nowMs = ctx.dependencies.nowMilliseconds ?? Date.now();

  if (opts.accept) {
    const snap = await snapshot(ctx);
    r.diagnostics += snap.diagnostics;
    writeFileSync(base, snap.text);
    forceRemoveFile(reported);
    // newline count of the snapshot text
    const n = (snap.text.match(/\n/g) ?? []).length;
    r.text = `baseline saved: ${n} entries\n`;
    r.kind = 'accept';
    return;
  }

  if (!isFile(base)) {
    r.text = 'no baseline yet. run: file-check accept\n';
    r.kind = 'no-baseline';
    return;
  }

  let snapText = '';
  try {
    const snap = await snapshot(ctx);
    r.diagnostics += snap.diagnostics;
    snapText = snap.text;
  } catch (e) {
    // a dead find stays silent — its stderr never surfaces; failures
    // in the other pipe stages keep their stderr noise
    if (!(e instanceof ExecError) || e.argv[0] !== programPaths.find) {
      noise(e);
    }
  }

  let nowWriteFailed = false;
  try {
    writeFileSync(now, snapText);
  } catch (e) {
    nowWriteFailed = true;
    noise(e);
  }

  // a failed files.now write that leaves no file behind reads as an
  // empty diff → Files · OK. That only when the file is truly absent (a
  // non-regular files.now reads as empty → all-removed; a stale regular
  // file diffs with its old content).
  const ch =
    nowWriteFailed && !existsSync(now)
      ? []
      : diffSnapshots(readIfExists(base) ?? '', readIfExists(now) ?? '');

  if (ch.length === 0) {
    forceRemoveFile(reported);
    r.text = 'Files · OK\n';
    return;
  }

  r.changes = ch;
  r.kind = 'changed';
  r.text = `Files · ${ch.length} changed\n${ch.map((l) => `  ${l}`).join('\n')}\n`;

  // the change-set hash in sha256sum's stdin form: "<hash>  -"
  const sum = `${createHash('sha256')
    .update(`${ch.join('\n')}\n`)
    .digest('hex')}  -`;
  const prev = readIfExists(reported)?.replace(/\n+$/, '');
  if (prev !== sum) {
    const stamp = formatLocalIsoDateTime(nowMs);
    appendFileSync(log, `${ch.map((l) => `${stamp} ${l}`).join('\n')}\n`);
    writeFileSync(reported, `${sum}\n`);
  }
};
