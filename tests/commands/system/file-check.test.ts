// Tests for commands/system/file-check.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main as fileCheckMain } from '../../../commands/system/file-check.ts';
import { formatLocalIsoDateTime } from '../../../core/pure/format.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  awkHandler,
  findHandler,
  FIXTURE_NOW,
  makeCtx,
  makeIo,
  makeRunner,
  programPaths,
  stderrText,
  stdoutText,
  xargsHandler,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('file-check no baseline', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [programPaths.awk]: awkHandler,
    [programPaths.find]: findHandler,
    [programPaths.xargs]: xargsHandler,
  });
  ctx.dependencies.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(fileCheckMain, ctx, [], io), 1);
  assert.equal(stdoutText(out), '');
  assert.equal(stderrText(err), 'no baseline yet. run: file-check accept\n');
});

void test('file-check accept/check/diff cycle', async () => {
  const { ctx } = makeCtx({}, NOW);
  const fc = ctx.fileCheckPaths[0];
  mkdirSync(join(fc, 'sub'), { recursive: true });
  writeFileSync(join(fc, 'a.txt'), 'hello\n');
  writeFileSync(join(fc, 'sub', 'b.txt'), 'world\n');
  symlinkSync('a.txt', join(fc, 'link'));
  const { runner } = makeRunner({
    [programPaths.awk]: awkHandler,
    [programPaths.find]: findHandler,
    [programPaths.xargs]: xargsHandler,
  });
  ctx.dependencies.runner = runner;

  // accept → files.base with sorted "path\thash" + "path\tlink:target"
  const io1 = makeIo();
  assert.equal(await fileCheckMain(ctx, ['accept'], io1.io), 0);
  assert.equal(stdoutText(io1.out), 'baseline saved: 3 entries\n');
  const h = (s: string) => createHash('sha256').update(s).digest('hex');
  const expected = [
    `${join(fc, 'a.txt')}\t${h('hello\n')}`,
    `${join(fc, 'link')}\tlink:a.txt`,
    `${join(fc, 'sub', 'b.txt')}\t${h('world\n')}`,
  ]
    .sort()
    .map((l) => `${l}\n`)
    .join('');
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'files.base'), 'utf8'),
    expected,
  );

  // unchanged → Files · OK
  const io2 = makeIo();
  assert.equal(await fileCheckMain(ctx, [], io2.io), 0);
  assert.equal(stdoutText(io2.out), 'Files · OK\n');

  // one change → report + files.log + files.reported
  writeFileSync(join(fc, 'a.txt'), 'hello!\n');
  const io3 = makeIo();
  assert.equal(await fileCheckMain(ctx, [], io3.io), 0);
  const changedLine = `changed ${join(fc, 'a.txt')}`;
  assert.equal(stdoutText(io3.out), `Files · 1 changed\n  ${changedLine}\n`);
  const log = readFileSync(join(ctx.adminAuditDir, 'files.log'), 'utf8');
  assert.equal(log, `${formatLocalIsoDateTime(NOW)} ${changedLine}\n`);
  const sum = createHash('sha256').update(`${changedLine}\n`).digest('hex');
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'files.reported'), 'utf8'),
    `${sum}  -\n`,
  );

  // identical change-set → reported hash matches → log NOT appended again
  const io4 = makeIo();
  assert.equal(await fileCheckMain(ctx, [], io4.io), 0);
  assert.equal(stdoutText(io4.out), `Files · 1 changed\n  ${changedLine}\n`);
  assert.equal(readFileSync(join(ctx.adminAuditDir, 'files.log'), 'utf8'), log);

  // added + changed + removed in one run, rows sorted
  writeFileSync(join(fc, 'sub', 'b.txt'), 'WORLD\n');
  writeFileSync(join(fc, 'c.txt'), 'new\n');
  unlinkSync(join(fc, 'link'));
  const io5 = makeIo();
  assert.equal(await fileCheckMain(ctx, [], io5.io), 0);
  assert.equal(
    stdoutText(io5.out),
    'Files · 4 changed\n' +
      `  added ${join(fc, 'c.txt')}\n` +
      `  changed ${join(fc, 'a.txt')}\n` +
      `  changed ${join(fc, 'sub', 'b.txt')}\n` +
      `  removed ${join(fc, 'link')}\n`,
  );
});
