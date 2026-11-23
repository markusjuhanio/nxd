// core/checks/files.ts — port of file-check.sh: sha256 drift detection
// over the watched paths (FC_PATHS → ctx.fileCheckPaths). snapshot()
// runs the same find|xargs|sha256sum|awk and find -printf pipelines as
// the bash; diff() ports the awk -F'\t' compare; checkFiles() drives
// accept/check/report. check-all.ts and check-details.ts call
// checkFiles() for their Files/security rows — the status via
// filesStatusText() and the change rows via `changes`; the diagnostics
// and a mid-run crash go to their stderr like bash's `2>&1` did.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { cmpStr, isoLocal } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { ExecError, pipe, run } from '../runtime/exec.ts';
import { isFile, readIfExists, rmForce } from '../runtime/fsx.ts';

// file-check.sh:11 — awk '{h=$1; $1=""; sub(/^ /,""); print $0 "\t" h}'
// (the \t inside the awk string literal is what awk turns into a tab).
const HASH_AWK = '{h=$1; $1=""; sub(/^ /,""); print $0 "\\t" h}';

interface Snapshot {
  diagnostics: string; // stderr of the non-find stages (find's is /dev/null'd)
  text: string; // sorted "path\thash" + "path\tlink:target" lines, \n-terminated
}

// file-check.sh:9-14 — the snapshot: regular files hashed via
// find -print0 | xargs -0 -r sha256sum | awk, symlinks via find -printf,
// everything sorted together. find's own stderr goes to /dev/null in the
// bash; the xargs/awk stages' stderr is returned for the caller to
// forward (live in bash, buffered here).
const snapshot = async (ctx: ServerContext): Promise<Snapshot> => {
  const paths = ctx.fileCheckPaths;
  // safesearch.lua is cron-generated, not store-generated — it stays
  // watched (the store-generated .lua files left with C2-2).
  const files = await pipe(
    [
      [bin.find, ...paths, '-xdev', '-type', 'f', '-print0'],
      [bin.xargs, '-0', '-r', bin.sha256sum],
      [bin.awk, HASH_AWK],
    ],
    { runner: ctx.runner, stderr: 'capture' },
  );
  const links = await run(
    [bin.find, ...paths, '-xdev', '-type', 'l', '-printf', '%p\\tlink:%l\\n'],
    // allowFail: a missing/unreadable root makes find exit 1 while still
    // printing the rest — bash's no-set-e script keeps that partial output
    { allowFail: true, runner: ctx.runner, stderr: 'ignore' },
  );
  const lines = `${files.last.stdout}${links.stdout}`.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  lines.sort(cmpStr);
  return {
    diagnostics: files.stages
      .slice(1)
      .map((s) => s.stderr)
      .join(''),
    text: lines.map((l) => `${l}\n`).join(''),
  };
};

// file-check.sh:25-27 — awk -F'\t' compare of base vs now: $1 is the key
// (path up to the first tab), $2 the value (up to the second tab or EOL);
// a later duplicate overwrites; the printed "added|changed|removed <key>"
// lines then go through `| sort`.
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
  return out.sort(cmpStr);
};

// file-check.sh:16-42 — accept writes the baseline; check diffs against
// it and reports/logs. The result carries the stdout-equivalent `text`
// ('Files · …' block — the single writer every consumer reads), the
// stderr-equivalent `diagnostics` in write order, and `crash` for a
// mid-run exception — file-check.sh has no set -e, so a crash only ever
// truncated the report; callers write diagnostics/crash to stderr like
// the bash's own stderr noise. `text` is consumed by the file-check
// command alone; the checks commands read `kind`/`changes` and render
// the status through filesStatusText — keep both in sync.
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
  // file-check.sh has no set -e: failures print stderr noise and the script
  // continues — a mkdir failure falls into the baseline check, a dead
  // snapshot leaves files.now truncated so every baseline entry diffs as
  // "removed". Keep the same degraded output for the check/details callers.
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
  const nowMs = ctx.nowMs ?? Date.now();

  if (opts.accept) {
    const snap = await snapshot(ctx);
    r.diagnostics += snap.diagnostics;
    writeFileSync(base, snap.text);
    rmForce(reported);
    // wc -l < files.base — newline count of the snapshot text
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
    // file-check.sh:9,12 — both finds are 2>/dev/null'd: a dead find is
    // silent in bash; other stage failures keep their stderr noise
    if (!(e instanceof ExecError) || e.argv[0] !== bin.find) {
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
  // bash `snapshot > "$NOW"` redirect failure leaves no files.now → the awk
  // diff dies "can't open file" → CH empty → Files · OK. Mirror that only
  // when the file is truly absent (a non-regular files.now reads as empty →
  // all-removed, the BWK-awk result; a stale regular file diffs with its
  // old content).
  const ch =
    nowWriteFailed && !existsSync(now)
      ? []
      : diffSnapshots(readIfExists(base) ?? '', readIfExists(now) ?? '');
  if (ch.length === 0) {
    rmForce(reported);
    r.text = 'Files · OK\n';
    return;
  }
  r.changes = ch;
  r.kind = 'changed';
  r.text = `Files · ${ch.length} changed\n${ch.map((l) => `  ${l}`).join('\n')}\n`;
  // echo "$CH" | sha256sum — stdin form prints "<hash>  -"
  const sum = `${createHash('sha256')
    .update(`${ch.join('\n')}\n`)
    .digest('hex')}  -`;
  const prev = readIfExists(reported)?.replace(/\n+$/, '');
  if (prev !== sum) {
    const stamp = isoLocal(nowMs);
    appendFileSync(log, `${ch.map((l) => `${stamp} ${l}`).join('\n')}\n`);
    writeFileSync(reported, `${sum}\n`);
  }
};
