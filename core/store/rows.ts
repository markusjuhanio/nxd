import type { DatabaseSync } from 'node:sqlite';

import type { AccountRow } from './tables/accounts.ts';
import type { DebugRow } from './tables/debug.ts';
import type { LimitRow } from './tables/limits.ts';
import type { PartnerRow } from './tables/partners.ts';
import type { ProfileRow, UserRow } from './tables/users.ts';

import { listAccountRows } from './tables/accounts.ts';
import { listDebugRows } from './tables/debug.ts';
import { listLimitRows } from './tables/limits.ts';
import { listPartnerRows } from './tables/partners.ts';
import { listProfileRows } from './tables/users.ts';

// the row set replaceStoreRows and loadStoreRows swap as a whole in tests.
export interface StoreRows {
  accounts: AccountRow[];
  debug: DebugRow[];
  limits: LimitRow[];
  partners: PartnerRow[];
  profiles: ProfileRow[];
}

// replaces the whole store content with the given row sets. users rows are
// derived from the (acct, user) pairs in the profile rows.
export const replaceStoreRows = (
  database: DatabaseSync,
  rows: StoreRows,
): void => {
  const userPairs = new Map<string, UserRow>();
  for (const profileRow of rows.profiles) {
    userPairs.set(`${profileRow.acct}/${profileRow.user}`, {
      acct: profileRow.acct,
      user: profileRow.user,
    });
  }

  // partners deletes after accounts and inserts before them because of the FK.
  database.exec(
    'DELETE FROM profiles; DELETE FROM users; DELETE FROM accounts; ' +
      'DELETE FROM partners; DELETE FROM limits; DELETE FROM debug_expiries;',
  );

  const insertPartnerStatement = database.prepare(
    'INSERT INTO partners (id, name, contact) VALUES (?, ?, ?)',
  );
  for (const partnerRow of rows.partners) {
    insertPartnerStatement.run(
      partnerRow.id,
      partnerRow.name,
      partnerRow.contact,
    );
  }

  const insertAccountStatement = database.prepare(
    'INSERT INTO accounts (id, contact, max_users, max_profiles, partner_id) ' +
      'VALUES (?, ?, ?, ?, ?)',
  );
  for (const accountRow of rows.accounts) {
    insertAccountStatement.run(
      accountRow.id,
      accountRow.contact,
      accountRow.maxUsers,
      accountRow.maxProfiles,
      accountRow.partnerId,
    );
  }

  const insertUserStatement = database.prepare(
    'INSERT INTO users (acct, user) VALUES (?, ?)',
  );
  for (const userRow of userPairs.values()) {
    insertUserStatement.run(userRow.acct, userRow.user);
  }

  const insertProfileStatement = database.prepare(
    'INSERT INTO profiles (acct, user, profile, dl, sni, stats_off, threatlog_off) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  for (const profileRow of rows.profiles) {
    insertProfileStatement.run(
      profileRow.acct,
      profileRow.user,
      profileRow.profile,
      profileRow.dl,
      profileRow.sni,
      profileRow.statsOff ? 1 : 0,
      profileRow.threatlogOff ? 1 : 0,
    );
  }

  const insertLimitStatement = database.prepare(
    'INSERT INTO limits (scope, acct, user, value) VALUES (?, ?, ?, ?)',
  );
  for (const limitRow of rows.limits) {
    insertLimitStatement.run(
      limitRow.scope,
      limitRow.acct,
      limitRow.user,
      limitRow.value,
    );
  }

  const insertDebugStatement = database.prepare(
    'INSERT INTO debug_expiries (acct, user, epoch) VALUES (?, ?, ?)',
  );
  for (const debugRow of rows.debug) {
    insertDebugStatement.run(debugRow.acct, debugRow.user, debugRow.epoch);
  }
};

// reads the store back in deterministic row order.
export const loadStoreRows = (database: DatabaseSync): StoreRows => {
  return {
    accounts: listAccountRows(database),
    debug: listDebugRows(database),
    limits: listLimitRows(database),
    partners: listPartnerRows(database),
    profiles: listProfileRows(database),
  };
};
