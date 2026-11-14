// core/fsx.ts — small filesystem helpers mirroring the bash [ -f ] / [ -r ]
// tests and the tolerant reads the grep-based scripts get for free
// (a missing file greps to empty, it does not crash).
import { accessSync, constants, readFileSync, statSync } from 'node:fs';

// bash [ -f path ] — exists and is a regular file (symlinks followed).
export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

// bash [ -r path ] — access(R_OK); as root this is true for any existing
// file, matching the bash test under the same euid.
export function isReadableFile(path: string): boolean {
  try {
    accessSync(path, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

// read a file as utf8; missing/unreadable → null (empty grep result).
export function readIfExists(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}
