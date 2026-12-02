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
  assert.equal(stderrText(noArgs.err), 'action not allowed\n');

  const extra = makeIo();
  assert.equal(await runMain(main, ctx, ['check', 'extra'], extra.io), 1);
  assert.equal(stderrText(extra.err), 'bad arguments\n');

  const unknown = makeIo();
  assert.equal(await runMain(main, ctx, ['bogus'], unknown.io), 1);
  assert.equal(stderrText(unknown.err), 'action not allowed\n');
});

void test('api-ctl getAccountById prints the account JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getAccountById', 'a1x'], io), 0);

  const data = JSON.parse(stdoutText(out)) as {
    account?: string;
    contact?: string;
    profileCount?: number;
    userCount?: number;
  };
  assert.equal(data.account, 'a1x');
  assert.equal(data.contact, 'a1x@example.com');
  assert.equal(data.profileCount, 3);
  assert.equal(data.userCount, 2);
  assert.equal(stderrText(err), '');
});

void test('api-ctl getAccountById propagates not-found as error JSON', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();

  assert.equal(await runMain(main, ctx, ['getAccountById', 'none'], io), 1);

  assert.deepEqual(JSON.parse(stdoutText(out)), {
    error: { kind: 'not-found', message: 'unknown account: none' },
  });
  assert.equal(stderrText(err), 'unknown account: none\n');
});
