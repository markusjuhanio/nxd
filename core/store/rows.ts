// core/store/rows.ts — StoreRows and the bulk row swap the tests use
// to seed and read back the store. It covers only the entity tables
// (accounts, users+profiles, limits, debug_expiries); users is derived
// from the profile rows. The catalog tables (lists, safesearch) and
// own_domains are not swapped.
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

// StoreRows is the set replaceStoreRows/loadStoreRows replace as a
// whole (test seeding).
export interface StoreRows {
  accounts: AccountRow[];
  debug: DebugRow[];
  limits: LimitRow[];
  partners: PartnerRow[];
  profiles: ProfileRow[];
}

// Replace the whole store content with the given row sets. Tests use
// this to seed the store. users is derived from the profile rows:
// every (acct, user) pair the profiles carry gets a users row.
export const replaceStoreRows = (db: DatabaseSync, rows: StoreRows): void => {
  const userPairs = new Map<string, UserRow>();
  for (const profileRow of rows.profiles) {
    userPairs.set(`${profileRow.acct}/${profileRow.user}`, {
      acct: profileRow.acct,
      user: profileRow.user,
    });
  }

  // partners goes after accounts on DELETE (accounts.partner_id
  // references it) and before accounts on INSERT — the FK order.
  db.exec(
    'DELETE FROM profiles; DELETE FROM users; DELETE FROM accounts; ' +
      'DELETE FROM partners; DELETE FROM limits; DELETE FROM debug_expiries;',
  );

  const insertPartnerStatement = db.prepare(
    'INSERT INTO partners (id, name, contact) VALUES (?, ?, ?)',
  );
  for (const partnerRow of rows.partners) {
    insertPartnerStatement.run(
      partnerRow.id,
      partnerRow.name,
      partnerRow.contact,
    );
  }

  const insertAccountStatement = db.prepare(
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

  const insertUserStatement = db.prepare(
    'INSERT INTO users (acct, user) VALUES (?, ?)',
  );
  for (const userRow of userPairs.values()) {
    insertUserStatement.run(userRow.acct, userRow.user);
  }

  const insertProfileStatement = db.prepare(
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

  const insertLimitStatement = db.prepare(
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

  const insertDebugStatement = db.prepare(
    'INSERT INTO debug_expiries (acct, user, epoch) VALUES (?, ?, ?)',
  );
  for (const debugRow of rows.debug) {
    insertDebugStatement.run(debugRow.acct, debugRow.user, debugRow.epoch);
  }
};

// Read the store back in deterministic row order — seq order for the
// insertion-ordered tables, key order for limits.
export const loadStoreRows = (db: DatabaseSync): StoreRows => {
  return {
    accounts: listAccountRows(db),
    debug: listDebugRows(db),
    limits: listLimitRows(db),
    partners: listPartnerRows(db),
    profiles: listProfileRows(db),
  };
};
