// core/store/publish.ts — the write path: commit the store mutation in
// BEGIN IMMEDIATE, append the data.log audit line, then republish the
// cdb bundle (users.cdb + config.cdb in one version — identical bytes
// → `unchanged`, no new version). Since C2-2 the generated .lua data
// files are gone; the bundle is the only publish left.
// writeStore is the one entry point every store writer uses: open →
// mutate → commit → audit → publish → close. The audit line lands even
// when the publish fails, so a committed write is never untracked.
import type { DatabaseSync } from 'node:sqlite';

import type { ServerContext } from '../runtime/context.ts';

import { publishUsersConfigCdb } from '../system/bundle-build.ts';
import { appendDataAudit } from './audit.ts';
import { openStore, withStore } from './db.ts';

// One store write end to end: open → mutate inside BEGIN IMMEDIATE →
// audit → republish users.cdb + config.cdb → close. Returns the mutate
// value; a mutation failure rolls back before any audit or publish, a
// publish failure still leaves the audit line (the commit already
// happened).
export const writeStore = async <T>(
  ctx: ServerContext,
  mutate: (db: DatabaseSync) => T | Promise<T>,
  opts: { audit: string },
): Promise<T> => {
  const db = openStore(ctx.dataDb);
  try {
    const value = await withStore(db, mutate);
    appendDataAudit(ctx, opts.audit);
    // A4/C1: users.cdb + config.cdb ride every commit in one bundle
    // version — `unchanged` when the write didn't touch the record
    // inputs (e.g. a lists status update)
    await publishUsersConfigCdb(ctx, db);
    return value;
  } finally {
    db.close();
  }
};
