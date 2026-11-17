// Tests for core/system/public-page.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { publicPage } from '../../../core/system/public-page.ts';
import { errText, fixtureCtx, makeIo, outText } from '../../helpers.ts';

void test('public-page on/off', async () => {
  const { ctx, dir } = fixtureCtx();
  const builtDir = join(dir, 'public-built');
  mkdirSync(builtDir, { recursive: true });
  writeFileSync(join(builtDir, 'index.html'), '<html>built</html>\n');
  const { err, io } = makeIo();
  assert.equal(await publicPage(ctx, ['bogus'], io), 1);
  assert.equal(errText(err), 'usage: public-page on|off\n');
  // 'on' without a built page fails first
  const { ctx: ctx2 } = fixtureCtx();
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await publicPage(ctx2, ['on'], io2), 1);
  assert.equal(errText(err2), 'build the page first: build-public-page\n');
  // 'on' installs the built page 644 and chmods the dir 755
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await publicPage(ctx, ['on'], io3), 0);
  assert.equal(outText(out3), 'public page on: https://example.com/\n');
  const live = ctx.publicIndex;
  assert.equal(readFileSync(live, 'utf8'), '<html>built</html>\n');
  assert.equal(statSync(live).mode & 0o777, 0o644);
  assert.equal(statSync(dirname(live)).mode & 0o777, 0o755);
  // 'off' removes it
  const { io: io4, out: out4 } = makeIo();
  assert.equal(await publicPage(ctx, ['off'], io4), 0);
  assert.equal(
    outText(out4),
    'public page off: https://example.com/ now aborts\n',
  );
  assert.equal(existsSync(live), false);
});
