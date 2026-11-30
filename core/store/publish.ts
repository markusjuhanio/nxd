import type { DatabaseSync } from 'node:sqlite';

// The write path and the bundle publishers.
// writeStore is the one entry point every store writer uses: commit the
// store mutation in BEGIN IMMEDIATE, append the data.log audit line,
// then republish the cdb bundle. The audit line lands even when the
// publish fails, so a committed write is never untracked.
// The publishers: publishUsersConfigCdb
// rebuilds users.cdb + config.cdb from the store and rides every
// writeStore commit (one bundle version per commit, not two),
// publishBlocklistCdb rebuilds blocklist.cdb from the downloaded lists
// at the end of a non-empty lists-update, and bundleBuild (the
// bundle-build command) rebuilds all three into one version. Each
// builds the .cdb into a temp dir, then hands it to publishBundle —
// identical inputs come back `unchanged` and no new version lands.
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
import { writeCdbStream } from '../cdb/write.ts';
import { blocklistEntries } from '../lists/blocklist.ts';
import { whitelistRules } from '../lists/whitelist.ts';
import { isoLocal } from '../pure/format.ts';
import { NxdError } from '../runtime/errors.ts';
import { usersCdbEntries } from '../users/users-cdb.ts';
import { listSafesearchRows } from './catalog.ts';
import { openStore, withStore } from './db.ts';
import { listDebugRows, listLimitRows, listProfileRows } from './entities.ts';

// how many key→value round-trips a newly installed .cdb must pass
const SAMPLES = 8;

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

// config.cdb — the dnsdist readers' non-record keys:
// `ip` = the `_ip` rate limit verbatim (dnsdist reads it once at
// config load, so rate-limit's restart semantics keep working);
// `safe/<target>` = the safesearch table's comma-joined addresses;
// `dbg/<user>` = the debug expiry the maintenance sweep watches
// (last-in-seq-wins like usersCdbEntries); `statkeys` = the
// comma-separated keep-set the stats sweep retains (`_all` plus every
// stats-on profile key).
export const configCdbEntries = (
  db: DatabaseSync,
): { entries: CdbEntry[]; keys: number } => {
  const entries: CdbEntry[] = [];
  const push = (key: string, value: string): void => {
    entries.push({
      key: Buffer.from(key, 'utf8'),
      value: Buffer.from(value, 'utf8'),
    });
  };
  const limits = new Map(listLimitRows(db).map((r) => [r.key, r.value]));
  const ip = limits.get('_ip');
  if (ip !== undefined) {
    push('ip', ip);
  }
  for (const r of listSafesearchRows(db)) {
    push(`safe/${r.target}`, r.ips);
  }
  const debug = new Map<string, string>();
  for (const r of listDebugRows(db)) {
    debug.set(r.user, r.epoch);
  }
  for (const [user, epoch] of debug) {
    push(`dbg/${user}`, epoch);
  }
  const statKeys = [
    '_all',
    ...listProfileRows(db)
      .filter((p) => !p.statsOff)
      .map((p) => `${p.user}/${p.profile}`),
  ];
  push('statkeys', statKeys.join(','));
  return { entries, keys: entries.length };
};

// Rebuild users.cdb + config.cdb from the open store and publish them
// as one bundle version — every store write shares this so a single
// commit never lands two versions.
export const publishUsersConfigCdb = async (
  ctx: ServerContext,
  db: DatabaseSync,
): Promise<BundleResult & { config: number; users: number }> => {
  const { entries: userEntries, keys: userKeys } = usersCdbEntries(
    db,
    whitelistRules(ctx),
  );
  const { entries: configEntries, keys: configKeys } = configCdbEntries(db);
  const dir = mkdtempSync(join(tmpdir(), 'nxd-users-'));
  try {
    const userPath = join(dir, 'users.cdb');
    writeCdbStream(userPath, userEntries, 0o644);
    const configPath = join(dir, 'config.cdb');
    writeCdbStream(configPath, configEntries, 0o644);
    const result = await publishBundle(
      ctx,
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
    rmSync(dir, { force: true, recursive: true });
  }
};

// Rebuild blocklist.cdb from the downloaded lists and publish it; the
// bundle's other files carry over as hard links.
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
      sampled(
        blocklistEntries(db, ctx.listsDir, stats, ctx.deps.nowMs ?? Date.now()),
        samples,
      ),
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

// The bundle-build command's job: rebuild all three files into one new
// version (or report unchanged when no input moved). Guard on the
// store existing: openStore would create an empty db and publish a
// live bundle whose users.cdb has zero keys.
export const bundleBuild = async (
  ctx: ServerContext,
): Promise<{
  blocklist: BlocklistStats;
  config: { keys: number };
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
    const { entries: userEntries, keys: userKeys } = usersCdbEntries(
      db,
      whitelistRules(ctx),
    );
    const { entries: configEntries, keys: configKeys } = configCdbEntries(db);
    const dir = mkdtempSync(join(tmpdir(), 'nxd-bundle-'));
    try {
      const blockPath = join(dir, 'blocklist.cdb');
      writeCdbStream(
        blockPath,
        sampled(
          blocklistEntries(
            db,
            ctx.listsDir,
            blocklist,
            ctx.deps.nowMs ?? Date.now(),
          ),
          blockSamples,
        ),
        0o644,
      );
      const userPath = join(dir, 'users.cdb');
      writeCdbStream(userPath, userEntries, 0o644);
      const configPath = join(dir, 'config.cdb');
      writeCdbStream(configPath, configEntries, 0o644);
      const result = await publishBundle(
        ctx,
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
      rmSync(dir, { force: true, recursive: true });
    }
  } finally {
    db.close();
  }
};

// The data-write audit log: every store write appends one line to
// /var/lib/admin-audit/data.log — '<isoLocal> <actor> <what>' — so who
// changed the business data is answerable even though the generated
// files carry no history. The actor is the sudo caller when the command
// ran under sudo, else the process user. No reader yet.
// the log is one event per line — a CR/LF smuggled inside a field
// would forge extra lines.
const stripNl = (s: string): string => {
  return s.replace(/[\r\n]/g, '');
};

export const appendDataAudit = (ctx: ServerContext, what: string): void => {
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const actor = stripNl(process.env.SUDO_USER || process.env.USER || 'unknown');
  const stamp = isoLocal(ctx.deps.nowMs ?? Date.now());
  appendFileSync(
    join(ctx.adminAuditDir, 'data.log'),
    `${stamp} ${actor} ${stripNl(what)}\n`,
  );
};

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
    // users.cdb + config.cdb ride every commit in one bundle
    // version — `unchanged` when the write didn't touch the record
    // inputs (e.g. a lists status update)
    await publishUsersConfigCdb(ctx, db);
    return value;
  } finally {
    db.close();
  }
};
