// Tests for core/checks/why.ts — getWhy's typed data + NxdError kinds
// on the cdb bundle fixtures (output rows live in
// tests/commands/checks/why.test.ts). No Pi-hole handlers: the bundle
// decision comes from seeded current/*.cdb, the answer from the dig
// fake.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ServerContext } from '../../../core/runtime/context.ts';
import type { OwnDomainRow } from '../../../core/store/db.ts';

import { categoryMask } from '../../../core/cdb/records.ts';
import { getWhy } from '../../../core/checks/why.ts';
import { NxdError } from '../../../core/runtime/errors.ts';
import {
  bin,
  blkEntry,
  digHandler,
  fixtureCtx,
  makeRunner,
  ownRows,
  seedBundle,
} from '../../helpers.ts';

const ADS = categoryMask(['ads']);

const ownRow = (
  level: OwnDomainRow['level'],
  target: string,
  over: Partial<OwnDomainRow> = {},
): OwnDomainRow => ({
  action: 'deny',
  comment: '',
  kind: 'exact',
  level,
  name: 'doubleclick.net',
  target,
  ...over,
});

const digOnly = (ctx: ServerContext, answers: Record<string, string>) => {
  ctx.runner = makeRunner({
    [bin.dig]: digHandler(answers),
  }).runner;
};

void test('getWhy typed rows — blocklist decision', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx, { blocklist: [blkEntry('doubleclick.net', ADS)] });
  digOnly(ctx, { 'doubleclick.net A': '0.0.0.0\n' });
  const d = await getWhy(ctx, {
    domain: 'DoubleClick.NET.',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.usr, 'a1x_liisa'); // resolved from the short name
  assert.equal(d.prof, 'default');
  assert.equal(d.dom, 'doubleclick.net'); // lowercased, dot stripped
  assert.equal(d.categories, 'ads, threat'); // the profile's set
  assert.equal(d.lists, 'ads'); // categories containing the name
  assert.equal(d.ownAllow, '-');
  assert.equal(d.ownDeny, '-');
  assert.equal(d.safesearch, '-');
  assert.equal(d.answer, '0.0.0.0 (blocked)');
  assert.equal(d.reason, 'blocklist');
});

void test('getWhy — own deny beats the blocklist', async () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [ownRow('profile', 'a1x_liisa/default')]);
  seedBundle(ctx, { blocklist: [blkEntry('doubleclick.net', ADS)] });
  digOnly(ctx, { 'doubleclick.net A': '0.0.0.0\n' });
  const d = await getWhy(ctx, {
    domain: 'doubleclick.net',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.ownDeny, 'doubleclick.net');
  assert.equal(d.lists, 'ads'); // the name is still listed
  assert.equal(d.reason, 'own deny rule');
});

void test('getWhy — own allow beats deny and blocklist', async () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    // allow exact + deny regex on the same name: different kinds, so
    // both survive the generator's allow-wins merge into the record
    ownRow('profile', 'a1x_liisa/default', {
      action: 'allow',
      name: 'allow.example.com',
    }),
    ownRow('profile', 'a1x_liisa/default', {
      kind: 'regex',
      name: 'allow.example.com',
    }),
  ]);
  seedBundle(ctx, { blocklist: [blkEntry('allow.example.com', ADS)] });
  digOnly(ctx, { 'allow.example.com A': '192.0.2.1\n' });
  const d = await getWhy(ctx, {
    domain: 'allow.example.com',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.ownAllow, 'allow.example.com');
  assert.equal(d.ownDeny, '*.allow.example.com'); // both rules exist…
  assert.equal(d.lists, 'ads'); // …and the name is listed…
  assert.equal(d.answer, '192.0.2.1');
  assert.equal(d.reason, 'own allow rule'); // …allow still wins
});

void test('getWhy — allowed name', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  digOnly(ctx, { 'example.com A': '192.0.2.1\n' });
  const d = await getWhy(ctx, {
    domain: 'example.com',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.lists, '-');
  assert.equal(d.answer, '192.0.2.1');
  assert.equal(d.reason, 'allowed (no rule matches)');
});

void test('getWhy — kids SafeSearch answer', async () => {
  const { ctx } = fixtureCtx({
    // the canonical render — config.cdb's strict parser reads it back
    safesearchLua:
      'return {\n  ["forcesafesearch.google.com"] = "146.75.32.157",\n}\n',
  });
  seedBundle(ctx);
  digOnly(ctx, { 'www.google.com A': '146.75.32.157\n' });
  const d = await getWhy(ctx, {
    domain: 'www.google.com',
    profile: 'kids',
    user: 'liisa',
  });
  assert.equal(d.safesearch, 'yes (answered by dnsdist)');
  assert.equal(d.answer, '146.75.32.157');
  assert.equal(d.reason, 'SafeSearch');
});

void test('getWhy — no answer', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  digOnly(ctx, { 'example.com A': '' });
  const d = await getWhy(ctx, {
    domain: 'example.com',
    profile: 'default',
    user: 'liisa',
  });
  assert.equal(d.answer, 'no answer');
  assert.equal(
    d.reason,
    'no address (name does not exist, or the query failed)',
  );
});

void test('getWhy — missing bundle file is loud', async () => {
  const { ctx } = fixtureCtx();
  digOnly(ctx, {});
  await assert.rejects(
    getWhy(ctx, { domain: 'x.com', profile: 'default', user: 'liisa' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.match(e.message, /bundle file missing: .*users\.cdb/);
      return true;
    },
  );
});

void test('getWhy — profile missing from users.cdb is loud', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx, { users: [] });
  digOnly(ctx, {});
  await assert.rejects(
    getWhy(ctx, { domain: 'x.com', profile: 'default', user: 'liisa' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'profile not in users.cdb: a1x_liisa/default');
      return true;
    },
  );
});

void test('getWhy error kinds', async () => {
  const { ctx } = fixtureCtx();
  digOnly(ctx, {});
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
    getWhy(ctx, { domain: 'x.com', profile: 'default', user: 'liisa' }),
    // 'x.com' is fine; no bundle seeded → not-found, not the profile path
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      return true;
    },
  );
  await assert.rejects(
    getWhy(ctx, { domain: 'not a domain', profile: 'default', user: 'liisa' }),
    (e: unknown) => {
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'invalid');
      assert.equal(e.message, 'invalid domain: not a domain');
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
      // why has no user="…" check: an unknown user hits the row lookup
      // and reports the pair (resolveUser parity, not requireUser's
      // 'user not found').
      assert.ok(e instanceof NxdError);
      assert.equal(e.kind, 'not-found');
      assert.equal(e.message, 'profile not found: ghost/default');
      return true;
    },
  );
});
