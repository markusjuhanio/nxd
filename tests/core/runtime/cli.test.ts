// Tests for core/runtime/cli.ts — isMainModule and the runMain error map.
import assert from 'node:assert/strict';
import { constants } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { isMainModule, runMain } from '../../../core/runtime/cli.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import { makeCtx, makeIo, stderrText, stdoutText } from '../../helpers.ts';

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
// branch via errText's String(err) — pinned in errors.test.ts.)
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
