// Tests for commands/checks/why.ts — output/exit through runMain on
// the cdb bundle fixtures (getWhy's typed data is in
// tests/core/checks/domain.test.ts). No Pi-hole handlers at all.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/checks/why.ts';
import { categoryMask } from '../../../core/cdb/records.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  blkEntry,
  digHandler,
  fixtureCtx,
  makeIo,
  makeRunner,
  ownRows,
  seedBundle,
  seedSafesearchRows,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const ADS = categoryMask(['ads']);

// %-10s label rows like the other checks commands
const wrow = (label: string, value: string): string =>
  `  ${label.padEnd(10)} · ${value}\n`;

void test('why usage and validation errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  assert.equal(stderrText(err), 'usage: why <user> <profile> <domain>\n');
  assert.equal(await runMain(main, ctx, ['a1x_liisa', '', 'x.com'], io), 1);
  assert.equal(
    stderrText(err),
    'usage: why <user> <profile> <domain>\nusage: why <user> <profile> <domain>\n',
  );
  // invalid profile name
  const r2 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'BAD!', 'x.com'], r2.io),
    1,
  );
  assert.equal(stderrText(r2.err), 'invalid name: BAD!\n');
  // invalid domain
  const r3 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'not a domain'], r3.io),
    1,
  );
  assert.equal(stderrText(r3.err), 'invalid domain: not a domain\n');
  // no profile row for the pair
  const r4 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'nosuch', 'example.com'], r4.io),
    1,
  );
  assert.equal(stderrText(r4.err), 'profile not found: a1x_liisa/nosuch\n');
  assert.equal(stdoutText(r4.out), '');
});

void test('why missing bundle and missing record', async () => {
  const { ctx } = fixtureCtx();
  ctx.runner = makeRunner({ [bin.dig]: digHandler({}) }).runner;
  // no bundle seeded → the users.cdb read reports not-found
  const r1 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'example.com'], r1.io),
    1,
  );
  assert.match(stderrText(r1.err), /bundle file missing: .*users\.cdb/);
  // an empty users.cdb → the profile's record is missing
  seedBundle(ctx, { users: [] });
  const r2 = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'example.com'], r2.io),
    1,
  );
  assert.equal(
    stderrText(r2.err),
    'profile not in users.cdb: a1x_liisa/default\n',
  );
});

void test('why blocked answer with own deny + lists', async () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    {
      action: 'deny',
      comment: '',
      kind: 'exact',
      level: 'profile',
      name: 'doubleclick.net',
      target: 'a1x_liisa/default',
    },
  ]);
  seedBundle(ctx, { blocklist: [blkEntry('doubleclick.net', ADS)] });
  ctx.runner = makeRunner({
    [bin.dig]: digHandler({ 'doubleclick.net A': '0.0.0.0\n' }),
  }).runner;
  const { err, io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'doubleclick.net'], io),
    0,
  );
  assert.equal(stderrText(err), '');
  assert.equal(
    stdoutText(out),
    'why a1x_liisa/default doubleclick.net\n' +
      wrow('categories', 'ads, threat') +
      wrow('own allow', '-') +
      wrow('own deny', 'doubleclick.net') +
      wrow('lists', 'ads') +
      wrow('safesearch', '-') +
      wrow('answer', '0.0.0.0 (blocked)') +
      wrow('reason', 'own deny rule'),
  );
});

void test('why kids SafeSearch answer', async () => {
  const { ctx } = fixtureCtx();
  // the stored addresses the kids check matches the live answer against
  seedSafesearchRows(ctx, [
    {
      ips: '146.75.32.157,216.58.214.174',
      target: 'forcesafesearch.google.com',
    },
  ]);
  seedBundle(ctx);
  ctx.runner = makeRunner({
    [bin.dig]: digHandler({ 'www.google.com A': '146.75.32.157\n' }),
  }).runner;
  const { io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'kids', 'www.google.com'], io),
    0,
  );
  const text = stdoutText(out);
  assert.ok(text.includes(wrow('safesearch', 'yes (answered by dnsdist)')));
  assert.ok(text.includes(wrow('answer', '146.75.32.157')));
  assert.ok(text.includes(wrow('reason', 'SafeSearch')));
});

void test('why no answer', async () => {
  const { ctx } = fixtureCtx();
  seedBundle(ctx);
  ctx.runner = makeRunner({
    [bin.dig]: digHandler({ 'example.com A': '' }),
  }).runner;
  const { io, out } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['a1x_liisa', 'default', 'example.com'], io),
    0,
  );
  const text = stdoutText(out);
  assert.ok(text.includes(wrow('categories', 'ads, threat')));
  assert.ok(text.includes(wrow('lists', '-')));
  assert.ok(text.includes(wrow('answer', 'no answer')));
  assert.ok(
    text.includes('no address (name does not exist, or the query failed)'),
  );
});
