// Tests for core/runtime/cli.ts — isMainModule and the runMain error map.
import assert from 'node:assert/strict';
import { constants } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  confirm,
  confirmOrCancel,
  createRowWriter,
  isMainModule,
  runMain,
} from '../../../core/runtime/cli.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import {
  inText,
  makeCtx,
  makeIo,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('isMainModule', () => {
  const argv1 = process.argv[1];
  try {
    process.argv[1] = join(process.cwd(), 'commands/users/usage.ts');
    assert.equal(
      isMainModule(
        new URL('../../../commands/users/usage.ts', import.meta.url).href,
      ),
      true,
    );
    assert.equal(
      isMainModule(
        new URL('../../../commands/users/show-users.ts', import.meta.url).href,
      ),
      false,
    );
    process.argv[1] = undefined as unknown as string;
    assert.equal(isMainModule(import.meta.url), false);
  } finally {
    process.argv[1] = argv1;
  }
});

// The one mapping every command goes through: returned codes pass
// through, NxdError and other throws → message on stderr + 1, a failed
// child (ExecError) → its own code. (A thrown non-Error reaches the same
// branch via errorText's String(err) — pinned in errors.test.ts.)
void test('runMain error mapping', async () => {
  const { ctx } = makeCtx();
  const ok = makeIo();
  assert.equal(await runMain(() => 7, ctx, [], ok.io), 7);
  assert.equal(stdoutText(ok.out), '');
  assert.equal(stderrText(ok.err), '');

  const nxd = makeIo();
  assert.equal(
    await runMain(
      () => {
        throw new NxdError('not-found', 'no profile owns 10.1.2.3');
      },
      ctx,
      [],
      nxd.io,
    ),
    1,
  );
  assert.equal(stderrText(nxd.err), 'no profile owns 10.1.2.3\n');

  const child = makeIo();
  assert.equal(
    await runMain(
      () => {
        throw new ExecError({ argv: ['child'], code: 3, signal: null });
      },
      ctx,
      [],
      child.io,
    ),
    3,
  );
  assert.equal(stderrText(child.err), 'child exited with code 3\n');

  const killed = makeIo();
  assert.equal(
    await runMain(
      () => {
        throw new ExecError({
          argv: ['child'],
          code: null,
          signal: 'SIGTERM',
        });
      },
      ctx,
      [],
      killed.io,
    ),
    128 + constants.signals.SIGTERM,
  );

  const boom = makeIo();
  assert.equal(
    await runMain(
      () => {
        throw new Error('boom');
      },
      ctx,
      [],
      boom.io,
    ),
    1,
  );
  assert.equal(stderrText(boom.err), 'boom\n');
});

// confirmOrCancel — the shared yes/no tail: 'yes' proceeds, 'no' writes
// 'cancelled', eof (empty input or a line without a newline) exits silently
void test('confirmOrCancel outcomes', async () => {
  const yes = makeIo();
  yes.io.stdin = inText('y\n');
  assert.equal(await confirmOrCancel(yes.io, 'proceed? '), true);
  assert.equal(stdoutText(yes.out), '');

  const no = makeIo();
  no.io.stdin = inText('n\n');
  assert.equal(await confirmOrCancel(no.io, 'proceed? '), false);
  assert.equal(stdoutText(no.out), 'cancelled\n');

  // empty stdin → eof → false, silent
  const eof = makeIo();
  eof.io.stdin = inText('');
  assert.equal(await confirmOrCancel(eof.io, 'proceed? '), false);
  assert.equal(stdoutText(eof.out), '');

  // a bare 'y' without newline is still eof → false, silent
  const partial = makeIo();
  partial.io.stdin = inText('y');
  assert.equal(await confirmOrCancel(partial.io, 'proceed? '), false);
  assert.equal(stdoutText(partial.out), '');
});

// confirm { eofPartial } — deploy's apply prompt: EOF keeps the
// partial line and the yes regex still runs, so 'eof' never returns
void test('confirm eofPartial outcomes', async () => {
  const yes = makeIo();
  yes.io.stdin = inText('y');
  assert.equal(await confirm(yes.io, 'apply? ', { eofPartial: true }), 'yes');

  const empty = makeIo();
  empty.io.stdin = inText('');
  assert.equal(await confirm(empty.io, 'apply? ', { eofPartial: true }), 'no');

  const near = makeIo();
  near.io.stdin = inText('ye');
  assert.equal(await confirm(near.io, 'apply? ', { eofPartial: true }), 'no');

  // without the option the same unterminated 'y' stays 'eof'
  const plain = makeIo();
  plain.io.stdin = inText('y');
  assert.equal(await confirm(plain.io, 'apply? '), 'eof');
});

// createRowWriter — the shared '  label · value' row: padRight to the width,
// a longer label passes through untruncated
void test('createRowWriter padding and overflow', () => {
  const { io, out } = makeIo();
  const row = createRowWriter(io, 10);
  row('Top', 'x');
  assert.equal(stdoutText(out), '  Top        · x\n');
  const wide = makeIo();
  const row2 = createRowWriter(wide.io, 4);
  row2('Pressure', 'y');
  assert.equal(stdoutText(wide.out), '  Pressure · y\n');
});
