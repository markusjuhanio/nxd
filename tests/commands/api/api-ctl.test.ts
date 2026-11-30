import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/api/api-ctl.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  fixtureCtx,
  makeIo,
  makeRunner,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

void test('api-ctl check prints JSON', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.systemctl]: (argv) =>
      argv.includes('rsyslog') ? { stdout: 'active\n' } : { stdout: '' },
  });
  ctx.deps.runner = runner;
  ctx.deps.updateFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
      ok: true,
    });
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['check'], io), 0);

  const text = stdoutText(out);
  assert.ok(text.endsWith('\n'));
  const data = JSON.parse(text) as {
    servicesDown?: unknown;
    warn?: unknown;
  };
  assert.ok(Array.isArray(data.servicesDown));
  assert.ok(Array.isArray(data.warn));
  assert.equal(stderrText(err), '');
});

void test('api-ctl rejects bad arguments', async () => {
  const { ctx } = fixtureCtx();

  const noArgs = makeIo();
  assert.equal(await runMain(main, ctx, [], noArgs.io), 1);
  assert.equal(stderrText(noArgs.err), 'usage: api-ctl <action>\n');

  const extra = makeIo();
  assert.equal(await runMain(main, ctx, ['check', 'extra'], extra.io), 1);
  assert.equal(stderrText(extra.err), 'usage: api-ctl <action>\n');

  const unknown = makeIo();
  assert.equal(await runMain(main, ctx, ['bogus'], unknown.io), 1);
  assert.equal(stderrText(unknown.err), 'action not allowed\n');
});
