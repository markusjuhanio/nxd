#!/usr/bin/env node
// own-domains-import.ts — rebuild the store's own_domains table from
// gravity.db (roadmap 2b stage A task A2). No args is a dry run: the
// classification runs and only the report prints — nothing is written.
// `apply` replaces own_domains in one audited writeStore transaction —
// safe to re-run since Pi-hole is the live truth and a failed
// dual-write resyncs here. Admin rules flatten to 'service' rows with
// their comments kept as the reason; the dry-run report lists each
// service rule's current Pi-hole groups so the flattening can be
// reviewed first.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { readOwnImport } from '../../core/pihole/own-import.ts';
import { ownDomainShown } from '../../core/pure/validate.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { replaceOwnDomainRows } from '../../core/store/db.ts';
import { writeStore } from '../../core/store/publish.ts';

const USAGE = 'usage: own-domains-import [apply]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  if (args.length > 1 || (args.length === 1 && args[0] !== 'apply')) {
    throw new NxdError('usage', USAGE);
  }
  const apply = args[0] === 'apply';
  const r = await readOwnImport(ctx);
  const byLevel = { account: 0, profile: 0, service: 0, user: 0 };
  for (const row of r.rows) {
    byLevel[row.level]++;
  }
  io.out.write(
    `own_domains: ${r.rows.length} rows (account ${byLevel.account}, ` +
      `profile ${byLevel.profile}, service ${byLevel.service}, user ${byLevel.user})\n`,
  );
  io.out.write(`service rules: ${r.service.length}\n`);
  if (r.service.length === 0) {
    io.out.write('  none\n');
  } else {
    for (const s of r.service) {
      const comment = s.comment === '' ? '-' : s.comment;
      io.out.write(
        `  ${s.action} ${ownDomainShown(s.kind, s.name)} — ${comment} ` +
          `[${s.groups.join(', ')}]\n`,
      );
    }
  }
  const sk = r.skipped;
  io.out.write(
    `skipped: ${sk.disabled + sk.invalid + sk.noncanonical + sk.ungrouped} ` +
      `(disabled ${sk.disabled}, invalid ${sk.invalid}, ` +
      `noncanonical ${sk.noncanonical}, ungrouped ${sk.ungrouped})\n`,
  );
  const nt = r.notes;
  io.out.write(
    `notes: ${nt.foreignComment + nt.mismatch + nt.ownComment + nt.unknownTarget} ` +
      `(foreign-comment ${nt.foreignComment}, mismatch ${nt.mismatch}, ` +
      `own-comment ${nt.ownComment}, unknown-target ${nt.unknownTarget})\n`,
  );
  if (!apply) {
    io.out.write(
      "dry run — nothing written; run 'own-domains-import apply' to write\n",
    );
    return 0;
  }
  await writeStore(
    ctx,
    (db) => {
      replaceOwnDomainRows(db, r.rows);
      return undefined;
    },
    { audit: 'own-domains-import apply', files: [] },
  );
  io.out.write(`database: ${ctx.dataDb}\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
