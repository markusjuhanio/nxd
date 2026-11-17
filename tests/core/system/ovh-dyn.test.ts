// Tests for core/system/ovh-dyn.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { Runner } from '../../../core/runtime/exec.ts';
import type { DynFetch } from '../../../core/system/ovh-dyn.ts';

import { updateDynHost } from '../../../core/system/ovh-dyn.ts';
import {
  bin,
  errText,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

// ovh-dyn.sh:4 fixture; the Basic auth value is base64("login:password")
const OVH_ENV = 'DYNHOST_LOGIN=testlogin\nDYNHOST_PASSWORD=testpass\n';
const OVH_AUTH = `Basic ${Buffer.from('testlogin:testpass').toString('base64')}`;
const OVH_URL =
  'https://www.ovh.com/nic/update?system=dyndns&hostname=dns.nxd.fi';

type OvhnInit = NonNullable<Parameters<DynFetch>[1]>;
interface OvhnCall {
  init: OvhnInit;
  url: string;
}

// fake DynFetch: records (url, init) calls, returns `body` as the response
// text or throws `err` when it is an Error
const ovhFetch = (
  result: string | Error,
): {
  calls: OvhnCall[];
  fetchFn: DynFetch;
} => {
  const calls: OvhnCall[] = [];
  const fetchFn: DynFetch = (url, init) => {
    calls.push({ init: init ?? {}, url });
    if (result instanceof Error) {
      return Promise.reject(result);
    }
    return Promise.resolve({ text: () => Promise.resolve(result) });
  };
  return { calls, fetchFn };
};

void test('ovh-dyn good: journal + tty ok line', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { calls: fetchCalls, fetchFn } = ovhFetch('good 192.0.2.1\n');
  const { calls, runner } = makeRunner({ [bin.logger]: () => ({}) });
  ctx.runner = runner;
  const { io, out } = makeIo(true);
  // ovh-dyn.sh:14,21 — good* → logger the response; tty → ok line
  assert.equal(await updateDynHost(ctx, io, fetchFn), 0);
  assert.equal(outText(out), 'ovh dynhost ok: good 192.0.2.1\n');
  assert.equal(readFileSync(ctx.ovhDynLog, 'utf8'), 'good 192.0.2.1\n');
  assert.deepEqual(
    calls.map((c) => c.argv),
    [[bin.logger, '-t', 'ovh-dyn', 'good 192.0.2.1']],
  );
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, OVH_URL);
  assert.equal(fetchCalls[0].init.headers?.authorization, OVH_AUTH);
  assert.equal(fetchCalls[0].init.redirect, 'manual');
  assert.ok(fetchCalls[0].init.signal !== undefined);
});

void test('ovh-dyn nochg: no journal, ok line on tty', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('nochg 192.0.2.1\n');
  const { calls, runner } = makeRunner({});
  ctx.runner = runner;
  const { io, out } = makeIo(true);
  // ovh-dyn.sh:13 — nochg* → nothing journaled
  assert.equal(await updateDynHost(ctx, io, fetchFn), 0);
  assert.equal(outText(out), 'ovh dynhost ok: nochg 192.0.2.1\n');
  assert.equal(readFileSync(ctx.ovhDynLog, 'utf8'), 'nochg 192.0.2.1\n');
  assert.equal(calls.length, 0);
});

void test('ovh-dyn non-tty prints nothing', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('good 192.0.2.1\n');
  const { runner } = makeRunner({ [bin.logger]: () => ({}) });
  ctx.runner = runner;
  const { io, out } = makeIo(); // tty=false — like cron
  // ovh-dyn.sh:21 — [ -t 1 ] gates the ok line
  assert.equal(await updateDynHost(ctx, io, fetchFn), 0);
  assert.equal(outText(out), '');
});

void test('ovh-dyn failure: response + probes to journal', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('badauth\n');
  const { calls, runner } = makeRunner({
    [bin.getent]: () => ({ stdout: '' }),
    [bin.ip]: () => ({
      stdout: 'default via 192.0.2.1 dev eth0\n192.0.2.0/24 dev eth0\n',
    }),
    [bin.logger]: () => ({}),
    [bin.ping]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // ovh-dyn.sh:16-17 — GW from ip route, three probes, one journal line
  assert.equal(await updateDynHost(ctx, io, fetchFn), 1);
  assert.equal(errText(err), 'ovh dynhost failed: badauth\n');
  assert.equal(outText(out), '');
  assert.equal(readFileSync(ctx.ovhDynLog, 'utf8'), 'badauth\n');
  assert.deepEqual(
    calls.map((c) => c.argv),
    [
      [bin.ip, 'route'],
      [bin.ping, '-c1', '-W3', '192.0.2.1'],
      [bin.ping, '-c1', '-W3', '1.1.1.1'],
      [bin.getent, 'hosts', 'www.ovh.com'],
      [
        bin.logger,
        '-t',
        'ovh-dyn',
        'badauth · fetch ok · router ok · internet ok · dns ok',
      ],
    ],
  );
});

void test('ovh-dyn probe failures and empty GW', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('');
  const { calls, runner } = makeRunner({
    [bin.getent]: () => ({ code: 2 }),
    [bin.ip]: () => ({ stdout: '' }), // no default route → GW ''
    [bin.logger]: () => ({}),
    [bin.ping]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { io } = makeIo();
  assert.equal(await updateDynHost(ctx, io, fetchFn), 1);
  // empty RES → log is a bare newline, journal head is 'no response'
  assert.equal(readFileSync(ctx.ovhDynLog, 'utf8'), '\n');
  // GW '' → ping gets an empty argument like bash's `ping ... ""`
  assert.deepEqual(calls[1]?.argv, [bin.ping, '-c1', '-W3', '']);
  assert.equal(
    calls.at(-1)?.argv[3],
    'no response · fetch ok · router fail · internet fail · dns fail',
  );
});

void test('ovh-dyn fetch throw → fetch tag in journal', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { calls, runner } = makeRunner({
    [bin.getent]: () => ({}),
    [bin.ip]: () => ({ stdout: 'default via 192.0.2.1 dev eth0\n' }),
    [bin.logger]: () => ({}),
    [bin.ping]: () => ({}),
  });
  ctx.runner = runner;
  const { io } = makeIo();
  const timeout = new Error('The operation timed out');
  timeout.name = 'TimeoutError';
  assert.equal(await updateDynHost(ctx, io, ovhFetch(timeout).fetchFn), 1);
  assert.equal(
    calls.at(-1)?.argv[3],
    'no response · fetch timeout · router ok · internet ok · dns ok',
  );
  const refused = new Error('fetch failed');
  refused.cause = { code: 'ECONNREFUSED' };
  assert.equal(await updateDynHost(ctx, io, ovhFetch(refused).fetchFn), 1);
  assert.equal(
    calls.at(-1)?.argv[3],
    'no response · fetch ECONNREFUSED · router ok · internet ok · dns ok',
  );
});

void test('ovh-dyn strips trailing newlines like $( )', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('good 1.2.3.4\n\n');
  const { runner } = makeRunner({ [bin.logger]: () => ({}) });
  ctx.runner = runner;
  const { io, out } = makeIo(true);
  assert.equal(await updateDynHost(ctx, io, fetchFn), 0);
  assert.equal(readFileSync(ctx.ovhDynLog, 'utf8'), 'good 1.2.3.4\n');
  assert.equal(outText(out), 'ovh dynhost ok: good 1.2.3.4\n');
});

void test('ovh-dyn missing env file → empty credentials', async () => {
  const { ctx } = makeCtx(); // no ovhDynhostEnv preset → file absent
  const { calls, fetchFn } = ovhFetch('nochg 192.0.2.1\n');
  const { runner } = makeRunner({});
  ctx.runner = runner;
  const { io } = makeIo();
  // ovh-dyn.sh:4 — bash's failed `.` leaves the vars unset → ':' creds
  assert.equal(await updateDynHost(ctx, io, fetchFn), 0);
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].init.headers?.authorization,
    `Basic ${Buffer.from(':').toString('base64')}`,
  );
});

void test('ovh-dyn logger spawn failure is ignored', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('good 192.0.2.1\n');
  const spawnFail: Runner = {
    spawn: () => {
      throw new Error('spawn failed');
    },
  };
  ctx.runner = spawnFail;
  const { io, out } = makeIo(true);
  // ovh-dyn.sh:14 — the logger call is unchecked; its failure changes
  // nothing
  assert.equal(await updateDynHost(ctx, io, fetchFn), 0);
  assert.equal(outText(out), 'ovh dynhost ok: good 192.0.2.1\n');
});
