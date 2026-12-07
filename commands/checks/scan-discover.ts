#!/usr/bin/env node
// scan-discover.ts — run the background discovery sources on demand
// (hourly via cron in normal operation). Prints one summary line per
// source; exit is non-zero only when every selected source failed.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';
import type { DiscoverySource } from '../../core/scamwatch/discovery.ts';

import { padRight } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  DISCOVERY_SOURCES,
  runDiscovery,
} from '../../core/scamwatch/discovery.ts';
import { runJob } from '../../core/system/jobs.ts';

const USAGE = 'usage: scan-discover [ct|traficom|phishtank]';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // args are validated before runJob so a manual typo never writes an
  // ERR record for the scheduled job
  let sources: readonly DiscoverySource[] = DISCOVERY_SOURCES;
  if (args.length === 1) {
    if (!(DISCOVERY_SOURCES as readonly string[]).includes(args[0])) {
      throw new NxdError('usage', USAGE);
    }
    sources = [args[0] as DiscoverySource];
  } else if (args.length !== 0) {
    throw new NxdError('usage', USAGE);
  }
  return runJob(ctx, 'scan-discover', async () => {
    const result = await runDiscovery(ctx, sources);
    io.stdout.write('scan-discover\n');
    for (const s of result.sources) {
      const label = padRight(s.source, 12);
      if (s.skipped) {
        io.stdout.write(`  ${label}· skipped\n`);
        continue;
      }
      if (s.error !== '') {
        io.stdout.write(`  ${label}· failed\n`);
        io.stdout.write(`  ${padRight('detail', 12)}· ${s.error}\n`);
        continue;
      }
      const kindParts = ['queue-full', 'backoff', 'noBrand', 'official']
        .filter((k) => (s.results[k] ?? 0) > 0)
        .map((k) => `${k} ${s.results[k]}`)
        .join(' · ');
      io.stdout.write(
        `  ${label}· ok · raw ${s.raw} · matched ${s.matched} · ` +
          `queued ${s.submitted} · seen ${s.results['seen'] ?? 0} · ` +
          `flags ${s.flagged} · invalid ${s.invalid}` +
          (kindParts === '' ? '' : ` · ${kindParts}`) +
          '\n',
      );
    }
    if (result.sources.every((s) => s.error !== '')) {
      throw new NxdError('failed', 'every selected discovery source failed');
    }
    return 0;
  });
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
