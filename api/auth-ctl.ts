#!/usr/bin/node
// used to call the auth management functions as the nxd-api user via the CLI.
// purely for local admin access
import { execFileSync } from 'child_process';
import { DatabaseSync } from 'node:sqlite';
import { userInfo } from 'os';

// import {
//   isValidAccountId,
//   isValidEmail,
//   isValidRole,
// } from '../core/pure/validate.ts';
import { NxdError } from '../core/runtime/errors.ts';
import { openAuthStore } from './auth/db.ts';
import {
  addLogin,
  deleteLogin,
  listLogins,
  setPassword,
  setRole,
} from './auth/logins.ts';
import { promptConfirmedPassword } from './auth/password.ts';
import { UserRole } from './auth/tables/logins.ts';
import { config } from './server/config.ts';

// re-exec as nxd-api so auth.sqlite keeps nxd-api:nxd-api ownership and 0700/0600 permissions.
if (userInfo().username !== 'nxd-api') {
  try {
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
  } catch {
    process.exit(1);
  }
}

const allowedActions: {
  [key: string]: {
    fn: (db: DatabaseSync, args: string[]) => Promise<void> | void;
    // isValidArgs: (args: string[]) => boolean;
  };
} = {
  'add-login': {
    fn: async (
      db: DatabaseSync,
      [accountId, email, role = UserRole.AccountAdmin]: string[],
    ) => {
      const password = await promptConfirmedPassword();
      await addLogin(db, { accountId, email, password, role });
    },
    // isValidArgs: (args: string[]) =>
    //   (args.length === 2 || args.length === 3) &&
    //   isValidAccountId(args[0]) &&
    //   isValidEmail(args[1]) &&
    //   (args.length === 2 || isValidRole(args[2])),
  },
  'del-login': {
    fn: (db: DatabaseSync, [email]: string[]) => {
      deleteLogin(db, { email });
    },
    // isValidArgs: (args: string[]) => args.length === 1 && isValidEmail(args[0]),
  },
  'list-logins': {
    fn: (db: DatabaseSync) => {
      const logins = listLogins(db);
      console.log(JSON.stringify(logins));
    },
    // isValidArgs: (args: string[]) => args.length === 0,
  },
  'set-password': {
    fn: async (db: DatabaseSync, [email]: string[]) => {
      const password = await promptConfirmedPassword();
      await setPassword(db, { email, password });
    },
    // isValidArgs: (args: string[]) => args.length === 1 && isValidEmail(args[0]),
  },
  'set-role': {
    fn: (db: DatabaseSync, [email, role]: string[]) => {
      setRole(db, { email, role });
    },
    // isValidArgs: (args: string[]) =>
    //   args.length === 2 && isValidEmail(args[0]) && isValidRole(args[1]),
  },
};

const [action, ...args] = process.argv.slice(2);
if (!action || !Object.hasOwn(allowedActions, action)) {
  throw new NxdError('invalid', 'unknown action');
}

const allowedAction = allowedActions[action];

// try {
//   if (!allowedAction.isValidArgs(args)) {
//     throw new NxdError('invalid', 'invalid arguments');
//   }
// } catch (err) {
//   if (err instanceof NxdError) {
//     console.error(err.message);
//     process.exit(1);
//   }
//   throw new NxdError('failed', 'unexpected error');
// }

const db = openAuthStore(config.authDb);

try {
  await allowedAction.fn(db, args);
} catch (err) {
  if (err instanceof NxdError) {
    console.error(err.message);
    process.exit(1);
  }
  throw new NxdError('failed', 'unexpected error');
} finally {
  db.close();
}
