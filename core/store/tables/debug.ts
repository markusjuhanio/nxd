// core/store/tables/debug.ts — the debug_expiries table: its CREATE
// text, the DebugRow type and every helper that reads or writes it.
import type { DatabaseSync } from 'node:sqlite';

import { requireText } from '../guards.ts';

export const DEBUG_EXPIRIES_SCHEMA = `
CREATE TABLE IF NOT EXISTS debug_expiries (
  seq INTEGER PRIMARY KEY,
  acct TEXT NOT NULL,
  user TEXT NOT NULL,
  epoch TEXT NOT NULL
);
`;

export interface DebugRow {
  acct: string;
  epoch: string;
  user: string;
}

const parseDebugRow = (rawRow: Record<string, unknown>): DebugRow => {
  return {
    acct: requireText(rawRow.acct),
    epoch: requireText(rawRow.epoch),
    user: requireText(rawRow.user),
  };
};

// debug_expiries rows in seq order; duplicate users keep every row,
// so a reader that uses the last row sees the newest one.
export const listDebugRows = (database: DatabaseSync): DebugRow[] => {
  return database
    .prepare('SELECT acct, user, epoch FROM debug_expiries ORDER BY seq')
    .all()
    .map(parseDebugRow);
};

// setDebugMode's row access inside BEGIN IMMEDIATE. epoch stays exact
// text, so the CAST is what makes the expiry comparison numeric; one
// call drops the target user's rows and every expired row.
export const deleteDebugRows = (
  database: DatabaseSync,
  acct: string,
  user: string,
  nowEpochSec: number,
): void => {
  database
    .prepare(
      'DELETE FROM debug_expiries WHERE (acct = ? AND user = ?) ' +
        'OR CAST(epoch AS INTEGER) <= ?',
    )
    .run(acct, user, nowEpochSec);
};

export const insertDebugRow = (
  database: DatabaseSync,
  acct: string,
  user: string,
  epoch: string,
): void => {
  database
    .prepare('INSERT INTO debug_expiries (acct, user, epoch) VALUES (?, ?, ?)')
    .run(acct, user, epoch);
};
