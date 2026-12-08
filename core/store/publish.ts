import type { DatabaseSync } from 'node:sqlite';

// The write path and the bundle publishers.
// writeStore is the one entry point every store writer uses: commit the
// store mutation in BEGIN IMMEDIATE, append the data.log audit line,
// then publish the cdb bundle again. The audit line is written even when
// publishing fails, so a committed write is never untracked.
// publishUsersAndConfigCdb rebuilds users.cdb + config.cdb from the store
// after every writeStore commit, so one commit creates one bundle version.
// publishBlocklistCdb rebuilds blocklist.cdb from the downloaded lists
// after a non-empty lists-update. publishFullCdbBundle, used by the bundle-build
// command, rebuilds all three into one version. Each publisher builds
// the .cdb in a temp dir and gives it to publishBundle. Identical inputs
// return `unchanged`, and no new version is created.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { BundleResult } from '../cdb/bundle.ts';
import type { CdbEntry } from '../cdb/write.ts';
import type { BlocklistStats } from '../lists/blocklist.ts';
import type { ServerContext } from '../runtime/context.ts';

import { publishBundle } from '../cdb/bundle.ts';
import { writeCdbImageStream } from '../cdb/write.ts';
import { buildBlocklistEntries } from '../lists/blocklist.ts';
import { readWhitelistRules } from '../lists/whitelist.ts';
import { formatLocalIsoDateTime } from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import { buildUsersCdbEntries } from '../users/users-cdb.ts';
import { listSafesearchRows } from './catalog.ts';
import { openStore, runStoreTransaction } from './db.ts';
import { listDebugRows, listLimitRows, listProfileRows } from './entities.ts';

// how many key-value round-trips a newly installed .cdb must pass
const SAMPLES = 8;

// keep the first SAMPLES entries for the installation check
const collectSampledEntries = (
  entries: Iterable<CdbEntry>,
  samples: CdbEntry[],
): Iterable<CdbEntry> => {
  const createEntryGenerator = function* (): Generator<CdbEntry> {
    for (const entry of entries) {
      if (samples.length < SAMPLES) {
        samples.push(entry);
      }
      yield entry;
    }
  };
  return createEntryGenerator();
};

// config.cdb — the dnsdist readers' non-record keys:
// `ip` = the `_ip` rate limit exactly as written (dnsdist reads it
// once at config load, so rate-limit's restart semantics keep working);
// `safe/<target>` = the safesearch table's comma-joined addresses;
// `dbg/<acct>/<user>` = the debug expiry the maintenance sweep watches
// (last-in-seq-wins like buildUsersCdbEntries); `statkeys` = the
// comma-separated set of stats keys the sweep keeps (`_all` plus every
// stats-on profile key, each in `acct/user/profile` form).
export const buildConfigCdbEntries = (
  db: DatabaseSync,
): { entries: CdbEntry[]; keys: number } => {
  const entries: CdbEntry[] = [];
  const push = (key: string, value: string): void => {
    entries.push({
      key: Buffer.from(key, 'utf8'),
      value: Buffer.from(value, 'utf8'),
    });
  };

  for (const row of listLimitRows(db)) {
    if (row.scope === 'ip') {
      push('ip', row.value);
    }
  }

  for (const row of listSafesearchRows(db)) {
    push(`safe/${row.target}`, row.ips);
  }

  const debug = new Map<string, string>();
  for (const row of listDebugRows(db)) {
    debug.set(`${row.acct}/${row.user}`, row.epoch);
  }
  for (const [user, epoch] of debug) {
    push(`dbg/${user}`, epoch);
  }

  const statsKeys = [
    '_all',
    ...listProfileRows(db)
      .filter((profile) => !profile.statsOff)
      .map((profile) => `${profile.acct}/${profile.user}/${profile.profile}`),
  ];
  push('statkeys', statsKeys.join(','));

  return { entries, keys: entries.length };
};

// Rebuild users.cdb + config.cdb from the open store and publish them
// as one bundle version — every store write shares this so a single
// commit never creates two versions.
export const publishUsersAndConfigCdb = async (
  context: ServerContext,
  db: DatabaseSync,
): Promise<BundleResult & { config: number; users: number }> => {
  const { entries: userEntries, keys: userKeys } = buildUsersCdbEntries(
    db,
    readWhitelistRules(context),
  );
  const { entries: configEntries, keys: configKeys } =
    buildConfigCdbEntries(db);

  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'nxd-users-'));
  try {
    const userPath = join(temporaryDirectory, 'users.cdb');
    writeCdbImageStream(userPath, userEntries, 0o644);

    const configPath = join(temporaryDirectory, 'config.cdb');
    writeCdbImageStream(configPath, configEntries, 0o644);

    const result = await publishBundle(
      context,
      [
        { name: 'config.cdb', path: configPath },
        { name: 'users.cdb', path: userPath },
      ],
      [
        {
          name: 'config.cdb',
          records: configKeys,
          samples: configEntries.slice(0, SAMPLES),
        },
        {
          name: 'users.cdb',
          records: userKeys,
          samples: userEntries.slice(0, SAMPLES),
        },
      ],
    );
    return { config: configKeys, users: userKeys, ...result };
  } finally {
    rmSync(temporaryDirectory, { force: true, recursive: true });
  }
};

// Rebuild blocklist.cdb from the downloaded lists and publish it; the
// bundle's other files carry over as hard links.
export const publishBlocklistCdb = async (
  context: ServerContext,
  db: DatabaseSync,
): Promise<BlocklistStats & BundleResult> => {
  const stats: BlocklistStats = {
    files: 0,
    missing: 0,
    names: 0,
    skipped: 0,
  };
  const samples: CdbEntry[] = [];

  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'nxd-blocklist-'));
  try {
    const blocklistPath = join(temporaryDirectory, 'blocklist.cdb');
    writeCdbImageStream(
      blocklistPath,
      collectSampledEntries(
        buildBlocklistEntries(
          db,
          context.listsDir,
          stats,
          context.dependencies.nowMilliseconds ?? Date.now(),
        ),
        samples,
      ),
      0o644,
    );

    const result = await publishBundle(
      context,
      [{ name: 'blocklist.cdb', path: blocklistPath }],
      [{ name: 'blocklist.cdb', records: stats.names, samples }],
    );
    return { ...stats, ...result };
  } finally {
    rmSync(temporaryDirectory, { force: true, recursive: true });
  }
};

// The bundle-build command's job: rebuild all three files into one new
// version (or report unchanged when no input moved). Check that the
// store exists first: openStore would create an empty db and publish a
// live bundle whose users.cdb has zero keys.
export const publishFullCdbBundle = async (
  context: ServerContext,
): Promise<{
  blocklist: BlocklistStats;
  config: { keys: number };
  result: BundleResult;
  users: { keys: number };
}> => {
  if (!existsSync(context.dataDb)) {
    throw new NxdError('not-found', `data store missing: ${context.dataDb}`);
  }
  const db = openStore(context.dataDb);
  try {
    const blocklist: BlocklistStats = {
      files: 0,
      missing: 0,
      names: 0,
      skipped: 0,
    };
    const blockSamples: CdbEntry[] = [];

    const { entries: userEntries, keys: userKeys } = buildUsersCdbEntries(
      db,
      readWhitelistRules(context),
    );
    const { entries: configEntries, keys: configKeys } =
      buildConfigCdbEntries(db);

    const temporaryDirectory = mkdtempSync(join(tmpdir(), 'nxd-bundle-'));
    try {
      const blockPath = join(temporaryDirectory, 'blocklist.cdb');
      writeCdbImageStream(
        blockPath,
        collectSampledEntries(
          buildBlocklistEntries(
            db,
            context.listsDir,
            blocklist,
            context.dependencies.nowMilliseconds ?? Date.now(),
          ),
          blockSamples,
        ),
        0o644,
      );

      const userPath = join(temporaryDirectory, 'users.cdb');
      writeCdbImageStream(userPath, userEntries, 0o644);

      const configPath = join(temporaryDirectory, 'config.cdb');
      writeCdbImageStream(configPath, configEntries, 0o644);

      const result = await publishBundle(
        context,
        [
          { name: 'blocklist.cdb', path: blockPath },
          { name: 'config.cdb', path: configPath },
          { name: 'users.cdb', path: userPath },
        ],
        [
          {
            name: 'blocklist.cdb',
            records: blocklist.names,
            samples: blockSamples,
          },
          {
            name: 'config.cdb',
            records: configKeys,
            samples: configEntries.slice(0, SAMPLES),
          },
          {
            name: 'users.cdb',
            records: userKeys,
            samples: userEntries.slice(0, SAMPLES),
          },
        ],
      );
      return {
        blocklist,
        config: { keys: configKeys },
        result,
        users: { keys: userKeys },
      };
    } finally {
      rmSync(temporaryDirectory, { force: true, recursive: true });
    }
  } finally {
    db.close();
  }
};

// The data-write audit log: every store write appends one line to
// /var/lib/admin-audit/data.log — '<ISO local timestamp> <actor> <what>' — so it
// is always possible to answer who changed the business data, even
// though the generated files carry no history. The actor is the sudo
// caller when the command ran under sudo, else the process user.
// No reader yet.
// The log is one event per line, so stripNewlines removes CR/LF: a newline
// smuggled inside a field would forge extra lines.
const stripNewlines = (value: string): string => {
  return value.replace(/[\r\n]/g, '');
};

export const appendDataAudit = (
  context: ServerContext,
  action: string,
): void => {
  mkdirSync(context.adminAuditDir, { recursive: true });

  const actor = stripNewlines(
    process.env.SUDO_USER || process.env.USER || 'unknown',
  );
  const stamp = formatLocalIsoDateTime(
    context.dependencies.nowMilliseconds ?? Date.now(),
  );

  appendFileSync(
    join(context.adminAuditDir, 'data.log'),
    `${stamp} ${actor} ${stripNewlines(action)}\n`,
  );
};

// One store write end to end: open the store, mutate inside BEGIN
// IMMEDIATE, append the audit line, republish users.cdb + config.cdb,
// close. Returns the mutation result; a mutation failure rolls back before
// any audit or publish, a publish failure still leaves the audit line
// (the commit already happened).
export const writeStore = async <T>(
  context: ServerContext,
  mutation: (db: DatabaseSync) => T | Promise<T>,
  options: { audit: string },
): Promise<T> => {
  const db = openStore(context.dataDb);
  try {
    const mutationResult = await runStoreTransaction(db, mutation);
    appendDataAudit(context, options.audit);
    // users.cdb + config.cdb are published after every commit in one
    // bundle version — `unchanged` when the write didn't touch the record
    // inputs (e.g. a lists status update)
    await publishUsersAndConfigCdb(context, db);
    return mutationResult;
  } finally {
    db.close();
  }
};
