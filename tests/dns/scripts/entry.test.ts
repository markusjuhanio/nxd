// Entry-point tests for the system/ and check/ commands. Expected
// outputs are derived line-by-line from the bash sources cited in each
// test; the fixture is tests/helpers.ts FIXTURE.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import type { PiFetch, PiResponse } from '../../../core/pihole/api.ts';
import type { Runner } from '../../../core/runtime/exec.ts';
import type { DynFetch } from '../../../dns/scripts/system/ovh-dyn.ts';
import type { UpdateFetch } from '../../../dns/scripts/system/update-check.ts';
import type { SpawnHandler } from '../../helpers.ts';

import { isoLocal, localHm, localYmdHms } from '../../../core/pure/format.ts';
import { main as checkAllMain } from '../../../dns/scripts/check/check-all.ts';
import { main as checkDetailsMain } from '../../../dns/scripts/check/check-details.ts';
import { main as checkPortsMain } from '../../../dns/scripts/check/check-ports.ts';
import { main as debugLogMain } from '../../../dns/scripts/check/debug-log.ts';
import { main as debugUserMain } from '../../../dns/scripts/check/debug-user.ts';
import { main as resetLogsMain } from '../../../dns/scripts/check/reset-logs.ts';
import { main as whyMain } from '../../../dns/scripts/check/why.ts';
import { main as backupDiskMain } from '../../../dns/scripts/system/backup-disk.ts';
import {
  main as backupInfraMain,
  collectState,
  infraList,
} from '../../../dns/scripts/system/backup-infra.ts';
import { main as buildPublicPageMain } from '../../../dns/scripts/system/build-public-page.ts';
import { main as commandsMain } from '../../../dns/scripts/system/commands.ts';
import { main as fileCheckMain } from '../../../dns/scripts/system/file-check.ts';
import { main as liveMain } from '../../../dns/scripts/system/live.ts';
import { updateDynHost } from '../../../dns/scripts/system/ovh-dyn.ts';
import { main as publicPageMain } from '../../../dns/scripts/system/public-page.ts';
import { main as publicStatsMain } from '../../../dns/scripts/system/public-stats.ts';
import {
  checkTree,
  main as restoreTestMain,
} from '../../../dns/scripts/system/restore-test.ts';
import { main as safesearchUpdateMain } from '../../../dns/scripts/system/safesearch-update.ts';
import { main as saveAdminLogMain } from '../../../dns/scripts/system/save-admin-log.ts';
import { main as syncDnsdistCertMain } from '../../../dns/scripts/system/sync-dnsdist-cert.ts';
import { main as trimCaddyLogMain } from '../../../dns/scripts/system/trim-caddy-log.ts';
import { main as trimStatsMain } from '../../../dns/scripts/system/trim-stats.ts';
import { main as updateCaddyMain } from '../../../dns/scripts/system/update-caddy.ts';
import { checkUpdates } from '../../../dns/scripts/system/update-check.ts';
import {
  awkHandler,
  bin,
  digHandler,
  errText,
  findHandler,
  FIXTURE,
  FIXTURE_NOW,
  fixtureCtx,
  grepHandler,
  installHandler,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
  xargsHandler,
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

// ---------- commands.sh ----------

void test('commands output equals the bash heredoc', () => {
  // golden text = the commands.sh <<'LIST' heredoc at ed8b461 (the file was
  // deleted at S12; commands.ts LIST is the single source now)
  const expected = `USERS
 show-users
   accounts, users, profiles, limits
 show-user <user>
   account, limits, profiles, groups
 who-ecs <ip>[/32]
   owner of an ECS address: account, user, profile, groups
 add-account <email> [id]
   new account, id generated, 150 qps
 del-account <account>
   delete account without users
 show-accounts
   accounts: use, limits, contact
 show-account <account>
   one account: users, profiles, limits
 set-quota <account> <users> <profiles>
   change user and profile limits
 add-user <account> <name> [qps]
   new user: default profile, 50 qps (or: add-user <id> [qps])
 del-user <id>
   delete all profiles of user
 rate-limit [user|@account|ip] [qps]
   limit per user, @account or IP (0 = none)
 set-stats <user> on|off
   daily usage counts (off deletes them)

PROFILES
 show-profile <user> <profile>
   links, names, group
 add-profile <user> [profile] [account]
   profile defaults to "default" (default, ads, security, kids)
 del-profile <user> <profile>
   delete a profile
 sync-pihole-clients
   set Pi-hole client rows

OWN DOMAINS (*.name = with subdomains)
 target: <user> <profile> | <user> all | @<account>
 allow-domain <target> <domain>
   allow (user/account: default and ads only; kids/security profile asks first)
 deny-domain <target> <domain>
   block (all profiles)
 del-domain <target> <domain>
   remove own allow and block
 show-domains <target>
   list own rules of that level
 show-domains <user>
   all levels that affect the user

SECRETS (rotate)
 rotate-doh-path <user> <profile>
 rotate-dot-name <user> <profile>
 rotate-download-path <user> <profile>

IOS FILES
 update-profile <user> <profile>
 update-all-profiles

CHECKS
 check
   status overview
 details
   usage (today) and security details
 usage [days]
   queries per account and profile (default today)
 why <user> <profile> <domain>
   why a domain is blocked or allowed
 debug-user <user> [minutes|off]
   log the user's queries to RAM (default 15, max 60 min)
 debug-log <user>
   show the debug log live
 live [seconds]
   real-time traffic and security events
 check-ports
   dropped connections
 reset-logs
   reset check counters

SYSTEM
 sudo backup-infra
   encrypted backup file
 backup-disk
   run the disk backup now
 file-check [accept]
   changed files; accept = new baseline
 update-caddy
   rebuild Caddy
 sync-dnsdist-cert
   copy cert, restart dnsdist
 build-public-page
   rebuild the public page
 public-page on|off
   show or hide the public page
 deploy [status|dry-run|<commit>]
   sync the repo to the server (status: differences, dry-run: preview, commit: roll back)
 commands
   this list
`;
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(commandsMain(ctx, [], io), 0);
  assert.equal(outText(out), expected);
});

// ---------- S3 system jobs ----------

void test('trim-stats', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-08-15': 'x/y 1 1\n_all 2 0\n', // older than 90d → trimmed
        '2026-11-14': 'x/y 1 1\n', // recent → untouched
      },
    },
    NOW,
  );
  assert.equal(trimStatsMain(ctx), 0);
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-08-15.stats'), 'utf8'),
    '_all 2 0\n',
  );
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-11-14.stats'), 'utf8'),
    'x/y 1 1\n',
  );
});

void test('trim-caddy-log', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(ctx.caddyLogDir, { recursive: true });
  const mk = (path: string, ageMs: number) => {
    writeFileSync(path, 'x');
    const t = new Date(Date.now() - ageMs);
    utimesSync(path, t, t);
  };
  const oldGz = join(ctx.caddyLogDir, 'access-2026-11-14T10.log.gz');
  const newGz = join(ctx.caddyLogDir, 'access-2026-11-14T11.log.gz');
  const otherGz = join(ctx.caddyLogDir, 'other-2026-11-14.log.gz');
  mk(oldGz, 2 * 86400000); // older than 1440 min → deleted
  mk(newGz, 60000); // fresh → kept
  mk(otherGz, 2 * 86400000); // name mismatch → kept
  const caddyDir = join(ctx.log2ramDir, 'caddy');
  const piholeDir = join(ctx.log2ramDir, 'pihole');
  mkdirSync(caddyDir, { recursive: true });
  mkdirSync(piholeDir, { recursive: true });
  writeFileSync(join(caddyDir, 'access-2026-11-14.log'), 'x');
  writeFileSync(join(caddyDir, 'notes.txt'), 'x');
  writeFileSync(join(piholeDir, 'pihole.log.1'), 'x');
  writeFileSync(join(piholeDir, 'other.log'), 'x');
  const { calls, runner } = makeRunner({ [bin.find]: findHandler });
  ctx.runner = runner;
  const { io } = makeIo();
  assert.equal(await trimCaddyLogMain(ctx, [], io), 0);
  // the find argv matches trim-caddy-log.sh:8
  assert.deepEqual(calls[0]?.argv, [
    bin.find,
    ctx.caddyLogDir,
    '-name',
    'access-*.log.gz',
    '-mmin',
    '+1440',
    '-delete',
  ]);
  assert.equal(existsSync(oldGz), false);
  assert.equal(existsSync(newGz), true);
  assert.equal(existsSync(otherGz), true);
  // the log2ram rm -f globs (trim-caddy-log.sh:11)
  assert.equal(existsSync(join(caddyDir, 'access-2026-11-14.log')), false);
  assert.equal(existsSync(join(caddyDir, 'notes.txt')), true);
  assert.equal(existsSync(join(piholeDir, 'pihole.log.1')), false);
  assert.equal(existsSync(join(piholeDir, 'other.log')), true);
});

void test('public-stats page off', () => {
  const { ctx } = makeCtx({ stats: { '2026-11-14': '_all 1 1\n' } }, NOW);
  mkdirSync(ctx.nxdPublicDir, { recursive: true });
  writeFileSync(join(ctx.nxdPublicDir, 'stats.json'), 'old');
  const { io, out } = makeIo();
  assert.equal(publicStatsMain(ctx, [], io), 0);
  assert.equal(existsSync(join(ctx.nxdPublicDir, 'stats.json')), false);
  assert.equal(outText(out), '');
});

void test('public-stats page on', () => {
  const { ctx } = makeCtx(
    {
      stats: {
        '2026-11-13': '_all 100 5\n',
        '2026-11-14': 'a/b 7 1\n_all 50 10\n',
      },
    },
    NOW,
  );
  mkdirSync(dirname(ctx.publicIndex), { recursive: true });
  writeFileSync(ctx.publicIndex, 'x');
  const { io } = makeIo();
  assert.equal(publicStatsMain(ctx, [], io), 0);
  const target = join(ctx.nxdPublicDir, 'stats.json');
  // public-stats.sh:24 — {"updated":"HH:MM","from":"FIRST","p":[…]}\n
  assert.equal(
    readFileSync(target, 'utf8'),
    '{"updated":"12:00","from":"2026-11-13","p":[' +
      '{"q":50,"b":10},{"q":150,"b":15},{"q":150,"b":15},' +
      '{"q":150,"b":15}]}\n',
  );
  assert.equal(statSync(target).mode & 0o777, 0o644);
  assert.equal(statSync(ctx.nxdPublicDir).mode & 0o777, 0o755);
});

void test('update-check', async () => {
  const { ctx } = makeCtx({}, NOW);
  writeFileSync(
    ctx.piholeVersions,
    'CORE_VERSION=5.15.1\nGITHUB_CORE_VERSION=5.15.2\n' +
      'WEB_VERSION=6.1\nGITHUB_WEB_VERSION=6.1\n' +
      'FTL_VERSION=6.4\n',
  );
  const { calls, runner } = makeRunner({
    [bin.caddy]: () => ({ stdout: 'v2.11.9 h1:abc123\n' }),
  });
  ctx.runner = runner;
  const fakeFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({ tag_name: 'v2.11.10' }),
      ok: true,
    });
  const { io } = makeIo();
  assert.equal(await checkUpdates(ctx, io, fakeFetch), 0);
  assert.deepEqual(calls[0]?.argv, [bin.caddy, 'version']);
  // update-check.sh:20 — TS/UPD/ERR lines, space-joined lists
  assert.equal(
    readFileSync(join(ctx.nxdUpdatesDir, 'status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\n` +
      'UPD=caddy v2.11.9->v2.11.10 pihole-core 5.15.1->5.15.2\n' +
      'ERR=pihole-ftl\n',
  );
});

void test('update-check failures → ERR', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [bin.caddy]: () => ({ code: 1, stderr: 'boom\n' }),
  });
  ctx.runner = runner;
  // no piholeVersions file; GitHub returns HTTP error (curl -f parity)
  const badFetch = () =>
    Promise.resolve({
      json: () => Promise.resolve({}),
      ok: false,
    });
  const { io } = makeIo();
  assert.equal(await checkUpdates(ctx, io, badFetch), 0);
  assert.equal(
    readFileSync(join(ctx.nxdUpdatesDir, 'status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nUPD=\nERR=caddy pihole-core pihole-web pihole-ftl\n`,
  );
});

void test('save-admin-log', async () => {
  const { ctx } = makeCtx({}, NOW);
  const line = '2026-11-14T12:00:01+03:00 mini sudo[1]: x\n';
  const { calls, runner } = makeRunner({
    [bin.journalctl]: () => ({ stdout: line }),
  });
  ctx.runner = runner;
  assert.equal(await saveAdminLogMain(ctx), 0);
  // no admin-log.status → no --since; the cursor is gone
  assert.deepEqual(calls[0]?.argv, [
    bin.journalctl,
    '-o',
    'short-iso',
    '_SYSTEMD_UNIT=ssh.service',
    '+',
    '_COMM=sudo',
    '+',
    '_COMM=su',
    '+',
    '_COMM=login',
  ]);
  assert.equal(readFileSync(join(ctx.adminAuditDir, 'auth.log'), 'utf8'), line);
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'admin-log.status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\n`,
  );
});

void test('save-admin-log sorts batch and dedups', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const old = '2026-11-14T10:00:00+03:00 mini sudo[1]: old';
  writeFileSync(
    join(ctx.adminAuditDir, 'auth.log'),
    `${old}\n-- No entries --\n`,
  );
  // journalctl order is broken across boots: newest timestamp first;
  // `old` is already in auth.log and must be deduped
  const out =
    '2026-11-14T12:00:00+03:00 mini sudo[3]: new\n' +
    '2026-11-14T10:30:00+03:00 mini sudo[4]: mid2\n' +
    '2026-11-14T11:00:00+03:00 mini sudo[2]: mid\n' +
    `${old}\n` +
    '-- No entries --\n';
  const { runner } = makeRunner({
    [bin.journalctl]: () => ({ stdout: out }),
  });
  ctx.runner = runner;
  assert.equal(await saveAdminLogMain(ctx), 0);
  // appended in timestamp order; `old` and '-- No entries --' are skipped
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'auth.log'), 'utf8'),
    `${old}\n-- No entries --\n` +
      '2026-11-14T10:30:00+03:00 mini sudo[4]: mid2\n' +
      '2026-11-14T11:00:00+03:00 mini sudo[2]: mid\n' +
      '2026-11-14T12:00:00+03:00 mini sudo[3]: new\n',
  );
});

void test('save-admin-log --since window and status advance', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const prevTs = Math.floor(NOW / 1000) - 7200;
  writeFileSync(join(ctx.adminAuditDir, 'admin-log.status'), `TS=${prevTs}\n`);
  const { calls, runner } = makeRunner({
    [bin.journalctl]: () => ({ stdout: '' }),
  });
  ctx.runner = runner;
  assert.equal(await saveAdminLogMain(ctx), 0);
  const argv = calls[0]?.argv ?? [];
  const i = argv.indexOf('--since');
  assert.equal(argv[i + 1], localYmdHms((prevTs - 3600) * 1000));
  // empty output appends nothing, but the status still advances to now
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'admin-log.status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\n`,
  );
});

void test('save-admin-log journalctl failure', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(join(ctx.adminAuditDir, 'admin-log.status'), 'TS=1\n');
  const { runner } = makeRunner({
    [bin.journalctl]: () => ({ code: 1, stdout: 'partial\n' }),
  });
  ctx.runner = runner;
  // nonzero exit → nothing appended, status untouched so the window self-heals
  assert.equal(await saveAdminLogMain(ctx), 1);
  assert.equal(existsSync(join(ctx.adminAuditDir, 'auth.log')), false);
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'admin-log.status'), 'utf8'),
    'TS=1\n',
  );
});

void test('file-check no baseline', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { runner } = makeRunner({
    [bin.awk]: awkHandler,
    [bin.find]: findHandler,
    [bin.xargs]: xargsHandler,
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await fileCheckMain(ctx, [], io), 1);
  assert.equal(outText(out), 'no baseline yet. run: file-check accept\n');
});

void test('file-check accept/check/diff cycle', async () => {
  const { ctx } = makeCtx({}, NOW);
  const fc = ctx.fileCheckPaths[0];
  mkdirSync(join(fc, 'sub'), { recursive: true });
  writeFileSync(join(fc, 'a.txt'), 'hello\n');
  writeFileSync(join(fc, 'sub', 'b.txt'), 'world\n');
  symlinkSync('a.txt', join(fc, 'link'));
  const { runner } = makeRunner({
    [bin.awk]: awkHandler,
    [bin.find]: findHandler,
    [bin.xargs]: xargsHandler,
  });
  ctx.runner = runner;

  // accept → files.base with sorted "path\thash" + "path\tlink:target"
  const io1 = makeIo();
  assert.equal(await fileCheckMain(ctx, ['accept'], io1.io), 0);
  assert.equal(outText(io1.out), 'baseline saved: 3 entries\n');
  const h = (s: string) => createHash('sha256').update(s).digest('hex');
  const expected = [
    `${join(fc, 'a.txt')}\t${h('hello\n')}`,
    `${join(fc, 'link')}\tlink:a.txt`,
    `${join(fc, 'sub', 'b.txt')}\t${h('world\n')}`,
  ]
    .sort()
    .map((l) => `${l}\n`)
    .join('');
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'files.base'), 'utf8'),
    expected,
  );

  // unchanged → Files · OK
  const io2 = makeIo();
  assert.equal(await fileCheckMain(ctx, [], io2.io), 0);
  assert.equal(outText(io2.out), 'Files · OK\n');

  // one change → report + files.log + files.reported
  writeFileSync(join(fc, 'a.txt'), 'hello!\n');
  const io3 = makeIo();
  assert.equal(await fileCheckMain(ctx, [], io3.io), 0);
  const changedLine = `changed ${join(fc, 'a.txt')}`;
  assert.equal(outText(io3.out), `Files · 1 changed\n  ${changedLine}\n`);
  const log = readFileSync(join(ctx.adminAuditDir, 'files.log'), 'utf8');
  assert.equal(log, `${isoLocal(NOW)} ${changedLine}\n`);
  const sum = createHash('sha256').update(`${changedLine}\n`).digest('hex');
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'files.reported'), 'utf8'),
    `${sum}  -\n`,
  );

  // identical change-set → reported hash matches → log NOT appended again
  const io4 = makeIo();
  assert.equal(await fileCheckMain(ctx, [], io4.io), 0);
  assert.equal(outText(io4.out), `Files · 1 changed\n  ${changedLine}\n`);
  assert.equal(readFileSync(join(ctx.adminAuditDir, 'files.log'), 'utf8'), log);

  // added + changed + removed in one run, rows sorted
  writeFileSync(join(fc, 'sub', 'b.txt'), 'WORLD\n');
  writeFileSync(join(fc, 'c.txt'), 'new\n');
  unlinkSync(join(fc, 'link'));
  const io5 = makeIo();
  assert.equal(await fileCheckMain(ctx, [], io5.io), 0);
  assert.equal(
    outText(io5.out),
    'Files · 4 changed\n' +
      `  added ${join(fc, 'c.txt')}\n` +
      `  changed ${join(fc, 'a.txt')}\n` +
      `  changed ${join(fc, 'sub', 'b.txt')}\n` +
      `  removed ${join(fc, 'link')}\n`,
  );
});

// ---------- S4a safesearch-update ----------

// dig answers per "<target> <type>"; documentation-range IPs only
const SAFE_ANSWERS: Record<string, string> = {
  'forcesafesearch.google.com A': '192.0.2.9\n2001:db8::9\n',
  'forcesafesearch.google.com AAAA': '2001:db8::1\n',
  'restrict.youtube.com A': '192.0.2.20\n',
  'restrict.youtube.com AAAA': '2001:db8::20\n',
  'safe.duckduckgo.com A': '192.0.2.11\n192.0.2.10\n', // unsorted on purpose
  'safe.duckduckgo.com AAAA': '2001:db8::10\n',
  'strict.bing.com A': '192.0.2.2\n',
  'strict.bing.com AAAA': '',
};

// safesearch-update.sh:10-22 render of SAFE_ANSWERS (IPs sorted per target)
const SAFE_CONTENT =
  'return {\n' +
  '  ["forcesafesearch.google.com"] = "192.0.2.9,2001:db8::1,2001:db8::9",\n' +
  '  ["strict.bing.com"] = "192.0.2.2",\n' +
  '  ["safe.duckduckgo.com"] = "192.0.2.10,192.0.2.11,2001:db8::10",\n' +
  '  ["restrict.youtube.com"] = "192.0.2.20,2001:db8::20",\n' +
  '}\n';

void test('safesearch-update writes on change', async () => {
  const { ctx } = makeCtx();
  const { calls, runner } = makeRunner({
    [bin.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // no safesearch.lua yet → cmp -s fails → write path (safesearch-update.sh:23,28-30)
  assert.equal(await safesearchUpdateMain(ctx, [], io), 0);
  assert.equal(outText(out), `wrote ${ctx.safesearchLua}\n`);
  assert.equal(readFileSync(ctx.safesearchLua, 'utf8'), SAFE_CONTENT);
  assert.equal(statSync(ctx.safesearchLua).mode & 0o777, 0o644);
  assert.equal(calls.length, 8); // 4 targets × A+AAAA
});

void test('safesearch-update no change', async () => {
  const { ctx } = makeCtx({ safesearchLua: SAFE_CONTENT });
  const { runner } = makeRunner({
    [bin.dig]: digHandler(SAFE_ANSWERS),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await safesearchUpdateMain(ctx, [], io), 0);
  assert.equal(outText(out), 'no change\n');
  assert.equal(readFileSync(ctx.safesearchLua, 'utf8'), SAFE_CONTENT);
});

void test('safesearch-update resolve failure keeps old file', async () => {
  const old = 'return {\n  ["old"] = "192.0.2.1",\n}\n';
  const { ctx } = makeCtx({ safesearchLua: old });
  const answers = { ...SAFE_ANSWERS };
  delete answers['strict.bing.com A'];
  delete answers['strict.bing.com AAAA'];
  const { calls, runner } = makeRunner({
    [bin.dig]: digHandler(answers),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // safesearch-update.sh:15-18 — first empty target stops the run
  assert.equal(await safesearchUpdateMain(ctx, [], io), 1);
  assert.equal(
    outText(out),
    'failed to resolve strict.bing.com, keeping the old file\n',
  );
  assert.equal(readFileSync(ctx.safesearchLua, 'utf8'), old);
  assert.equal(calls.length, 4); // google A+AAAA, bing A+AAAA — stops at bing
});

// ---------- S4b ovh-dyn ----------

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

// ---------- S4c sync-dnsdist-cert ----------

void test('sync-dnsdist-cert copies cert and restarts dnsdist', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.chown]: () => ({}),
    [bin.install]: () => ({}),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // sync-dnsdist-cert.sh:8-13 — dir 750 root:_dnsdist, two installs
  // 640 root:_dnsdist, restart, echo
  assert.equal(await syncDnsdistCertMain(ctx, [], io), 0);
  assert.equal(
    outText(out),
    'dnsdist certificate synced and dnsdist restarted\n',
  );
  assert.equal(statSync(ctx.dnsdistTlsDir).mode & 0o777, 0o750);
  const src = join(
    ctx.caddyAcmeDir,
    'wildcard_.example.com',
    'wildcard_.example.com',
  );
  assert.deepEqual(
    calls.map((c) => c.argv),
    [
      [bin.chown, 'root:_dnsdist', ctx.dnsdistTlsDir],
      [
        bin.install,
        '-o',
        'root',
        '-g',
        '_dnsdist',
        '-m',
        '640',
        `${src}.crt`,
        join(ctx.dnsdistTlsDir, 'wildcard.crt'),
      ],
      [
        bin.install,
        '-o',
        'root',
        '-g',
        '_dnsdist',
        '-m',
        '640',
        `${src}.key`,
        join(ctx.dnsdistTlsDir, 'wildcard.key'),
      ],
      [bin.systemctl, 'restart', 'dnsdist'],
    ],
  );
});

void test('sync-dnsdist-cert install .key failure stops before restart', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.chown]: () => ({}),
    // sync-dnsdist-cert.sh:11 — set -e: the .key install fails after .crt
    // already landed; dnsdist must NOT restart
    [bin.install]: (argv) =>
      argv.at(-1) === join(ctx.dnsdistTlsDir, 'wildcard.key')
        ? { code: 1 }
        : {},
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await syncDnsdistCertMain(ctx, [], io), 1);
  assert.equal(outText(out), '');
  assert.equal(calls.length, 3); // chown + install crt + install key
  assert.ok(calls.every((c) => c.argv[0] !== bin.systemctl));
});

void test('sync-dnsdist-cert chown failure stops everything', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    // sync-dnsdist-cert.sh:9 — chown fails → no install, no restart
    [bin.chown]: () => ({ code: 1 }),
    [bin.install]: () => ({}),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { io } = makeIo();
  assert.equal(await syncDnsdistCertMain(ctx, [], io), 1);
  assert.deepEqual(
    calls.map((c) => c.argv),
    [[bin.chown, 'root:_dnsdist', ctx.dnsdistTlsDir]],
  );
});

void test('sync-dnsdist-cert restart failure returns its code', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.chown]: () => ({}),
    [bin.install]: () => ({}),
    // sync-dnsdist-cert.sh:12 — set -e: restart is the last fallible step
    [bin.systemctl]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await syncDnsdistCertMain(ctx, [], io), 1);
  assert.equal(outText(out), '');
  assert.equal(calls.length, 4); // chown + 2 installs + restart
});

void test('sync-dnsdist-cert missing config.env → wildcard_. paths', async () => {
  const { ctx } = makeCtx(); // no configEnv preset → file absent
  const { calls, runner } = makeRunner({
    [bin.chown]: () => ({}),
    [bin.install]: () => ({}),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { io } = makeIo();
  // sync-dnsdist-cert.sh:2,6 — bash's failed `.` leaves DOMAIN unset →
  // the literal `wildcard_.` prefix keeps its trailing dot
  assert.equal(await syncDnsdistCertMain(ctx, [], io), 0);
  const src = join(ctx.caddyAcmeDir, 'wildcard_.', 'wildcard_.');
  assert.equal(calls[1]?.argv[7], `${src}.crt`);
  assert.equal(calls[2]?.argv[7], `${src}.key`);
});

// ---------- S4e update-caddy ----------

// update-caddy.sh:9,18,35 fixtures; :15-17 module list
const CADDY_V_OLD = 'v2.8.4 h1:oldbuild\n';
const CADDY_V_NEW = 'v2.9.0 h1:newbuild\n';
const MODULES_OK = 'http.handlers.ovh\nhttp.handlers.layer4\n';
const CADDY_OVH_ENV = [
  'OVH_ENDPOINT=https://api.ovh.test/1.0',
  'OVH_APPLICATION_KEY=appkey',
  'OVH_APPLICATION_SECRET=appsecret',
  'OVH_CONSUMER_KEY=conkey',
  '',
].join('\n');

// The built binary's argv[0] is a random mkdtemp path → the '*' fallback
// dispatches on argv[1]; bin.caddy version answers OLD until the swap
// install lands, then NEW (update-caddy.sh:9 vs :35 — same path, the
// install replaced its content)
const caddyRunner = (
  o: {
    buildCode?: number;
    isActiveCode?: number;
    listModules?: string;
    validateCode?: number;
    versionCode?: number;
  } = {},
) => {
  let installed = false;
  return makeRunner({
    '*': (argv) => {
      if (argv[1] === 'list-modules') {
        return { stdout: o.listModules ?? MODULES_OK };
      }
      if (argv[1] === 'version') {
        return { stdout: CADDY_V_NEW };
      }
      if (argv[1] === 'validate') {
        return { code: o.validateCode ?? 0 };
      }
      return {};
    },
    [bin.caddy]: () =>
      o.versionCode !== undefined
        ? { code: o.versionCode }
        : { stdout: installed ? CADDY_V_NEW : CADDY_V_OLD },
    [bin.chown]: () => ({}),
    [bin.cp]: () => ({}),
    [bin.install]: () => {
      installed = true;
      return {};
    },
    [bin.systemctl]: (argv) =>
      argv[1] === 'is-active' ? { code: o.isActiveCode ?? 0 } : {},
    [bin.xcaddy]: () => ({ code: o.buildCode ?? 0 }),
  });
};

void test('update-caddy --build-only stops before the swap', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner();
  ctx.runner = runner;
  const { io, out } = makeIo();
  // update-caddy.sh:9-23 — version, build, module checks, version,
  // --build-only exit; nothing from :25 on
  assert.equal(await updateCaddyMain(ctx, ['--build-only'], io), 0);
  assert.equal(
    outText(out),
    'old version: v2.8.4 h1:oldbuild\nnew version: v2.9.0 h1:newbuild\nbuild ok, not installed\n',
  );
  assert.equal(calls.length, 4);
  const built = calls[2].argv[0] ?? '';
  assert.ok(built.includes('nxd-caddy-'));
  assert.ok(built.endsWith('/caddy'));
  assert.deepEqual(calls[0].argv, [bin.caddy, 'version']);
  assert.deepEqual(calls[1].argv.slice(0, 7), [
    bin.xcaddy,
    'build',
    '--with',
    'github.com/caddy-dns/ovh',
    '--with',
    'github.com/mholt/caddy-l4',
    '--output',
  ]);
  assert.equal(calls[1].argv.at(-1), built);
  // update-caddy.sh:6,10 — GOMAXPROCS + the PATH augmentation on xcaddy
  const xcaddyEnv = calls[1].options.env as Record<string, string>;
  assert.equal(xcaddyEnv.GOMAXPROCS, '2');
  assert.ok(xcaddyEnv.PATH.endsWith(':/usr/local/go/bin:/home/markus/go/bin'));
  assert.deepEqual(calls[2].argv, [built, 'list-modules']);
  assert.deepEqual(calls[3].argv, [built, 'version']);
});

void test('update-caddy swaps the binary and reports the new version', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner();
  ctx.runner = runner;
  const { io, out } = makeIo();
  // update-caddy.sh:25-35 — validate(env) → chown → cp prev → stop →
  // install → start → is-active → final version
  assert.equal(await updateCaddyMain(ctx, [], io), 0);
  const built = calls[2].argv[0] ?? '';
  assert.equal(
    outText(out),
    'old version: v2.8.4 h1:oldbuild\nnew version: v2.9.0 h1:newbuild\nok: Caddy running, version v2.9.0 h1:newbuild\n',
  );
  assert.deepEqual(
    calls.map((c) => c.argv),
    [
      [bin.caddy, 'version'],
      [
        bin.xcaddy,
        'build',
        '--with',
        'github.com/caddy-dns/ovh',
        '--with',
        'github.com/mholt/caddy-l4',
        '--output',
        built,
      ],
      [built, 'list-modules'],
      [built, 'version'],
      [built, 'validate', '--config', ctx.caddyfile],
      [bin.chown, '-R', 'caddy:caddy', ctx.caddyLogDir],
      [bin.cp, bin.caddy, `${bin.caddy}.prev`],
      [bin.systemctl, 'stop', 'caddy'],
      [bin.install, '-m', '755', built, bin.caddy],
      [bin.systemctl, 'start', 'caddy'],
      [bin.systemctl, 'is-active', '--quiet', 'caddy'],
      [bin.caddy, 'version'],
    ],
  );
  // update-caddy.sh:25 — validate gets config.env + ovh.env merged
  const validateEnv = calls[4].options.env as Record<string, string>;
  assert.equal(validateEnv.DOMAIN, 'example.com');
  assert.equal(validateEnv.OVH_ENDPOINT, 'https://api.ovh.test/1.0');
  assert.equal(validateEnv.OVH_APPLICATION_KEY, 'appkey');
  assert.equal(validateEnv.OVH_APPLICATION_SECRET, 'appsecret');
  assert.equal(validateEnv.OVH_CONSUMER_KEY, 'conkey');
});

void test('update-caddy missing ovh module stops before new version', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner({
    listModules: 'http.handlers.layer4\n',
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // update-caddy.sh:16 — grep -q ovh fails → exit 1 before :18
  assert.equal(await updateCaddyMain(ctx, [], io), 1);
  assert.equal(errText(err), 'ovh module missing\n');
  assert.equal(outText(out), 'old version: v2.8.4 h1:oldbuild\n');
  assert.equal(calls.length, 3); // version, build, list-modules
});

void test('update-caddy missing layer4 module stops before new version', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner({
    listModules: 'http.handlers.ovh\nhttp.handlers.foo\n',
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // update-caddy.sh:17 — ovh passed, layer4 fails
  assert.equal(await updateCaddyMain(ctx, [], io), 1);
  assert.equal(errText(err), 'layer4 module missing\n');
  assert.equal(outText(out), 'old version: v2.8.4 h1:oldbuild\n');
  assert.equal(calls.length, 3);
});

void test('update-caddy xcaddy build failure returns its code', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner({ buildCode: 1 });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // update-caddy.sh:10-13 — set -e: build failure exits with its code
  assert.equal(await updateCaddyMain(ctx, [], io), 1);
  assert.equal(outText(out), 'old version: v2.8.4 h1:oldbuild\n');
  assert.equal(calls.length, 2); // version + build
});

void test('update-caddy validate failure stops before the swap', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner({ validateCode: 1 });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // update-caddy.sh:25 — the inner bash -c's last-command status feeds
  // set -e → exit code, nothing from :26 on
  assert.equal(await updateCaddyMain(ctx, [], io), 1);
  assert.equal(
    outText(out),
    'old version: v2.8.4 h1:oldbuild\nnew version: v2.9.0 h1:newbuild\n',
  );
  assert.equal(calls.length, 5); // through validate
  assert.ok(
    calls.every(
      (c) =>
        c.argv[0] !== bin.chown &&
        c.argv[0] !== bin.cp &&
        c.argv[0] !== bin.install &&
        c.argv[0] !== bin.systemctl,
    ),
  );
});

void test('update-caddy inactive caddy restores caddy.prev', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { calls, runner } = caddyRunner({ isActiveCode: 3 });
  ctx.runner = runner;
  const { err, io } = makeIo();
  // update-caddy.sh:34-40 — is-active fails → restore + exit 1
  assert.equal(await updateCaddyMain(ctx, [], io), 1);
  assert.equal(
    errText(err),
    'Caddy failed to start, restoring previous binary\n',
  );
  assert.deepEqual(calls.at(-2)?.argv, [
    bin.install,
    '-m',
    '755',
    `${bin.caddy}.prev`,
    bin.caddy,
  ]);
  assert.deepEqual(calls.at(-1)?.argv, [bin.systemctl, 'start', 'caddy']);
});

void test('update-caddy masked version failures print empty versions', async () => {
  const { ctx } = fixtureCtx({ caddyOvhEnv: CADDY_OVH_ENV });
  const { runner } = caddyRunner({ versionCode: 1 });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // update-caddy.sh:9,35 — $(caddy version) failure is masked by echo;
  // the built binary's :18 probe still answers
  assert.equal(await updateCaddyMain(ctx, [], io), 0);
  assert.equal(
    outText(out),
    'old version: \nnew version: v2.9.0 h1:newbuild\nok: Caddy running, version \n',
  );
});

void test('update-caddy missing env files → validate env lacks the keys', async () => {
  const { ctx } = makeCtx(); // no configEnv/caddyOvhEnv presets
  const { calls, runner } = caddyRunner();
  ctx.runner = runner;
  const { io } = makeIo();
  // update-caddy.sh:25 — the inner bash -c has no set -e: validate runs
  // anyway with whatever the files provided (nothing here)
  assert.equal(await updateCaddyMain(ctx, [], io), 0);
  const validate = calls.find((c) => c.argv[1] === 'validate');
  assert.ok(validate);
  const validateEnv = validate.options.env as Record<string, string>;
  assert.equal(validateEnv.DOMAIN, undefined);
  assert.equal(validateEnv.OVH_ENDPOINT, undefined);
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

// ---------- S5 public-page.sh / build-public-page.sh ----------

void test('public-page on/off', async () => {
  const { ctx, dir } = fixtureCtx();
  const builtDir = join(dir, 'public-built');
  mkdirSync(builtDir, { recursive: true });
  writeFileSync(join(builtDir, 'index.html'), '<html>built</html>\n');
  const { err, io } = makeIo();
  assert.equal(await publicPageMain(ctx, ['bogus'], io), 1);
  assert.equal(errText(err), 'usage: public-page on|off\n');
  // 'on' without a built page fails first
  const { ctx: ctx2 } = fixtureCtx();
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await publicPageMain(ctx2, ['on'], io2), 1);
  assert.equal(errText(err2), 'build the page first: build-public-page\n');
  // 'on' installs the built page 644 and chmods the dir 755
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await publicPageMain(ctx, ['on'], io3), 0);
  assert.equal(outText(out3), 'public page on: https://example.com/\n');
  const live = ctx.publicIndex;
  assert.equal(readFileSync(live, 'utf8'), '<html>built</html>\n');
  assert.equal(statSync(live).mode & 0o777, 0o644);
  assert.equal(statSync(dirname(live)).mode & 0o777, 0o755);
  // 'off' removes it
  const { io: io4, out: out4 } = makeIo();
  assert.equal(await publicPageMain(ctx, ['off'], io4), 0);
  assert.equal(
    outText(out4),
    'public page off: https://example.com/ now aborts\n',
  );
  assert.equal(existsSync(live), false);
});

// build-public-page.sh needs a fonts dir + template; users fixture gains
// nxd_public rows covering default+kids only.
const PUB_USERS = `return {
  { user="nxd_public", profile="default", dl="d1", path="/d1", sni="s1.example.com", ecs="", acct="pub" },
  { user="nxd_public", profile="kids", dl="d2", path="/d2", sni="s2.example.com", ecs="", acct="pub" },
}
`;
const PUB_CTX = () => {
  const t = fixtureCtx({ usersLua: PUB_USERS });
  mkdirSync(t.ctx.publicFontsDir, { recursive: true });
  writeFileSync(join(t.ctx.publicFontsDir, 'f.woff2'), 'font');
  writeFileSync(
    t.ctx.publicPageTemplate,
    'HEAD\n<nav>@@TABS@@</nav>\n<main>@@CARDS@@</main>\nTAIL\n',
  );
  return t;
};

void test('build-public-page builds cards and tabs', async () => {
  const { ctx, dir } = PUB_CTX();
  const { err, io, out } = makeIo();
  assert.equal(await buildPublicPageMain(ctx, [], io), 0);
  assert.equal(errText(err), '');
  assert.equal(outText(out), 'built. publish with: public-page on\n');
  const html = readFileSync(join(ctx.publicBuiltDir, 'index.html'), 'utf8');
  // tabs concatenated with NO separator inside the @@TABS@@ line
  assert.ok(
    html.includes('<nav><button type="button" role="tab" data-tab="default">'),
  );
  assert.ok(html.includes('data-tab="kids"'));
  assert.ok(!html.includes('@@TABS@@') && !html.includes('@@CARDS@@'));
  // cards for default+kids only, values substituted
  assert.ok(html.includes('<section class="card rec" id="p-default">'));
  assert.ok(html.includes('id="p-kids"'));
  assert.ok(!html.includes('id="p-ads"'));
  assert.ok(html.includes('/d1/nxd_doh.mobileconfig'));
  assert.ok(html.includes('https://example.com/d1'));
  assert.ok(html.includes('s1.example.com'));
  // fonts copied to both build and live dirs
  assert.equal(
    readFileSync(join(ctx.publicBuiltDir, 'fonts', 'f.woff2'), 'utf8'),
    'font',
  );
  assert.equal(
    readFileSync(join(dir, 'public-root', 'fonts', 'f.woff2'), 'utf8'),
    'font',
  );
  // live page not published → still the manual hint; a second run after
  // public-page on updates it live
  const { io: io2 } = makeIo();
  assert.equal(await publicPageMain(ctx, ['on'], io2), 0);
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await buildPublicPageMain(ctx, [], io3), 0);
  assert.equal(
    outText(out3),
    'built and updated the live page: https://example.com/\n',
  );
  assert.equal(readFileSync(ctx.publicIndex, 'utf8'), html);
});

void test('build-public-page errors', async () => {
  const { ctx } = PUB_CTX();
  const { err, io } = makeIo();
  assert.equal(await buildPublicPageMain(ctx, ['ghost'], io), 1);
  assert.equal(errText(err), 'user not found: ghost\n');
  // user with rows but none of the 4 card profiles
  const { ctx: ctx2 } = PUB_CTX();
  writeFileSync(
    ctx2.usersLua,
    'return {\n  { user="nxd_public", profile="work", dl="d1", path="/d1", sni="s.example.com", ecs="", acct="pub" },\n}\n',
  );
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await buildPublicPageMain(ctx2, [], io2), 1);
  assert.equal(errText(err2), 'no profiles found for nxd_public\n');
  // no .woff2 fonts → deploy hint
  const { ctx: ctx3 } = PUB_CTX();
  unlinkSync(join(ctx3.publicFontsDir, 'f.woff2'));
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await buildPublicPageMain(ctx3, [], io3), 1);
  assert.equal(
    errText(err3),
    `no fonts in ${ctx3.publicFontsDir}, run deploy first\n`,
  );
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

void test('live arg validation', async () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(await liveMain(ctx, ['3'], io), 1);
  assert.equal(await liveMain(ctx, ['abc'], io), 1);
  assert.equal(
    outText(out),
    'usage: live [seconds, min 5]\nusage: live [seconds, min 5]\n',
  );
});

// ---------- S9 backup-infra.sh / backup-disk.sh / restore-test.sh ----------

void test('backup-infra manual', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(join(ctx.backupRoot, 'opt', 'nxd', 'dns'), { recursive: true });
  mkdirSync(join(ctx.backupRoot, 'etc', 'pihole'), { recursive: true });
  mkdirSync(ctx.backupOutDir, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({});
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await backupInfraMain(ctx, [], io), 0);
  // the state commands in 4f2724a:dns/scripts/system/backup-infra.sh:9-16 order
  assert.deepEqual(calls[0]?.argv, [bin.ufw, 'status', 'numbered']);
  assert.deepEqual(calls[1]?.argv, [bin.crontab, '-l', '-u', 'root']);
  assert.deepEqual(calls[2]?.argv, [bin.crontab, '-l', '-u', 'markus']);
  assert.deepEqual(calls[3]?.argv, [bin.dpkg, '--get-selections']);
  assert.deepEqual(calls[4]?.argv, [bin.aptMark, 'showhold']);
  assert.deepEqual(calls[5]?.argv, [bin.ip, '-br', 'addr']);
  assert.deepEqual(calls[6]?.argv, [
    bin.nmcli,
    '-f',
    'NAME,TYPE,DEVICE',
    'connection',
    'show',
  ]);
  assert.deepEqual(calls[7]?.argv, [
    bin.systemctl,
    'list-unit-files',
    '--state=enabled,masked',
    '--no-legend',
  ]);
  // the versions group (4f2724a:dns/scripts/system/backup-infra.sh:18-19)
  assert.deepEqual(calls[8]?.argv, [bin.uname, '-a']);
  assert.deepEqual(calls[9]?.argv, [bin.caddy, 'version']);
  assert.deepEqual(calls[10]?.argv, [bin.dnsdist, '--version']);
  assert.deepEqual(calls[11]?.argv, [bin.unbound, '-V']);
  assert.deepEqual(calls[12]?.argv, [bin.pihole, '-v']);
  assert.deepEqual(calls[13]?.argv, [bin.piholeFtl, '--teleporter']);
  // 4f2724a:dns/scripts/system/backup-infra.sh:34-37 — tar czf files.tgz -C <root> with the four
  // excludes and only the existing LIST paths, in table order
  const tarArgv = calls[14]?.argv ?? [];
  assert.equal(tarArgv[0], bin.tar);
  assert.equal(tarArgv[1], 'czf');
  assert.match(tarArgv[2] ?? '', /files\.tgz$/);
  assert.deepEqual(tarArgv.slice(3), [
    '-C',
    ctx.backupRoot,
    '--exclude=etc/pihole/pihole-FTL.db*',
    '--exclude=etc/pihole/gravity*.db',
    '--exclude=etc/pihole/listsCache',
    '--exclude=usr/local/bin/dnsproxy',
    'etc/caddy',
    'opt/nxd/dns',
    'etc/pihole',
  ]);
  // 4f2724a:dns/scripts/system/backup-infra.sh:45 — tar | gpg pipe in the workdir, last stdout off
  assert.deepEqual(calls[15]?.argv, [bin.tar, 'czf', '-', '.']);
  assert.equal(typeof calls[15]?.options.cwd, 'string');
  assert.deepEqual(calls[15]?.options.stdio, ['ignore', 'pipe', 'inherit']);
  const gpgOut = join(ctx.backupOutDir, 'infra-backup-2026-11-14.tgz.gpg');
  assert.deepEqual(calls[16]?.argv, [
    bin.gpg,
    '--pinentry-mode',
    'loopback',
    '--symmetric',
    '--cipher-algo',
    'AES256',
    '-o',
    gpgOut,
  ]);
  assert.deepEqual(calls[16]?.options.stdio, ['pipe', 'ignore', 'inherit']);
  // 4f2724a:dns/scripts/system/backup-infra.sh:46-47
  assert.deepEqual(calls[17]?.argv, [bin.chown, 'markus:', gpgOut]);
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'manual-backup.status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\n`,
  );
  assert.equal(
    statSync(join(ctx.adminAuditDir, 'manual-backup.status')).mode & 0o777,
    0o644,
  );
  assert.equal(outText(out), `backup: ${gpgOut}\n`);
  // the mktemp workdir is removed on the normal exit path too
  assert.equal(existsSync(dirname(tarArgv[2] ?? '')), false);
});

void test('backup-infra auto', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 0 }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await backupInfraMain(ctx, ['auto'], io), 0);
  const ageOut = join(
    ctx.backupMountDir,
    'infra',
    'infra-backup-2026-11-14.tgz.age',
  );
  // 4f2724a:dns/scripts/system/backup-infra.sh:41-43 — mountpoint ok → mkdir -p + tar | age pipe
  assert.equal(statSync(join(ctx.backupMountDir, 'infra')).isDirectory(), true);
  assert.deepEqual(calls.at(-2)?.argv, [bin.tar, 'czf', '-', '.']);
  assert.deepEqual(calls.at(-1)?.argv, [
    bin.age,
    '-R',
    ctx.backupRecipient,
    '-o',
    ageOut,
  ]);
  assert.equal(outText(out), `backup: ${ageOut}\n`);
  // the auto path does not write manual-backup.status (:44 vs :47)
  assert.equal(
    existsSync(join(ctx.adminAuditDir, 'manual-backup.status')),
    false,
  );
});

void test('backup-infra auto unmounted disk', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { err, io } = makeIo();
  assert.equal(await backupInfraMain(ctx, ['auto'], io), 1);
  assert.equal(errText(err), 'backup disk not mounted\n');
  // state collection and files.tgz already ran (bash order), but the
  // last call is the mountpoint guard and there is no encrypt pipe
  assert.deepEqual(calls.at(-1)?.argv, [
    bin.mountpoint,
    '-q',
    ctx.backupMountDir,
  ]);
  assert.equal(calls.at(-2)?.argv[0], bin.tar);
  assert.equal(
    calls.some((c) => c.argv[0] === bin.age),
    false,
  );
});

void test('backup-infra teleporter failure', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(ctx.backupOutDir, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.piholeFtl]: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { err, io } = makeIo();
  // 4f2724a:dns/scripts/system/backup-infra.sh:20 — the `|| echo` keeps the run going
  assert.equal(await backupInfraMain(ctx, [], io), 0);
  assert.equal(errText(err), 'teleporter failed: export it from the web UI\n');
  assert.equal(
    calls.some((c) => c.argv[0] === bin.gpg),
    true,
  );
});

void test('backup-infra collectState writes the state files', async () => {
  const { ctx } = makeCtx({}, NOW);
  const work = mkdtempSync(join(tmpdir(), 'collect-state-'));
  const { runner } = makeRunner({
    [bin.crontab]: () => ({ code: 1, stdout: 'partial\n' }),
    [bin.dnsdist]: () => ({ stdout: 'dnsdist 1.9\nsecond line\n' }),
    [bin.piholeFtl]: () => ({ code: 1 }),
    [bin.ufw]: () => ({ stdout: 'Status: active\n' }),
    [bin.unbound]: () => ({ stdout: 'Version 1.2\nmore\n' }),
  });
  ctx.runner = runner;
  const { err, io } = makeIo();
  await collectState(ctx, work, io);
  const s = join(work, 'state');
  assert.equal(readFileSync(join(s, 'ufw.txt'), 'utf8'), 'Status: active\n');
  // a `|| true` command still writes the stdout that arrived
  assert.equal(readFileSync(join(s, 'root-crontab.txt'), 'utf8'), 'partial\n');
  assert.equal(
    readFileSync(join(s, 'hostname.txt'), 'utf8'),
    `${hostname()}\n`,
  );
  // versions.txt: dnsdist/unbound keep their first line like | head -n1
  const v = readFileSync(join(s, 'versions.txt'), 'utf8');
  assert.ok(v.includes('dnsdist 1.9\n'));
  assert.ok(!v.includes('second line'));
  assert.ok(v.includes('Version 1.2\n'));
  assert.ok(!v.includes('more'));
  assert.equal(errText(err), 'teleporter failed: export it from the web UI\n');
});

void test('backup-infra infraList filters to existing paths', () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupRoot, 'etc', 'caddy'), { recursive: true });
  mkdirSync(join(ctx.backupRoot, 'usr', 'local', 'bin'), {
    recursive: true,
  });
  writeFileSync(join(ctx.backupRoot, 'etc', 'motd'), 'x');
  // 4f2724a:dns/scripts/system/backup-infra.sh:23-32 — table order, missing entries dropped
  assert.deepEqual(infraList(ctx.backupRoot), [
    'etc/caddy',
    'etc/motd',
    'usr/local/bin',
  ]);
});

void test('backup-disk', async () => {
  const { ctx } = makeCtx({}, NOW);
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const oldAge = join(infra, 'infra-backup-2026-11-05.tgz.age');
  const newAge = join(infra, 'infra-backup-2026-11-13.tgz.age');
  writeFileSync(oldAge, 'OLD');
  writeFileSync(newAge, 'NEWDATA');
  const t9 = new Date(Date.now() - 9 * 86400000);
  utimesSync(oldAge, t9, t9);
  const { calls, runner } = makeRunner({
    [bin.df]: (argv) =>
      argv.includes('--output=avail')
        ? { stdout: ' Avail\n 9G\n' }
        : {
            stdout:
              'Filesystem  Size  Used Avail Use% Mounted on\n' +
              '/dev/sdb1   10G  1.0G  9.0G  10% /mnt/backup\n',
          },
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 1 }),
    [process.execPath]: () => ({ stdout: `backup: ${newAge}\n` }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await backupDiskMain(ctx, [], io), 0);
  // 4f2724a:dns/scripts/system/backup-disk.sh:5 — mountpoint said not-mounted → mount ran
  assert.deepEqual(calls[0]?.argv, [bin.mountpoint, '-q', ctx.backupMountDir]);
  assert.deepEqual(calls[1]?.argv, [bin.mount, ctx.backupMountDir]);
  // 4f2724a:dns/scripts/system/backup-disk.sh:7 — the child spawn: node <…/backup-infra.ts> auto
  const childArgv = calls[2]?.argv ?? [];
  assert.equal(childArgv[0], process.execPath);
  assert.match(childArgv[1] ?? '', /backup-infra\.ts$/);
  assert.equal(childArgv[2], 'auto');
  // 4f2724a:dns/scripts/system/backup-disk.sh:9-11
  assert.deepEqual(calls[3]?.argv, [
    bin.rsync,
    '-a',
    '--delete',
    `${ctx.adminAuditDir}/`,
    `${join(ctx.backupMountDir, 'admin-audit')}/`,
  ]);
  assert.deepEqual(calls[4]?.argv, [
    bin.find,
    join(ctx.backupMountDir, 'infra'),
    '-name',
    'infra-backup-*.tgz.age',
    '-mtime',
    '+7',
    '-delete',
  ]);
  assert.deepEqual(calls[5]?.argv, [bin.df, '-h', ctx.backupMountDir]);
  // the >7d archive is pruned, the fresh one kept
  assert.equal(existsSync(oldAge), false);
  assert.equal(existsSync(newAge), true);
  // the child's backup: line then the df last line
  assert.equal(
    outText(out),
    `backup: ${newAge}\n/dev/sdb1   10G  1.0G  9.0G  10% /mnt/backup\n`,
  );
  // 4f2724a:dns/scripts/system/backup-disk.sh:13-18 — TS/SIZE/COUNT/FREE after the prune
  assert.equal(
    readFileSync(join(ctx.adminAuditDir, 'backup.status'), 'utf8'),
    `TS=${Math.floor(NOW / 1000)}\nSIZE=7\nCOUNT=1\nFREE=9G\n`,
  );
  // the disk is unmounted again on the success path too
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
});

void test('backup-disk already mounted', async () => {
  const { ctx } = makeCtx({}, NOW);
  const infra = join(ctx.backupMountDir, 'infra');
  mkdirSync(infra, { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  writeFileSync(join(infra, 'infra-backup-2026-11-13.tgz.age'), 'x');
  const { calls, runner } = makeRunner({
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({}),
  });
  ctx.runner = runner;
  const { io } = makeIo();
  assert.equal(await backupDiskMain(ctx, [], io), 0);
  assert.equal(
    calls.some((c) => c.argv[0] === bin.mount),
    false,
  );
});

void test('backup-disk child failure still umounts', async () => {
  const { ctx } = makeCtx({}, NOW);
  const { calls, runner } = makeRunner({
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({ code: 1, stdout: 'partial\n' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await backupDiskMain(ctx, [], io), 1);
  // the child's stdout is still forwarded, then the run stops
  assert.equal(outText(out), 'partial\n');
  assert.equal(
    calls.some((c) => c.argv[0] === bin.rsync),
    false,
  );
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
});

void test('backup-disk empty infra dir', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(join(ctx.backupMountDir, 'infra'), { recursive: true });
  mkdirSync(ctx.adminAuditDir, { recursive: true });
  const { calls, runner } = makeRunner({
    [bin.find]: findHandler,
    [bin.mountpoint]: () => ({ code: 0 }),
    [process.execPath]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io } = makeIo();
  // 4f2724a:dns/scripts/system/backup-disk.sh:12 — the ls glob finds nothing → diagnostic + pipefail
  assert.equal(await backupDiskMain(ctx, [], io), 2);
  assert.equal(
    errText(err),
    `ls: cannot access '${join(ctx.backupMountDir, 'infra')}/infra-backup-*.tgz.age': No such file or directory\n`,
  );
  assert.deepEqual(calls.at(-1)?.argv, [bin.umount, ctx.backupMountDir]);
  assert.equal(existsSync(join(ctx.adminAuditDir, 'backup.status')), false);
});

void test('restore-test usage errors', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'a.tgz.gpg');
  writeFileSync(bak, 'x');
  const cases: string[][] = [
    [],
    ['--key'],
    [bak, 'second'],
    [join(dir, 'missing.tgz.gpg')],
    ['-h'],
  ];
  for (const args of cases) {
    const { err, io } = makeIo();
    // 4f2724a:dns/scripts/system/restore-test.sh:8 — usage() exits 2, even for -h
    assert.equal(await restoreTestMain(ctx, args, io), 2, JSON.stringify(args));
    assert.equal(
      errText(err),
      'usage: restore-test.ts [--key <age-identity-file>] <backup-file>\n',
      JSON.stringify(args),
    );
  }
});

void test('restore-test decrypt failures', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const zip = join(dir, 'b.zip');
  writeFileSync(zip, 'x');
  let io = makeIo();
  assert.equal(await restoreTestMain(ctx, [zip], io.io), 1);
  assert.equal(
    outText(io.out),
    'FAIL decrypt: unknown backup type (expected .gpg or .age)\n',
  );
  const age = join(dir, 'b.tgz.age');
  writeFileSync(age, 'x');
  io = makeIo();
  assert.equal(await restoreTestMain(ctx, [age], io.io), 1);
  assert.equal(
    outText(io.out),
    'FAIL decrypt: .age backup needs --key <identity-file>\n',
  );
  // --key given but the key file does not exist → same FAIL
  io = makeIo();
  assert.equal(
    await restoreTestMain(ctx, ['--key', join(dir, 'nokey'), age], io.io),
    1,
  );
  assert.equal(
    outText(io.out),
    'FAIL decrypt: .age backup needs --key <identity-file>\n',
  );
});

void test('restore-test gpg failure filters stderr', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.gpg');
  writeFileSync(bak, 'x');
  const { calls, runner } = makeRunner({
    gpg: () => ({
      code: 1,
      stderr:
        'gpg: decryption failed: passphrase needed\n' +
        'gpg: Pinentry error\n' +
        'real error 1\nreal error 2\nreal error 3\n' +
        'real error 4\nreal error 5\nreal error 6\n',
    }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await restoreTestMain(ctx, [bak], io), 1);
  // 4f2724a:dns/scripts/system/restore-test.sh:34 — `gpg -d -o <outer> <bak>`; the err filter is
  // sed 's/^/  /' | grep -v 'passphrase\|Pinentry' | head -5
  assert.deepEqual(calls[0]?.argv.slice(0, 2), ['gpg', '-d']);
  assert.equal(calls[0]?.argv.at(-1), bak);
  assert.equal(
    outText(out),
    `FAIL decrypt: gpg could not decrypt ${bak}\n` +
      '  real error 1\n  real error 2\n  real error 3\n' +
      '  real error 4\n  real error 5\n',
  );
});

void test('restore-test age failure shows raw head -3 stderr', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'AGE-SECRET-KEY-x');
  const { calls, runner } = makeRunner({
    age: () => ({ code: 1, stderr: 'err1\nerr2\nerr3\nerr4\n' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await restoreTestMain(ctx, ['--key', key, bak], io), 1);
  // 4f2724a:dns/scripts/system/restore-test.sh:38 — `age -d -i <key> -o <outer> <bak>`, head -3 raw
  assert.deepEqual(calls[0]?.argv.slice(0, 3), ['age', '-d', '-i']);
  assert.equal(calls[0]?.argv.at(-1), bak);
  assert.equal(
    outText(out),
    `FAIL decrypt: age could not decrypt ${bak}\nerr1\nerr2\nerr3\n`,
  );
});

void test('restore-test outer extract failure', async () => {
  const { ctx, dir } = makeCtx({}, NOW);
  const bak = join(dir, 'b.tgz.age');
  const key = join(dir, 'key.txt');
  writeFileSync(bak, 'x');
  writeFileSync(key, 'k');
  const { runner } = makeRunner({
    tar: () => ({ code: 1 }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await restoreTestMain(ctx, ['--key', key, bak], io), 1);
  assert.equal(
    outText(out),
    'FAIL extract: outer archive is not a readable tar\n',
  );
});

// a full-pass fixture: files.tgz + a zip in the outer root, every
// need_dir/need_file path and one cert leaf inside rootfs
const makeBackupFixture = (root: string, rootfs: string): void => {
  mkdirSync(root, { recursive: true });
  mkdirSync(rootfs, { recursive: true });
  writeFileSync(join(root, 'files.tgz'), 'tgz');
  writeFileSync(join(root, 'teleporter-2026.zip'), 'zip');
  mkdirSync(join(root, 'state'), { recursive: true });
  for (const f of ['packages.txt', 'versions.txt', 'hostname.txt', 'ufw.txt']) {
    writeFileSync(join(root, 'state', f), 'x');
  }
  for (const d of [
    'etc',
    'opt',
    'srv',
    'usr/local',
    'var/lib/caddy',
    'var/lib/admin-audit',
    'home/markus',
    'opt/nxd/dns/data',
    'etc/caddy',
    'etc/pihole',
    'etc/dnsdist',
    'etc/unbound',
    'etc/systemd/system',
    'etc/ufw',
    'etc/cron.d',
    'etc/ssh',
    'etc/NetworkManager/system-connections',
    'home/markus/configs',
    'home/markus/.ssh',
    'var/spool/cron/crontabs',
    'etc/apt/apt.conf.d/20auto-upgrades',
    'etc/apt/sources.list.d',
    'etc/apt/preferences.d',
    'etc/apt/keyrings',
    'etc/dnsdist/tls',
    'usr/local/bin',
    'usr/local/sbin',
    'srv/profile',
  ]) {
    mkdirSync(join(rootfs, d), { recursive: true });
  }
  for (const f of [
    'opt/nxd/dns/data/users.lua',
    'opt/nxd/dns/data/limits.lua',
    'opt/nxd/dns/backup-recipient.txt',
    'etc/caddy/Caddyfile',
    'etc/dnsdist/dnsdist.conf',
    'etc/ufw/before.rules',
    'etc/cron.d/nxd',
    'etc/resolv.conf',
    'var/spool/cron/crontabs/root',
  ]) {
    writeFileSync(join(rootfs, f), 'x');
  }
  mkdirSync(
    join(rootfs, 'var/lib/caddy/.local/share/caddy/certificates/ca1/leaf1'),
    { recursive: true },
  );
};

void test('restore-test checkTree full pass', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root');
  const rootfs = join(dir, 'rt-rootfs');
  makeBackupFixture(root, rootfs);
  const { runner } = makeRunner({});
  const { io, out } = makeIo();
  assert.equal(await checkTree(root, rootfs, io, runner), 0);
  assert.equal(
    outText(out),
    'PASS files.tgz\n' +
      'PASS teleporter zip (1 found)\n' +
      'PASS etc/\n' +
      'PASS opt/\n' +
      'PASS srv/\n' +
      'PASS usr/local/\n' +
      'PASS var/lib/caddy/\n' +
      'PASS var/lib/admin-audit/\n' +
      'PASS home/markus/\n' +
      'PASS opt/nxd/dns/\n' +
      'PASS opt/nxd/dns/data/\n' +
      'PASS opt/nxd/dns/data/users.lua\n' +
      'PASS opt/nxd/dns/data/limits.lua\n' +
      'PASS opt/nxd/dns/backup-recipient.txt\n' +
      'PASS etc/caddy/Caddyfile\n' +
      'PASS etc/pihole/\n' +
      'PASS etc/dnsdist/dnsdist.conf\n' +
      'PASS etc/unbound/\n' +
      'PASS etc/systemd/system/\n' +
      'PASS etc/ufw/\n' +
      'PASS etc/ufw/before.rules\n' +
      'PASS etc/cron.d/nxd\n' +
      'PASS etc/resolv.conf\n' +
      'PASS caddy wildcard certs (1)\n' +
      'INFO state/packages.txt: present\n' +
      'INFO state/versions.txt: present\n' +
      'INFO state/hostname.txt: present\n' +
      'INFO state/ufw.txt: present\n' +
      'INFO etc/ssh/: present\n' +
      'INFO etc/NetworkManager/system-connections/: present\n' +
      'INFO home/markus/configs/: present\n' +
      'INFO home/markus/.ssh/: present\n' +
      'INFO var/spool/cron/crontabs/root: present\n' +
      'INFO etc/apt/apt.conf.d/20auto-upgrades: present\n' +
      'INFO etc/apt/sources.list.d/: present\n' +
      'INFO etc/apt/preferences.d/: present\n' +
      'INFO etc/apt/keyrings/: present\n' +
      'INFO etc/dnsdist/tls/: present\n' +
      'INFO usr/local/bin/: present\n' +
      'INFO usr/local/sbin/: present\n' +
      'INFO srv/profile/: present\n' +
      '---\n' +
      'result: 24 passed, 0 failed\n',
  );
});

void test('restore-test checkTree missing consumer item', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root2');
  const rootfs = join(dir, 'rt-rootfs2');
  makeBackupFixture(root, rootfs);
  unlinkSync(join(rootfs, 'etc/resolv.conf'));
  const { runner } = makeRunner({});
  const { io, out } = makeIo();
  assert.equal(await checkTree(root, rootfs, io, runner), 1);
  const text = outText(out);
  assert.ok(
    text.includes(
      'FAIL etc/resolv.conf (needed by manual/05-recovery.md:73)\n',
    ),
  );
  assert.ok(text.endsWith('result: 23 passed, 1 failed\n'));
});

void test('restore-test checkTree empty dirs', async () => {
  const { dir } = makeCtx({}, NOW);
  const root = join(dir, 'rt-root3');
  const rootfs = join(dir, 'rt-rootfs3');
  mkdirSync(root, { recursive: true });
  mkdirSync(rootfs, { recursive: true });
  const { runner } = makeRunner({});
  const { io, out } = makeIo();
  assert.equal(await checkTree(root, rootfs, io, runner), 1);
  const text = outText(out);
  // 4f2724a:dns/scripts/system/restore-test.sh:49-61 — both outer checks FAIL on an empty root
  assert.ok(
    text.includes('FAIL files.tgz (needed by manual/05-recovery.md:40)\n'),
  );
  assert.ok(
    text.includes(
      'FAIL teleporter zip (needed by 04-operations-and-deploy.md:136)\n',
    ),
  );
  // absent INFO items carry their note
  assert.ok(
    text.includes(
      'INFO etc/dnsdist/tls/: absent (recreated by sync-dnsdist-cert.ts:39)\n',
    ),
  );
  assert.ok(
    text.includes('INFO srv/profile/: absent (covered by srv/ check)\n'),
  );
  assert.ok(text.endsWith('result: 0 passed, 24 failed\n'));
});
