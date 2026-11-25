// core/runtime/fsx.ts — small filesystem helpers mirroring the bash [ -f ] / [ -r ]
// tests, the tolerant reads the grep-based scripts get for free
// (a missing file greps to empty, it does not crash), and the
// mktemp+chmod+mv / rm -f idioms the cron jobs use.
import { randomBytes } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants,
  lstatSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import type { ServerContext } from './context.ts';

import { errText, NxdError } from './errors.ts';

// bash [ -f path ] — exists and is a regular file (symlinks followed).
export const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

// bash [ -r path ] — access(R_OK); as root this is true for any existing
// file, matching the bash test under the same euid.
export const isReadableFile = (path: string): boolean => {
  try {
    accessSync(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
};

// read a file as utf8; missing/unreadable → null (empty grep result).
export const readIfExists = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
};

// mktemp + chmod + mv parity (public-stats, update-check):
// a hidden temp file in the same directory, mode applied, then rename —
// readers never see a partial file.
export const atomicWrite = (path: string, data: string, mode: number): void => {
  const tmp = join(
    dirname(path),
    `.${basename(path)}.${randomBytes(6).toString('hex')}`,
  );
  try {
    writeFileSync(tmp, data);
    chmodSync(tmp, mode);
    renameSync(tmp, path);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      /* already gone */
    }
    throw err;
  }
};

// rm -f parity (trim-caddy-log, public-stats): a missing path
// is silent; a directory fails like rm without -r; anything else —
// including a symlink to a dir — is unlinked. Returns the failure reason
// for the caller's `rm: cannot remove` line, null on success.
export const rmForce = (path: string): string | null => {
  let st;
  try {
    st = lstatSync(path);
  } catch (err) {
    return isEnoent(err) ? null : rmReason(err);
  }
  if (st.isDirectory()) {
    return 'Is a directory';
  }
  try {
    unlinkSync(path);
    return null;
  } catch (err) {
    return isEnoent(err) ? null : rmReason(err);
  }
};

const isEnoent = (err: unknown): boolean => {
  return (err as NodeJS.ErrnoException).code === 'ENOENT';
};

const rmReason = (err: unknown): string => {
  switch ((err as NodeJS.ErrnoException).code) {
    case 'EACCES':
    case 'EPERM':
      return 'Permission denied';
    case 'EBUSY':
      return 'Device or resource busy';
    default:
      return errText(err);
  }
};

// stat -c %Y as integer seconds; a missing/unreadable file is 0 like
// `stat … 2>/dev/null || echo 0`.
export const mtimeSec = (path: string): number => {
  try {
    return Math.floor(statSync(path).mtimeMs / 1000);
  } catch {
    return 0;
  }
};

// a cross-process mutex as a pid file (4e S2 — the bundle publish and
// deploy run one at a time): the 'wx' create is the atomic
// test-and-set, and the holder's pid tells a waiter whether the lock
// is live or a leftover to reclaim.
export interface FileLockOpts {
  // the NxdError('failed') message a timed-out waiter throws
  busy: string;
  // how long a live holder is waited on before the waiter gives up
  waitMs: number;
}

const LOCK_POLL_MS = 100;
// a file that never got a pid (its writer died between create and
// write) is reclaimed once it is this old
const LOCK_STALE_MS = 5000;

// dead = safe to take over: the file is gone, its pid is a dead
// process, or it is a pid-less file old enough that its writer must
// have died mid-create. text is the content the caller just read.
const lockHolderDead = (path: string, text: string | null): boolean => {
  if (text === null) {
    return true;
  }
  const m = /^(\d+)\s*$/.exec(text);
  const pid = m === null ? 0 : Number(m[1]);
  if (pid > 0) {
    try {
      process.kill(pid, 0);
    } catch (err) {
      // ESRCH = no such process; EPERM and friends mean it is alive
      return (err as NodeJS.ErrnoException).code === 'ESRCH';
    }
    return false;
  }
  try {
    return Date.now() - statSync(path).mtimeMs > LOCK_STALE_MS;
  } catch {
    return true;
  }
};

// unlink only while the file still carries our own pid — after a
// takeover the file is another holder's and stays.
const releaseFileLock = (path: string): void => {
  const text = readIfExists(path);
  if (text !== null && Number(text) === process.pid) {
    rmForce(path);
  }
};

// take the lock, waiting a live holder out up to opts.waitMs and
// reclaiming a dead one's file at once; returns the release function.
export const acquireFileLock = async (
  ctx: ServerContext,
  path: string,
  opts: FileLockOpts,
): Promise<() => void> => {
  const nap = ctx.sleep ?? delay;
  const deadline = Date.now() + opts.waitMs;
  for (;;) {
    try {
      writeFileSync(path, `${process.pid}`, { flag: 'wx' });
      return () => {
        releaseFileLock(path);
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw err;
      }
    }
    // a lost rm race just lands back on EEXIST next round; unlink only
    // while the file still holds the dead/stale content just seen — a
    // concurrent reclaimer's fresh lock would be removed otherwise
    const seen = readIfExists(path);
    if (
      lockHolderDead(path, seen) &&
      seen !== null &&
      readIfExists(path) === seen &&
      rmForce(path) === null
    ) {
      continue;
    }
    if (Date.now() >= deadline) {
      throw new NxdError('failed', opts.busy);
    }
    await nap(LOCK_POLL_MS);
  }
};

// run fn under the lock, releasing on return and on throw alike.
export const withFileLock = async <T>(
  ctx: ServerContext,
  path: string,
  opts: FileLockOpts,
  fn: () => Promise<T> | T,
): Promise<T> => {
  const release = await acquireFileLock(ctx, path, opts);
  try {
    return await fn();
  } finally {
    release();
  }
};
