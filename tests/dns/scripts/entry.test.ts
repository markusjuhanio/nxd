// Entry-point tests for the check/ commands. Expected outputs are
// derived line-by-line from the bash sources cited in each test; the
// fixture is tests/helpers.ts FIXTURE.
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { PiFetch, PiResponse } from '../../../core/pihole/api.ts';
import type { UpdateFetch } from '../../../core/system/update-check.ts';
import type { SpawnHandler } from '../../helpers.ts';

import { localHm, localYmdHms } from '../../../core/pure/format.ts';
import { main as checkAllMain } from '../../../dns/scripts/check/check-all.ts';
import { main as checkDetailsMain } from '../../../dns/scripts/check/check-details.ts';
import { main as checkPortsMain } from '../../../dns/scripts/check/check-ports.ts';
import { main as debugLogMain } from '../../../dns/scripts/check/debug-log.ts';
import { main as debugUserMain } from '../../../dns/scripts/check/debug-user.ts';
import { main as resetLogsMain } from '../../../dns/scripts/check/reset-logs.ts';
import { main as whyMain } from '../../../dns/scripts/check/why.ts';
import {
  bin,
  digHandler,
  errText,
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  grepHandler,
  installHandler,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

// ---------- check-ports.sh ----------

void test('check-ports', async () => {
  const checkReset = String(Math.floor(NOW / 1000) - 3600);
  const { ctx } = fixtureCtx({ checkReset });
  // real UFW lines carry fields after DPT (LEN=, TOS=, …) — the port
  // patterns require a trailing space, so DPT at EOL would not match
  const journal = [
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=192.168.1.5 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=10.0.0.5 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=443 DPT=22 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=443 LEN=60',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=ICMP SPT=1 DPT=8 LEN=84',
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=4430 LEN=60',
    'kernel: [UFW ALLOW] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1 DPT=22 LEN=60',
  ].join('\n');
  const { calls, runner } = makeRunner({
    [bin.grep]: grepHandler,
    [bin.journalctl]: () => ({ stdout: `${journal}\n` }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await checkPortsMain(ctx, [], io), 0);
  // only the first line and the DPT=4430 line survive every filter
  // (the port patterns need a trailing space: '4430' does not match)
  assert.equal(
    outText(out),
    'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=53 LEN=60\n' +
      'kernel: [UFW BLOCK] IN=eth0 SRC=8.8.8.8 DST=1.2.3.4 PROTO=TCP SPT=1111 DPT=4430 LEN=60\n',
  );
  // journalctl got the kernel match + the reset-derived --since
  const jargv = calls[0]?.argv ?? [];
  assert.deepEqual(jargv.slice(0, 2), [bin.journalctl, '_TRANSPORT=kernel']);
  assert.equal(jargv[2], '--since');
  assert.equal(jargv[3], localYmdHms((Math.floor(NOW / 1000) - 3600) * 1000));
});

void test('check-ports empty → exit 1', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.grep]: grepHandler,
    [bin.journalctl]: () => ({ stdout: '' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // the pipeline's exit is the last grep's: no output → 1
  assert.equal(await checkPortsMain(ctx, [], io), 1);
  assert.equal(outText(out), '');
});

// ---------- reset-logs.sh ----------

void test('reset-logs', () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(resetLogsMain(ctx, [], io), 0);
  assert.equal(outText(out), `counters reset: ${localYmdHms(NOW)}\n`);
  assert.equal(
    readFileSync(ctx.checkReset, 'utf8'),
    `${Math.floor(NOW / 1000)}\n`,
  );
});

// ---------- debug-log.sh ----------

void test('debug-log', async () => {
  const exp = Math.floor(NOW / 1000) + 3600;
  const { ctx } = fixtureCtx({
    debugLua: `return {\n  ["a1x_liisa"] = ${exp},\n}\n`,
  });
  const { runner } = makeRunner({
    [bin.tail]: () => ({
      stdout: '12:00:01 q example.com OK\n12:00:02 q bad.com BLOCKED\n',
    }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await debugLogMain(ctx, ['liisa'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    `debug log · a1x_liisa · until ${localHm(exp * 1000)} · ctrl+c to stop\n` +
      '12:00:01 q example.com OK\n' +
      '12:00:02 q bad.com BLOCKED\n',
  );
});

void test('debug-log errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await debugLogMain(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: debug-log <user>\n');
  const { err: err2, io: io2 } = makeIo();
  // no debug.lua entry → not on (even though the user exists)
  assert.equal(await debugLogMain(ctx, ['matti'], io2), 1);
  assert.equal(
    errText(err2),
    'debug is not on for a1x_matti (start: debug-user a1x_matti [minutes])\n',
  );
});

// ---------- S5 debug-user.sh ----------

void test('debug-user on/off lifecycle', async () => {
  const { ctx, dir } = fixtureCtx({
    debugLua:
      'return {\n  ["a1x_liisa"] = 1893456000,\n  ["b2y_anna"] = 1,\n}\n',
  });
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  // 'b2y_anna' = 1 is long expired → dropped; liisa's own entry replaced
  const { err, io, out } = makeIo();
  assert.equal(await debugUserMain(ctx, ['liisa', '5'], io), 0);
  assert.equal(errText(err), '');
  const exp = Math.floor(NOW / 1000) + 5 * 60;
  assert.equal(
    outText(out),
    `debug on: a1x_liisa until ${localHm(exp * 1000)} (view: debug-log a1x_liisa)\n`,
  );
  assert.equal(
    readFileSync(ctx.debugLua, 'utf8'),
    `return {\n  ["a1x_liisa"] = ${exp},\n}\n`,
  );
  // 'off' removes the entry and deletes the RAM log
  const log = join(dir, 'debug', 'a1x_liisa.log');
  writeFileSync(log, 'query log\n');
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await debugUserMain(ctx, ['liisa', 'off'], io2), 0);
  assert.equal(outText(out2), 'debug off: a1x_liisa, log deleted\n');
  assert.equal(readFileSync(ctx.debugLua, 'utf8'), 'return {\n}\n');
  assert.equal(existsSync(log), false);
});

void test('debug-user keeps other running entries + octal minutes', async () => {
  const future = Math.floor(NOW / 1000) + 3600;
  const { ctx } = fixtureCtx({
    debugLua: `return {\n  ["b2y_anna"] = ${future},\n}\n`,
  });
  const { runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  // '010' is OCTAL in $(( )): 8 minutes → exp = now + 480
  const { io, out } = makeIo();
  assert.equal(await debugUserMain(ctx, ['liisa', '010'], io), 0);
  const exp = Math.floor(NOW / 1000) + 8 * 60;
  assert.equal(
    outText(out),
    `debug on: a1x_liisa until ${localHm(exp * 1000)} (view: debug-log a1x_liisa)\n`,
  );
  // anna's still-running entry kept, liisa appended after it
  assert.equal(
    readFileSync(ctx.debugLua, 'utf8'),
    `return {\n  ["b2y_anna"] = ${future},\n  ["a1x_liisa"] = ${exp},\n}\n`,
  );
});

void test('debug-user errors', async () => {
  const { ctx } = fixtureCtx({
    usersLua: FIXTURE.usersLua.replace(
      '}\n',
      '  { user="nxd_public", profile="default", dl="d9", path="/p9", sni="pub.example.com", ecs="", acct="pub" },\n}\n',
    ),
  });
  const { runner } = makeRunner({ [bin.install]: installHandler });
  ctx.runner = runner;
  const { err, io } = makeIo();
  assert.equal(await debugUserMain(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: debug-user <user> [minutes|off]\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await debugUserMain(ctx, ['liisa', '61'], io2), 1);
  assert.equal(errText(err2), 'minutes must be 1-60, or off\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await debugUserMain(ctx, ['nxd_public', '5'], io3), 1);
  assert.equal(
    errText(err3),
    'debug mode is not allowed for nxd_public (shared public profiles)\n',
  );
  const { err: err4, io: io4 } = makeIo();
  assert.equal(await debugUserMain(ctx, ['ghost', '5'], io4), 1);
  assert.equal(errText(err4), 'user not found: ghost\n');
});

// ---------- S8: why.sh / check-all.sh / check-details.sh / live.sh ----------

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
  assert.equal(await whyMain(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: why <user> <profile> <domain>\n');
  assert.equal(await whyMain(ctx, ['a1x_liisa', '', 'x.com'], io), 1);
  assert.equal(
    errText(err),
    'usage: why <user> <profile> <domain>\nusage: why <user> <profile> <domain>\n',
  );
  // invalid profile name
  const r2 = makeIo();
  assert.equal(await whyMain(ctx, ['a1x_liisa', 'BAD!', 'x.com'], r2.io), 1);
  assert.equal(errText(r2.err), 'invalid name: BAD!\n');
  // invalid domain
  const r3 = makeIo();
  assert.equal(
    await whyMain(ctx, ['a1x_liisa', 'default', 'not a domain'], r3.io),
    1,
  );
  assert.equal(errText(r3.err), 'invalid domain: not a domain\n');
  // no users.lua row for the pair
  const r4 = makeIo();
  assert.equal(
    await whyMain(ctx, ['a1x_liisa', 'nosuch', 'example.com'], r4.io),
    1,
  );
  assert.equal(errText(r4.err), 'profile not found: a1x_liisa/nosuch\n');
  assert.equal(outText(r4.out), '');
});

void test('why bad ECS address', async () => {
  const { ctx } = fixtureCtx({
    usersLua:
      'return {\n  { user="a1x_liisa", profile="default", ecs="not-an-ip", sni="s", acct="a1x" },\n}\n',
  });
  const { err, io } = makeIo();
  assert.equal(
    await whyMain(ctx, ['a1x_liisa', 'default', 'example.com'], io),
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
  const { err, io, out } = makeIo();
  assert.equal(
    await whyMain(ctx, ['a1x_liisa', 'default', 'example.com'], io, {
      piFetch: whyPi(WHY_SEARCH),
    }),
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
  const { io, out } = makeIo();
  assert.equal(
    await whyMain(ctx, ['a1x_liisa', 'kids', 'example.com'], io, {
      piFetch: whyPi(WHY_SEARCH),
    }),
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
  const { io, out } = makeIo();
  assert.equal(
    await whyMain(ctx, ['a1x_liisa', 'default', 'example.com'], io, {
      piFetch: whyPi(WHY_SEARCH),
    }),
    0,
  );
  const text = outText(out);
  assert.ok(text.includes(wrow('group', 'Default')));
  assert.ok(text.includes(wrow('answer', 'no answer')));
  assert.ok(
    text.includes('no address (name does not exist, or the query failed)'),
  );

  // /auth returns no sid → 'Pi-hole API login failed' propagates like set -e
  const badAuth: PiFetch = () =>
    Promise.resolve({ json: () => Promise.resolve({}), ok: true, status: 200 });
  const r2 = makeIo();
  await assert.rejects(
    whyMain(ctx, ['a1x_liisa', 'default', 'example.com'], r2.io, {
      piFetch: badAuth,
    }),
    /Pi-hole API login failed/,
  );
});

// check-all.sh — every probe degraded by the '*' catch-all still yields the
// bash layout; the Updates row must refresh a missing snapshot (S8 change).
void test('check-all degraded run + updates refresh', async () => {
  const { ctx } = fixtureCtx();
  const dig = (argv: string[]) => {
    const a = argv.join(' ');
    if (a.includes('doubleclick.net')) {
      return { stdout: '0.0.0.0\n' };
    }
    if (a.includes('dnssec-failed.org')) {
      return { stdout: 'status: SERVFAIL\n' };
    }
    if (a.includes('isc.org')) {
      return { stdout: 'flags: qr rd ra ad;\n' };
    }
    if (a.includes('example.com')) {
      return { stdout: '192.0.2.1\n' };
    }
    return { stdout: '' };
  };
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: dig,
    [bin.grep]: grepHandler,
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: (argv) =>
      argv.includes('sqlite3')
        ? { stdout: `${Math.floor(NOW / 1000) - 3600}|1500000\n` }
        : { stdout: '' },
  });
  ctx.runner = runner;
  const updateFetch = (): ReturnType<UpdateFetch> =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v9.9.9' }),
      ok: true,
    });
  const { err, io, out } = makeIo();
  const code = await checkAllMain(ctx, [], io, { updateFetch });
  assert.equal(code, 0);
  const text = outText(out);
  // services all down under the empty catch-all → DOWN list + CHECK flags
  assert.ok(text.includes('DOWN:'));
  assert.ok(/network (OK|CHECK)/.test(text));
  assert.ok(/machine (OK|CHECK)/.test(text));
  // the missing snapshot was refreshed: status file exists with a fresh TS
  const statusFile = join(ctx.nxdUpdatesDir, 'status');
  assert.ok(existsSync(statusFile));
  assert.match(readFileSync(statusFile, 'utf8'), /^TS=\d+/m);
  assert.ok(text.includes('Updates'));
  assert.equal(errText(err), '');
});

void test('check-all updates ERR snapshot display', async () => {
  const { ctx } = fixtureCtx();
  mkdirSync(ctx.nxdUpdatesDir, { recursive: true });
  const old = Math.floor(NOW / 1000) - 3600;
  writeFileSync(
    join(ctx.nxdUpdatesDir, 'status'),
    `TS=${old}\nUPD=pihole-FTL\nERR=\n`,
  );
  // piholeVersions newer than TS= triggers the S8 refresh; matching
  // version pairs keep UPD empty while caddy's missing cur/latest → ERR
  writeFileSync(
    ctx.piholeVersions,
    'CORE_VERSION=1.0\nGITHUB_CORE_VERSION=1.0\n' +
      'WEB_VERSION=1.0\nGITHUB_WEB_VERSION=1.0\n' +
      'FTL_VERSION=1.0\nGITHUB_FTL_VERSION=1.0\n',
  );
  utimesSync(ctx.piholeVersions, new Date(NOW), new Date(NOW));
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({ stdout: '' }),
    [bin.grep]: grepHandler,
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: (argv) =>
      argv.includes('sqlite3')
        ? { stdout: `${old - 3600}|1500000\n` }
        : { stdout: '' },
  });
  ctx.runner = runner;
  // caddyLatest catches the rejection → latest '' → the snapshot is
  // rewritten with ERR set; the row shows 'could not check'
  const failingFetch: UpdateFetch = () => Promise.reject(new Error('net down'));
  const { io, out } = makeIo();
  await checkAllMain(ctx, [], io, { updateFetch: failingFetch });
  const text = outText(out);
  assert.ok(text.includes('Updates'));
  assert.ok(text.includes('could not check'));
});

void test('check-details section layout on degraded input', async () => {
  const { ctx } = fixtureCtx({
    usersLua:
      'return {\n  { user="a1x_liisa", profile="default", dl="d1", path="/dns-0123456789abcdef", sni="s1.example.com", ecs="10.200.1.1/32", acct="a1x" },\n}\n',
  });
  const { runner } = makeRunner({
    '*': () => ({ stdout: '' }),
    [bin.dig]: () => ({ stdout: '' }),
    [bin.grep]: grepHandler,
    [bin.journalctl]: () => ({ stdout: '' }),
    [bin.piholeFtl]: () => ({ stdout: '' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await checkDetailsMain(ctx, [], io), 0);
  const text = outText(out);
  assert.match(text, /^== \S+ \d{2}:\d{2} · /);
  for (const section of [
    'DOH ·',
    'DOT ·',
    'DNS · today',
    'VPN ·',
    'OTHER ·',
    'SECURITY ·',
    'UPKEEP ·',
    'MACHINE',
  ]) {
    assert.ok(text.includes(section), `missing ${section}`);
  }
});
