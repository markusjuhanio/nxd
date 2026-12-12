#!/usr/bin/env node
import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// deploy.ts — sync the repo clone to the server, validate, restart only
// what changed. Dir manifest entries delete files that left the repo,
// each moved to prev first; stale /opt/nxd/ symlinks not in
// server/links are removed; every pending removal prints before the
// (y/n) prompt; and --itemize-changes catches mode-only diffs too.
// A checked-out commit without server/deploy.ts re-execs its
// dns/deploy.ts; that file exists only inside old commits. The deploy
// link points at the deployed copy /opt/nxd/dns/deploy.ts (its own
// manifest file row), not this clone path: the entry point must
// exist in every checkout state, including a parked old rollback.
// The merged post-actions are written to /var/lib/nxd-deploy/pending
// before the copy loop — a mid-copy stop or a failed action leaves it
// for the next deploy, which lists it, reruns it and the links step,
// then deletes the file.
// Split: deploy-scan.ts holds manifest/links parsing, the change scan
// and the read-side phases; deploy-apply.ts the apply phases; this
// file is the orchestrator.
import type { CommandStreams } from '../core/runtime/cli.ts';
import type { ServerContext } from '../core/runtime/context.ts';

import { isMainModule, runEntry } from '../core/runtime/cli.ts';
import { ExecError, exitCodeForChildResult } from '../core/runtime/exec.ts';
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
  REEXEC_ENV_KEY,
  reexecCheckout,
  scanChanges,
} from './deploy-scan.ts';

const verifyRepoDir = (repoDir: string, io: CommandStreams): boolean => {
  try {
    if (statSync(repoDir).isDirectory()) {
      return true;
    }
    io.stderr.write(`repo path is not a directory: ${repoDir}\n`);
    return false;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    io.stderr.write(`repo directory unavailable (${repoDir}): ${message}\n`);
    return false;
  }
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: CommandStreams,
): Promise<number> => {
  const mode = args[0] ?? 'apply';
  const prevDir = join(ctx.deployStateDir, 'prev');
  const lastPath = join(ctx.deployStateDir, 'last');
  const pendingPath = join(ctx.deployStateDir, 'pending');
  // non-status modes hold a pid lock for the whole run; the re-exec'd
  // child skips it because the parent already holds it while awaiting
  // the child
  const isReexec = Boolean(process.env[REEXEC_ENV_KEY]);
  let releaseLock: (() => void) | undefined;
  try {
    mkdirSync(ctx.deployStateDir, { recursive: true });
    if (mode !== 'status' && !isReexec) {
      releaseLock = await acquireFileLock(
        ctx,
        join(ctx.deployStateDir, 'deploy.lock'),
        { busy: 'another deploy is running', waitMs: 1000 },
      );
    }

    if (!verifyRepoDir(ctx.repoDir, io)) {
      return 1;
    }

    const fetchCode = await fetchAndCheckout(ctx, io, mode);
    if (fetchCode !== null) {
      return fetchCode;
    }

    const reexecCode = await reexecCheckout(ctx, io, args, mode, isReexec);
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
      io.stdout.write('cancelled\n');
      return 0;
    }

    const preflightCode = await preflight(ctx, io, scan.changedRows);
    if (preflightCode !== null) {
      return preflightCode;
    }

    snapshotPrev(prevDir);

    const actions = recordPendingActions(
      pendingPath,
      scan.changedRows,
      pending.lines,
    );

    const copied = await copyChanges(ctx, io, scan.changedRows, prevDir);
    if (typeof copied === 'number') {
      return copied;
    }

    const gateCode = await linterGate(
      ctx,
      io,
      prevDir,
      copied.added,
      scan.changedRows,
    );
    if (gateCode !== null) {
      return gateCode;
    }

    const actionsCode = await runPostActions(
      ctx,
      io,
      actions,
      prevDir,
      copied.added,
    );
    if (actionsCode !== null) {
      return actionsCode;
    }

    applyLinks(io, scan.linkChanges, scan.stale);
    dropPendingRecord(pendingPath);
    recordDeploy(ctx, io, lastPath, headId, scan.changedRows.length);
    return 0;
  } catch (err) {
    if (err instanceof ExecError) {
      // a command that failed without allowFail ends the deploy with
      // that command's exit status
      return exitCodeForChildResult(err);
    }
    throw err;
  } finally {
    releaseLock?.();
  }
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
