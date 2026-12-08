// Tests for core/system/dyndns.ts — updateDynHost returns the labeled
// `<hostname> <response>` lines joined with ' · ' and throws NxdError
// when any target fails; the tty/exit-code pins live in
// tests/commands/system/ovh-dyn.test.ts.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { Runner } from '../../../core/runtime/exec.ts';
import type { DynamicDnsFetch } from '../../../core/system/dyndns.ts';

import { NxdError } from '../../../core/runtime/errors.ts';
import { updateDynHost } from '../../../core/system/dyndns.ts';
import { makeCtx, makeRunner, programPaths } from '../../helpers.ts';

// fixture; the Basic auth value is base64("login:password") — one
// DynHost login covers both hostnames
const OVH_ENV = 'DYNHOST_LOGIN=testlogin\nDYNHOST_PASSWORD=testpass\n';
const OVH_AUTH = `Basic ${Buffer.from('testlogin:testpass').toString('base64')}`;
const OVH_URL_DNS =
  'https://www.ovh.com/nic/update?system=dyndns&hostname=dns.nxd.fi';
const OVH_URL_ROOT =
  'https://www.ovh.com/nic/update?system=dyndns&hostname=nxd.fi';

type OvhnInit = NonNullable<Parameters<DynamicDnsFetch>[1]>;
interface OvhnCall {
  init: OvhnInit;
  url: string;
}

// fake DynamicDnsFetch: records (url, init) calls, returns `result` as the
// response text — a function picks per URL — or throws it when it is
// an Error
const ovhFetch = (
  result: string | Error | ((url: string) => string | Error),
): {
  calls: OvhnCall[];
  fetchFn: DynamicDnsFetch;
} => {
  const calls: OvhnCall[] = [];
  const fetchFn: DynamicDnsFetch = (url, init) => {
    calls.push({ init: init ?? {}, url });
    const r = typeof result === 'function' ? result(url) : result;
    if (r instanceof Error) {
      return Promise.reject(r);
    }
    return Promise.resolve({ text: () => Promise.resolve(r) });
  };
  return { calls, fetchFn };
};

const isDynFail = (message: string) => {
  return (e: unknown) => {
    assert.ok(e instanceof NxdError);
    assert.equal(e.kind, 'failed');
    assert.equal(e.message, message);
    return true;
  };
};

void test('ovh-dyn good: both targets, labeled log + journal', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { calls: fetchCalls, fetchFn } = ovhFetch('good 192.0.2.1\n');
  ctx.dependencies.dynamicDnsFetch = fetchFn;
  const { calls, runner } = makeRunner({ [programPaths.logger]: () => ({}) });
  ctx.dependencies.runner = runner;
  assert.equal(
    await updateDynHost(ctx),
    'dns.nxd.fi good 192.0.2.1 · nxd.fi good 192.0.2.1',
  );
  assert.equal(
    readFileSync(ctx.ovhDynLog, 'utf8'),
    'dns.nxd.fi good 192.0.2.1\nnxd.fi good 192.0.2.1\n',
  );
  assert.deepEqual(
    calls.map((c) => c.argv),
    [
      [programPaths.logger, '-t', 'ovh-dyn', 'dns.nxd.fi good 192.0.2.1'],
      [programPaths.logger, '-t', 'ovh-dyn', 'nxd.fi good 192.0.2.1'],
    ],
  );
  assert.equal(fetchCalls.length, 2);
  assert.equal(fetchCalls[0].url, OVH_URL_DNS);
  assert.equal(fetchCalls[0].init.headers?.authorization, OVH_AUTH);
  assert.equal(fetchCalls[1].url, OVH_URL_ROOT);
  assert.equal(fetchCalls[1].init.headers?.authorization, OVH_AUTH);
  assert.equal(fetchCalls[0].init.redirect, 'manual');
  assert.ok(fetchCalls[0].init.signal !== undefined);
});

void test('ovh-dyn nochg: labeled lines, no journal', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('nochg 192.0.2.1\n');
  ctx.dependencies.dynamicDnsFetch = fetchFn;
  const { calls, runner } = makeRunner({});
  ctx.dependencies.runner = runner;
  // nochg* → nothing journaled
  assert.equal(
    await updateDynHost(ctx),
    'dns.nxd.fi nochg 192.0.2.1 · nxd.fi nochg 192.0.2.1',
  );
  assert.equal(
    readFileSync(ctx.ovhDynLog, 'utf8'),
    'dns.nxd.fi nochg 192.0.2.1\nnxd.fi nochg 192.0.2.1\n',
  );
  assert.equal(calls.length, 0);
});

void test('ovh-dyn one target fails → probes once, NxdError', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch((url) =>
    url === OVH_URL_ROOT ? 'badauth\n' : 'good 192.0.2.1\n',
  );
  ctx.dependencies.dynamicDnsFetch = fetchFn;
  const { calls, runner } = makeRunner({
    [programPaths.getent]: () => ({ stdout: '' }),
    [programPaths.ip]: () => ({
      stdout: 'default via 192.0.2.1 dev eth0\n192.0.2.0/24 dev eth0\n',
    }),
    [programPaths.logger]: () => ({}),
    [programPaths.ping]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  // GW from ip route, three probes once, one journal line per outcome
  await assert.rejects(
    updateDynHost(ctx),
    isDynFail('ovh dynhost failed: nxd.fi badauth'),
  );
  assert.equal(
    readFileSync(ctx.ovhDynLog, 'utf8'),
    'dns.nxd.fi good 192.0.2.1\nnxd.fi badauth\n',
  );
  assert.deepEqual(
    calls.map((c) => c.argv),
    [
      [programPaths.logger, '-t', 'ovh-dyn', 'dns.nxd.fi good 192.0.2.1'],
      [programPaths.ip, 'route'],
      [programPaths.ping, '-c1', '-W3', '192.0.2.1'],
      [programPaths.ping, '-c1', '-W3', '1.1.1.1'],
      [programPaths.getent, 'hosts', 'www.ovh.com'],
      [
        programPaths.logger,
        '-t',
        'ovh-dyn',
        'nxd.fi badauth · fetch ok · router ok · internet ok · dns ok',
      ],
    ],
  );
});

void test('ovh-dyn both targets fail → probes once, two journal lines', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('badauth\n');
  ctx.dependencies.dynamicDnsFetch = fetchFn;
  const { calls, runner } = makeRunner({
    [programPaths.getent]: () => ({ stdout: '' }),
    [programPaths.ip]: () => ({
      stdout: 'default via 192.0.2.1 dev eth0\n192.0.2.0/24 dev eth0\n',
    }),
    [programPaths.logger]: () => ({}),
    [programPaths.ping]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(
    updateDynHost(ctx),
    isDynFail('ovh dynhost failed: dns.nxd.fi badauth · nxd.fi badauth'),
  );
  assert.equal(
    readFileSync(ctx.ovhDynLog, 'utf8'),
    'dns.nxd.fi badauth\nnxd.fi badauth\n',
  );
  // probes run once for the run, then one journal line per failed target
  assert.deepEqual(
    calls.map((c) => c.argv.slice(0, 2)),
    [
      [programPaths.ip, 'route'],
      [programPaths.ping, '-c1'],
      [programPaths.ping, '-c1'],
      [programPaths.getent, 'hosts'],
      [programPaths.logger, '-t'],
      [programPaths.logger, '-t'],
    ],
  );
  assert.equal(
    calls.at(-2)?.argv[3],
    'dns.nxd.fi badauth · fetch ok · router ok · internet ok · dns ok',
  );
  assert.equal(
    calls.at(-1)?.argv[3],
    'nxd.fi badauth · fetch ok · router ok · internet ok · dns ok',
  );
});

void test('ovh-dyn probe failures and empty GW', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('');
  ctx.dependencies.dynamicDnsFetch = fetchFn;
  const { calls, runner } = makeRunner({
    [programPaths.getent]: () => ({ code: 2 }),
    [programPaths.ip]: () => ({ stdout: '' }), // no default route → GW ''
    [programPaths.logger]: () => ({}),
    [programPaths.ping]: () => ({ code: 1 }),
  });
  ctx.dependencies.runner = runner;
  await assert.rejects(
    updateDynHost(ctx),
    isDynFail(
      'ovh dynhost failed: dns.nxd.fi no response · nxd.fi no response',
    ),
  );
  // empty responses → labeled 'no response' lines in the log
  assert.equal(
    readFileSync(ctx.ovhDynLog, 'utf8'),
    'dns.nxd.fi no response\nnxd.fi no response\n',
  );
  // GW '' → ping gets an empty argument like bash's `ping ... ""`
  assert.deepEqual(calls[1]?.argv, [programPaths.ping, '-c1', '-W3', '']);
  assert.equal(
    calls.at(-1)?.argv[3],
    'nxd.fi no response · fetch ok · router fail · internet fail · dns fail',
  );
});

void test('ovh-dyn fetch throw → fetch tag in journal', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { calls, runner } = makeRunner({
    [programPaths.getent]: () => ({}),
    [programPaths.ip]: () => ({ stdout: 'default via 192.0.2.1 dev eth0\n' }),
    [programPaths.logger]: () => ({}),
    [programPaths.ping]: () => ({}),
  });
  ctx.dependencies.runner = runner;
  const timeout = new Error('The operation timed out');
  timeout.name = 'TimeoutError';
  ctx.dependencies.dynamicDnsFetch = ovhFetch(timeout).fetchFn;
  await assert.rejects(
    updateDynHost(ctx),
    isDynFail(
      'ovh dynhost failed: dns.nxd.fi no response · nxd.fi no response',
    ),
  );
  assert.equal(
    calls.at(-1)?.argv[3],
    'nxd.fi no response · fetch timeout · router ok · internet ok · dns ok',
  );
  const refused = new Error('fetch failed');
  refused.cause = { code: 'ECONNREFUSED' };
  ctx.dependencies.dynamicDnsFetch = ovhFetch(refused).fetchFn;
  await assert.rejects(
    updateDynHost(ctx),
    isDynFail(
      'ovh dynhost failed: dns.nxd.fi no response · nxd.fi no response',
    ),
  );
  assert.equal(
    calls.at(-1)?.argv[3],
    'nxd.fi no response · fetch ECONNREFUSED · router ok · internet ok · dns ok',
  );
});

void test('ovh-dyn strips trailing newlines like $( )', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('good 1.2.3.4\n\n');
  ctx.dependencies.dynamicDnsFetch = fetchFn;
  const { runner } = makeRunner({ [programPaths.logger]: () => ({}) });
  ctx.dependencies.runner = runner;
  assert.equal(
    await updateDynHost(ctx),
    'dns.nxd.fi good 1.2.3.4 · nxd.fi good 1.2.3.4',
  );
  assert.equal(
    readFileSync(ctx.ovhDynLog, 'utf8'),
    'dns.nxd.fi good 1.2.3.4\nnxd.fi good 1.2.3.4\n',
  );
});

void test('ovh-dyn missing env file → empty credentials', async () => {
  const { ctx } = makeCtx(); // no ovhDynhostEnv preset → file absent
  const { calls, fetchFn } = ovhFetch('nochg 192.0.2.1\n');
  ctx.dependencies.dynamicDnsFetch = fetchFn;
  const { runner } = makeRunner({});
  ctx.dependencies.runner = runner;
  // bash's failed `.` leaves the vars unset → ':' creds on both targets
  assert.equal(
    await updateDynHost(ctx),
    'dns.nxd.fi nochg 192.0.2.1 · nxd.fi nochg 192.0.2.1',
  );
  assert.equal(calls.length, 2);
  assert.equal(
    calls[0].init.headers?.authorization,
    `Basic ${Buffer.from(':').toString('base64')}`,
  );
  assert.equal(
    calls[1].init.headers?.authorization,
    `Basic ${Buffer.from(':').toString('base64')}`,
  );
});

void test('ovh-dyn logger spawn failure is ignored', async () => {
  const { ctx } = makeCtx({ ovhDynhostEnv: OVH_ENV });
  const { fetchFn } = ovhFetch('good 192.0.2.1\n');
  ctx.dependencies.dynamicDnsFetch = fetchFn;
  const spawnFail: Runner = {
    spawn: () => {
      throw new Error('spawn failed');
    },
  };
  ctx.dependencies.runner = spawnFail;
  // the logger call is unchecked; its failure changes nothing
  assert.equal(
    await updateDynHost(ctx),
    'dns.nxd.fi good 192.0.2.1 · nxd.fi good 192.0.2.1',
  );
});
