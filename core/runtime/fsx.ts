// core/runtime/fsx.ts — small filesystem helpers mirroring the bash [ -f ] / [ -r ]
// tests, the tolerant reads the grep-based scripts get for free
// (a missing file greps to empty, it does not crash), and the
// mktemp+chmod+mv / rm -f idioms the cron jobs use.
import { randomBytes } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  chownSync,
  constants,
  lstatSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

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

// mktemp + chmod + mv parity (public-stats.sh:23-26, update-check.sh:19-21):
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

// GNU sed -i parity (set-stats.sh:13,15, set-quota.sh:20,
// add-account.sh:29-30): sed -i rewrites via a temp file in the same
// directory and renames it, keeping the original owner and mode. A plain
// writeFileSync+rename would leave root:root — users.lua/accounts.lua are
// root:_dnsdist 640 and dnsdist must keep reading them.
export const atomicRewrite = (path: string, data: string): void => {
  const st = statSync(path);
  const tmp = join(
    dirname(path),
    `.${basename(path)}.${randomBytes(6).toString('hex')}`,
  );
  try {
    writeFileSync(tmp, data);
    chownSync(tmp, st.uid, st.gid);
    chmodSync(tmp, st.mode & 0o7777);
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

// rm -f parity (trim-caddy-log.sh:11, public-stats.sh:10): a missing path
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
      return err instanceof Error ? err.message : String(err);
  }
};
