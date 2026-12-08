// Tests for core/system/events.ts — streamLiveEvents drives fake tail/journalctl/
// dig/wg/clear children through makeRunner and asserts the emitted lines.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { SpawnHandler } from '../../helpers.ts';

import { formatLocalDateTime } from '../../../core/pure/format.ts';
import {
  createDohRequestWindow,
  createSerializedLineHandler,
  streamLiveEvents,
} from '../../../core/system/events.ts';
import { fixtureCtx, makeRunner, programPaths } from '../../helpers.ts';

const ESC = '\u001b';
const hms = (ms: number): string => formatLocalDateTime(ms).slice(11);

const ACCESS_LINES = [
  '{"ts":1763128800.2,"status":200,"duration":0.01,"request":{"remote_ip":"203.0.113.9","uri":"/dns-deadbeef?dns=x","method":"GET"}}',
  '{"ts":1763128801.5,"status":404,"duration":0.02,"request":{"remote_ip":"198.51.100.7","uri":"/p-secret123/x","method":"POST"}}',
  '{"ts":1763128806,"status":200,"duration":0.01,"request":{"remote_ip":"203.0.113.9","uri":"/dns-deadbeef?dns=y","method":"GET"}}',
].join('\n');

const KERNEL_LINES = [
  // FW drop (no SYN, DPT=22 → printed)
  'Nov 16 12:34:56 mini kernel: [UFW BLOCK] IN=eth0 OUT= SRC=203.0.113.9 DST=198.51.100.1 PROTO=TCP DPT=22',
  // DoT pair: UFW ALLOW DPT=853 remembers SRC, DOT-REAL confirms
  'Nov 16 12:34:57 mini kernel: [UFW ALLOW] IN=eth0 OUT= SRC=192.0.2.55 DST=198.51.100.1 PROTO=TCP DPT=853 LEN=60',
  'Nov 16 12:34:58 mini dnsdist: DOT-REAL conn accepted',
  // OUT: dnsdist-blocked outbound DNS
  'Nov 16 12:34:59 mini kernel: [DNSDIST-OUT] SRC=10.0.0.1 DST=9.9.9.9 DPT=53',
  // OUT: caddy-blocked outbound connection
  'Nov 16 12:35:03 mini kernel: [CADDY-OUT] SRC=10.0.0.1 DST=198.51.100.9 DPT=80',
  // FW drop on a service port — filtered like 80/853 (non-SYN reply noise)
  'Nov 16 12:35:05 mini kernel: [UFW BLOCK] IN=eth0 OUT= SRC=8.8.4.4 DST=198.51.100.1 PROTO=TCP DPT=443',
].join('\n');

const SSH_LINES = [
  'Nov 16 12:35:00 mini sshd-session[123]: Accepted publickey for markus from 203.0.113.9 port 22 ssh2: ED25519 SHA256:xx',
  'Nov 16 12:35:01 mini sudo:   markus : TTY=pts/0 ; PWD=/home/markus ; USER=root ; COMMAND=/usr/bin/systemctl restart caddy',
].join('\n');

const FILES_LINE = '2026-11-16T12:35:02+03:00 /etc/caddy/Caddyfile modified\n';

// dig: the DOMAIN→homeip lookup answers empty; -x PTR lookups answer per
// IP ('' → tag '-').
const digHandler: SpawnHandler = (argv) => {
  if (argv[1] === '-x') {
    const ip = argv[2] ?? '';
    return { stdout: ip === '203.0.113.9' ? 'scan.example.com.\n' : '' };
  }
  return { stdout: '' };
};

void test('streamLiveEvents emits the stream lines', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [programPaths.clear]: () => ({}),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: (argv) =>
      argv.includes('-k')
        ? { stdout: `${KERNEL_LINES}\n` }
        : { stdout: `${SSH_LINES}\n` },
    [programPaths.tail]: (argv) =>
      argv.at(-1)?.endsWith('access.log')
        ? { stdout: `${ACCESS_LINES}\n` }
        : { stdout: FILES_LINE },
    [programPaths.wg]: () => ({ stdout: '' }),
  });
  ctx.dependencies.runner = runner;

  const lines: string[] = [];
  await streamLiveEvents(ctx, (line) => lines.push(line));
  // the createSerializedLineHandler matchers' async tails (tagger → dig) drain on
  // macrotasks — a microtask drain is not enough
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setImmediate(r));
  }

  assert.equal(
    lines[0],
    'live: DoH per 30 s, DoT, SSH, SUDO, FILE, VPN, WEB, FW, OUT, LIMIT · ctrl-c to quit',
  );

  // one journalctl -k stream feeds FW/DoT/OUT (was three followers)
  const kernelCalls = calls.filter((c) => c.argv.includes('-k'));
  assert.equal(kernelCalls.length, 1);

  const expected = [
    // WEB: every access.log line prints now — DoH left Caddy's log at
    // roadmap 4f. 200 → green; 404 → yellow with /p-* masked and no
    // PTR → '-'
    `${hms(1763128800.2 * 1000)}  ${ESC}[32mWEB   200 GET /dns-deadbeef?dns=x · 203.0.113.9 · example.co${ESC}[0m`,
    `${hms(1763128801.5 * 1000)}  ${ESC}[33mWEB   404 POST /p-***/x · 198.51.100.7 · -${ESC}[0m`,
    `${hms(1763128806 * 1000)}  ${ESC}[32mWEB   200 GET /dns-deadbeef?dns=y · 203.0.113.9 · example.co${ESC}[0m`,
    // FW drop
    `12:34:56  ${ESC}[31mFW    203.0.113.9 -> :22 TCP · example.co${ESC}[0m`,
    // DoT conn after the UFW ALLOW (192.0.2.55 has no PTR → '-')
    `12:34:58  ${ESC}[36mDoT   conn · 192.0.2.55 · -${ESC}[0m`,
    // OUT dnsdist block
    `12:34:59  ${ESC}[31mOUT   dnsdist · 9.9.9.9:53 blocked${ESC}[0m`,
    // OUT caddy block
    `12:35:03  ${ESC}[31mOUT   caddy · 198.51.100.9:80 blocked${ESC}[0m`,
    // SSH login (203.0.113.9 → 'example.co', tag cut to 10 chars)
    `12:35:00  ${ESC}[33mSSH   login · markus · 203.0.113.9 · example.co${ESC}[0m`,
    // SUDO command
    `12:35:01  ${ESC}[33mSUDO  markus · systemctl restart caddy${ESC}[0m`,
    // FILE changed
    `12:35:02  ${ESC}[31mFILE  changed · /etc/caddy/Caddyfile modified${ESC}[0m`,
  ];
  for (const line of expected) {
    assert.ok(
      lines.includes(line),
      `missing emitted line: ${JSON.stringify(line)}\ngot: ${JSON.stringify(lines)}`,
    );
  }
  // the DPT=443 non-SYN drop is filtered like the other service ports
  assert.ok(!lines.some((l) => l.includes('8.8.4.4')));
});

void test('streamLiveEvents strips control bytes smuggled inside log fields', async () => {
  const { ctx } = fixtureCtx();
  // an ESC byte inside the sshd 'for <user>' field would inject its own
  // color escape into the emitted line if it survived extraction
  const SSH_EVIL =
    'Nov 16 12:35:00 mini sshd-session[123]: Accepted publickey for ma\x1b[31mrkus from 198.51.100.2 port 22 ssh2';
  const { runner } = makeRunner({
    [programPaths.clear]: () => ({}),
    [programPaths.dig]: digHandler,
    [programPaths.journalctl]: (argv) =>
      argv.includes('-k') ? { stdout: '' } : { stdout: `${SSH_EVIL}\n` },
    [programPaths.tail]: () => ({ stdout: '' }),
    [programPaths.wg]: () => ({ stdout: '' }),
  });
  ctx.dependencies.runner = runner;
  const lines: string[] = [];
  await streamLiveEvents(ctx, (line) => lines.push(line));
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setImmediate(r));
  }
  const ssh = lines.filter((l) => l.includes('SSH   '));
  assert.equal(ssh.length, 1);
  // the ESC died; the bracket text it opened stays as plain text and
  // the only escapes left are the template's own [33m … [0m
  assert.equal(
    ssh[0],
    `12:35:00  ${ESC}[33mSSH   login · ma[31mrkus · 198.51.100.2 · -${ESC}[0m`,
  );
});

void test('createSerializedLineHandler keeps the queue after a rejecting handler', async () => {
  const seen: string[] = [];
  const s = createSerializedLineHandler((l) => {
    if (l === 'bad') {
      return Promise.reject(new Error('x'));
    }
    seen.push(l);
    return Promise.resolve();
  });
  s('a');
  s('bad');
  s('b');
  // same macrotask drain as the streamLiveEvents tests above
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setImmediate(r));
  }
  assert.deepEqual(seen, ['a', 'b']);
});

void test('createDohRequestWindow sums dump growth per intervalSeconds window', () => {
  const w = createDohRequestWindow(5, 'last=1\n100=2\n', 0);
  // +2 inside the window, +5 more before it closes → 7 at the boundary
  assert.equal(w('last=1\n100=4\n', 1000), null);
  assert.equal(w('last=1\n100=9\n', 6000), 7);
  // a quiet window emits nothing but still resets the clock
  assert.equal(w('last=1\n100=9\n', 11000), null);
  assert.equal(w('last=1\n100=12\n', 16000), 3);
});

void test('createDohRequestWindow restarts on a missing dump', () => {
  const w = createDohRequestWindow(5, 'last=1\n100=2\n', 0);
  assert.equal(w('last=1\n100=5\n', 1000), null); // acc = 3
  assert.equal(w(null, 2000), null); // gap: acc and window reset
  assert.equal(w('last=1\n100=5\n', 6000), null); // 4 s into the new window
  assert.equal(w('last=1\n100=8\n', 7000), 3); // +3 over the gap counted once
});
