#!/usr/bin/env node
// show-partners.ts — prints the partners and their member accounts
// from core/partners/partners.ts. With an id argument it prints one
// partner; without args it prints all of them.
import type { PartnerSummary } from '../../core/partners/partners.ts';
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getPartner, listPartners } from '../../core/partners/partners.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';
import { isFile } from '../../core/runtime/fsx.ts';

const partnerLines = (partner: PartnerSummary): string => {
  let out = `${partner.id} — ${partner.name}\n`;
  out += `  contact: ${partner.contact}\n`;
  out += `  accounts: ${partner.accounts.length === 0 ? 'none' : partner.accounts.join(' ')}\n`;
  return out;
};

export const main = (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): number => {
  if (args.length > 0) {
    io.stdout.write(partnerLines(getPartner(ctx, args[0] ?? '')));
    return 0;
  }

  // a missing store file means no partners yet
  if (!isFile(ctx.dataDb)) {
    io.stdout.write('no partners\n');
    return 0;
  }

  const partners = listPartners(ctx);
  if (partners.length === 0) {
    io.stdout.write('no partners\n');
    return 0;
  }
  io.stdout.write(partners.map(partnerLines).join(''));
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
