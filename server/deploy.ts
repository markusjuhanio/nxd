#!/usr/bin/env node
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// deploy.ts — sync the repo clone to the server, validate, restart only what
// changed (ports deploy). S11 additions (owner-decided Q13/Q14):
// dir manifest entries delete files that left the repo — each moved to prev
// first — stale /opt/nxd/ symlinks not in server/links are removed, every
// pending removal prints before the (y/n) prompt, and --itemize-changes
// catches mode-only diffs the old %n check missed. A checked-out commit
// without server/deploy.ts re-execs its dns/deploy.ts — the pre-S14
// rollback path; that file exists only inside old commits. The deploy
// link points at the deployed copy
// /opt/nxd/dns/deploy.ts (its own manifest file row), not this clone path:
// the entry point must exist in every checkout state, including a parked
// old rollback. 4d D4: the merged post-actions are written to
// /var/lib/nxd-deploy/pending before the copy loop — a mid-copy stop or a
// failed action leaves it for the next deploy, which lists it, reruns it
// and the links step, then deletes the file.
// Split: deploy-scan.ts holds manifest/links parsing, the change scan and
// the read-side phases; deploy-apply.ts the apply phases; this file is
// the orchestrator.
import type { Io } from '../core/runtime/cli.ts';
import type { ServerContext } from '../core/runtime/context.ts';

import { isMainModule, runEntry } from '../core/runtime/cli.ts';
import { execCode, ExecError } from '../core/runtime/exec.ts';
import { acquireFileLock } from '../core/runtime/fsx.ts';
import {
  applyLinks,
  copyChanges,
  dropPendingRecord,
  linterGate,
  preflight,
  recordDeploy,
  recordPendingActions,
  runPostActions,
  snapshotPrev,
} from './deploy-apply.ts';
import {
  confirmApply,
  fetchAndCheckout,
  inSyncExit,
  loadManifestLinks,
  printDiff,
  printStatusHeader,
  readPending,
  reexecCheckout,
  scanChanges,
} from './deploy-scan.ts';

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  const mode = args[0] ?? 'apply';
  const prevDir = join(ctx.deployStateDir, 'prev');
  const lastPath = join(ctx.deployStateDir, 'last');
  const pendingPath = join(ctx.deployStateDir, 'pending');
  // 4e S2 — non-status modes hold a pid lock for the whole run; the
  // re-exec'd child skips it because the parent keeps it across the
  // child it awaits below
  let releaseLock: (() => void) | undefined;
  try {
    mkdirSync(ctx.deployStateDir, { recursive: true });
    if (mode !== 'status' && !process.env.NXD_DEPLOY_REEXEC) {
      releaseLock = await acquireFileLock(
        ctx,
        join(ctx.deployStateDir, 'deploy.lock'),
        { busy: 'another deploy is running', waitMs: 1000 },
      );
    }
    try {
      process.chdir(ctx.repoDir);
    } catch (err) {
      // `cd || exit 1` still printed the cd diagnostic
      io.err.write(`${(err as Error).message}\n`);
      return 1;
    }

    const fetchCode = await fetchAndCheckout(ctx, io, mode);
    if (fetchCode !== null) {
      return fetchCode;
    }

    const reexecCode = await reexecCheckout(ctx, io, args, mode);
    if (reexecCode !== null) {
      return reexecCode;
    }

    const headId = await printStatusHeader(ctx, io, lastPath);

    const loaded = loadManifestLinks(ctx, io);
    if (typeof loaded === 'number') {
      return loaded;
    }

    const scan = await scanChanges(ctx, loaded.manifestRows, loaded.linkRows);
    const pending = readPending(pendingPath);

    const syncCode = inSyncExit(io, scan, pending, mode, lastPath, headId);
    if (syncCode !== null) {
      return syncCode;
    }

    printDiff(io, scan, pending);
    if (mode === 'status' || mode === 'dry-run') {
      return 0;
    }

    if (!(await confirmApply(io))) {
      io.out.write('cancelled\n');
      return 0;
    }

    const preflightCode = await preflight(ctx, io, scan.ch);
    if (preflightCode !== null) {
      return preflightCode;
    }

    snapshotPrev(prevDir);
    const { acts, touched } = recordPendingActions(
      pendingPath,
      scan.ch,
      pending.lines,
    );

    const copied = await copyChanges(ctx, io, scan.ch, prevDir);
    if (typeof copied === 'number') {
      return copied;
    }

    const gateCode = await linterGate(ctx, io, prevDir, copied.added, touched);
    if (gateCode !== null) {
      return gateCode;
    }

    const actionsCode = await runPostActions(
      ctx,
      io,
      acts,
      prevDir,
      copied.added,
    );
    if (actionsCode !== null) {
      return actionsCode;
    }

    applyLinks(io, scan.linkChanges, scan.stale);
    dropPendingRecord(pendingPath);
    recordDeploy(ctx, io, lastPath, headId, scan.ch.length);
    return 0;
  } catch (err) {
    if (err instanceof ExecError) {
      // set -e parity for the unguarded calls (install, cp -p, systemctl):
      // exit with the failed command's status
      return execCode(err);
    }
    throw err;
  } finally {
    releaseLock?.();
  }
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
