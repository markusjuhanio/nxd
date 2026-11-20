import type { DatabaseSync } from 'node:sqlite';

// core/system/bundle-build.ts — the three bundle publishers (roadmap
// 2b A4): publishUsersCdb rebuilds users.cdb from the store and rides
// every writeStore commit, publishBlocklistCdb rebuilds blocklist.cdb
// from the downloaded lists at the end of a non-empty lists-update,
// and bundleBuild (the bundle-build command) rebuilds both into one
// version. Each builds the .cdb into a temp dir, then hands it to
// publishBundle — identical inputs come back `unchanged` and no new
// version lands.
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { BundleResult } from '../cdb/bundle.ts';
import type { CdbEntry } from '../cdb/write.ts';
import type { BlocklistStats } from '../lists/blocklist.ts';
import type { ServerContext } from '../runtime/context.ts';

import { publishBundle } from '../cdb/bundle.ts';
import { writeCdbStream } from '../cdb/write.ts';
import { blocklistEntries } from '../lists/blocklist.ts';
import { NxdError } from '../runtime/errors.ts';
import { openStore } from '../store/db.ts';
import { usersCdbEntries } from '../users/users-cdb.ts';

// how many key→value round-trips a newly installed .cdb must pass
const SAMPLES = 8;

// the `blocklist.cdb: …` line both commands print — the counters show a
// list that degraded to unparseable lines instead of hiding it
export const blocklistSummary = (stats: BlocklistStats): string =>
  `blocklist.cdb: ${stats.names} names ` +
  `(${stats.files} files, ${stats.missing} missing, ${stats.skipped} skipped)`;

// keep the first SAMPLES entries for the install verify
const sampled = (
  entries: Iterable<CdbEntry>,
  samples: CdbEntry[],
): Iterable<CdbEntry> => {
  const gen = function* (): Generator<CdbEntry> {
    for (const e of entries) {
      if (samples.length < SAMPLES) {
        samples.push(e);
      }
      yield e;
    }
  };
  return gen();
};

// Rebuild users.cdb from the open store and publish it; the store's
// other bundle file carries over as a hard link.
export const publishUsersCdb = async (
  ctx: ServerContext,
  db: DatabaseSync,
): Promise<BundleResult & { keys: number }> => {
  const { entries, keys } = usersCdbEntries(db);
  const dir = mkdtempSync(join(tmpdir(), 'nxd-users-'));
  try {
    const path = join(dir, 'users.cdb');
    writeCdbStream(path, entries, 0o644);
    const result = await publishBundle(
      ctx,
      [{ name: 'users.cdb', path }],
      [
        {
          name: 'users.cdb',
          records: keys,
          samples: entries.slice(0, SAMPLES),
        },
      ],
    );
    return { keys, ...result };
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
};

// Rebuild blocklist.cdb from the downloaded lists and publish it; the
// store's users.cdb carries over as a hard link.
export const publishBlocklistCdb = async (
  ctx: ServerContext,
  db: DatabaseSync,
): Promise<BlocklistStats & BundleResult> => {
  const stats: BlocklistStats = {
    files: 0,
    missing: 0,
    names: 0,
    skipped: 0,
  };
  const samples: CdbEntry[] = [];
  const dir = mkdtempSync(join(tmpdir(), 'nxd-blocklist-'));
  try {
    const path = join(dir, 'blocklist.cdb');
    writeCdbStream(
      path,
      sampled(blocklistEntries(db, ctx.listsDir, stats), samples),
      0o644,
    );
    const result = await publishBundle(
      ctx,
      [{ name: 'blocklist.cdb', path }],
      [{ name: 'blocklist.cdb', records: stats.names, samples }],
    );
    return { ...stats, ...result };
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
};

// The bundle-build command's job: rebuild both files into one new
// version (or report unchanged when neither input moved). Guard on the
// store existing: openStore would create an empty db and publish a
// live bundle whose users.cdb has zero keys.
export const bundleBuild = async (
  ctx: ServerContext,
): Promise<{
  blocklist: BlocklistStats;
  result: BundleResult;
  users: { keys: number };
}> => {
  if (!existsSync(ctx.dataDb)) {
    throw new NxdError('not-found', `data store missing: ${ctx.dataDb}`);
  }
  const db = openStore(ctx.dataDb);
  try {
    const blocklist: BlocklistStats = {
      files: 0,
      missing: 0,
      names: 0,
      skipped: 0,
    };
    const blockSamples: CdbEntry[] = [];
    const { entries: userEntries, keys } = usersCdbEntries(db);
    const dir = mkdtempSync(join(tmpdir(), 'nxd-bundle-'));
    try {
      const blockPath = join(dir, 'blocklist.cdb');
      writeCdbStream(
        blockPath,
        sampled(blocklistEntries(db, ctx.listsDir, blocklist), blockSamples),
        0o644,
      );
      const userPath = join(dir, 'users.cdb');
      writeCdbStream(userPath, userEntries, 0o644);
      const result = await publishBundle(
        ctx,
        [
          { name: 'blocklist.cdb', path: blockPath },
          { name: 'users.cdb', path: userPath },
        ],
        [
          {
            name: 'blocklist.cdb',
            records: blocklist.names,
            samples: blockSamples,
          },
          {
            name: 'users.cdb',
            records: keys,
            samples: userEntries.slice(0, SAMPLES),
          },
        ],
      );
      return { blocklist, result, users: { keys } };
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  } finally {
    db.close();
  }
};
