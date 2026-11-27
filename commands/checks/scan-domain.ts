#!/usr/bin/env node
// scan-domain.ts — scan one bare domain through Devin and print the local
// verdict. The command only writes review evidence; the owner still copies
// approved entries into nxd-scamwatch.txt, commits and deploys them.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { scanDomain } from '../../core/checks/scam-scan.ts';
import { padRight } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: scan-domain <domain>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  if (args.length !== 1 || args[0] === '') {
    throw new NxdError('usage', USAGE);
  }
  const result = await scanDomain(ctx, args[0]);
  const row = (label: string, value: string) => {
    io.out.write(`  ${padRight(label, 10)} · ${value}\n`);
  };
  io.out.write(`scan-domain ${result.domain}\n`);
  row('verdict', result.evaluation.verdict);
  row('reason', result.evaluation.reason);
  row('outcome', result.output.outcome);
  row('confidence', result.output.confidence);
  row('acus', result.acusConsumed === null ? '-' : String(result.acusConsumed));
  row('cost', result.onDemandUsage === null ? '-' : `$${result.onDemandUsage}`);
  row('brand', result.evaluation.brandKey ?? '-');
  row('evidence', result.evidenceText || '-');
  row('json', result.jsonPath);
  row('review', result.reviewPath);
  if (result.evaluation.proposedLines.length > 0) {
    io.out.write('proposed entry:\n');
    for (const line of result.evaluation.proposedLines) {
      io.out.write(`${line}\n`);
    }
    io.out.write(
      'copy approved lines into core/lists/custom/nxd-scamwatch.txt\n',
    );
  }
  io.out.write('nothing was blocked yet\n');
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
