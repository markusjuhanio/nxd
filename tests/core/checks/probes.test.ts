// Tests for core/checks/probes.ts — check-extra port: injectable
// DoH/DoT probes, DNS probes, profile/port readers.
import assert from 'node:assert/strict';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  countOpenDotSockets,
  findUnexpectedListeningPorts,
  probeDohStatusCode,
  probeDotWireReply,
  readOldestProfileAgeDays,
  runDnsProbes,
} from '../../../core/checks/probes.ts';
import { programPaths } from '../../../core/runtime/bin.ts';
import { makeCtx, makeRunner } from '../../helpers.ts';

const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();
const NOW_SEC = Math.floor(NOW / 1000);
void test('probeDohStatusCode status text and 000 on failure', async () => {
  const seen: { path: string; sni: string; timeoutMilliseconds: number }[] = [];
  const request = (o: {
    path: string;
    sni: string;
    timeoutMilliseconds: number;
  }): Promise<{ statusCode: number }> => {
    seen.push(o);
    return Promise.resolve({ statusCode: 200 });
  };
  // the profile's DoT SNI is the credential; the path is fixed
  assert.equal(
    await probeDohStatusCode({ request, sni: 's1.example.com' }),
    '200',
  );
  assert.equal(
    seen[0]?.path,
    '/dns-query?dns=AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE',
  );
  assert.equal(seen[0]?.sni, 's1.example.com');
  assert.equal(seen[0]?.timeoutMilliseconds, 5000);
  const boom = (): Promise<{ statusCode: number }> =>
    Promise.reject(new Error('refused'));
  assert.equal(await probeDohStatusCode({ request: boom, sni: 'x' }), '000');
});

void test('probeDotWireReply hex prefix rule', async () => {
  const good = () => Promise.resolve(Buffer.from('001d1234810001', 'hex'));
  assert.equal(
    await probeDotWireReply({ sni: 'test.example.com', wire: good }),
    true,
  );
  const bad = () => Promise.resolve(Buffer.from('001d1234820001', 'hex'));
  assert.equal(await probeDotWireReply({ sni: 'x', wire: bad }), false);
  const none = () => Promise.resolve<Buffer | null>(null);
  assert.equal(await probeDotWireReply({ sni: 'x', wire: none }), false);
});

void test('runDnsProbes blocked/dnsok/dnssec', async () => {
  const { ctx } = makeCtx({}, NOW);
  const dig = (argv: string[]) => {
    const a = argv.join(' ');
    if (a.includes('example.com')) {
      return { stdout: '192.0.2.1\n' };
    }
    if (a.includes('doubleclick.net')) {
      return { stdout: '0.0.0.0\n' };
    }
    if (a.includes('dnssec-failed.org')) {
      return { stdout: ';; ->>HEADER<<- opcode: QUERY, status: SERVFAIL\n' };
    }
    if (a.includes('isc.org')) {
      return {
        stdout:
          'example.com. 300 IN A 192.0.2.1\n;; flags: qr rd ra ad; QUERY: 1\n',
      };
    }
    return { stdout: '' };
  };
  const { runner } = makeRunner({ [programPaths.dig]: dig });
  ctx.dependencies.runner = runner;
  assert.deepEqual(await runDnsProbes(ctx), {
    adblock: 'blocked',
    dnsok: '192.0.2.1',
    dnssec: 'OK',
  });
});

void test('runDnsProbes NOT blocked / FAIL paths', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [programPaths.dig]: (argv) => {
      const a = argv.join(' ');
      if (a.includes('doubleclick.net')) {
        return { stdout: '142.250.1.1\n' };
      }
      if (a.includes('dnssec-failed.org')) {
        return { stdout: 'status: NXDOMAIN\n' };
      }
      return { stdout: '' };
    },
  });
  ctx.dependencies.runner = runner;
  const r = await runDnsProbes(ctx);
  assert.equal(r.adblock, 'NOT blocked');
  assert.equal(r.dnssec, 'FAIL');
  assert.equal(r.dnsok, '');
});

void test('readOldestProfileAgeDays oldest mtime in days', () => {
  const { ctx } = makeCtx({}, NOW);
  // profile age: oldest of two mobileconfigs, days truncated
  const p1 = join(ctx.profileRoot, 'u1');
  const p2 = join(ctx.profileRoot, 'u2');
  mkdirSync(p1, { recursive: true });
  mkdirSync(p2, { recursive: true });
  writeFileSync(join(p1, 'nxd_doh.mobileconfig'), 'a');
  writeFileSync(join(p2, 'nxd_doh.mobileconfig'), 'b');
  const old = new Date((NOW_SEC - 10 * 86400 - 3600) * 1000);
  const recent = new Date((NOW_SEC - 86400) * 1000);
  utimesSync(join(p1, 'nxd_doh.mobileconfig'), old, old);
  utimesSync(join(p2, 'nxd_doh.mobileconfig'), recent, recent);
  assert.equal(readOldestProfileAgeDays(ctx, NOW_SEC), 10);
  // no profiles → null (PROFAGE unset in bash)
  const { ctx: ctx2 } = makeCtx({}, NOW);
  assert.equal(readOldestProfileAgeDays(ctx2, NOW_SEC), null);
});
void test('countOpenDotSockets counts non-loopback :853 conns', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [programPaths.ss]: () => ({
      stdout:
        'ESTAB 0 0 10.0.0.1:853 93.184.216.34:443\n' +
        'ESTAB 0 0 127.0.0.1:853 5.6.7.8:853\n',
    }),
  });
  ctx.dependencies.runner = runner;
  assert.equal(await countOpenDotSockets(ctx), 1);
});

void test('findUnexpectedListeningPorts EXPECTED_LISTENING_PORTS allowlist', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [programPaths.ss]: () => ({
      stdout:
        'tcp   LISTEN 0 4096 0.0.0.0:22    0.0.0.0:*\n' + // expected
        'tcp   LISTEN 0 4096 127.0.0.1:8053 0.0.0.0:*\n' + // expected (DoH h2c)
        'tcp   LISTEN 0 4096 0.0.0.0:8080  0.0.0.0:*\n' + // expected (api)
        'tcp   LISTEN 0 4096 0.0.0.0:8443  0.0.0.0:*\n' + // unexpected (retired DoH)
        'tcp   LISTEN 0 4096 0.0.0.0:9999  0.0.0.0:*\n' + // unexpected
        'udp   UNCONN 0 0    *:53         *:*\n' + // expected
        'udp   UNCONN 0 0    *:99999      *:*\n', // >=32768 → skipped
    }),
  });
  ctx.dependencies.runner = runner;
  assert.equal(await findUnexpectedListeningPorts(ctx), 'tcp/8443 tcp/9999 ');
});

// a failed `ss` (spawn error, timeout) is "no data", not "0 conns"
void test('countOpenDotSockets is null when ss fails', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [programPaths.ss]: () => ({ spawnError: 'spawn ss ENOENT' }),
  });
  ctx.dependencies.runner = runner;
  assert.equal(await countOpenDotSockets(ctx), null);
});

// a failed `ss` must not read as "no unexpected ports"
void test('findUnexpectedListeningPorts is null when ss fails', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [programPaths.ss]: () => ({ spawnError: 'spawn ss ENOENT' }),
  });
  ctx.dependencies.runner = runner;
  assert.equal(await findUnexpectedListeningPorts(ctx), null);
});
