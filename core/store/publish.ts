import type { DatabaseSync } from 'node:sqlite';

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
import { openStore, runStoreTransaction } from './db.ts';
import { listDebugRows } from './tables/debug.ts';
import { listLimitRows } from './tables/limits.ts';
import { listSafesearchRows } from './tables/safesearch.ts';
import { listProfileRows } from './tables/users.ts';

// number of key-value round-trips a newly installed .cdb must pass.
const SAMPLE_COUNT = 8;

const withTemporaryDirectory = async <T>(
  prefix: string,
  action: (temporaryDirectory: string) => Promise<T>,
): Promise<T> => {
  const temporaryDirectory = mkdtempSync(join(tmpdir(), prefix));
  try {
    return await action(temporaryDirectory);
  } finally {
    rmSync(temporaryDirectory, { force: true, recursive: true });
  }
};

// builds config.cdb's non-record keys: `ip`, `safe/<target>`,
// `dbg/<acct>/<user>` and `statkeys` for dnsdist's readers.
export const buildConfigCdbEntries = (
  database: DatabaseSync,
): { entries: CdbEntry[]; keys: number } => {
  const entries: CdbEntry[] = [];
  const pushEntry = (key: string, value: string): void => {
    entries.push({
      key: Buffer.from(key, 'utf8'),
      value: Buffer.from(value, 'utf8'),
    });
  };

  for (const row of listLimitRows(database)) {
    if (row.scope === 'ip') {
      pushEntry('ip', row.value);
    }
  }

  for (const row of listSafesearchRows(database)) {
    pushEntry(`safe/${row.target}`, row.ips);
  }

  const debugExpiries = new Map<string, string>();
  for (const row of listDebugRows(database)) {
    debugExpiries.set(`${row.acct}/${row.user}`, row.epoch);
  }
  for (const [user, epoch] of debugExpiries) {
    pushEntry(`dbg/${user}`, epoch);
  }

  const statsKeys = ['_all'];
  for (const profile of listProfileRows(database)) {
    if (!profile.statsOff) {
      statsKeys.push(`${profile.acct}/${profile.user}/${profile.profile}`);
    }
  }
  pushEntry('statkeys', statsKeys.join(','));

  return { entries, keys: entries.length };
};

const buildUsersAndConfigCdbInputs = (
  context: ServerContext,
  database: DatabaseSync,
): {
  configEntries: CdbEntry[];
  configKeys: number;
  userEntries: CdbEntry[];
  userKeys: number;
} => {
  const { entries: userEntries, keys: userKeys } = buildUsersCdbEntries(
    database,
    readWhitelistRules(context),
  );
  const { entries: configEntries, keys: configKeys } =
    buildConfigCdbEntries(database);
  return { configEntries, configKeys, userEntries, userKeys };
};

export const publishUsersAndConfigCdb = async (
  context: ServerContext,
  database: DatabaseSync,
): Promise<BundleResult & { config: number; users: number }> => {
  const { configEntries, configKeys, userEntries, userKeys } =
    buildUsersAndConfigCdbInputs(context, database);

  return withTemporaryDirectory('nxd-users-', async (temporaryDirectory) => {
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
          samples: configEntries.slice(0, SAMPLE_COUNT),
        },
        {
          name: 'users.cdb',
          records: userKeys,
          samples: userEntries.slice(0, SAMPLE_COUNT),
        },
      ],
    );
    return { config: configKeys, users: userKeys, ...result };
  });
};

const writeSampledCdbStream = (
  path: string,
  entries: Iterable<CdbEntry>,
): CdbEntry[] => {
  const samples: CdbEntry[] = [];
  const iterator = entries[Symbol.iterator]();
  const sampled: IterableIterator<CdbEntry> = {
    next() {
      const step = iterator.next();
      if (!step.done && samples.length < SAMPLE_COUNT) {
        samples.push(step.value);
      }
      return step;
    },
    return() {
      return iterator.return
        ? iterator.return()
        : { done: true, value: undefined };
    },
    [Symbol.iterator]() {
      return sampled;
    },
  };
  writeCdbImageStream(path, sampled, 0o644);
  return samples;
};

export const publishBlocklistCdb = async (
  context: ServerContext,
  database: DatabaseSync,
): Promise<BlocklistStats & BundleResult> => {
  const stats: BlocklistStats = {
    files: 0,
    missing: 0,
    names: 0,
    skipped: 0,
  };

  return withTemporaryDirectory(
    'nxd-blocklist-',
    async (temporaryDirectory) => {
      const blocklistPath = join(temporaryDirectory, 'blocklist.cdb');
      const samples = writeSampledCdbStream(
        blocklistPath,
        buildBlocklistEntries(database, context.listsDir, stats),
      );

      const result = await publishBundle(
        context,
        [{ name: 'blocklist.cdb', path: blocklistPath }],
        [{ name: 'blocklist.cdb', records: stats.names, samples }],
      );
      return { ...stats, ...result };
    },
  );
};

// rebuilds all three files into one bundle version. the existence check
// prevents openStore from creating an empty store and publishing it.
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
  const database = openStore(context.dataDb);
  try {
    const blocklist: BlocklistStats = {
      files: 0,
      missing: 0,
      names: 0,
      skipped: 0,
    };
    const { configEntries, configKeys, userEntries, userKeys } =
      buildUsersAndConfigCdbInputs(context, database);

    return await withTemporaryDirectory(
      'nxd-bundle-',
      async (temporaryDirectory) => {
        const blockPath = join(temporaryDirectory, 'blocklist.cdb');
        const blockSamples = writeSampledCdbStream(
          blockPath,
          buildBlocklistEntries(database, context.listsDir, blocklist),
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
              samples: configEntries.slice(0, SAMPLE_COUNT),
            },
            {
              name: 'users.cdb',
              records: userKeys,
              samples: userEntries.slice(0, SAMPLE_COUNT),
            },
          ],
        );
        return {
          blocklist,
          config: { keys: configKeys },
          result,
          users: { keys: userKeys },
        };
      },
    );
  } finally {
    database.close();
  }
};

// the audit log is one event per line, so stripNewlines removes CR/LF
// that would otherwise forge extra lines.
const stripNewlines = (value: string): string => {
  return value.replace(/[\r\n]/g, '');
};

export const appendDataAudit = (
  context: ServerContext,
  action: string,
  actor = process.env.SUDO_USER || process.env.USER || 'unknown',
): void => {
  mkdirSync(context.adminAuditDir, { recursive: true });

  const timestamp = formatLocalIsoDateTime(
    context.dependencies.nowMilliseconds ?? Date.now(),
  );

  appendFileSync(
    join(context.adminAuditDir, 'data.log'),
    `${timestamp} ${stripNewlines(actor)} ${stripNewlines(action)}\n`,
  );
};

// runs one store write end to end. a mutation failure rolls back before
// audit or publish; a publish failure still leaves the audit line because
// the commit already happened.
export const writeStore = async <T>(
  context: ServerContext,
  mutation: (database: DatabaseSync) => T | Promise<T>,
  options: { audit: string },
): Promise<T> => {
  const database = openStore(context.dataDb);
  try {
    const mutationResult = await runStoreTransaction(database, mutation);
    appendDataAudit(context, options.audit);
    // users.cdb + config.cdb are published after every commit in one
    // bundle version — `unchanged` when the write didn't touch the record
    // inputs (e.g. a lists status update)
    await publishUsersAndConfigCdb(context, database);
    return mutationResult;
  } finally {
    database.close();
  }
};
