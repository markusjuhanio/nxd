// Small filesystem helpers: existence/readability tests, tolerant reads
// (a missing file reads as empty, it does not crash), and atomic-write /
// force-remove idioms.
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

// exists and is a regular file (symlinks followed).
export const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

// access(R_OK); as root this is true for any existing file.
export const isReadableFile = (path: string): boolean => {
  try {
    accessSync(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
};

// read a file as utf8; missing/unreadable → null.
export const readIfExists = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
};

// atomic write: a hidden temp file in the same directory, mode applied,
// then rename — readers never see a partial file.
export const atomicWrite = (path: string, data: string, mode: number): void => {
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

// force-remove: a missing path is silent; a directory fails; anything
// else — including a symlink to a dir — is unlinked. Returns the failure
// reason for the caller's error line, null on success.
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

// file modification time as integer seconds; a missing or unreadable file is 0.
export const modificationTimeSeconds = (path: string): number => {
  try {
    return Math.floor(statSync(path).mtimeMs / 1000);
  } catch {
    return 0;
  }
};

// a cross-process mutex as a pid file (the bundle publish and
// deploy run one at a time): the 'wx' create is the atomic
// test-and-set, and the holder's pid tells a waiter whether the lock
// is live or a leftover to reclaim.
export interface FileLockOptions {
  // the NxdError('failed') message a timed-out waiter throws
  busy: string;
  // how long a live holder is waited on before the waiter gives up
  waitMs: number;
}

const LOCK_POLL_MILLISECONDS = 100;
// a file that never got a pid (its writer died between create and
// write) is reclaimed once it is this old
const LOCK_STALE_MILLISECONDS = 5000;

// dead = safe to take over: the file is gone, its pid is a dead
// process, or it is a pid-less file old enough that its writer must
// have died mid-create. text is the content the caller just read.
const lockHolderDead = (path: string, text: string | null): boolean => {
  if (text === null) {
    return true;
  }
  const pidMatch = /^(\d+)\s*$/.exec(text);
  const pid = pidMatch === null ? 0 : Number(pidMatch[1]);

  if (pid > 0) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      // ESRCH = no such process; EPERM and friends mean it is alive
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

// unlink only while the file still carries our own pid — after a
// takeover the file is another holder's and stays.
const releaseFileLock = (path: string): void => {
  const text = readIfExists(path);
  if (text !== null && Number(text) === process.pid) {
    forceRemoveFile(path);
  }
};

// take the lock, waiting a live holder out up to options.waitMs and
// reclaiming a dead one's file at once; returns the release function.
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

    // a lost remove race just lands back on EEXIST next round; unlink only
    // while the file still holds the dead/stale content just seen — a
    // concurrent reclaimer's fresh lock would be removed otherwise
    const seen = readIfExists(path);
    if (
      lockHolderDead(path, seen) &&
      seen !== null &&
      readIfExists(path) === seen &&
      forceRemoveFile(path) === null
    ) {
      continue;
    }

    if (Date.now() >= deadline) {
      throw new NxdError('failed', options.busy);
    }
    await sleep(LOCK_POLL_MILLISECONDS);
  }
};

// run the action under the lock, releasing it on return and on throw alike.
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
