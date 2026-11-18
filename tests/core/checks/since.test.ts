// Tests for core/checks/since.ts — check-since.inc read side, the
// shared kernel-journal fetch, and the reset writer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  checkSince,
  kernelJournal,
  resetCheckWindow,
  windowLabel,
} from '../../../core/checks/since.ts';
import { localHm, localYmdHms } from '../../../core/pure/format.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { makeCtx, makeRunner } from '../../helpers.ts';

// Local noon 2026-11-14 — safely inside every realistic timezone's day.
const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();

void test('checkSince', () => {
  const nowSec = Math.floor(NOW / 1000);
  // no reset file → 24 h ago
  const { ctx } = makeCtx({}, NOW);
  const s1 = checkSince(ctx, nowSec);
  assert.equal(s1.sinceSec, nowSec - 86400);
  // reset newer than 24 h ago wins
  const { ctx: ctx2 } = makeCtx({ checkReset: `${nowSec - 3600}\n` }, NOW);
  assert.equal(checkSince(ctx2, nowSec).sinceSec, nowSec - 3600);
  // older reset loses
  const { ctx: ctx3 } = makeCtx({ checkReset: `${nowSec - 90000}\n` }, NOW);
  assert.equal(checkSince(ctx3, nowSec).sinceSec, nowSec - 86400);
  // non-integer content is ignored like the bash 2>/dev/null test
  const { ctx: ctx4 } = makeCtx({ checkReset: 'garbage\n' }, NOW);
  assert.equal(checkSince(ctx4, nowSec).sinceSec, nowSec - 86400);
});

void test('kernelJournal — argv, line split, ExecError on failure', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { calls, runner } = makeRunner({
    [bin.journalctl]: () => ({ stdout: 'l1\nl2\n' }),
  });
  ctx.runner = runner;
  const since = checkSince(ctx, Math.floor(NOW / 1000));
  assert.deepEqual(await kernelJournal(ctx, since), ['l1', 'l2']);
  // argv: journalctl _TRANSPORT=kernel --since '<local Y-m-d H:M:S>'
  assert.deepEqual(calls[0]?.argv.slice(0, 2), [
    bin.journalctl,
    '_TRANSPORT=kernel',
  ]);
  assert.equal(calls[0]?.argv[2], '--since');
  assert.equal(calls[0]?.argv[3], localYmdHms(since.sinceSec * 1000));
  // a journalctl failure throws — callers decide their own tolerance
  const { ctx: ctx2 } = makeCtx({}, NOW);
  const { runner: r2 } = makeRunner({
    [bin.journalctl]: () => ({ code: 1, stderr: 'boom\n' }),
  });
  ctx2.runner = r2;
  await assert.rejects(kernelJournal(ctx2, since), ExecError);
});

void test('resetCheckWindow writes epoch; windowLabel matches', () => {
  const { ctx } = makeCtx({}, NOW);
  const nowSec = Math.floor(NOW / 1000);
  assert.equal(resetCheckWindow(ctx), nowSec);
  assert.equal(readFileSync(ctx.checkReset, 'utf8'), `${nowSec}\n`);
  // a reset 1h ago → 'since HH:MM'; a window at/over 24h → '24h'
  assert.equal(
    windowLabel(nowSec - 3600, nowSec),
    `since ${localHm((nowSec - 3600) * 1000)}`,
  );
  assert.equal(windowLabel(nowSec - 86400, nowSec), '24h');
});
