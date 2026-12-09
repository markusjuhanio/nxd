#!/usr/bin/env node
// del-partner.ts — confirm, then delete a partner
// (core/partners/lifecycle.ts deletePartner). The existence and
// still-has-accounts checks run before the prompt; the core
// re-checks.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { deletePartner } from '../../core/partners/lifecycle.ts';
import { getPartner } from '../../core/partners/partners.ts';
import { isValidPartnerId } from '../../core/pure/validate.ts';
import {
  confirmOrCancel,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';

const USAGE = 'usage: del-partner <partner>';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  // the usage, name, existence and has-accounts checks run before
  // the confirm prompt; deletePartner re-runs them in the core
  const partnerId = args[0] ?? '';
  if (partnerId === '') {
    throw new NxdError('usage', USAGE);
  }
  if (!isValidPartnerId(partnerId)) {
    throw new NxdError('invalid', `invalid partner: ${partnerId}`);
  }
  const partner = getPartner(ctx, partnerId);
  if (partner.accounts.length > 0) {
    throw new NxdError(
      'conflict',
      `partner ${partnerId} still has accounts: ${partner.accounts.join(' ')}\n` +
        'reassign or delete them first with set-partner / del-account.',
    );
  }

  if (!(await confirmOrCancel(io, `delete partner ${partnerId}? (y/n) `))) {
    return 1;
  }

  await deletePartner(ctx, partnerId);
  io.stdout.write(`partner ${partnerId} deleted.\n`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
