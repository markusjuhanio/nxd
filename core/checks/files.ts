// core/checks/files.ts — sha256 drift detection over the watched
// paths (context.fileCheckPaths): a path→hash snapshot pipeline, a
// baseline diff, and the accept/check/report driver. check-all and
// check-details read the status and change rows; diagnostics and a
// mid-run crash go to their stderr.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import {
  compareStrings,
  formatLocalIsoDateTime,
  splitOutputLines,
} from '../pure/format.ts';
import { programPaths } from '../runtime/bin.ts';
import { pipe } from '../runtime/exec-pipe.ts';
import { ExecError, run } from '../runtime/exec.ts';
import { forceRemoveFile, isFile, readIfExists } from '../runtime/fsx.ts';

// awk script: move the hash column to the end, tab-separated
// (the \t inside the awk string literal is what awk turns into a tab).
const HASH_REORDER_AWK_SCRIPT = '{h=$1; $1=""; sub(/^ /,""); print $0 "\\t" h}';

interface Snapshot {
  diagnostics: string; // stderr of the non-find stages (find's own is dropped)
  text: string; // sorted "path\thash" + "path\tlink:target" lines, \n-terminated
}

// the snapshot: regular files hashed through
// find -print0 | xargs -0 -r sha256sum | awk, symlinks through
// find -printf, everything sorted together. find's own stderr is
// dropped; the xargs/awk stages' stderr is returned for the caller to
// forward (buffered, not live).
const createFileSnapshot = async (
  context: ServerContext,
): Promise<Snapshot> => {
  const paths = context.fileCheckPaths;

  const files = await pipe(
    [
      [programPaths.find, ...paths, '-xdev', '-type', 'f', '-print0'],
      [programPaths.xargs, '-0', '-r', programPaths.sha256sum],
      [programPaths.awk, HASH_REORDER_AWK_SCRIPT],
    ],
    { runner: context.dependencies.runner, stderr: 'capture' },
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
    { allowFail: true, runner: context.dependencies.runner, stderr: 'ignore' },
  );

  const lines = splitOutputLines(`${files.last.stdout}${links.stdout}`);
  lines.sort(compareStrings);

  return {
    diagnostics: files.stages
      .slice(1)
      .map((stage) => stage.stderr)
      .join(''),
    text: lines.map((line) => `${line}\n`).join(''),
  };
};

// the compare of baseline against current: the key is the path up to
// the first tab, the value up to the second tab or end of line; a
// later duplicate overwrites. The "added|changed|removed <key>" lines
// come back sorted.
export const diffFileSnapshots = (
  baselineText: string,
  currentText: string,
): string[] => {
  const parseSnapshotText = (text: string): Map<string, string> => {
    const map = new Map<string, string>();

    for (const line of splitOutputLines(text)) {
      const firstTabIndex = line.indexOf('\t');
      const key = firstTabIndex < 0 ? line : line.slice(0, firstTabIndex);
      let value = '';
      if (firstTabIndex >= 0) {
        const rest = line.slice(firstTabIndex + 1);
        const secondTabIndex = rest.indexOf('\t');
        value = secondTabIndex < 0 ? rest : rest.slice(0, secondTabIndex);
      }
      map.set(key, value);
    }

    return map;
  };

  const baselineByPath = parseSnapshotText(baselineText);
  const currentByPath = parseSnapshotText(currentText);

  const out: string[] = [];
  for (const [path, hash] of currentByPath) {
    if (!baselineByPath.has(path)) {
      out.push(`added ${path}`);
    } else if (baselineByPath.get(path) !== hash) {
      out.push(`changed ${path}`);
    }
  }
  for (const path of baselineByPath.keys()) {
    if (!currentByPath.has(path)) {
      out.push(`removed ${path}`);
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
// and render the status through formatFileCheckStatus — keep both in
// sync.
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
export const formatFileCheckStatus = (result: FileCheckResult): string => {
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

// The stderr text the report readers forward: the collected
// diagnostics plus one crash line when the run died mid-way.
export const fileCheckStderr = (result: FileCheckResult): string => {
  return (
    result.diagnostics + (result.crash === null ? '' : `${result.crash}\n`)
  );
};

export const runFileCheck = async (
  context: ServerContext,
  options: { accept: boolean },
): Promise<FileCheckResult> => {
  const result: FileCheckResult = {
    changes: [],
    crash: null,
    diagnostics: '',
    kind: 'ok',
    text: '',
  };
  try {
    await writeFileCheckResult(context, options, result);
  } catch (error) {
    result.crash = error instanceof Error ? error.message : String(error);
  }
  return result;
};

const writeFileCheckResult = async (
  context: ServerContext,
  options: { accept: boolean },
  result: FileCheckResult,
): Promise<void> => {
  const dir = context.adminAuditDir;
  // failures print stderr noise and the run continues — a mkdir
  // failure falls into the baseline check, a dead snapshot leaves
  // files.now truncated so every baseline entry diffs as "removed".
  // The check/details callers get the same degraded output.
  const appendDiagnostic = (error: unknown): void => {
    result.diagnostics += `${error instanceof Error ? error.message : String(error)}\n`;
  };

  try {
    mkdirSync(dir, { recursive: true });
  } catch (error) {
    appendDiagnostic(error);
  }

  const baselinePath = join(dir, 'files.base');
  const currentPath = join(dir, 'files.now');
  const reportedPath = join(dir, 'files.reported');
  const logPath = join(dir, 'files.log');
  const nowMilliseconds = context.dependencies.nowMilliseconds ?? Date.now();

  if (options.accept) {
    const snapshot = await createFileSnapshot(context);
    result.diagnostics += snapshot.diagnostics;
    writeFileSync(baselinePath, snapshot.text);
    forceRemoveFile(reportedPath);
    // newline count of the snapshot text
    const entryCount = (snapshot.text.match(/\n/g) ?? []).length;
    result.text = `baseline saved: ${entryCount} entries\n`;
    result.kind = 'accept';
    return;
  }

  if (!isFile(baselinePath)) {
    result.text = 'no baseline yet. run: file-check accept\n';
    result.kind = 'no-baseline';
    return;
  }

  let snapshotText = '';
  try {
    const snapshot = await createFileSnapshot(context);
    result.diagnostics += snapshot.diagnostics;
    snapshotText = snapshot.text;
  } catch (error) {
    // a dead find stays silent — its stderr never surfaces; failures
    // in the other pipe stages keep their stderr noise
    if (!(error instanceof ExecError) || error.argv[0] !== programPaths.find) {
      appendDiagnostic(error);
    }
  }

  let nowWriteFailed = false;
  try {
    writeFileSync(currentPath, snapshotText);
  } catch (error) {
    nowWriteFailed = true;
    appendDiagnostic(error);
  }

  // a failed files.now write that leaves no file behind reads as an
  // empty diff → Files · OK. That only when the file is truly absent (a
  // non-regular files.now reads as empty → all-removed; a stale regular
  // file diffs with its old content).
  const changes =
    nowWriteFailed && !existsSync(currentPath)
      ? []
      : diffFileSnapshots(
          readIfExists(baselinePath) ?? '',
          readIfExists(currentPath) ?? '',
        );

  if (changes.length === 0) {
    forceRemoveFile(reportedPath);
    result.text = 'Files · OK\n';
    return;
  }

  result.changes = changes;
  result.kind = 'changed';
  result.text = `Files · ${changes.length} changed\n${changes.map((line) => `  ${line}`).join('\n')}\n`;

  // the change-set hash in sha256sum's stdin form: "<hash>  -"
  const changeSetHash = `${createHash('sha256')
    .update(`${changes.join('\n')}\n`)
    .digest('hex')}  -`;
  const previousReportedHash = readIfExists(reportedPath)?.replace(/\n+$/, '');
  if (previousReportedHash !== changeSetHash) {
    const stamp = formatLocalIsoDateTime(nowMilliseconds);
    appendFileSync(
      logPath,
      `${changes.map((line) => `${stamp} ${line}`).join('\n')}\n`,
    );
    writeFileSync(reportedPath, `${changeSetHash}\n`);
  }
};
