// core/system/jobs.ts — the shared job-status record. Each cron-job
// command wraps its body in runJob, which records the run in
// /var/lib/admin-audit/jobs/<name> (the backup.status KEY= shape:
// OK=<epoch> / ERR=<epoch> / MSG=<first failure line>). A success
// write keeps the previous ERR/MSG so the last error stays visible
// after recovery; check's Jobs row reads the files through jobsStatus.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { extractValuesForKey } from '../runtime/config.ts';
import { errorText } from '../runtime/errors.ts';
import { atomicWrite, isReadableFile, readIfExists } from '../runtime/fsx.ts';

// The jobs the check watches, and how long a run may go missing
// before it is 'stale'. The names and intervals copy the schedules in
// server/cron/nxd — a cron change lands in both.
const EXPECTED: { name: string; staleSec: number }[] = [
  { name: 'public-stats', staleSec: 600 },
  { name: 'scan-worker', staleSec: 600 },
  { name: 'scan-discover', staleSec: 3 * 3600 },
  { name: 'safesearch-update', staleSec: 3 * 3600 },
  { name: 'lists-update', staleSec: 9 * 3600 },
  { name: 'trim-stats', staleSec: 36 * 3600 },
];

export interface JobState {
  msg: string; // the failure's first line — set on 'fail' entries only
  name: string;
  state: 'fail' | 'never' | 'ok' | 'stale';
}

const jobPath = (ctx: ServerContext, name: string): string =>
  join(ctx.adminAuditDir, 'jobs', name);

// a KEY= value that must be an epoch — '' when missing or not digits
const epochOf = (text: string, key: string): string => {
  const v = extractValuesForKey(text, key);
  return /^[0-9]+$/.test(v) ? v : '';
};

// read-merge-write: the side not being written keeps its old keys
const writeJob = (
  ctx: ServerContext,
  name: string,
  ok: boolean,
  msg: string,
): void => {
  const path = jobPath(ctx, name);
  const prev = readIfExists(path) ?? '';
  const now = String(
    Math.floor((ctx.dependencies.nowMilliseconds ?? Date.now()) / 1000),
  );
  mkdirSync(join(ctx.adminAuditDir, 'jobs'), { recursive: true });
  atomicWrite(
    path,
    `OK=${ok ? now : epochOf(prev, 'OK')}\n` +
      `ERR=${ok ? epochOf(prev, 'ERR') : now}\n` +
      `MSG=${ok ? extractValuesForKey(prev, 'MSG') : msg}\n`,
    0o644,
  );
};

// The one mechanism cron-job commands report through: exit 0 records
// OK, a nonzero code records ERR + 'exit <n>', a throw records ERR +
// the message's first line and is rethrown — the command's own failure
// path still applies (runMain maps it to the exit code). A status-write
// failure propagates like the unguarded backup.status write.
export const runJob = async (
  ctx: ServerContext,
  name: string,
  fn: () => number | Promise<number>,
): Promise<number> => {
  try {
    const code = await fn();
    writeJob(ctx, name, code === 0, `exit ${code}`);
    return code;
  } catch (err) {
    writeJob(ctx, name, false, errorText(err).split('\n', 1)[0].slice(0, 100));
    throw err;
  }
};

// check's reader: 'never' without a file, 'stale' past the job's
// interval, 'fail' when ERR is the newer side, else 'ok'. The derived
// 'bundle' entry folds in dnsdist's reload signal — the current/loaded
// pair getCheck already computes: drift is its only failure signal, so
// it is never 'never'/'stale'.
export const jobsStatus = (
  ctx: ServerContext,
  nowSec: number,
  bundle: { current: number | null; loaded: number | null },
): JobState[] => {
  const out: JobState[] = [];
  for (const job of EXPECTED) {
    const path = jobPath(ctx, job.name);
    const text = isReadableFile(path) ? readIfExists(path) : null;
    if (text === null) {
      out.push({ msg: '', name: job.name, state: 'never' });
      continue;
    }
    const okTs = Number(epochOf(text, 'OK'));
    const errTs = Number(epochOf(text, 'ERR'));
    if (nowSec - Math.max(okTs, errTs) > job.staleSec) {
      out.push({ msg: '', name: job.name, state: 'stale' });
    } else if (errTs > okTs) {
      out.push({
        msg: extractValuesForKey(text, 'MSG'),
        name: job.name,
        state: 'fail',
      });
    } else {
      out.push({ msg: '', name: job.name, state: 'ok' });
    }
  }

  out.push({
    msg: '',
    name: 'bundle',
    state: bundle.loaded === bundle.current ? 'ok' : 'fail',
  });
  return out;
};
