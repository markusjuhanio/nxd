// Tests for core/checks/files.ts diffSnapshots — the awk -F'\t' compare
// of file-check.sh:25-27 (key = before first tab, value = between first
// and second tab or EOL, last duplicate wins, output | sort) — plus the
// typed checkFiles result the file-check command renders.
import assert from 'node:assert/strict';
import {
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { checkFiles, diffSnapshots } from '../../../core/checks/files.ts';
import {
  awkHandler,
  bin,
  findHandler,
  FIXTURE_NOW,
  makeCtx,
  makeRunner,
  xargsHandler,
} from '../../helpers.ts';

void test('diffSnapshots added/changed/removed', () => {
  const base = '/a\th1\n/b\th2\n/c\th3\n';
  const now = '/a\th1\n/b\th2x\n/d\th4\n';
  // 'added d', 'changed b', 'removed c' — sorted like the bash | sort
  assert.deepEqual(diffSnapshots(base, now), [
    'added /d',
    'changed /b',
    'removed /c',
  ]);
});

void test('diffSnapshots tab edges and duplicates', () => {
  // a second tab ends the value early (awk $2 stops at the next FS)
  const base = '/k\tv1\tEXTRA\n';
  const now = '/k\tv1\tDIFFERENT\n';
  assert.deepEqual(diffSnapshots(base, now), []);
  // a line without a tab: key = whole line, value = ''
  assert.deepEqual(diffSnapshots('/x\n', '/x\ty\n'), ['changed /x']);
  // last duplicate wins (awk b[$1]=$2 / n[$1]=$2 overwrite)
  const dup = '/k\told\n/k\tnew\n';
  assert.deepEqual(diffSnapshots(dup, '/k\tnew\n'), []);
  // identical snapshots → no changes
  assert.deepEqual(diffSnapshots(base, base), []);
});

void test('checkFiles typed result', async () => {
  const { ctx } = makeCtx({}, FIXTURE_NOW);
  const fc = ctx.fileCheckPaths[0];
  mkdirSync(fc, { recursive: true });
  writeFileSync(join(fc, 'a.txt'), 'hello\n');
  const { runner } = makeRunner({
    [bin.awk]: awkHandler,
    [bin.find]: findHandler,
    [bin.xargs]: xargsHandler,
  });
  ctx.runner = runner;
  // no baseline → the only nonzero-exit kind
  const none = await checkFiles(ctx, { accept: false });
  assert.equal(none.kind, 'no-baseline');
  assert.equal(none.text, 'no baseline yet. run: file-check accept\n');
  assert.equal(none.diagnostics, '');
  assert.equal(none.crash, null);
  // accept → baseline saved
  const acc = await checkFiles(ctx, { accept: true });
  assert.equal(acc.kind, 'accept');
  assert.equal(acc.text, 'baseline saved: 1 entries\n');
  // unchanged → ok
  const ok = await checkFiles(ctx, { accept: false });
  assert.equal(ok.kind, 'ok');
  assert.equal(ok.text, 'Files · OK\n');
  assert.deepEqual(ok.changes, []);
  // a drift → 'changed' with the sorted rows
  writeFileSync(join(fc, 'a.txt'), 'hello!\n');
  writeFileSync(join(fc, 'b.txt'), 'new\n');
  const ch = await checkFiles(ctx, { accept: false });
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

void test('snapshot excludes the store-generated data files', async () => {
  // roadmap 2 b3-3: the three store-generated data files leave the
  // -type f watch set; check's lua-drift verifies them instead
  const { ctx, dir } = makeCtx(
    { debugLua: 'd\n', limitsLua: 'l\n', usersLua: 'u\n' },
    FIXTURE_NOW,
  );
  ctx.fileCheckPaths = [dir];
  writeFileSync(join(dir, 'watched.txt'), 'keep\n');
  // a symlink AT a generated path is still recorded — only the
  // regular-file find excludes them
  rmSync(ctx.debugLua);
  symlinkSync('watched.txt', ctx.debugLua);
  const { runner } = makeRunner({
    [bin.awk]: awkHandler,
    [bin.find]: findHandler,
    [bin.xargs]: xargsHandler,
  });
  ctx.runner = runner;
  const acc = await checkFiles(ctx, { accept: true });
  assert.equal(acc.kind, 'accept');
  assert.equal(acc.text, 'baseline saved: 2 entries\n');
  const rows = readFileSync(join(ctx.adminAuditDir, 'files.base'), 'utf8')
    .split('\n')
    .filter(Boolean);
  assert.equal(rows.length, 2);
  assert.ok(rows.some((r) => r.startsWith(`${join(dir, 'watched.txt')}\t`)));
  assert.ok(rows.includes(`${ctx.debugLua}\tlink:watched.txt`));
  assert.ok(!rows.some((r) => r.startsWith(`${ctx.usersLua}\t`)));
  assert.ok(!rows.some((r) => r.startsWith(`${ctx.limitsLua}\t`)));
});
