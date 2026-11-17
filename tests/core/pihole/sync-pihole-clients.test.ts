// Tests for core/pihole/sync-pihole-clients.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { syncClients } from '../../../core/pihole/sync-pihole-clients.ts';
import {
  bin,
  errText,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
  piFake,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

// sync's own_db answers: the group lookup carries "not glob", the
// own_link_profile statement carries "changes()".
const syncRunner = (opts: { reloadCode?: number } = {}) => {
  const { calls, runner } = makeRunner({
    [bin.pihole]: () => ({ code: opts.reloadCode ?? 0 }),
    [PIHOL]: (argv) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('not glob')) {
        const m = /c\.ip='([^']+)'/.exec(sql);
        return { stdout: m?.[1] === '10.200.1.2' ? 'Kids\n' : '\n' };
      }
      if (sql.includes('changes()')) {
        return { stdout: '2\n' };
      }
      return { stdout: '' };
    },
  });
  return { calls, runner };
};

void test('sync-pihole-clients recreates rows per user', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = syncRunner();
  ctx.runner = runner;
  const { calls: piCalls, fetchFn } = piFake();
  const { err, io, out } = makeIo();
  assert.equal(await syncClients(ctx, [], io, fetchFn), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'named a1x_liisa/default (10.200.1.1)',
      'named a1x_liisa/kids (10.200.1.2)',
      'named a1x_matti/default (10.200.2.1)',
      'named b2y_anna/default (10.201.1.1)',
    ].join('\n') + '\n',
  );
  // POST /clients bodies: comment = user/profile, group resolved per ip
  const posts = piCalls.filter(
    (c) => c.url.endsWith('/clients') && c.init?.method === 'POST',
  );
  assert.equal(posts.length, 4);
  const bodies = posts.map(
    (c) =>
      JSON.parse(c.init?.body ?? '') as {
        comment: string;
        groups: number[];
      },
  );
  assert.deepEqual(
    bodies.map((b) => b.comment),
    [
      'a1x_liisa/default',
      'a1x_liisa/kids',
      'a1x_matti/default',
      'b2y_anna/default',
    ],
  );
  // kids ip keeps its filter group (id 7), the rest get Default (id 5)
  assert.deepEqual(
    bodies.map((b) => b.groups),
    [[5], [7], [5], [5]],
  );
  // one login + one logout for the whole run
  const auths = piCalls.filter((c) => c.url.endsWith('/auth'));
  assert.equal(auths.length, 2);
  assert.equal(auths[0]?.init?.method, 'POST');
  assert.equal(auths[1]?.init?.method, 'DELETE');
});

void test('sync-pihole-clients skips failed rows and continues', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = syncRunner();
  ctx.runner = runner;
  // POST /clients 500 → 'Pi-hole API error (HTTP 500)' on stderr, the
  // 'named' line skipped, the loop continues (no set -e)
  const { calls: piCalls, fetchFn } = piFake({ postStatus: 500 });
  const { err, io, out } = makeIo();
  assert.equal(await syncClients(ctx, [], io, fetchFn), 0);
  assert.equal(outText(out), '');
  assert.equal(errText(err), 'Pi-hole API error (HTTP 500)\n'.repeat(4));
  // own_link_profile still ran for every row (changes() queries)
  assert.ok(piCalls.length > 0);
  // reloadlists failure → its exit code is the script's status
  const { ctx: ctx2 } = fixtureCtx();
  const { runner: r2 } = syncRunner({ reloadCode: 3 });
  ctx2.runner = r2;
  const { io: i2 } = makeIo();
  const { fetchFn: f2 } = piFake();
  assert.equal(await syncClients(ctx2, [], i2, f2), 3);
});
