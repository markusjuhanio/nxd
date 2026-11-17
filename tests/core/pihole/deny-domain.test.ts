// Tests for core/pihole/deny-domain.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { denyDomain } from '../../../core/pihole/deny-domain.ts';
import {
  errText,
  fixtureCtx,
  inText,
  makeIo,
  outText,
  ownWriter,
} from '../../helpers.ts';

void test('deny-domain all levels, no confirm', async () => {
  const { ctx } = fixtureCtx();
  const { runner, txns } = ownWriter();
  ctx.runner = runner;
  // profile level — kids included, NO prompt for deny
  const { err, io, out } = makeIo();
  io.in = inText('n\n', true); // even a 'n' is never read
  assert.equal(
    await denyDomain(ctx, ['liisa', 'kids', 'blocked.example'], io),
    0,
  );
  assert.equal(outText(out), 'denied: blocked.example for a1x_liisa/kids\n');
  assert.equal(errText(err), '');
  assert.ok(txns[0]?.includes("'p_a1x_liisa_kids'"));
  assert.ok(txns[0]?.includes("SELECT 1, 'blocked.example', 1, 'own'"));
  assert.ok(txns[0]?.includes("c.ip IN ('10.200.1.2')"));
  // user level wildcard → regex type 3, ud_ group, all user ips
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await denyDomain(ctx, ['liisa', 'all', '*.bad.com'], io2), 0);
  assert.equal(
    outText(out2),
    'denied: *.bad.com for a1x_liisa (all profiles)\n',
  );
  assert.ok(txns[1]?.includes("'ud_a1x_liisa'"));
  assert.ok(txns[1]?.includes("SELECT 3, '(\\.|^)bad\\.com$', 1, 'own'"));
  assert.ok(txns[1]?.includes("c.ip IN ('10.200.1.1','10.200.1.2')"));
  // account level → ad_ group, all account ips
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await denyDomain(ctx, ['@a1x', 'acct.example'], io3), 0);
  assert.equal(outText(out3), 'denied: acct.example for @a1x\n');
  assert.ok(txns[2]?.includes("'ad_a1x'"));
  assert.ok(
    txns[2]?.includes("c.ip IN ('10.200.1.1','10.200.1.2','10.200.2.1')"),
  );
});
