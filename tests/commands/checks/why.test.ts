// Tests for commands/checks/why.ts — output/exit through runMain;
// getWhy's typed data is in tests/core/checks/why.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { PiFetch, PiResponse } from '../../../core/pihole/api.ts';
import type { SpawnHandler } from '../../helpers.ts';

import { main } from '../../../commands/checks/why.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  digHandler,
  errText,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

// why.sh:26-28 — the two group queries share the pihole-FTL argv; the SQL
// tail tells them apart (cg.group_id rows vs the group_concat name).
const whyPihole =
  (gids: string, gnames: string): SpawnHandler =>
  (argv) => {
    const sql = argv.at(-1) ?? '';
    // group_concat first: the gid query's join also contains cg.group_id
    if (sql.includes('group_concat')) {
      return { stdout: `${gnames}\n` };
    }
    if (sql.includes('cg.group_id')) {
      return { stdout: `${gids}\n` };
    }
    return { stdout: '' };
  };

// why.sh:31-45 — /auth login, /search/<dom> payload, /auth DELETE.
const whyPi = (search: unknown): PiFetch => {
  const piRes = (data: unknown): PiResponse => ({
    json: () => Promise.resolve(data),
    ok: true,
    status: 200,
  });
  return (url, init) => {
    if (url.endsWith('/auth') && init?.method === 'POST') {
      return Promise.resolve(piRes({ session: { sid: 's1' } }));
    }
    if (url.includes('/search/')) {
      return Promise.resolve(piRes(search));
    }
    return Promise.resolve(piRes({}));
  };
};

const WHY_SEARCH = {
  search: {
    domains: [
      {
        domain: 'doubleclick.net',
        enabled: true,
        groups: [1],
        kind: 'exact',
        type: 'deny',
      },
      {
        domain: 'allow.example',
        enabled: true,
        groups: [9],
        kind: 'exact',
        type: 'allow',
      },
      {
        domain: 'off.example',
        enabled: false,
        groups: [1],
        kind: 'exact',
        type: 'deny',
      },
    ],
    gravity: [
      {
        address: 'https://bl.example/list.txt',
        enabled: true,
        groups: [1],
        type: 'block',
      },
      {
        address: 'https://al.example/x',
        enabled: true,
        groups: [1],
        type: 'allow',
      },
    ],
  },
};

// %-10s label rows like why.sh:65-74
const wrow = (label: string, value: string): string =>
  `  ${label.padEnd(10)} · ${value}\n`;

void test('why usage and validation errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(errText(err), 'usage: why <user> <profile> <domain>\n');
  assert.equal(await runMain(main, ctx, ['a1x_liisa', '', 'x.com'], io), 1);
  assert.equal(
    errText(err),
    'usage: why <user> <profile> <domain>\nusage: why <user> <profile> <domain>\n',
  );
  // invalid profile name
  const r2 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'BAD!', 'x.com'], r2.io),
    1,
  );
  assert.equal(errText(r2.err), 'invalid name: BAD!\n');
  // invalid domain
  const r3 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'not a domain'], r3.io),
    1,
  );
  assert.equal(errText(r3.err), 'invalid domain: not a domain\n');
  // no profile row for the pair
  const r4 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'nosuch', 'example.com'], r4.io),
    1,
  );
  assert.equal(errText(r4.err), 'profile not found: a1x_liisa/nosuch\n');
  assert.equal(outText(r4.out), '');
});

void test('why bad ECS address', async () => {
  const { ctx } = fixtureCtx({
    // canonical row so fixtureCtx parses it into the store (b3-2)
    usersLua:
      'return {\n  { user="a1x_liisa", profile="default", dl="d", path="/p", sni="s", ecs="not-an-ip", acct="a1x" },\n}\n',
  });
  const { err, io } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'example.com'], io),
    1,
  );
  assert.equal(errText(err), 'bad ECS address for a1x_liisa/default\n');
});

void test('why blocked answer with own deny + lists', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.dig]: digHandler({ 'example.com A': '0.0.0.0\n' }),
    [bin.piholeFtl]: whyPihole('1', 'Family'),
  });
  ctx.runner = runner;
  ctx.piFetch = whyPi(WHY_SEARCH);
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'example.com'], io),
    0,
  );
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    'why a1x_liisa/default example.com\n' +
      wrow('group', 'Family') +
      wrow('own allow', '-') +
      wrow('own deny', 'exact doubleclick.net') +
      wrow('lists', 'list.txt') +
      wrow('list allow', 'x') +
      wrow('safesearch', '-') +
      wrow('answer', '0.0.0.0 (blocked)') +
      wrow('reason', 'own deny rule'),
  );
});

void test('why kids SafeSearch answer', async () => {
  const { ctx } = fixtureCtx({
    safesearchLua: 'return { ips = { "146.75.32.157", "216.58.214.174" } }\n',
  });
  const { runner } = makeRunner({
    [bin.dig]: digHandler({ 'example.com A': '146.75.32.157\n' }),
    [bin.piholeFtl]: whyPihole('1', 'Family'),
  });
  ctx.runner = runner;
  ctx.piFetch = whyPi(WHY_SEARCH);
  const { io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'kids', 'example.com'], io),
    0,
  );
  const text = outText(out);
  assert.ok(text.includes(wrow('safesearch', 'yes (answered by dnsdist)')));
  assert.ok(text.includes(wrow('answer', '146.75.32.157')));
  assert.ok(text.includes(wrow('reason', 'SafeSearch')));
});

void test('why no answer and API login failure', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.dig]: digHandler({ 'example.com A': '' }),
    [bin.piholeFtl]: whyPihole('', ''), // no client row → Default group
  });
  ctx.runner = runner;
  ctx.piFetch = whyPi(WHY_SEARCH);
  const { io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'example.com'], io),
    0,
  );
  const text = outText(out);
  assert.ok(text.includes(wrow('group', 'Default')));
  assert.ok(text.includes(wrow('answer', 'no answer')));
  assert.ok(
    text.includes('no address (name does not exist, or the query failed)'),
  );

  // /auth returns no sid → 'Pi-hole API login failed' propagates like set -e
  ctx.piFetch = () =>
    Promise.resolve({ json: () => Promise.resolve({}), ok: true, status: 200 });
  const r2 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'example.com'], r2.io),
    1,
  );
  assert.match(errText(r2.err), /Pi-hole API login failed/);
});
