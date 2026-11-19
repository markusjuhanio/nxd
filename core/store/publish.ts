// core/store/publish.ts — the write path: render the three dnsdist data
// files from the store, validate each by strict re-parse + record
// compare (renderChecked — all three validated before anything is
// written), then replace only the files whose bytes changed. Existing
// files keep owner/mode via atomicRewrite; a missing file is created
// 640 root:_dnsdist via installAs like the other dnsdist data writers.
// Per-file statuses are returned for the command to print.
import type { DatabaseSync } from 'node:sqlite';

import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import type { ServerContext } from '../runtime/context.ts';

import { installAs } from '../dnsdist/dnsdist.ts';
import { atomicRewrite, readIfExists } from '../runtime/fsx.ts';
import { loadStoreRows } from './db.ts';
import { renderChecked } from './render.ts';

export interface PublishedFile {
  file: string;
  status: 'created' | 'identical' | 'written';
}

export const publishStoreFiles = async (
  ctx: ServerContext,
  db: DatabaseSync,
): Promise<PublishedFile[]> => {
  const rendered = renderChecked(loadStoreRows(db));
  const targets: { file: string; path: string; text: string }[] = [
    { file: 'users.lua', path: ctx.usersLua, text: rendered.usersLua },
    { file: 'limits.lua', path: ctx.limitsLua, text: rendered.limitsLua },
    { file: 'debug.lua', path: ctx.debugLua, text: rendered.debugLua },
  ];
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
