// core/checks/files.ts — port of file-check.sh: sha256 drift detection
// over the watched paths (FC_PATHS → ctx.fileCheckPaths). snapshot()
// runs the same find|xargs|sha256sum|awk and find -printf pipelines as
// the bash; diff() ports the awk -F'\t' compare; fileCheck() drives
// accept/check/report. S8's check/details will call into this module.
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Io } from '../runtime/cli.ts';
import type { ServerContext } from '../runtime/context.ts';

import { cmpStr, isoLocal } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { pipe, run } from '../runtime/exec.ts';
import { isFile, readIfExists, rmForce } from '../runtime/fsx.ts';

// file-check.sh:11 — awk '{h=$1; $1=""; sub(/^ /,""); print $0 "\t" h}'
// (the \t inside the awk string literal is what awk turns into a tab).
const HASH_AWK = '{h=$1; $1=""; sub(/^ /,""); print $0 "\\t" h}';

export interface Snapshot {
  diagnostics: string; // stderr of the non-find stages (find's is /dev/null'd)
  text: string; // sorted "path\thash" + "path\tlink:target" lines, \n-terminated
}

// file-check.sh:9-14 — the snapshot: regular files hashed via
// find -print0 | xargs -0 -r sha256sum | awk, symlinks via find -printf,
// everything sorted together. find's own stderr goes to /dev/null in the
// bash; the xargs/awk stages' stderr is returned for the caller to
// forward (live in bash, buffered here).
export const snapshot = async (ctx: ServerContext): Promise<Snapshot> => {
  const paths = ctx.fileCheckPaths;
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
// it and reports/logs. Output lines are parsed by check-all.sh:84 and
// check-details.sh:91-94,149-154 (bash until S8) — keep them identical.
export const fileCheck = async (
  ctx: ServerContext,
  opts: { accept: boolean },
  io: Io,
): Promise<number> => {
  const dir = ctx.adminAuditDir;
  mkdirSync(dir, { recursive: true });
  const base = join(dir, 'files.base');
  const now = join(dir, 'files.now');
  const reported = join(dir, 'files.reported');
  const log = join(dir, 'files.log');
  const nowMs = ctx.nowMs ?? Date.now();

  if (opts.accept) {
    const snap = await snapshot(ctx);
    io.err.write(snap.diagnostics);
    writeFileSync(base, snap.text);
    rmForce(reported);
    // wc -l < files.base — newline count of the snapshot text
    const n = (snap.text.match(/\n/g) ?? []).length;
    io.out.write(`baseline saved: ${n} entries\n`);
    return 0;
  }

  if (!isFile(base)) {
    io.out.write('no baseline yet. run: file-check accept\n');
    return 1;
  }
  const snap = await snapshot(ctx);
  io.err.write(snap.diagnostics);
  writeFileSync(now, snap.text);
  const ch = diffSnapshots(readIfExists(base) ?? '', readIfExists(now) ?? '');
  if (ch.length === 0) {
    rmForce(reported);
    io.out.write('Files · OK\n');
    return 0;
  }
  io.out.write(`Files · ${ch.length} changed\n`);
  io.out.write(`${ch.map((l) => `  ${l}`).join('\n')}\n`);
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
  return 0;
};
