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

import { errorText, NxdError } from './errors.ts';

// returns true when the path exists and is a regular file. symlinks are followed.
export const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

// returns true when the file is readable. as root, any existing file is readable.
export const isReadableFile = (path: string): boolean => {
  try {
    accessSync(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
};

// reads a file as UTF-8; missing or unreadable files return null.
export const readIfExists = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
};

// writes through a hidden temporary file in the same directory, then renames
// it so readers never see a partial file.
export const atomicWrite = (
  path: string,
  data: string | Uint8Array,
  mode: number,
): void => {
  const temporaryPath = join(
    dirname(path),
    `.${basename(path)}.${randomBytes(6).toString('hex')}`,
  );

  try {
    writeFileSync(temporaryPath, data);
    chmodSync(temporaryPath, mode);
    renameSync(temporaryPath, path);
  } catch (error) {
    try {
      unlinkSync(temporaryPath);
    } catch {
      /* already gone */
    }
    throw error;
  }
};

// removes a file like `rm -f` and returns the failure reason, or null on
// success. a missing path is silent, and a symlink is removed as a link.
export const forceRemoveFile = (path: string): string | null => {
  let fileStatus;
  try {
    fileStatus = lstatSync(path);
  } catch (error) {
    return isMissingPathError(error) ? null : removeFailureReason(error);
  }

  if (fileStatus.isDirectory()) {
    return 'Is a directory';
  }

  try {
    unlinkSync(path);
    return null;
  } catch (error) {
    return isMissingPathError(error) ? null : removeFailureReason(error);
  }
};

const isMissingPathError = (error: unknown): boolean => {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
};

const removeFailureReason = (error: unknown): string => {
  switch ((error as NodeJS.ErrnoException).code) {
    case 'EACCES':
    case 'EPERM':
      return 'Permission denied';
    case 'EBUSY':
      return 'Device or resource busy';
    default:
      return errorText(error);
  }
};

// returns the modification time in integer seconds, or 0 when unavailable.
export const modificationTimeSeconds = (path: string): number => {
  try {
    return Math.floor(statSync(path).mtimeMs / 1000);
  } catch {
    return 0;
  }
};

// a pid file acts as a cross-process lock: the exclusive `wx` create is the
// atomic test-and-set, and the pid shows whether the holder is still live.
export interface FileLockOptions {
  // the NxdError('failed') message a timed-out waiter throws.
  busy: string;
  // how long a live holder is waited on before the waiter gives up.
  waitMs: number;
}

const LOCK_POLL_MILLISECONDS = 100;
// a file that never got a pid is reclaimed once it is this old.
const LOCK_STALE_MILLISECONDS = 5000;

// returns true when the file is gone, its pid is dead, or a pid-less file
// is old enough to reclaim. `content` is the content the caller just read.
const lockHolderDead = (path: string, content: string | null): boolean => {
  if (content === null) {
    return true;
  }
  const processIdMatch = /^(\d+)\s*$/.exec(content);
  const pid = processIdMatch === null ? 0 : Number(processIdMatch[1]);

  if (pid > 0) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      // ESRCH means no such process; EPERM and other errors mean it is live.
      return (error as NodeJS.ErrnoException).code === 'ESRCH';
    }
    return false;
  }

  try {
    return Date.now() - statSync(path).mtimeMs > LOCK_STALE_MILLISECONDS;
  } catch {
    return true;
  }
};

// unlinks only while the file still carries our own pid. after a takeover,
// the file belongs to another holder and stays.
const releaseFileLock = (path: string): void => {
  const content = readIfExists(path);
  if (content !== null && Number(content) === process.pid) {
    forceRemoveFile(path);
  }
};

// takes the lock, waits for a live holder up to options.waitMs, reclaims a
// dead holder's file, and returns the release function.
export const acquireFileLock = async (
  context: ServerContext,
  path: string,
  options: FileLockOptions,
): Promise<() => void> => {
  const sleep = context.dependencies.sleep ?? delay;
  const deadline = Date.now() + options.waitMs;
  for (;;) {
    try {
      writeFileSync(path, `${process.pid}`, { flag: 'wx' });
      return () => {
        releaseFileLock(path);
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
    }

    // re-check the content before unlinking, so a concurrent reclaimer's
    // fresh lock is not removed. a lost remove race retries through EEXIST.
    const seenContent = readIfExists(path);
    const lockCanBeReclaimed =
      lockHolderDead(path, seenContent) &&
      seenContent !== null &&
      readIfExists(path) === seenContent;
    if (lockCanBeReclaimed) {
      if (forceRemoveFile(path) === null) {
        continue;
      }
    }

    if (Date.now() >= deadline) {
      throw new NxdError('failed', options.busy);
    }
    await sleep(LOCK_POLL_MILLISECONDS);
  }
};

// runs the action under the lock and releases it on return and on throw.
export const withFileLock = async <T>(
  context: ServerContext,
  path: string,
  options: FileLockOptions,
  action: () => Promise<T> | T,
): Promise<T> => {
  const release = await acquireFileLock(context, path, options);
  try {
    return await action();
  } finally {
    release();
  }
};
