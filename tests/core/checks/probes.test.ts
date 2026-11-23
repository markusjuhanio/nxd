// Tests for core/checks/probes.ts — check-extra.inc port: injectable
// DoH/DoT probes, DNS probes, cert/update/profile/port/log readers.
import assert from 'node:assert/strict';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';

import {
  caddyEntry,
  caddyLogSince,
  certEnddate,
  dnsProbes,
  dohProbe,
  dotOpen,
  dotProbe,
  enddateSec,
  listeningPorts,
  mtimeSec,
  profileAgeDays,
  updatesStatus,
} from '../../../core/checks/probes.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { makeCtx, makeRunner, TEST_CRT_PEM, X509_DATE } from '../../helpers.ts';

const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();
const NOW_SEC = Math.floor(NOW / 1000);

void test('dohProbe status text and 000 on failure', async () => {
  const seen: { path: string; sni: string; timeoutMs: number }[] = [];
  const get = (o: {
    path: string;
    sni: string;
    timeoutMs: number;
  }): Promise<{ statusCode: number }> => {
    seen.push(o);
    return Promise.resolve({ statusCode: 200 });
  };
  // the profile's DoT SNI is the credential; the path is fixed
  assert.equal(await dohProbe({ get, sni: 's1.example.com' }), '200');
  assert.equal(
    seen[0]?.path,
    '/dns-query?dns=AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE',
  );
  assert.equal(seen[0]?.sni, 's1.example.com');
  assert.equal(seen[0]?.timeoutMs, 5000);
  const boom = (): Promise<{ statusCode: number }> =>
    Promise.reject(new Error('refused'));
  assert.equal(await dohProbe({ get: boom, sni: 'x' }), '000');
});

void test('dotProbe hex prefix rule', async () => {
  const good = () => Promise.resolve(Buffer.from('001d1234810001', 'hex'));
  assert.equal(await dotProbe({ sni: 'test.example.com', wire: good }), true);
  const bad = () => Promise.resolve(Buffer.from('001d1234820001', 'hex'));
  assert.equal(await dotProbe({ sni: 'x', wire: bad }), false);
  const none = () => Promise.resolve<Buffer | null>(null);
  assert.equal(await dotProbe({ sni: 'x', wire: none }), false);
});

void test('dnsProbes blocked/dnsok/dnssec', async () => {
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
  const { runner } = makeRunner({ [bin.dig]: dig });
  ctx.runner = runner;
  assert.deepEqual(await dnsProbes(ctx), {
    adblock: 'blocked',
    dnsok: '192.0.2.1',
    dnssec: 'OK',
  });
});

void test('dnsProbes NOT blocked / FAIL paths', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [bin.dig]: (argv) => {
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
  ctx.runner = runner;
  const r = await dnsProbes(ctx);
  assert.equal(r.adblock, 'NOT blocked');
  assert.equal(r.dnssec, 'FAIL');
  assert.equal(r.dnsok, '');
});

void test('certEnddate / enddateSec', () => {
  // A real PEM through X509Certificate — validTo prints the same text
  // `openssl x509 -enddate` did.
  const { dir } = makeCtx({}, NOW);
  const crt = join(dir, 'x.crt');
  writeFileSync(crt, TEST_CRT_PEM);
  const end = certEnddate(crt);
  assert.equal(end, X509_DATE);
  // a parseable openssl-style date → epoch like GNU date -d
  assert.equal(enddateSec('Nov  5 12:34:56 2026 GMT'), 1793882096);
  assert.equal(enddateSec(end) > 0, true);
  // missing/garbage input → '' like the openssl error path
  assert.equal(certEnddate(join(dir, 'missing.crt')), '');
  writeFileSync(join(dir, 'bad.crt'), 'not a cert\n');
  assert.equal(certEnddate(join(dir, 'bad.crt')), '');
  assert.equal(enddateSec('garbage'), 0);
});

void test('caddyEntry parses the JSON access-log line', () => {
  const e = caddyEntry(
    '{"ts":1763128800.5,"status":200,"duration":0.0123,"request":{"remote_ip":"203.0.113.9","uri":"/dns-abc?dns=x","method":"GET"}}',
  );
  assert.deepEqual(e, {
    duration: 0.0123,
    method: 'GET',
    remoteIp: '203.0.113.9',
    status: 200,
    ts: 1763128800.5,
    uri: '/dns-abc?dns=x',
  });
  // malformed JSON → all-null fields like a regex no-match
  assert.deepEqual(caddyEntry('not json'), {
    duration: null,
    method: null,
    remoteIp: null,
    status: null,
    ts: null,
    uri: null,
  });
  // mistyped fields → null like the digit regexes never matching strings
  const odd = caddyEntry(
    '{"ts":"x","status":"200","duration":"0.1","request":{"remote_ip":7,"uri":5,"method":8}}',
  );
  assert.deepEqual(odd, {
    duration: null,
    method: null,
    remoteIp: null,
    status: null,
    ts: null,
    uri: null,
  });
  assert.deepEqual(caddyEntry('{"ts":1,"status":200,"duration":0.1}'), {
    duration: 0.1,
    method: null,
    remoteIp: null,
    status: 200,
    ts: 1,
    uri: null,
  });
});

void test('updatesStatus / mtimeSec / profileAgeDays', () => {
  const { ctx, dir } = makeCtx({}, NOW);
  assert.equal(updatesStatus(ctx), null); // missing file
  mkdirSync(ctx.nxdUpdatesDir, { recursive: true });
  writeFileSync(
    join(ctx.nxdUpdatesDir, 'status'),
    'TS=123\nUPD=none\nERR=\nTS=ignored?\n',
  );
  const us = updatesStatus(ctx);
  // multi TS → '123\nignored?' is a bash arithmetic syntax error → ts null
  assert.deepEqual(us, { err: '', ts: null, upd: 'none' });
  writeFileSync(join(ctx.nxdUpdatesDir, 'status'), 'TS=999\nUPD=a\nERR=b\n');
  assert.deepEqual(updatesStatus(ctx), { err: 'b', ts: 999, upd: 'a' });

  const f = join(dir, 'f');
  writeFileSync(f, 'x');
  const mt = mtimeSec(f);
  assert.ok(mt > 0 && mt <= Math.floor(Date.now() / 1000));
  assert.equal(mtimeSec(join(dir, 'missing')), 0);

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
  assert.equal(profileAgeDays(ctx, NOW_SEC), 10);
  // no profiles → null (PROFAGE unset in bash)
  const { ctx: ctx2 } = makeCtx({}, NOW);
  assert.equal(profileAgeDays(ctx2, NOW_SEC), null);
});

void test('dotOpen counts non-loopback :853 conns', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [bin.ss]: () => ({
      stdout:
        'ESTAB 0 0 10.0.0.1:853 93.184.216.34:443\n' +
        'ESTAB 0 0 127.0.0.1:853 5.6.7.8:853\n',
    }),
  });
  ctx.runner = runner;
  assert.equal(await dotOpen(ctx), 1);
});

void test('caddyLogSince gz-then-live order and ts filter', () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(ctx.caddyLogDir, { recursive: true });
  const old =
    '{"ts":100,"request":{"remote_ip":"192.0.2.1","uri":"/old"}}\n' +
    '{"ts":500,"request":{"remote_ip":"192.0.2.2","uri":"/new"}}\n';
  const live =
    '{"ts":50,"request":{"remote_ip":"192.0.2.3","uri":"/oldlive"}}\n' +
    '{"ts":600,"request":{"remote_ip":"192.0.2.4","uri":"/newlive"}}\n';
  writeFileSync(join(ctx.caddyLogDir, 'access-2026-01.log.gz'), gzipSync(old));
  writeFileSync(join(ctx.caddyLogDir, 'access.log'), live);
  const lines = caddyLogSince(ctx, 400);
  assert.deepEqual(lines, [
    '{"ts":500,"request":{"remote_ip":"192.0.2.2","uri":"/new"}}',
    '{"ts":600,"request":{"remote_ip":"192.0.2.4","uri":"/newlive"}}',
  ]);
});

void test('listeningPorts EXPECTED allowlist', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [bin.ss]: () => ({
      stdout:
        'tcp   LISTEN 0 4096 0.0.0.0:22    0.0.0.0:*\n' + // expected
        'tcp   LISTEN 0 4096 127.0.0.1:8053 0.0.0.0:*\n' + // expected (DoH h2c)
        'tcp   LISTEN 0 4096 0.0.0.0:8080  0.0.0.0:*\n' + // unexpected (dropped 4d-P5)
        'tcp   LISTEN 0 4096 0.0.0.0:8443  0.0.0.0:*\n' + // unexpected (retired DoH)
        'tcp   LISTEN 0 4096 0.0.0.0:9999  0.0.0.0:*\n' + // unexpected
        'udp   UNCONN 0 0    *:53         *:*\n' + // expected
        'udp   UNCONN 0 0    *:99999      *:*\n', // >=32768 → skipped
    }),
  });
  ctx.runner = runner;
  assert.equal(await listeningPorts(ctx), 'tcp/8080 tcp/8443 tcp/9999 ');
});

// a failed `ss` (spawn error, timeout) is "no data", not "0 conns"
void test('dotOpen is null when ss fails', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [bin.ss]: () => ({ spawnError: 'spawn ss ENOENT' }),
  });
  ctx.runner = runner;
  assert.equal(await dotOpen(ctx), null);
});

// a failed `ss` must not read as "no unexpected ports"
void test('listeningPorts is null when ss fails', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [bin.ss]: () => ({ spawnError: 'spawn ss ENOENT' }),
  });
  ctx.runner = runner;
  assert.equal(await listeningPorts(ctx), null);
});
