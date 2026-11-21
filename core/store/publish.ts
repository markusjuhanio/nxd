// core/store/publish.ts — the write path: render the three dnsdist data
// files from the store, validate each by strict re-parse + record
// compare (renderChecked — all three validated before anything is
// written), then replace only the files whose bytes changed. Existing
// files keep owner/mode via atomicRewrite; a missing file is created
// 640 root:_dnsdist via installAs like the other dnsdist data writers.
// Per-file statuses are returned for the command to print.
// writeStore is the one entry point every store writer uses (roadmap
// 2b2): BEGIN IMMEDIATE transaction → commit → data.log audit line →
// scoped publish → close. The audit line lands even when the publish
// fails, so a committed write is never untracked. Since roadmap 2b A4
// every commit also refreshes the bundle's users.cdb — stage C1 makes
// it users.cdb + config.cdb together in one version (identical
// bytes → `unchanged`, no new version).
// renderedStoreFiles/storeFileDiffs are the read side of the same
// generated-file set: what the store would write and which files
// differ — the drift `check` warns on (roadmap 2 b3-3).
import type { DatabaseSync } from 'node:sqlite';

import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';
import type { RenderedFiles } from './render.ts';

import { installAs } from '../dnsdist/dnsdist.ts';
import { atomicRewrite, readIfExists } from '../runtime/fsx.ts';
import { publishUsersConfigCdb } from '../system/bundle-build.ts';
import { appendDataAudit } from './audit.ts';
import { loadStoreRows, openStore, readStore, withStore } from './db.ts';
import { renderChecked, renderStoreFiles } from './render.ts';

// The dnsdist-facing generated files a publish can be scoped to; the
// mapping table→file lives in the targets list below (Repo checklist —
// snapshot()'s ! -path exclusions and data-import's file list share it).
export type PublishFile = 'debug.lua' | 'limits.lua' | 'users.lua';

export interface PublishedFile {
  file: string;
  status: 'created' | 'identical' | 'written';
}

// file name ↔ ctx path ↔ rendered text — the set of store-generated
// data files, in publish order.
export const generatedTargets = (
  ctx: ServerContext,
  rendered: RenderedFiles,
): { file: PublishFile; path: string; text: string }[] => [
  { file: 'users.lua', path: ctx.usersLua, text: rendered.usersLua },
  { file: 'limits.lua', path: ctx.limitsLua, text: rendered.limitsLua },
  { file: 'debug.lua', path: ctx.debugLua, text: rendered.debugLua },
];

// The file texts the store would publish right now; null when the
// store is missing (readStore's missing-file = missing-store rule, so
// readers degrade to empty like a missing Lua file did). Pure render —
// no renderChecked validation: `check` reports drift, never fails on it.
export const renderedStoreFiles = (
  ctx: ServerContext,
): RenderedFiles | null => {
  return readStore(ctx.dataDb, (db) => renderStoreFiles(loadStoreRows(db)));
};

// The generated files whose bytes differ from what the store would
// write (missing counts as a diff) — check's lua-drift input.
export const storeFileDiffs = (
  ctx: ServerContext,
  rendered: RenderedFiles,
): PublishFile[] => {
  return generatedTargets(ctx, rendered)
    .filter((t) => readIfExists(t.path) !== t.text)
    .map((t) => t.file);
};

export const publishStoreFiles = async (
  ctx: ServerContext,
  db: DatabaseSync,
  opts?: { files?: readonly PublishFile[] },
): Promise<PublishedFile[]> => {
  const rendered = renderChecked(loadStoreRows(db));
  const all = generatedTargets(ctx, rendered);
  const wanted = opts?.files;
  const targets =
    wanted === undefined ? all : all.filter((t) => wanted.includes(t.file));
  const out: PublishedFile[] = [];
  for (const t of targets) {
    const cur = readIfExists(t.path);
    if (cur === t.text) {
      out.push({ file: t.file, status: 'identical' });
      continue;
    }
    if (cur === null) {
      const tmp = join(
        dirname(t.path),
        `.${basename(t.path)}.${randomBytes(6).toString('hex')}`,
      );
      writeFileSync(tmp, t.text);
      await installAs(ctx, tmp, t.path);
      out.push({ file: t.file, status: 'created' });
    } else {
      atomicRewrite(t.path, t.text);
      out.push({ file: t.file, status: 'written' });
    }
  }
  return out;
};

// One store write end to end: open → mutate inside BEGIN IMMEDIATE →
// audit → publish the listed files (default all three) → close.
// Returns the mutate value and the per-file publish statuses; a
// mutation failure rolls back before any audit or publish, a publish
// failure still leaves the audit line (the commit already happened).
export const writeStore = async <T>(
  ctx: ServerContext,
  mutate: (db: DatabaseSync) => T | Promise<T>,
  opts: { audit: string; files?: readonly PublishFile[] },
): Promise<{ published: PublishedFile[]; value: T }> => {
  const db = openStore(ctx.dataDb);
  try {
    const value = await withStore(db, mutate);
    appendDataAudit(ctx, opts.audit);
    const published = await publishStoreFiles(ctx, db, {
      files: opts.files,
    });
    // A4/C1: users.cdb + config.cdb ride every commit in one bundle
    // version — `unchanged` when the write didn't touch the record
    // inputs (e.g. a lists status update)
    await publishUsersConfigCdb(ctx, db);
    return { published, value };
  } finally {
    db.close();
  }
};
