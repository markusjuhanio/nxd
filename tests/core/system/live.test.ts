// Tests for core/system/live.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { live } from '../../../core/system/live.ts';
import { fixtureCtx, makeIo, outText } from '../../helpers.ts';

void test('live arg validation', async () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(await live(ctx, ['3'], io), 1);
  assert.equal(await live(ctx, ['abc'], io), 1);
  assert.equal(
    outText(out),
    'usage: live [seconds, min 5]\nusage: live [seconds, min 5]\n',
  );
});
