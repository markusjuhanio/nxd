#!/usr/bin/node
import { execFileSync } from 'child_process';
import { userInfo } from 'os';

import { openStore } from './auth/db.ts';
import { addLogin } from './auth/logins.ts';
import { config } from './server/config.ts';

if (userInfo().username !== 'nxd-api') {
  execFileSync(
    'sudo',
    [
      '-u',
      'nxd-api',
      '/usr/bin/node',
      '/opt/nxd/api/auth-ctl.ts',
      ...process.argv.slice(2),
    ],
    { stdio: 'inherit' },
  );
  process.exit(0);
}

const promptPassword = (label: string): Promise<string> =>
  new Promise((resolve, reject) => {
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

const [action, ...args] = process.argv.slice(2);

const db = openStore(config.authDb);

try {
  switch (action) {
    case 'add-login': {
      const [accountId, email, role] = args;
      const password = await promptPassword('Enter password: ');
      console.log(accountId, email, role, password);
      await addLogin(db, { accountId, email, password, role });
      break;
    }
    default:
      console.error(
        'Usage: auth-ctl <add-login|set-password|set-role|del-login|list-logins> ...',
      );
      process.exit(1);
  }
} finally {
  db.close();
}
