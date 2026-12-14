import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { NxdError } from '../../core/runtime/errors.ts';

const scryptAsync = promisify(scrypt);
const KEY_LENGTH = 64;

export const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
};

export const verifyPassword = async (
  password: string,
  storedHash: string,
): Promise<boolean> => {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) {
    return false;
  }

  const expected = Buffer.from(keyHex, 'hex');
  const derived = (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;
  if (expected.length !== derived.length) {
    return false;
  }

  return timingSafeEqual(expected, derived);
};

// helper to prompt the user for a password on the CLI
const promptPassword = (label: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    process.stdout.write(label);

    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;

    if (stdin.isTTY) {
      stdin.setRawMode(true);
    }

    stdin.resume();
    stdin.setEncoding('utf8');

    let password = '';
    const onData = (ch: string) => {
      if (ch === '\r' || ch === '\n') {
        cleanup();
        process.stdout.write('\n');
        resolve(password);
      } else if (ch === '\u0003') {
        cleanup();
        reject(new Error('cancelled'));
      } else if (ch === '\u007f' || ch === '\b') {
        password = password.slice(0, -1);
      } else {
        password += ch;
      }
    };

    const cleanup = () => {
      stdin.off('data', onData);
      if (stdin.isTTY) {
        stdin.setRawMode(wasRaw);
      }
      stdin.pause();
    };

    stdin.on('data', onData);
  });
};

export const promptConfirmedPassword = async (): Promise<string> => {
  const first = await promptPassword('enter password: ');
  const second = await promptPassword('confirm password: ');

  if (first !== second) {
    throw new NxdError('conflict', 'passwords do not match');
  }

  return first;
};
