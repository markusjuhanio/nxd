#!/usr/bin/env node
// bundle-compare.ts — the pre-stage-C gate (roadmap 2b): compares
// Pi-hole's real DNS answers against the CDB bundle's domainDecision
// on a sample of names from every list plus all own-domain rules.
// Prints coverage (bundle version, per-list sampling, profile ECS and
// Pi-hole groups), the totals and every disagreement, dig error and
// mirror-drift line. Exit 1 when differences, errors, drift or
// missing users.cdb records are non-zero — the stage-C switch waits
// for a clean run. Arg: names-per-list cap (default 150).
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
import type { CompareResult } from '../../core/system/bundle-compare.ts';

import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import { compareBundle } from '../../core/system/bundle-compare.ts';

const USAGE = 'usage: bundle-compare [names-per-list]';
const DEFAULT_PER_LIST = 150;
const MAX_PER_LIST = 10000;

const perListArg = (args: string[]): number => {
  if (args.length > 1) {
    throw new NxdError('usage', USAGE);
  }
  if (args.length === 0) {
    return DEFAULT_PER_LIST;
  }
  const s = args[0] ?? '';
  if (!/^[0-9]+$/.test(s)) {
    throw new NxdError('usage', USAGE);
  }
  const n = Number(s);
  if (n < 1 || n > MAX_PER_LIST) {
    throw new NxdError('usage', USAGE);
  }
  return n;
};

const printReport = (io: Io, r: CompareResult): void => {
  const c = r.counts;
  io.out.write(
    `bundle: ${r.bundleVersion === null ? '-' : `v${r.bundleVersion}`}\n`,
  );
  const missingFiles = r.lists.filter((l) => l.missing).length;
  io.out.write(
    `lists: ${r.lists.length} rows, ${c.listNames} names sampled, ` +
      `${missingFiles} missing files\n`,
  );
  for (const l of r.lists) {
    io.out.write(
      l.missing
        ? `  ${l.category} ${l.url}: missing file\n`
        : `  ${l.category} ${l.url}: ${l.sampled} of ${l.found} names\n`,
    );
  }
  io.out.write(
    `names: ${c.names} (${c.listNames} list + ${c.ownNames} own) — ` +
      'each as <name> and nxdcmp.<name>\n',
  );
  io.out.write(
    `profiles: ${c.profiles} compared, ${c.refused} refused, ` +
      `${c.missingRecords} without a users.cdb record\n`,
  );
  for (const p of r.profiles) {
    if (p.status === 'compared') {
      io.out.write(`  ${p.label} ecs ${p.ecs} groups ${p.groups}\n`);
    } else if (p.status === 'refused') {
      io.out.write(`  ${p.label} refused\n`);
    } else {
      io.out.write(`  ${p.label} missing users.cdb record\n`);
    }
  }
  io.out.write(`pairs: ${c.pairs}\n`);
  io.out.write(`blocked: ${c.blocked}\n`);
  io.out.write(`allowed: ${c.allowed}\n`);
  io.out.write(`differ: ${c.differ}\n`);
  io.out.write(`errors: ${c.errors}\n`);
  io.out.write(
    `drift: ${r.drift.total} (lists ${r.drift.lists}, ` +
      `own ${r.drift.own}, skipped ${r.drift.skipped})\n`,
  );
  for (const d of r.differs) {
    io.out.write(
      `differ ${d.profile} ${d.qname}: pihole ${d.pihole} · ` +
        `cdb ${d.cdb} · ${d.cdbDetail}\n`,
    );
  }
  for (const e of r.errors) {
    io.out.write(`error ${e.profile} ${e.qname}: ${e.detail}\n`);
  }
  if (c.errors > r.errors.length) {
    io.out.write(`… and ${c.errors - r.errors.length} more errors\n`);
  }
  for (const line of r.drift.examples) {
    io.out.write(`${line}\n`);
  }
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const r = await compareBundle(ctx, { perList: perListArg(args) });
  printReport(io, r);
  const bad =
    r.counts.differ +
    r.counts.errors +
    r.drift.total +
    r.counts.missingRecords +
    r.lists.filter((l) => l.missing).length;
  return bad === 0 ? 0 : 1;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
