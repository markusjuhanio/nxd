#!/usr/bin/env node
// wg-psk.ts — WireGuard shared-key inventory, rotation, verification and
// rollback; command logic lives in core/system/wireguard.ts.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { formatAge } from '../../core/pure/format.ts';
import {
  confirmOrCancel,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';
import { NxdError } from '../../core/runtime/errors.ts';
import {
  formatInventoryLine,
  inventoryPreSharedKeys,
  resolvePreSharedKeyPeer,
  rollbackPreSharedKey,
  rotatePreSharedKey,
  verifyPreSharedKey,
  wireGuardPreSharedKeyUsage,
} from '../../core/system/wireguard.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const action = args[0] ?? '';
  const ref = args[1] ?? '';

  if (action === 'inventory' && args.length === 1) {
    const result = await inventoryPreSharedKeys(ctx);
    const nowSec = Math.floor(
      (ctx.dependencies.nowMilliseconds ?? Date.now()) / 1000,
    );
    for (const row of result.rows) {
      io.stdout.write(`${formatInventoryLine(row, nowSec)}\n`);
    }
    return result.ok ? 0 : 1;
  }

  if (
    (action === 'rotate' || action === 'verify' || action === 'rollback') &&
    args.length === 2 &&
    ref !== ''
  ) {
    if (action === 'verify') {
      const result = await verifyPreSharedKey(ctx, ref);
      io.stdout.write(
        `verify ${result.ipAddress}: ok · handshake ${formatAge(result.ageSeconds)}\n`,
      );
      return 0;
    }

    const peer = resolvePreSharedKeyPeer(ctx, ref);
    const prompt =
      action === 'rotate'
        ? `rotate PSK for ${peer.name}? this breaks the VPN tunnel until the device gets the new config (y/n) `
        : `roll back PSK for ${peer.name}? this breaks the VPN tunnel again (y/n) `;
    if (!(await confirmOrCancel(io, prompt))) {
      return 1;
    }

    if (action === 'rotate') {
      const result = await rotatePreSharedKey(ctx, peer.name);
      io.stdout.write(`PSK rotated for ${peer.name}\n`);
      io.stdout.write(`client config: ${result.clientPath}\n`);
      io.stdout.write(`rollback copy: ${result.backupDir}\n`);
      return 0;
    }

    const result = await rollbackPreSharedKey(ctx, peer.name);
    io.stdout.write(`PSK rolled back for ${peer.name}\n`);
    io.stdout.write(`client config: ${result.clientPath}\n`);
    return 0;
  }

  throw new NxdError('usage', wireGuardPreSharedKeyUsage);
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
