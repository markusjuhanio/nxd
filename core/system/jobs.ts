// core/system/jobs.ts — the shared job-status record. Each cron-job
// command wraps its body in runJob, which records the run in
// /var/lib/admin-audit/jobs/<name> (the backup.status KEY= shape:
// OK=<epoch> / ERR=<epoch> / MSG=<first failure line>). A success
// write keeps the previous ERR/MSG so the last error stays visible
// after recovery; check's Jobs row reads the files through
// readJobStates.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { extractValuesForKey } from '../runtime/config.ts';
import { errorText } from '../runtime/errors.ts';
import { atomicWrite, isReadableFile, readIfExists } from '../runtime/fsx.ts';

// The jobs the check watches, and how long a run may go missing
// before it is 'stale'. The names and intervals copy the schedules in
// server/cron/nxd — a cron change lands in both.
const EXPECTED_JOB_SCHEDULES: { name: string; staleSeconds: number }[] = [
  { name: 'public-stats', staleSeconds: 600 },
  { name: 'scan-worker', staleSeconds: 600 },
  { name: 'scan-discover', staleSeconds: 3 * 3600 },
  { name: 'safesearch-update', staleSeconds: 3 * 3600 },
  { name: 'lists-update', staleSeconds: 9 * 3600 },
  { name: 'trim-stats', staleSeconds: 36 * 3600 },
];

export interface JobState {
  msg: string; // the failure's first line — set on 'fail' entries only
  name: string;
  state: 'fail' | 'never' | 'ok' | 'stale';
}

const buildJobStatusPath = (context: ServerContext, name: string): string =>
  join(context.adminAuditDir, 'jobs', name);

// a KEY= value that must be an epoch — '' when missing or not digits
const readEpochValue = (text: string, key: string): string => {
  const value = extractValuesForKey(text, key);
  return /^[0-9]+$/.test(value) ? value : '';
};

// read-merge-write: the side not being written keeps its old keys
const writeJobStatus = (
  context: ServerContext,
  name: string,
  ok: boolean,
  msg: string,
): void => {
  const path = buildJobStatusPath(context, name);
  const previousText = readIfExists(path) ?? '';
  const nowText = String(
    Math.floor((context.dependencies.nowMilliseconds ?? Date.now()) / 1000),
  );
  mkdirSync(join(context.adminAuditDir, 'jobs'), { recursive: true });
  atomicWrite(
    path,
    `OK=${ok ? nowText : readEpochValue(previousText, 'OK')}\n` +
      `ERR=${ok ? readEpochValue(previousText, 'ERR') : nowText}\n` +
      `MSG=${ok ? extractValuesForKey(previousText, 'MSG') : msg}\n`,
    0o644,
  );
};

// The one mechanism cron-job commands report through: exit 0 records
// OK, a nonzero code records ERR + 'exit <n>', a throw records ERR +
// the message's first line and is rethrown — the command's own failure
// path still applies (runMain maps it to the exit code). A status-write
// failure propagates like the unguarded backup.status write.
export const runJob = async (
  context: ServerContext,
  name: string,
  fn: () => number | Promise<number>,
): Promise<number> => {
  try {
    const code = await fn();
    writeJobStatus(context, name, code === 0, `exit ${code}`);
    return code;
  } catch (err) {
    writeJobStatus(
      context,
      name,
      false,
      errorText(err).split('\n', 1)[0].slice(0, 100),
    );
    throw err;
  }
};

// check's reader: 'never' without a file, 'stale' past the job's
// interval, 'fail' when ERR is the newer side, else 'ok'. The derived
// 'bundle' entry folds in dnsdist's current/loaded pair: drift is its
// only failure signal, so it is never 'never'/'stale'.
export const readJobStates = (
  context: ServerContext,
  nowSeconds: number,
  bundle: { current: number | null; loaded: number | null },
): JobState[] => {
  const states: JobState[] = [];
  for (const job of EXPECTED_JOB_SCHEDULES) {
    const path = buildJobStatusPath(context, job.name);
    const text = isReadableFile(path) ? readIfExists(path) : null;
    if (text === null) {
      states.push({ msg: '', name: job.name, state: 'never' });
      continue;
    }
    const okTimestamp = Number(readEpochValue(text, 'OK'));
    const errorTimestamp = Number(readEpochValue(text, 'ERR'));
    if (nowSeconds - Math.max(okTimestamp, errorTimestamp) > job.staleSeconds) {
      states.push({ msg: '', name: job.name, state: 'stale' });
    } else if (errorTimestamp > okTimestamp) {
      states.push({
        msg: extractValuesForKey(text, 'MSG'),
        name: job.name,
        state: 'fail',
      });
    } else {
      states.push({ msg: '', name: job.name, state: 'ok' });
    }
  }

  states.push({
    msg: '',
    name: 'bundle',
    state: bundle.loaded === bundle.current ? 'ok' : 'fail',
  });
  return states;
};
