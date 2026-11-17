// Tests for core/system/build-public-page.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { buildPublicPage } from '../../../core/system/build-public-page.ts';
import { publicPage } from '../../../core/system/public-page.ts';
import { errText, fixtureCtx, makeIo, outText } from '../../helpers.ts';

// build-public-page.sh needs a fonts dir + template; users fixture gains
// nxd_public rows covering default+kids only.
const PUB_USERS = `return {
  { user="nxd_public", profile="default", dl="d1", path="/d1", sni="s1.example.com", ecs="", acct="pub" },
  { user="nxd_public", profile="kids", dl="d2", path="/d2", sni="s2.example.com", ecs="", acct="pub" },
}
`;
const PUB_CTX = () => {
  const t = fixtureCtx({ usersLua: PUB_USERS });
  mkdirSync(t.ctx.publicFontsDir, { recursive: true });
  writeFileSync(join(t.ctx.publicFontsDir, 'f.woff2'), 'font');
  writeFileSync(
    t.ctx.publicPageTemplate,
    'HEAD\n<nav>@@TABS@@</nav>\n<main>@@CARDS@@</main>\nTAIL\n',
  );
  return t;
};

void test('build-public-page builds cards and tabs', async () => {
  const { ctx, dir } = PUB_CTX();
  const { err, io, out } = makeIo();
  assert.equal(await buildPublicPage(ctx, [], io), 0);
  assert.equal(errText(err), '');
  assert.equal(outText(out), 'built. publish with: public-page on\n');
  const html = readFileSync(join(ctx.publicBuiltDir, 'index.html'), 'utf8');
  // tabs concatenated with NO separator inside the @@TABS@@ line
  assert.ok(
    html.includes('<nav><button type="button" role="tab" data-tab="default">'),
  );
  assert.ok(html.includes('data-tab="kids"'));
  assert.ok(!html.includes('@@TABS@@') && !html.includes('@@CARDS@@'));
  // cards for default+kids only, values substituted
  assert.ok(html.includes('<section class="card rec" id="p-default">'));
  assert.ok(html.includes('id="p-kids"'));
  assert.ok(!html.includes('id="p-ads"'));
  assert.ok(html.includes('/d1/nxd_doh.mobileconfig'));
  assert.ok(html.includes('https://example.com/d1'));
  assert.ok(html.includes('s1.example.com'));
  // fonts copied to both build and live dirs
  assert.equal(
    readFileSync(join(ctx.publicBuiltDir, 'fonts', 'f.woff2'), 'utf8'),
    'font',
  );
  assert.equal(
    readFileSync(join(dir, 'public-root', 'fonts', 'f.woff2'), 'utf8'),
    'font',
  );
  // live page not published → still the manual hint; a second run after
  // public-page on updates it live
  const { io: io2 } = makeIo();
  assert.equal(await publicPage(ctx, ['on'], io2), 0);
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await buildPublicPage(ctx, [], io3), 0);
  assert.equal(
    outText(out3),
    'built and updated the live page: https://example.com/\n',
  );
  assert.equal(readFileSync(ctx.publicIndex, 'utf8'), html);
});

void test('build-public-page errors', async () => {
  const { ctx } = PUB_CTX();
  const { err, io } = makeIo();
  assert.equal(await buildPublicPage(ctx, ['ghost'], io), 1);
  assert.equal(errText(err), 'user not found: ghost\n');
  // user with rows but none of the 4 card profiles
  const { ctx: ctx2 } = PUB_CTX();
  writeFileSync(
    ctx2.usersLua,
    'return {\n  { user="nxd_public", profile="work", dl="d1", path="/d1", sni="s.example.com", ecs="", acct="pub" },\n}\n',
  );
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await buildPublicPage(ctx2, [], io2), 1);
  assert.equal(errText(err2), 'no profiles found for nxd_public\n');
  // no .woff2 fonts → deploy hint
  const { ctx: ctx3 } = PUB_CTX();
  unlinkSync(join(ctx3.publicFontsDir, 'f.woff2'));
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await buildPublicPage(ctx3, [], io3), 1);
  assert.equal(
    errText(err3),
    `no fonts in ${ctx3.publicFontsDir}, run deploy first\n`,
  );
});
