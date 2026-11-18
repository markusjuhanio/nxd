// Tests for core/checks/why.ts — getWhy's typed data + NxdError kinds
// (output rows live in tests/commands/checks/why.test.ts).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { PiFetch, PiResponse } from '../../../core/pihole/api.ts';
import type { SpawnHandler } from '../../helpers.ts';

import { getWhy } from '../../../core/checks/why.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import { bin, digHandler, fixtureCtx, makeRunner } from '../../helpers.ts';

const whyPihole =
  (gids: string, gnames: string): SpawnHandler =>
  (argv) => {
    const sql = argv.at(-1) ?? '';
    if (sql.includes('group_concat')) {
      return { stdout: `${gnames}\n` };
    }
    if (sql.includes('cg.group_id')) {
      return { stdout: `${gids}\n` };
    }
    return { stdout: '' };
  };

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

void test('getWhy typed rows', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.dig]: digHandler({ 'example.com A': '0.0.0.0\n' }),
    [bin.piholeFtl]: whyPihole('1', 'Family'),
  });
  ctx.runner = runner;
  ctx.piFetch = whyPi({
    search: {
      domains: [
        {
          domain: 'doubleclick.net',
          enabled: true,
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
      ],
    },
  });
  const d = await getWhy(ctx, {
    domain: 'EXAMPLE.com.',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.usr, 'a1x_liisa'); // resolved from the short name
  assert.equal(d.prof, 'default');
  assert.equal(d.dom, 'example.com'); // lowercased, trailing dot stripped
  assert.equal(d.gnames, 'Family');
  assert.equal(d.ownDeny, 'exact doubleclick.net');
  assert.equal(d.ownAllow, '-');
  assert.equal(d.lists, 'list.txt');
  assert.equal(d.listAllow, '-');
  assert.equal(d.safesearch, '-');
  assert.equal(d.answer, '0.0.0.0 (blocked)');
  assert.equal(d.reason, 'own deny rule');
});

void test('getWhy error kinds', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.dig]: digHandler({}),
    [bin.piholeFtl]: whyPihole('', ''),
  });
  ctx.runner = runner;
  ctx.piFetch = whyPi({});
  await assert.rejects(
    getWhy(ctx, { domain: 'x.com', profile: 'BAD!', user: 'liisa' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'invalid');
      assert.equal(e.message, 'invalid name: BAD!');
      return true;
    },
  );
  await assert.rejects(
    getWhy(ctx, { domain: 'x.com', profile: 'nosuch', user: 'liisa' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'profile not found: a1x_liisa/nosuch');
      return true;
    },
  );
  await assert.rejects(
    getWhy(ctx, { domain: 'x.com', profile: 'default', user: 'ghost' }),
    (e: unknown) => {
      // why.sh has no user="…" check: an unknown user hits the row
      // lookup and reports the pair (resolveUser parity, not
      // requireUser's 'user not found').
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'profile not found: ghost/default');
      return true;
    },
  );
  await assert.rejects(
    getWhy(ctx, { domain: 'x.com', profile: 'BAD!', user: 'ghost' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.message, 'invalid name: BAD!');
      return true;
    },
  );
});
