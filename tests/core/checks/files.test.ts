// Tests for core/checks/files.ts diffFileSnapshots — the awk -F'\t' compare
// of each line (key = before first tab, value = between first
// and second tab or EOL, last duplicate wins, output | sort) — plus the
// typed runFileCheck result the file-check command renders.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { diffFileSnapshots, runFileCheck } from '../../../core/checks/files.ts';
import {
  awkHandler,
  findHandler,
  FIXTURE_NOW,
  makeCtx,
  makeRunner,
  programPaths,
  xargsHandler,
} from '../../helpers.ts';

void test('diffFileSnapshots added/changed/removed', () => {
  const base = '/a\th1\n/b\th2\n/c\th3\n';
  const now = '/a\th1\n/b\th2x\n/d\th4\n';
  // 'added d', 'changed b', 'removed c' — sorted like the bash | sort
  assert.deepEqual(diffFileSnapshots(base, now), [
    'added /d',
    'changed /b',
    'removed /c',
  ]);
});

void test('diffFileSnapshots tab edges and duplicates', () => {
  // a second tab ends the value early (awk $2 stops at the next FS)
  const base = '/k\tv1\tEXTRA\n';
  const now = '/k\tv1\tDIFFERENT\n';
  assert.deepEqual(diffFileSnapshots(base, now), []);
  // a line without a tab: key = whole line, value = ''
  assert.deepEqual(diffFileSnapshots('/x\n', '/x\ty\n'), ['changed /x']);
  // last duplicate wins (awk b[$1]=$2 / n[$1]=$2 overwrite)
  const dup = '/k\told\n/k\tnew\n';
  assert.deepEqual(diffFileSnapshots(dup, '/k\tnew\n'), []);
  // identical snapshots → no changes
  assert.deepEqual(diffFileSnapshots(base, base), []);
});

void test('runFileCheck typed result', async () => {
  const { ctx } = makeCtx({}, FIXTURE_NOW);
  const fc = ctx.fileCheckPaths[0];
  mkdirSync(fc, { recursive: true });
  writeFileSync(join(fc, 'a.txt'), 'hello\n');
  const { runner } = makeRunner({
    [programPaths.awk]: awkHandler,
    [programPaths.find]: findHandler,
    [programPaths.xargs]: xargsHandler,
  });
  ctx.dependencies.runner = runner;
  // no baseline → the only nonzero-exit kind
  const none = await runFileCheck(ctx, { accept: false });
  assert.equal(none.kind, 'no-baseline');
  assert.equal(none.text, 'no baseline yet. run: file-check accept\n');
  assert.equal(none.diagnostics, '');
  assert.equal(none.crash, null);
  // accept → baseline saved
  const acc = await runFileCheck(ctx, { accept: true });
  assert.equal(acc.kind, 'accept');
  assert.equal(acc.text, 'baseline saved: 1 entries\n');
  // unchanged → ok
  const ok = await runFileCheck(ctx, { accept: false });
  assert.equal(ok.kind, 'ok');
  assert.equal(ok.text, 'Files · OK\n');
  assert.deepEqual(ok.changes, []);
  // a drift → 'changed' with the sorted rows
  writeFileSync(join(fc, 'a.txt'), 'hello!\n');
  writeFileSync(join(fc, 'b.txt'), 'new\n');
  const ch = await runFileCheck(ctx, { accept: false });
  assert.equal(ch.kind, 'changed');
  assert.deepEqual(ch.changes, [
    `added ${join(fc, 'b.txt')}`,
    `changed ${join(fc, 'a.txt')}`,
  ]);
  assert.equal(
    ch.text,
    `Files · 2 changed\n  added ${join(fc, 'b.txt')}\n  changed ${join(fc, 'a.txt')}\n`,
  );
});

void test('snapshot watches every file under the roots', async () => {
  // C2-2 + roadmap 4d D2: the generated .lua data files are all gone —
  // nothing is excluded from the -type f watch set anymore; every file
  // under the roots is watched like any other
  const { ctx, dir } = makeCtx({}, FIXTURE_NOW);
  ctx.fileCheckPaths = [dir];
  writeFileSync(join(dir, 'watched.txt'), 'keep\n');
  const { runner } = makeRunner({
    [programPaths.awk]: awkHandler,
    [programPaths.find]: findHandler,
    [programPaths.xargs]: xargsHandler,
  });
  ctx.dependencies.runner = runner;
  const acc = await runFileCheck(ctx, { accept: true });
  assert.equal(acc.kind, 'accept');
  assert.equal(acc.text, 'baseline saved: 1 entries\n');
  const rows = readFileSync(join(ctx.adminAuditDir, 'files.base'), 'utf8')
    .split('\n')
    .filter(Boolean);
  assert.equal(rows.length, 1);
  assert.ok(rows.some((r) => r.startsWith(`${join(dir, 'watched.txt')}\t`)));
});
