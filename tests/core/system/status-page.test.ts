// Tests for core/system/status-page.ts — the typed result,
// rejects and fs side effects; the command's exact output pins live in
// tests/commands/system/{build-public-page,public-page}.test.ts.

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { NxdError } from '../../../core/runtime/errors.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import {
  buildPublicPage,
  setPublicPage,
} from '../../../core/system/status-page.ts';
import {
  fixtureCtx,
  fixtureRows,
  installHandler,
  makeRunner,
  programPaths,
  pubCtx,
  seedStore,
} from '../../helpers.ts';

void test('buildPublicPage builds cards and tabs → {domain, live}', async () => {
  const { ctx, dir } = pubCtx();
  const r = await buildPublicPage(ctx, 'nxd', 'public');
  // the page URL is the root domain; the downloads stay on DOMAIN
  assert.deepEqual(r, { domain: 'example.org', live: false });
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
  // absolute download href on the service domain — the page itself
  // is served from the root domain
  assert.ok(
    html.includes(
      'href="https://example.com/p-eeeeeeeeeeeeeeee/nxd_doh.mobileconfig"',
    ),
  );
  // the DoH URL is built from the profile's SNI since roadmap 4f
  assert.ok(html.includes('https://eeeeeeeeeeeeeeee.example.com/dns-query'));
  assert.ok(html.includes('eeeeeeeeeeeeeeee.example.com'));
  // fonts copied to both build and live dirs, modes applied
  assert.equal(
    readFileSync(join(ctx.publicBuiltDir, 'fonts', 'f.woff2'), 'utf8'),
    'font',
  );
  assert.equal(
    readFileSync(join(dir, 'public-root', 'fonts', 'f.woff2'), 'utf8'),
    'font',
  );
  assert.equal(
    statSync(join(ctx.publicBuiltDir, 'index.html')).mode & 0o777,
    0o644,
  );
  assert.equal(statSync(ctx.publicBuiltDir).mode & 0o777, 0o755);
  assert.equal(statSync(dirname(ctx.publicIndex)).mode & 0o777, 0o755);
  // live update: publish, then rebuild → live:true, the page reinstalled
  const { calls, runner } = makeRunner({
    [programPaths.install]: installHandler,
  });
  ctx.dependencies.runner = runner;
  await setPublicPage(ctx, true);
  const r2 = await buildPublicPage(ctx, 'nxd', 'public');
  assert.deepEqual(r2, { domain: 'example.org', live: true });
  assert.equal(readFileSync(ctx.publicIndex, 'utf8'), html);
  assert.ok(
    calls.some(
      (c) =>
        c.argv[0] === programPaths.install && c.argv.at(-1) === ctx.publicIndex,
    ),
  );
});

void test('buildPublicPage rejects', async () => {
  const { ctx } = pubCtx();
  await assert.rejects(buildPublicPage(ctx, 'nxd', 'ghost'), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'not-found');
    assert.equal(e.message, 'user not found: nxd/ghost');
    return true;
  });
  // user with rows but none of the 4 card profiles — the store rows
  // decide since b3-2, so seed a work-only profile set
  const { ctx: ctx2 } = pubCtx();
  seedStore(
    ctx2,
    fixtureRows({
      profiles: [
        {
          acct: 'nxd',
          dl: 'p-0000000000000000',
          profile: 'work',
          sni: '0000000000000000.example.com',
          statsOff: false,
          threatlogOff: false,
          user: 'public',
        },
      ],
    }),
  );
  await assert.rejects(buildPublicPage(ctx2, 'nxd', 'public'), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'not-found');
    assert.equal(e.message, 'no profiles found for nxd/public');
    return true;
  });
  // no .woff2 fonts → deploy hint
  const { ctx: ctx3 } = pubCtx();
  unlinkSync(join(ctx3.publicFontsDir, 'f.woff2'));
  await assert.rejects(buildPublicPage(ctx3, 'nxd', 'public'), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'failed');
    assert.equal(
      e.message,
      `no fonts in ${ctx3.publicFontsDir}, run deploy first`,
    );
    return true;
  });
  // missing template → cannot read (an empty page + "built" before)
  const { ctx: ctx4 } = pubCtx();
  unlinkSync(ctx4.publicPageTemplate);
  await assert.rejects(buildPublicPage(ctx4, 'nxd', 'public'), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'failed');
    assert.equal(e.message, `cannot read ${ctx4.publicPageTemplate}`);
    return true;
  });
  // a failed live install rejects ExecError (tolerated before)
  const { ctx: ctx5 } = pubCtx();
  mkdirSync(dirname(ctx5.publicIndex), { recursive: true });
  writeFileSync(ctx5.publicIndex, 'x');
  const { runner } = makeRunner({
    [programPaths.install]: () => ({ code: 1 }),
  });
  ctx5.dependencies.runner = runner;
  await assert.rejects(buildPublicPage(ctx5, 'nxd', 'public'), ExecError);
});

// a corrupt dl/sni row lands in index.html unescaped — the build
// fails loudly instead of writing a bad path or host into the page
void test('buildPublicPage bad dl or sni → invalid', async () => {
  for (const bad of [
    { dl: 'd1', sni: 'eeeeeeeeeeeeeeee.example.com' },
    { dl: 'p-eeeeeeeeeeeeeeee', sni: 's1.example.com' },
  ]) {
    const { ctx } = pubCtx();
    seedStore(
      ctx,
      fixtureRows({
        profiles: [
          {
            acct: 'nxd',
            dl: bad.dl,
            profile: 'default',
            sni: bad.sni,
            statsOff: false,
            threatlogOff: false,
            user: 'public',
          },
        ],
      }),
    );
    await assert.rejects(
      buildPublicPage(ctx, 'nxd', 'public'),
      (e: unknown) => {
        assert.ok(e instanceof NxdError);
        assert.equal(e.kind, 'invalid');
        assert.equal(e.message, 'bad dl or sni for nxd/public/default');
        return true;
      },
    );
  }
});

void test('setPublicPage on installs the page, off removes it', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(ctx.publicBuiltDir, { recursive: true });
  writeFileSync(join(ctx.publicBuiltDir, 'index.html'), '<html>built</html>\n');
  const { runner } = makeRunner({ [programPaths.install]: installHandler });
  ctx.dependencies.runner = runner;
  // 'on' without a built page fails first
  const { ctx: ctx2 } = fixtureCtx();
  await assert.rejects(setPublicPage(ctx2, true), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'failed');
    assert.equal(e.message, 'build the page first: build-public-page');
    return true;
  });
  const on = await setPublicPage(ctx, true);
  assert.deepEqual(on, { domain: 'example.org' });
  const live = ctx.publicIndex;
  assert.equal(readFileSync(live, 'utf8'), '<html>built</html>\n');
  assert.equal(statSync(live).mode & 0o777, 0o644);
  assert.equal(statSync(dirname(live)).mode & 0o777, 0o755);
  const off = await setPublicPage(ctx, false);
  assert.deepEqual(off, { domain: 'example.org' });
  assert.equal(existsSync(live), false);
});

void test('setPublicPage off rejects on a real rm failure', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  mkdirSync(ctx.publicIndex); // index.html a directory → rm fails
  await assert.rejects(setPublicPage(ctx, false), (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'failed');
    assert.equal(
      e.message,
      `rm: cannot remove '${ctx.publicIndex}': Is a directory`,
    );
    return true;
  });
});
