// Tests for commands/checks/check-details.ts — the report layout through
// runMain; getDetails' typed data is in tests/core/checks/details.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/checks/check-details.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { bin, fixtureCtx, makeIo, makeRunner, outText } from '../../helpers.ts';

void test('check-details section layout on degraded input', async () => {
  const { ctx } = fixtureCtx({
    usersLua:
      'return {\n  { user="a1x_liisa", profile="default", dl="d1", path="/dns-0123456789abcdef", sni="s1.example.com", ecs="10.200.1.1/32", acct="a1x" },\n}\n',
  });
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({ stdout: '' }),
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: () => ({ stdout: '' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = outText(out);
  assert.match(text, /^== \S+ \d{2}:\d{2} · /);
  for (const section of [
    'DOH ·',
    'DOT ·',
    'DNS · today',
    'VPN ·',
    'OTHER ·',
    'SECURITY ·',
    'UPKEEP ·',
    'MACHINE',
  ]) {
    assert.ok(text.includes(section), `missing ${section}`);
  }
});
