// Entry-point tests for the S2 users/ commands. Expected outputs are
// derived line-by-line from the bash sources cited in each test; the
// fixture is tests/helpers.ts FIXTURE.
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

import type {
  PiFetch,
  PiFetchInit,
  PiResponse,
} from '../../../core/pihole/api.ts';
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
import { main as addAccountMain } from '../../../dns/scripts/users/add-account.ts';
import { addProfile } from '../../../dns/scripts/users/add-profile.ts';
import { addUser } from '../../../dns/scripts/users/add-user.ts';
import { main as allowDomainMain } from '../../../dns/scripts/users/allow-domain.ts';
import { main as delAccountMain } from '../../../dns/scripts/users/del-account.ts';
import { main as delDomainMain } from '../../../dns/scripts/users/del-domain.ts';
import { delProfile } from '../../../dns/scripts/users/del-profile.ts';
import { delUser } from '../../../dns/scripts/users/del-user.ts';
import { main as denyDomainMain } from '../../../dns/scripts/users/deny-domain.ts';
import { main as rateLimitMain } from '../../../dns/scripts/users/rate-limit.ts';
import { rotateDohPath } from '../../../dns/scripts/users/rotate-doh-path.ts';
import { rotateDotName } from '../../../dns/scripts/users/rotate-dot-name.ts';
import { rotateDownloadPath } from '../../../dns/scripts/users/rotate-download-path.ts';
import { main as setQuotaMain } from '../../../dns/scripts/users/set-quota.ts';
import { main as setStatsMain } from '../../../dns/scripts/users/set-stats.ts';
import { main as showAccountMain } from '../../../dns/scripts/users/show-account.ts';
import { main as showAccountsMain } from '../../../dns/scripts/users/show-accounts.ts';
import { main as showDomainsMain } from '../../../dns/scripts/users/show-domains.ts';
import { main as showProfileMain } from '../../../dns/scripts/users/show-profile.ts';
import { main as showUserMain } from '../../../dns/scripts/users/show-user.ts';
import { main as showUsersMain } from '../../../dns/scripts/users/show-users.ts';
import { syncClients } from '../../../dns/scripts/users/sync-pihole-clients.ts';
import { main as updateAllProfilesMain } from '../../../dns/scripts/users/update-all-profiles.ts';
import { main as updateProfileMain } from '../../../dns/scripts/users/update-profile.ts';
import { main as usageMain } from '../../../dns/scripts/users/usage.ts';
import { main as whoEcsMain } from '../../../dns/scripts/users/who-ecs.ts';
import {
  awkHandler,
  bin,
  cpHandler,
  digHandler,
  errText,
  findHandler,
  FIXTURE,
  grepHandler,
  installHandler,
  inText,
  makeCtx,
  makeIo,
  makeRunner,
  outText,
  piholeHandler,
  xargsHandler,
} from '../../helpers.ts';

const NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();
const PIHOL = bin.piholeFtl;

const fixtureCtx = (extra: Parameters<typeof makeCtx>[0] = {}) => {
  return makeCtx(
    {
      accountsLua: FIXTURE.accountsLua,
      configEnv: FIXTURE.configEnv,
      debugLua: FIXTURE.debugLua,
      limitsLua: FIXTURE.limitsLua,
      usersLua: FIXTURE.usersLua,
      ...extra,
    },
    NOW,
  );
};

// ---------- show-users.sh ----------

void test('show-users', () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(showUsersMain(ctx, [], io), 0);
  assert.equal(errText(err), '');
  // sort -k1,1 -k2,2 -k4,4V; shared/per-profile lim() = "N qps"|"none"
  assert.equal(
    outText(out),
    [
      'a1x · shared limit: 500 qps',
      '  a1x_liisa · per-profile limit: 100 qps',
      '    default   10.200.1.1/32',
      '    kids      10.200.1.2/32',
      '  a1x_matti · per-profile limit: none',
      '    default   10.200.2.1/32',
      '',
      'b2y · shared limit: none',
      '  b2y_anna · per-profile limit: 0 qps',
      '    default   10.201.1.1/32',
      '',
    ].join('\n'),
  );
});

// ---------- show-user.sh ----------

void test('show-user', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [PIHOL]: piholeHandler({ groups: { '10.200.1.1': 'Kids' } }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await showUserMain(ctx, ['liisa'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'account: a1x (shared limit: 500 qps)',
      'user limit (per profile): 100 qps',
      '',
      'PROFILE      ECS              PIHOLE-GROUP',
      'default      10.200.1.1/32    Kids',
      'kids         10.200.1.2/32    Default',
    ].join('\n') + '\n',
  );
  // one group query per profile row, ip = ecs minus /32
  assert.equal(calls.length, 2);
  assert.ok((calls[0]?.argv.at(-1) ?? '').includes("c.ip='10.200.1.1'"));
  assert.ok((calls[1]?.argv.at(-1) ?? '').includes("c.ip='10.200.1.2'"));
});

void test('show-user errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await showUserMain(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: show-user <user>\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await showUserMain(ctx, ['ghost'], io2), 1);
  assert.equal(errText(err2), 'user not found: ghost\n');
});

// ---------- show-account.sh ----------

void test('show-account', () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(showAccountMain(ctx, ['a1x'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'account: a1x',
      '  a1x@example.com',
      'users 2/5 · profiles 3/20 · shared limit: 500 qps',
      '',
      'a1x_liisa · per-profile limit: 100 qps',
      '  default   10.200.1.1/32',
      '  kids      10.200.1.2/32',
      '',
      'a1x_matti · per-profile limit: none',
      '  default   10.200.2.1/32',
    ].join('\n') + '\n',
  );
});

void test('show-account errors and empty account', () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(showAccountMain(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: show-account <account>\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(showAccountMain(ctx, ['Bad'], io2), 1);
  assert.equal(errText(err2), 'account must be a-z0-9\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(showAccountMain(ctx, ['none'], io3), 1);
  assert.equal(errText(err3), 'unknown account: none\n');
});

// ---------- show-accounts.sh ----------

void test('show-accounts', () => {
  const { ctx } = fixtureCtx();
  const { io, out } = makeIo();
  assert.equal(showAccountsMain(ctx, [], io), 0);
  assert.equal(
    outText(out),
    [
      'ACCOUNT   USERS  PROFILES  QPS',
      'a1x       2/5    3/20      500',
      '  a1x@example.com',
      'b2y       1/3    1/10      -',
      '  b2y@example.com',
    ].join('\n') + '\n',
  );
});

void test('show-accounts missing file', () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua }, NOW);
  const { io, out } = makeIo();
  assert.equal(showAccountsMain(ctx, [], io), 0);
  assert.equal(outText(out), 'no accounts\n');
});

// ---------- show-profile.sh ----------

void test('show-profile', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [PIHOL]: piholeHandler({ groups: { '10.200.1.2': 'Kids,Samsung' } }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await showProfileMain(ctx, ['liisa', 'kids'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'name:      a1x_liisa/kids',
      'DoH URL:   https://example.com/p2',
      'DoT name:  s2.example.com',
      'profile:   https://example.com/d2/nxd_doh.mobileconfig',
      'ECS:       10.200.1.2/32',
      'group:     Kids,Samsung',
    ].join('\n') + '\n',
  );
});

void test('show-profile errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  // missing profile arg is checked AFTER resolve_user (show-profile.sh:9)
  assert.equal(await showProfileMain(ctx, ['liisa'], io), 1);
  assert.equal(errText(err), 'usage: show-profile <user> <profile>\n');
  const { err: err2, io: io2, out: out2 } = makeIo();
  assert.equal(await showProfileMain(ctx, ['liisa', 'nope'], io2), 1);
  // "profile not found" goes to STDOUT in the bash (show-profile.sh:11)
  assert.equal(outText(out2), 'profile not found: a1x_liisa/nope\n');
  assert.equal(errText(err2), '');
});

// ---------- who-ecs.sh ----------

void test('who-ecs', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [PIHOL]: piholeHandler({ groups: { '10.200.1.1': 'Kids' } }),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await whoEcsMain(ctx, ['10.200.1.1/32'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(outText(out), 'a1x a1x_liisa default Kids\n');
  assert.equal(calls.length, 1); // one row → one query (strict, set -e)
});

void test('who-ecs multi-row and errors', async () => {
  const usersLua = `return {
  { user="a1x_liisa", profile="default", dl="d1", path="/p1", sni="s", ecs="10.200.1.1/32", acct="a1x" },
  { user="a1x_liisa", profile="alt", dl="d2", path="/p2", sni="s", ecs="10.200.1.1/32", acct="a1x" },
}
`;
  const { ctx } = fixtureCtx({ usersLua });
  const { runner } = makeRunner({ [PIHOL]: () => ({ stdout: '' }) });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await whoEcsMain(ctx, ['10.200.1.1'], io), 0);
  // file order preserved, empty group → Default
  assert.equal(
    outText(out),
    'a1x a1x_liisa default Default\na1x a1x_liisa alt Default\n',
  );
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await whoEcsMain(ctx, [], io2), 1);
  assert.equal(errText(err2), 'usage: who-ecs <ip>[/32]\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await whoEcsMain(ctx, ['10.300.1.1'], io3), 1);
  assert.equal(errText(err3), 'not an ECS address: 10.300.1.1\n');
  const { err: err4, io: io4 } = makeIo();
  assert.equal(await whoEcsMain(ctx, ['10.200.9.9'], io4), 1);
  assert.equal(errText(err4), 'no profile owns 10.200.9.9\n');
});

// ---------- show-domains.sh ----------

// own_list answers per level: the SQL carries the level's group names.
const domainsHandler = (): ReturnType<typeof makeRunner> => {
  return makeRunner({
    [PIHOL]: (argv) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('ua_a1x_liisa')) {
        return { stdout: 'allow|user.example.com\n' };
      }
      if (sql.includes('p_a1x_liisa_kids')) {
        return { stdout: 'deny|(\\.|^)bad\\.com$\n' };
      }
      if (sql.includes('p_a1x_liisa_default')) {
        return { stdout: '' };
      }
      if (sql.includes('aa_a1x')) {
        return { stdout: 'allow|acct.example.com\ndeny|blocked.example.com\n' };
      }
      return { stdout: '' };
    },
  });
};

void test('show-domains all levels', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = domainsHandler();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await showDomainsMain(ctx, ['liisa'], io), 0);
  assert.equal(errText(err), '');
  assert.equal(
    outText(out),
    [
      'own domains · a1x_liisa',
      'user (all profiles) · 1',
      '  allow user.example.com',
      'profile default · 0',
      '  none',
      'profile kids · 1',
      '  deny *.bad.com',
      'account @a1x · 2',
      '  allow acct.example.com',
      '  deny blocked.example.com',
    ].join('\n') + '\n',
  );
});

void test('show-domains single level and errors', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = domainsHandler();
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await showDomainsMain(ctx, ['liisa', 'kids'], io), 0);
  // single-level form titles "own domains · <label>" (show-domains.sh:34)
  assert.equal(
    outText(out),
    'own domains · a1x_liisa/kids · 1\n  deny *.bad.com\n',
  );
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await showDomainsMain(ctx, ['@a1x'], io2), 0);
  assert.equal(
    outText(out2),
    'own domains · @a1x · 2\n  allow acct.example.com\n  deny blocked.example.com\n',
  );
  // a domain argument is refused with the usage line (show-domains.sh:34)
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await showDomainsMain(ctx, ['liisa', 'kids', 'a.com'], io3), 1);
  assert.equal(
    errText(err3),
    'usage: show-domains <user> [profile|all]  or  @<account>\n',
  );
  const { err: err4, io: io4 } = makeIo();
  assert.equal(await showDomainsMain(ctx, [], io4), 1);
  assert.equal(
    errText(err4),
    'usage: show-domains <user> [profile|all]  or  @<account>\n',
  );
});

void test('show-domains pihole failure → degraded sections', async () => {
  const { ctx } = fixtureCtx();
  // own_list's pipeline ends in sed (no pipefail): a failing own_db still
  // prints "· 0" / "  none" and the command exits 0 (own-domains.inc:141-144)
  const { runner } = makeRunner({
    [PIHOL]: () => ({ code: 1, stderr: 'sqlite error\n' }),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await showDomainsMain(ctx, ['liisa', 'kids'], io), 0);
  assert.equal(outText(out), 'own domains · a1x_liisa/kids · 0\n  none\n');
});

// ---------- usage.sh ----------

void test('usage', () => {
  const stats = {
    '2026-11-14':
      'a1x_liisa/default 1000 100\n' +
      'a1x_liisa/kids 500 50\n' +
      'a1x_matti/default 999 99\n' +
      'b2y_anna/default 250 25\n' +
      '_all 2000 300\n',
  };
  const { ctx } = fixtureCtx({ ratelimitStats: 'ip=10\nu1=5\n', stats });
  const { err, io, out } = makeIo();
  assert.equal(usageMain(ctx, [], io), 0);
  assert.equal(errText(err), '');
  const text = outText(out);
  assert.ok(text.startsWith('USAGE · today\n\nUSERS\n'));
  assert.ok(text.includes('TOTAL\n'));
  assert.ok(text.includes('LIMITS · 15 refused\n'));
  // stats-off profile keeps its account totals but prints dashes
  assert.ok(text.includes('a1x_matti/default (stats off)'));
  // account order: a1x (2499) before b2y (250)
  assert.ok(text.indexOf('· a1x\n') < text.indexOf('· b2y\n'));
});

void test('usage args and windows', () => {
  const { ctx } = fixtureCtx({ stats: { '2026-11-14': '_all 1 0\n' } });
  const { err, io } = makeIo();
  assert.equal(usageMain(ctx, ['abc'], io), 1);
  assert.equal(errText(err), 'days must be a number, at least 1\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(usageMain(ctx, ['0'], io2), 1);
  assert.equal(errText(err2), 'days must be a number, at least 1\n');
  // no stats files at all → "(no data)"
  const { ctx: ctx2 } = fixtureCtx();
  const { io: io3, out: out3 } = makeIo();
  assert.equal(usageMain(ctx2, [], io3), 0);
  assert.ok(outText(out3).startsWith('USAGE · today (no data)\n'));
  // LIMITS · none when the stats file is absent/zero
  assert.ok(outText(out3).includes('LIMITS · none\n'));
});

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

// ---------- S4d update-profile / update-all-profiles ----------

const X509_STDOUT = 'notAfter=Nov  3 12:00:00 2026 GMT\n';
const X509_DATE = 'Nov  3 12:00:00 2026 GMT';

// openssl smime signs silently, x509 answers the canned enddate; install
// succeeds unless the caller overrides the handler
const profileRunner = (installHandler?: SpawnHandler) => {
  return makeRunner({
    [bin.install]: installHandler ?? (() => ({})),
    [bin.openssl]: (argv) =>
      argv[1] === 'x509' ? { stdout: X509_STDOUT } : {},
  });
};

const argValue = (argv: string[], name: string): string | undefined =>
  argv[argv.indexOf(name) + 1];

void test('update-profile kids happy path', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = profileRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // update-profile.sh:9-12 arg order, :17-23 row+fields, :30-36 uuids,
  // :41 kids failover, :72-81 sign+install, :82-83 echoes
  assert.equal(await updateProfileMain(ctx, ['liisa', 'kids'], io), 0);
  assert.equal(
    outText(out),
    `profile updated for kids\ncertificate valid until: ${X509_DATE}\n`,
  );
  assert.equal(errText(err), '');
  // :30-36 — two uuid lines persisted for the next run
  const state = readFileSync(
    join(ctx.profileStateDir, 'a1x_liisa-kids.uuid'),
    'utf8',
  );
  assert.equal(state.split('\n').length, 3);
  assert.equal(calls.length, 4);
  const cert = join(ctx.caddyAcmeDir, 'example.com');
  const crt = join(cert, 'example.com.crt');
  const smime = calls[0].argv;
  assert.deepEqual(smime.slice(0, 6), [
    bin.openssl,
    'smime',
    '-sign',
    '-nodetach',
    '-outform',
    'der',
  ]);
  assert.equal(argValue(smime, '-signer'), crt);
  assert.equal(argValue(smime, '-inkey'), join(cert, 'example.com.key'));
  assert.equal(argValue(smime, '-certfile'), crt);
  assert.ok(argValue(smime, '-in')?.endsWith('/profile.mobileconfig'));
  assert.ok(argValue(smime, '-out')?.endsWith('/signed.mobileconfig'));
  // :80-81 — install -d 755 then install -m 644 root:root
  assert.deepEqual(calls[1].argv, [
    bin.install,
    '-d',
    '-m',
    '755',
    '-o',
    'root',
    '-g',
    'root',
    join(ctx.profileRoot, 'd2'),
  ]);
  assert.deepEqual(calls[2].argv.slice(0, 7), [
    bin.install,
    '-m',
    '644',
    '-o',
    'root',
    '-g',
    'root',
  ]);
  assert.ok(calls[2].argv[7]?.endsWith('/signed.mobileconfig'));
  assert.equal(
    calls[2].argv[8],
    join(ctx.profileRoot, 'd2', 'nxd_doh.mobileconfig'),
  );
  // :83 — the cert-date probe
  assert.deepEqual(calls[3].argv, [
    bin.openssl,
    'x509',
    '-in',
    crt,
    '-noout',
    '-enddate',
  ]);
});

void test('update-profile usage and name errors', async () => {
  const { ctx } = fixtureCtx();
  ctx.runner = profileRunner().runner;
  const { err, io, out } = makeIo();
  // :9 — missing user → usage before anything else
  assert.equal(await updateProfileMain(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: update-profile <user> <profile>\n');
  // :10-11 'liisa' resolves to a1x_liisa, then :12 missing profile →
  // usage AFTER resolve (bash order)
  err.length = 0;
  assert.equal(await updateProfileMain(ctx, ['liisa'], io), 1);
  assert.equal(errText(err), 'usage: update-profile <user> <profile>\n');
  // NEW validName check (plan Deviations)
  err.length = 0;
  assert.equal(await updateProfileMain(ctx, ['liisa', 'NOPE'], io), 1);
  assert.equal(errText(err), 'invalid name: NOPE\n');
  // :18 — row lookup misses → "user <profile> not found" (bash quirk)
  err.length = 0;
  assert.equal(await updateProfileMain(ctx, ['liisa', 'nope'], io), 1);
  assert.equal(errText(err), `user nope not found in ${ctx.usersLua}\n`);
  assert.equal(outText(out), '');
});

void test('update-profile missing path/dl exits silently', async () => {
  const { ctx } = fixtureCtx({
    usersLua: `return {
  { user="a1x_liisa", profile="default", dl="d9", sni="s", ecs="10.200.1.1/32", acct="a1x" },
  { user="a1x_liisa", profile="kids", path="/p9", sni="s", ecs="10.200.1.2/32", acct="a1x" },
}
`,
  });
  const { calls, runner } = profileRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // :19-20 — the $(grep) assignment fails under set -e before :21 can
  // print; TS reproduces the silent exit 1, not the dead diagnostic
  assert.equal(await updateProfileMain(ctx, ['liisa', 'default'], io), 1);
  assert.equal(await updateProfileMain(ctx, ['liisa', 'kids'], io), 1);
  assert.equal(errText(err), '');
  assert.equal(outText(out), '');
  assert.equal(calls.length, 0);
});

void test('update-profile openssl sign failure returns its code', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.install]: () => ({}),
    [bin.openssl]: () => ({ code: 1 }), // smime fails; x509 never reached
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await updateProfileMain(ctx, ['liisa', 'kids'], io), 1);
  assert.equal(outText(out), '');
  assert.equal(calls.length, 1); // smime only — no install
  assert.equal(calls[0].argv[1], 'smime');
});

void test('update-profile install -d failure stops before file install', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.install]: (argv) => (argv.includes('-d') ? { code: 1 } : {}),
    [bin.openssl]: (argv) =>
      argv[1] === 'x509' ? { stdout: X509_STDOUT } : {},
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // :80 — install -d fails → set -e exit before :81 and the echoes
  assert.equal(await updateProfileMain(ctx, ['liisa', 'kids'], io), 1);
  assert.equal(outText(out), '');
  assert.equal(calls.length, 2); // smime + install -d
});

void test('update-profile cert probe failure still prints empty date', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.install]: () => ({}),
    [bin.openssl]: (argv) => (argv[1] === 'x509' ? { code: 1 } : {}),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // :83 — the $(openssl x509 …) failure is masked by echo; allowFail parity
  assert.equal(await updateProfileMain(ctx, ['liisa', 'kids'], io), 0);
  assert.equal(
    outText(out),
    'profile updated for kids\ncertificate valid until: \n',
  );
});

void test('update-all-profiles re-signs every row in order', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = profileRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await updateAllProfilesMain(ctx, [], io), 0);
  assert.equal(errText(err), '');
  // one "profile updated" + "certificate" pair per users.lua row, in
  // file order (update-all-profiles.sh:4-5)
  assert.equal(
    outText(out),
    [
      'profile updated for default',
      `certificate valid until: ${X509_DATE}`,
      'profile updated for kids',
      `certificate valid until: ${X509_DATE}`,
      'profile updated for default',
      `certificate valid until: ${X509_DATE}`,
      'profile updated for default',
      `certificate valid until: ${X509_DATE}`,
      '',
    ].join('\n'),
  );
  // 4 profiles × (smime + install -d + install file + x509)
  assert.equal(calls.length, 16);
  assert.equal(calls.filter((c) => c.argv[0] === bin.install).length, 8);
  assert.deepEqual(
    calls
      .filter((c) => c.argv[0] === bin.install && c.argv[1] === '-d')
      .map((c) => c.argv.at(-1)),
    ['d1', 'd2', 'd3', 'd4'].map((d) => join(ctx.profileRoot, d)),
  );
  for (const f of [
    'a1x_liisa-default.uuid',
    'a1x_liisa-kids.uuid',
    'a1x_matti-default.uuid',
    'b2y_anna-default.uuid',
  ]) {
    assert.ok(existsSync(join(ctx.profileStateDir, f)), f);
  }
});

void test('update-all-profiles continues past a middle failure', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    // matti's dl=d3 outdir fails; the loop must continue to anna
    [bin.install]: (argv) =>
      argv.at(-1) === join(ctx.profileRoot, 'd3') ? { code: 1 } : {},
    [bin.openssl]: (argv) =>
      argv[1] === 'x509' ? { stdout: X509_STDOUT } : {},
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // :4-5 — no set -e: exit status is the LAST profile's (anna succeeds)
  assert.equal(await updateAllProfilesMain(ctx, [], io), 0);
  const text = outText(out);
  assert.equal(text.split('profile updated for ').length - 1, 3);
  assert.ok(text.includes('profile updated for kids'));
  assert.ok(text.trimEnd().endsWith(`certificate valid until: ${X509_DATE}`));
  // :30-36 runs before the failing install — matti's uuids persist anyway
  assert.ok(existsSync(join(ctx.profileStateDir, 'a1x_matti-default.uuid')));
});

void test('update-all-profiles returns the last profile status', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    // anna is the LAST row → her failure is the exit status
    [bin.install]: (argv) =>
      argv.at(-1) === join(ctx.profileRoot, 'd4') ? { code: 1 } : {},
    [bin.openssl]: (argv) =>
      argv[1] === 'x509' ? { stdout: X509_STDOUT } : {},
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await updateAllProfilesMain(ctx, [], io), 1);
  assert.equal(outText(out).split('profile updated for ').length - 1, 3);
});

void test('update-all-profiles missing users.lua → 0, no spawns', async () => {
  const { ctx } = makeCtx();
  const { calls, runner } = profileRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await updateAllProfilesMain(ctx, [], io), 0);
  assert.equal(outText(out), '');
  assert.equal(errText(err), '');
  assert.equal(calls.length, 0);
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

// ---------- S5 rate-limit.sh ----------

// rate-limit.sh:19-21,26,28 — read mode: sorted keys, _ip displayed as ip.
void test('rate-limit read modes', async () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  assert.equal(await rateLimitMain(ctx, [], io), 0);
  assert.equal(
    outText(out),
    '@a1x 500 qps\nip 50 qps\na1x_liisa 100 qps\nb2y_anna 0 qps\n',
  );
  assert.equal(errText(err), '');
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['liisa'], io2), 0);
  // rate-limit.sh:28 — single-target read has NO ' qps' suffix
  assert.equal(outText(out2), 'a1x_liisa 100\n');
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['ip'], io3), 0);
  assert.equal(outText(out3), 'ip 50\n');
  const { io: io4, out: out4 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['@a1x'], io4), 0);
  assert.equal(outText(out4), '@a1x 500\n');
  // unknown names read as 'no limit' (read mode never checks existence)
  const { io: io5, out: out5 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['ghost'], io5), 0);
  assert.equal(outText(out5), 'ghost no limit\n');
  // empty limits.lua → 'no limits set'
  const { ctx: ctx2 } = makeCtx({ usersLua: FIXTURE.usersLua }, NOW);
  const { io: io6, out: out6 } = makeIo();
  assert.equal(await rateLimitMain(ctx2, [], io6), 0);
  assert.equal(outText(out6), 'no limits set\n');
});

// rate-limit.sh:12-16,32-61 — write mode through applyLimit.
void test('rate-limit write modes', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['liisa', '75'], io), 0);
  assert.equal(outText(out), 'limit for a1x_liisa: 75 qps per profile\n');
  assert.equal(errText(err), '');
  // install ran with -m 640 -o root -g _dnsdist; limits.lua rewritten
  const install = calls.find((c) => c.argv[0] === bin.install);
  assert.deepEqual(install?.argv.slice(1, 7), [
    '-m',
    '640',
    '-o',
    'root',
    '-g',
    '_dnsdist',
  ]);
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('a1x_liisa = 75,'));
  // _ip writes 'per-IP limit' and restarts dnsdist
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['ip', '25'], io2), 0);
  assert.equal(outText(out2), 'per-IP limit: 25 qps (0 = off)\n');
  assert.ok(calls.some((c) => c.argv[0] === bin.systemctl));
  // account limit
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['@a1x', '200'], io3), 0);
  assert.equal(
    outText(out3),
    'limit for account a1x: 200 qps shared by all its profiles\n',
  );
  // qps '0' removes a user key
  const { io: io4, out: out4 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['liisa', '0'], io4), 0);
  assert.equal(outText(out4), 'limit removed from a1x_liisa\n');
  assert.ok(!readFileSync(ctx.limitsLua, 'utf8').includes('a1x_liisa ='));
});

void test('rate-limit bashTestInt decimal semantics', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  // '08'/'010' are DECIMAL in [ ] compares: 8 and 10, stored verbatim
  const { io, out } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['liisa', '08'], io), 0);
  assert.equal(outText(out), 'limit for a1x_liisa: 08 qps per profile\n');
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('a1x_liisa = 08,'));
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['liisa', '010'], io2), 0);
  assert.equal(outText(out2), 'limit for a1x_liisa: 010 qps per profile\n');
});

void test('rate-limit errors and check-config restore', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['liisa', 'abc'], io), 1);
  assert.equal(errText(err), 'limit must be a number\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['@ghost', '5'], io2), 1);
  assert.equal(errText(err2), 'no such account: ghost\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['ghost', '5'], io3), 1);
  assert.equal(errText(err3), 'no such user: ghost\n');
  // dnsdist --check-config failure → .bak restored, old limits kept
  const before = readFileSync(ctx.limitsLua, 'utf8');
  const { runner: runner2 } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 1 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner2;
  const { err: err4, io: io4, out: out4 } = makeIo();
  assert.equal(await rateLimitMain(ctx, ['liisa', '9'], io4), 1);
  assert.equal(outText(out4), '');
  assert.equal(errText(err4), 'config check failed, old limits restored\n');
  assert.equal(readFileSync(ctx.limitsLua, 'utf8'), before);
});

// ---------- S5 set-quota.sh ----------

void test('set-quota happy path and limits', () => {
  const { ctx } = fixtureCtx();
  const { err, io, out } = makeIo();
  // a1x uses 2 users / 3 profile rows → 9/30 accepted, 1 user / 2 profiles rejected
  assert.equal(setQuotaMain(ctx, ['a1x', '9', '30'], io), 0);
  assert.equal(outText(out), 'quota for a1x: 9 users, 30 profiles\n');
  assert.equal(errText(err), '');
  assert.ok(
    readFileSync(ctx.accountsLua, 'utf8').includes(
      'id="a1x", contact="a1x@example.com", max_users=9, max_profiles=30',
    ),
  );
  const { err: err2, io: io2 } = makeIo();
  assert.equal(setQuotaMain(ctx, ['a1x', '1', '30'], io2), 1);
  assert.equal(errText(err2), 'account uses 2 users, limit too low\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(setQuotaMain(ctx, ['a1x', '9', '2'], io3), 1);
  assert.equal(errText(err3), 'account uses 3 profiles, limit too low\n');
});

void test('set-quota validation and decimal [ ]', () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(setQuotaMain(ctx, [], io), 1);
  assert.equal(
    errText(err),
    'usage: set-quota <account> <max-users> <max-profiles>\n',
  );
  const { err: err2, io: io2 } = makeIo();
  assert.equal(setQuotaMain(ctx, ['A1x', '5', '5'], io2), 1);
  assert.equal(errText(err2), 'account must be a-z0-9\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(setQuotaMain(ctx, ['a1x', 'x', '5'], io3), 1);
  assert.equal(errText(err3), 'limits must be numbers\n');
  const { err: err4, io: io4 } = makeIo();
  assert.equal(setQuotaMain(ctx, ['a1x', '0', '5'], io4), 1);
  assert.equal(errText(err4), 'limits must be at least 1\n');
  const { err: err5, io: io5 } = makeIo();
  assert.equal(setQuotaMain(ctx, ['ghost', '5', '5'], io5), 1);
  assert.equal(errText(err5), 'unknown account: ghost\n');
  // '08' is decimal 8 ≥ 1 → accepted, echoed verbatim
  const { io: io6, out: out6 } = makeIo();
  assert.equal(setQuotaMain(ctx, ['b2y', '08', '09'], io6), 0);
  assert.equal(outText(out6), 'quota for b2y: 08 users, 09 profiles\n');
});

// ---------- S5 set-stats.sh ----------

void test('set-stats on/off with statsDrop', () => {
  const { ctx } = fixtureCtx({
    stats: {
      '2026-11-13': 'a1x_liisa/default 20 2\na1x_matti/default 7 1\n_all 9 3\n',
      '2026-11-14': 'a1x_liisa/default 30 3\n', // today → kept
    },
  });
  const { err, io, out } = makeIo();
  // matti already has stats=false; 'off' re-adds it and drops history
  assert.equal(setStatsMain(ctx, ['matti', 'off'], io), 0);
  assert.equal(outText(out), 'stats for a1x_matti: off\n');
  assert.equal(errText(err), '');
  const users = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(users.includes('user="a1x_matti"'));
  assert.ok(users.includes('stats=false'));
  // past-day rows for a1x_matti gone; _all and other users kept; today kept
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-11-13.stats'), 'utf8'),
    'a1x_liisa/default 20 2\n_all 9 3\n',
  );
  assert.equal(
    readFileSync(join(ctx.statsDir, '2026-11-14.stats'), 'utf8'),
    'a1x_liisa/default 30 3\n',
  );
  // 'on' strips stats=false again
  const { io: io2, out: out2 } = makeIo();
  assert.equal(setStatsMain(ctx, ['matti', 'on'], io2), 0);
  assert.equal(outText(out2), 'stats for a1x_matti: on\n');
  assert.ok(!readFileSync(ctx.usersLua, 'utf8').includes('stats=false'));
});

void test('set-stats errors', () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(setStatsMain(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: set-stats <user> on|off\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(setStatsMain(ctx, ['liisa', 'yes'], io2), 1);
  assert.equal(errText(err2), 'use on or off\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(setStatsMain(ctx, ['ghost', 'on'], io3), 1);
  assert.equal(errText(err3), 'user not found: ghost\n');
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

// ---------- S5 add-account.sh ----------

void test('add-account explicit id and generated id', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await addAccountMain(ctx, ['new@example.com', 's5t01'], io), 0);
  assert.equal(outText(out), 'account created: s5t01\n');
  assert.equal(errText(err), '');
  const accounts = readFileSync(ctx.accountsLua, 'utf8');
  assert.ok(
    accounts.includes(
      '{ id="s5t01", contact="new@example.com", max_users=5, max_profiles=20 },',
    ),
  );
  // applyLimit wrote the shared 150 qps account limit
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('["@s5t01"] = 150,'));
  // generated id: a + 6 hex
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await addAccountMain(ctx, ['gen@example.com'], io2), 0);
  const m = /^account created: (a[0-9a-f]{6})\n$/.exec(outText(out2));
  assert.ok(m);
  assert.ok(readFileSync(ctx.accountsLua, 'utf8').includes(`id="${m[1]}"`));
});

void test('add-account creates missing accounts.lua', async () => {
  const { ctx } = makeCtx(
    {
      configEnv: FIXTURE.configEnv,
      limitsLua: FIXTURE.limitsLua,
      usersLua: FIXTURE.usersLua,
    },
    NOW,
  );
  const { runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(
    await addAccountMain(ctx, ['first@example.com', 'f5t01'], io),
    0,
  );
  assert.equal(outText(out), 'account created: f5t01\n');
  const st = statSync(ctx.accountsLua);
  assert.equal(st.mode & 0o777, 0o640);
  assert.equal(
    readFileSync(ctx.accountsLua, 'utf8'),
    'return {\n{ id="f5t01", contact="first@example.com", max_users=5, max_profiles=20 },\n}\n',
  );
});

void test('add-account validation errors', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await addAccountMain(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: add-account <contact-email> [id]\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await addAccountMain(ctx, ['notanemail'], io2), 1);
  assert.equal(errText(err2), 'contact must be an email address\n');
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await addAccountMain(ctx, ['c@e.com', 'A_B'], io3), 1);
  assert.equal(errText(err3), 'invalid id: use a-z and 0-9, 2-16 chars\n');
  const { err: err4, io: io4 } = makeIo();
  assert.equal(await addAccountMain(ctx, ['c@e.com', 'a1x'], io4), 1);
  assert.equal(errText(err4), 'account already exists: a1x\n');
  const { err: err5, io: io5 } = makeIo();
  assert.equal(await addAccountMain(ctx, ['a1x@example.com', 'zz9'], io5), 1);
  assert.equal(errText(err5), 'contact already has an account\n');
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

// ---------- S6 allow-domain.sh / deny-domain.sh / del-domain.sh ----------

// own_db answers for the domain writers: count queries → opts.count,
// transactions arrive on stdin (captured in txns); the reload goes
// through bin.pihole.
const ownWriter = (opts: { count?: string; reloadCode?: number } = {}) => {
  const txns: string[] = [];
  const { calls, runner } = makeRunner({
    [bin.pihole]: () => ({ code: opts.reloadCode ?? 0 }),
    [PIHOL]: (argv, stdin) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: opts.count ?? '5\n' };
      }
      txns.push(stdin);
      return {};
    },
  });
  return { calls, runner, txns };
};

void test('allow-domain profile level', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner, txns } = ownWriter();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(
    await allowDomainMain(ctx, ['liisa', 'default', 'example.com'], io),
    0,
  );
  assert.equal(outText(out), 'allowed: example.com for a1x_liisa/default\n');
  assert.equal(errText(err), '');
  // one count query + one stdin transaction + one reloadlists
  const piholCalls = calls.filter((c) => c.argv[0] === PIHOL);
  assert.equal(piholCalls.length, 2);
  const txn = txns[0] ?? '';
  assert.ok(
    txn.includes(
      "VALUES ('p_a1x_liisa_default', 1, 'own domains: a1x_liisa/default')",
    ),
  );
  assert.ok(txn.includes("SELECT 0, 'example.com', 1, 'own'"));
  assert.ok(txn.includes("c.ip IN ('10.200.1.1')"));
  assert.ok(
    calls.some(
      (c) => c.argv[0] === bin.pihole && c.argv.includes('reloadlists'),
    ),
  );
});

void test('allow-domain user and account levels', async () => {
  const { ctx } = fixtureCtx();
  const { runner, txns } = ownWriter();
  ctx.runner = runner;
  // user level: allow keeps only default/ads rows → kids ip excluded
  const { io, out } = makeIo();
  assert.equal(
    await allowDomainMain(ctx, ['liisa', 'all', 'example.com'], io),
    0,
  );
  assert.equal(
    outText(out),
    'allowed: example.com for a1x_liisa (default and ads profiles)\n',
  );
  assert.ok(txns[0]?.includes("'ua_a1x_liisa'"));
  assert.ok(txns[0]?.includes("c.ip IN ('10.200.1.1')"));
  // account level: aa_ group, default/ads rows of every account user
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await allowDomainMain(ctx, ['@a1x', 'example.com'], io2), 0);
  assert.equal(
    outText(out2),
    'allowed: example.com for @a1x (default and ads profiles)\n',
  );
  assert.ok(txns[1]?.includes("'aa_a1x'"));
  assert.ok(txns[1]?.includes("c.ip IN ('10.200.1.1','10.200.2.1')"));
});

void test('allow-domain kids/security confirm', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = ownWriter();
  ctx.runner = runner;
  // 'n' → cancelled, no pihole traffic at all
  const { err, io, out } = makeIo();
  io.in = inText('n\n', true);
  assert.equal(
    await allowDomainMain(ctx, ['liisa', 'kids', 'example.com'], io),
    1,
  );
  assert.equal(outText(out), 'cancelled\n');
  assert.ok(errText(err).includes('bypasses kids protection'));
  assert.equal(calls.length, 0);
  // 'y' → proceeds
  const { io: io2, out: out2 } = makeIo();
  io2.in = inText('y\n', true);
  assert.equal(
    await allowDomainMain(ctx, ['liisa', 'kids', 'example.com'], io2),
    0,
  );
  assert.equal(outText(out2), 'allowed: example.com for a1x_liisa/kids\n');
  // IFS trim: '  yes  ' still matches ^[yY]([eE][sS])?$
  const { io: io3 } = makeIo();
  io3.in = inText('  yes  \n');
  assert.equal(
    await allowDomainMain(ctx, ['liisa', 'kids', 'example.com'], io3),
    0,
  );
  // EOF → silent exit 1 like the bash read failure under set -e
  const { err: err4, io: io4, out: out4 } = makeIo();
  io4.in = inText('');
  assert.equal(
    await allowDomainMain(ctx, ['liisa', 'kids', 'example.com'], io4),
    1,
  );
  assert.equal(outText(out4), '');
  assert.equal(errText(err4), '');
});

void test('allow-domain errors and rule limit', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = ownWriter({ count: '200\n' });
  ctx.runner = runner;
  const { err, io } = makeIo();
  assert.equal(
    await allowDomainMain(ctx, ['liisa', 'default', 'example.com'], io),
    1,
  );
  assert.equal(
    errText(err),
    'rule limit reached (200) for a1x_liisa/default\n',
  );
  // usage / resolution errors
  const { runner: r2 } = ownWriter();
  ctx.runner = r2;
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await allowDomainMain(ctx, [], i2), 1);
  assert.equal(
    errText(e2),
    'usage: allow-domain <user> <profile|all> <domain>  or  @<account> <domain>\n',
  );
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await allowDomainMain(ctx, ['liisa', 'default'], i3), 1);
  assert.equal(
    errText(e3),
    'usage: allow-domain <user> <profile|all> <domain>  or  @<account> <domain>\n',
  );
  const { err: e4, io: i4 } = makeIo();
  assert.equal(
    await allowDomainMain(ctx, ['ghost', 'default', 'x.com'], i4),
    1,
  );
  assert.equal(errText(e4), 'user not found: ghost\n');
  const { err: e5, io: i5 } = makeIo();
  assert.equal(await allowDomainMain(ctx, ['@ghost', 'x.com'], i5), 1);
  assert.equal(errText(e5), 'unknown account: ghost\n');
  const { err: e6, io: i6 } = makeIo();
  assert.equal(
    await allowDomainMain(ctx, ['liisa', 'default', 'bad_domain!'], i6),
    1,
  );
  assert.equal(errText(e6), 'invalid domain: bad_domain!\n');
  // own_db failure → set -e exit with the child's code
  const { runner: r3 } = makeRunner({
    [bin.pihole]: () => ({}),
    [PIHOL]: () => ({ code: 1 }),
  });
  ctx.runner = r3;
  const { io: i7 } = makeIo();
  assert.equal(
    await allowDomainMain(ctx, ['liisa', 'default', 'example.com'], i7),
    1,
  );
  // reloadlists failure → its exit code survives
  const { ctx: ctx2 } = fixtureCtx();
  const { runner: r4 } = ownWriter({ reloadCode: 3 });
  ctx2.runner = r4;
  const { io: i8 } = makeIo();
  assert.equal(
    await allowDomainMain(ctx2, ['liisa', 'default', 'example.com'], i8),
    3,
  );
});

void test('deny-domain all levels, no confirm', async () => {
  const { ctx } = fixtureCtx();
  const { runner, txns } = ownWriter();
  ctx.runner = runner;
  // profile level — kids included, NO prompt for deny
  const { err, io, out } = makeIo();
  io.in = inText('n\n', true); // even a 'n' is never read
  assert.equal(
    await denyDomainMain(ctx, ['liisa', 'kids', 'blocked.example'], io),
    0,
  );
  assert.equal(outText(out), 'denied: blocked.example for a1x_liisa/kids\n');
  assert.equal(errText(err), '');
  assert.ok(txns[0]?.includes("'p_a1x_liisa_kids'"));
  assert.ok(txns[0]?.includes("SELECT 1, 'blocked.example', 1, 'own'"));
  assert.ok(txns[0]?.includes("c.ip IN ('10.200.1.2')"));
  // user level wildcard → regex type 3, ud_ group, all user ips
  const { io: io2, out: out2 } = makeIo();
  assert.equal(
    await denyDomainMain(ctx, ['liisa', 'all', '*.bad.com'], io2),
    0,
  );
  assert.equal(
    outText(out2),
    'denied: *.bad.com for a1x_liisa (all profiles)\n',
  );
  assert.ok(txns[1]?.includes("'ud_a1x_liisa'"));
  assert.ok(txns[1]?.includes("SELECT 3, '(\\.|^)bad\\.com$', 1, 'own'"));
  assert.ok(txns[1]?.includes("c.ip IN ('10.200.1.1','10.200.1.2')"));
  // account level → ad_ group, all account ips
  const { io: io3, out: out3 } = makeIo();
  assert.equal(await denyDomainMain(ctx, ['@a1x', 'acct.example'], io3), 0);
  assert.equal(outText(out3), 'denied: acct.example for @a1x\n');
  assert.ok(txns[2]?.includes("'ad_a1x'"));
  assert.ok(
    txns[2]?.includes("c.ip IN ('10.200.1.1','10.200.1.2','10.200.2.1')"),
  );
});

void test('del-domain', async () => {
  const { ctx } = fixtureCtx();
  const { runner, txns } = ownWriter({ count: '3\n' });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(
    await delDomainMain(ctx, ['liisa', 'default', 'example.com'], io),
    0,
  );
  assert.equal(outText(out), 'removed: example.com from a1x_liisa/default\n');
  assert.equal(errText(err), '');
  assert.ok(txns[0]?.includes('BEGIN;'));
  assert.ok(txns[0]?.includes('COMMIT;'));
  // no matching rule → 'no own rule' (own_del's || context)
  const { runner: r2 } = ownWriter({ count: '0\n' });
  ctx.runner = r2;
  const { err: e2, io: i2 } = makeIo();
  assert.equal(
    await delDomainMain(ctx, ['liisa', 'default', 'example.com'], i2),
    1,
  );
  assert.equal(
    errText(e2),
    'no own rule for example.com at a1x_liisa/default (see show-domains)\n',
  );
  // usage / resolution errors
  const { runner: r3 } = ownWriter();
  ctx.runner = r3;
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await delDomainMain(ctx, [], i3), 1);
  assert.equal(
    errText(e3),
    'usage: del-domain <user> <profile|all> <domain>  or  @<account> <domain>\n',
  );
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await delDomainMain(ctx, ['liisa', 'default'], i4), 1);
  assert.equal(
    errText(e4),
    'usage: del-domain <user> <profile|all> <domain>  or  @<account> <domain>\n',
  );
  const { err: e5, io: i5 } = makeIo();
  assert.equal(await delDomainMain(ctx, ['@ghost', 'x.com'], i5), 1);
  assert.equal(errText(e5), 'unknown account: ghost\n');
  // a failing own_db inside own_del reads as "no rule" (non-strict)
  const { runner: r4 } = makeRunner({
    [bin.pihole]: () => ({}),
    [PIHOL]: () => ({ code: 1 }),
  });
  ctx.runner = r4;
  const { err: e6, io: i6 } = makeIo();
  assert.equal(
    await delDomainMain(ctx, ['liisa', 'default', 'example.com'], i6),
    1,
  );
  assert.equal(
    errText(e6),
    'no own rule for example.com at a1x_liisa/default (see show-domains)\n',
  );
});

// ---------- S6 del-account.sh ----------

// accounts.lua + a third account with no users.
const ACCTS_C3Z = FIXTURE.accountsLua.replace(
  '}\n',
  '  { id="c3z", contact="c3z@example.com", max_users=1, max_profiles=5 },\n}\n',
);

// del-account's runner: own_db counts (group existence), stdin
// transactions, install/sudo for applyLimit, reloadlists via bin.pihole.
const delAcctRunner = (opts: { groups?: string } = {}) => {
  const txns: string[] = [];
  const { calls, runner } = makeRunner({
    [bin.install]: installHandler,
    [bin.pihole]: () => ({}),
    [bin.sudo]: () => ({ code: 0 }),
    [bin.systemctl]: () => ({}),
    [PIHOL]: (argv, stdin) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: opts.groups ?? '0\n' };
      }
      txns.push(stdin);
      return {};
    },
  });
  return { calls, runner, txns };
};

void test('del-account refuses accounts with users', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  // a1x has a1x_liisa + a1x_matti (sort -u, tr '\n' ' ' → trailing space)
  assert.equal(await delAccountMain(ctx, ['a1x'], io), 1);
  assert.equal(
    errText(err),
    'account a1x still has users: a1x_liisa a1x_matti \n' +
      'delete them first with del-user.\n',
  );
  // errors before any prompt
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await delAccountMain(ctx, [], i2), 1);
  assert.equal(errText(e2), 'usage: del-account <account>\n');
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await delAccountMain(ctx, ['Bad'], i3), 1);
  assert.equal(errText(e3), 'invalid name: Bad\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await delAccountMain(ctx, ['ghost'], i4), 1);
  assert.equal(errText(e4), 'unknown account: ghost\n');
});

void test('del-account happy path without own groups', async () => {
  const { ctx } = fixtureCtx({ accountsLua: ACCTS_C3Z });
  const { calls, runner, txns } = delAcctRunner();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  io.in = inText('y\n', true);
  assert.equal(await delAccountMain(ctx, ['c3z'], io), 0);
  assert.ok(errText(err).includes('delete account c3z? (y/n) '));
  assert.equal(outText(out), 'account c3z deleted.\n');
  // the account row is gone from accounts.lua
  assert.ok(!readFileSync(ctx.accountsLua, 'utf8').includes('id="c3z"'));
  assert.ok(readFileSync(ctx.accountsLua, 'utf8').includes('id="a1x"'));
  // rate limit cleared + no own groups → no drop transaction, no reload
  assert.equal(txns.length, 0);
  assert.ok(!readFileSync(ctx.limitsLua, 'utf8').includes('@c3z'));
  assert.ok(calls.some((c) => c.argv[0] === bin.install));
});

void test('del-account drops own groups when present', async () => {
  const { ctx } = fixtureCtx({ accountsLua: ACCTS_C3Z });
  const { runner, txns } = delAcctRunner({ groups: '2\n' });
  ctx.runner = runner;
  const { io, out } = makeIo();
  io.in = inText('yes\n');
  assert.equal(await delAccountMain(ctx, ['c3z'], io), 0);
  assert.equal(outText(out), 'account c3z deleted.\n');
  // own_drop transaction over aa_/ad_ groups, then reloadlists
  assert.equal(txns.length, 1);
  assert.ok(txns[0]?.includes("'aa_c3z', 'ad_c3z'"));
  assert.ok(txns[0]?.includes('DELETE FROM "group"'));
});

void test('del-account confirm outcomes', async () => {
  const { ctx } = fixtureCtx({ accountsLua: ACCTS_C3Z });
  const { runner } = delAcctRunner();
  ctx.runner = runner;
  // 'n' → cancelled, account kept
  const { io: i1, out: o1 } = makeIo();
  i1.in = inText('n\n', true);
  assert.equal(await delAccountMain(ctx, ['c3z'], i1), 1);
  assert.equal(outText(o1), 'cancelled\n');
  assert.ok(readFileSync(ctx.accountsLua, 'utf8').includes('id="c3z"'));
  // EOF → silent exit 1 (bash read failure under set -e)
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.in = inText('y'); // partial line, no newline → EOF
  assert.equal(await delAccountMain(ctx, ['c3z'], i2), 1);
  assert.equal(outText(o2), '');
  assert.equal(errText(e2), '');
  assert.ok(readFileSync(ctx.accountsLua, 'utf8').includes('id="c3z"'));
});

// ---------- S6 sync-pihole-clients.sh ----------

// The Pi-hole REST fake: records calls, answers /auth + /groups +
// DELETE/POST like tests/core/pihole/api.test.ts.
const piFake = (
  opts: { postStatus?: number } = {},
): {
  calls: { init?: PiFetchInit; url: string }[];
  fetchFn: PiFetch;
} => {
  const calls: { init?: PiFetchInit; url: string }[] = [];
  const piRes = (status: number, data: unknown = {}): PiResponse => ({
    json: () => Promise.resolve(data),
    ok: status >= 200 && status < 300,
    status,
  });
  const fetchFn: PiFetch = (url, init) => {
    calls.push({ init, url });
    if (url.endsWith('/auth') && init?.method === 'POST') {
      return Promise.resolve(piRes(200, { session: { sid: 's1' } }));
    }
    if (url.endsWith('/groups')) {
      return Promise.resolve(
        piRes(200, {
          groups: [
            { id: 5, name: 'Default' },
            { id: 7, name: 'Kids' },
            { id: 9, name: 'none' },
            { id: 11, name: 'ads' },
          ],
        }),
      );
    }
    if (url.endsWith('/clients') && init?.method === 'POST') {
      return Promise.resolve(piRes(opts.postStatus ?? 201));
    }
    return Promise.resolve(piRes(200));
  };
  return { calls, fetchFn };
};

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
  assert.equal(await syncClients(ctx, io, fetchFn), 0);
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
  assert.equal(await syncClients(ctx, io, fetchFn), 0);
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
  assert.equal(await syncClients(ctx2, i2, f2), 3);
});

// ---------- S7 profile lifecycle ----------

// users.lua with p-<hex> download paths so the rm -rf guards pass.
const LIFE_USERS = `return {
  { user="a1x_liisa", profile="default", dl="p-1111111111111111", path="/dns-old1", sni="old1.example.com", ecs="10.200.1.1/32", acct="a1x" },
  { user="a1x_liisa", profile="kids", dl="p-2222222222222222", path="/dns-old2", sni="old2.example.com", ecs="10.200.1.2/32", acct="a1x" },
  { user="a1x_matti", profile="default", dl="p-3333333333333333", path="/dns-old3", sni="old3.example.com", ecs="10.200.2.1/32", acct="a1x", stats=false },
}
`;

const HEXES = ['0123456789abcdef', 'fedcba9876543210', 'aaaabbbbccccdddd'];

// openssl rand -hex 8 → sequential canned hexes; smime silent; x509 the
// canned enddate (same split as profileRunner).
const opensslSeq = (hexes: string[] = HEXES): SpawnHandler => {
  let i = 0;
  return (argv) => {
    if (argv[1] === 'rand') {
      return { stdout: `${hexes[i++ % hexes.length]}\n` };
    }
    if (argv[1] === 'x509') {
      return { stdout: X509_STDOUT };
    }
    return {};
  };
};

// Lifecycle runner: real cp -p (cpHandler), dnsdist check ok/fail,
// install ok, pihole reload ok, own_db canned (count + changes()),
// dig canned answer. Returns the recorded spawn calls + own-domain
// transactions for assertions.
const lifeRunner = (
  opts: {
    changes?: string;
    checkCode?: number;
    digOut?: string;
    groups?: string;
  } = {},
) => {
  const txns: string[] = [];
  const { calls, runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dig]: () => ({ stdout: opts.digOut ?? '192.0.2.1\n' }),
    [bin.dnsdist]: () => ({ code: opts.checkCode ?? 0 }),
    [bin.install]: () => ({}),
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
    [PIHOL]: (argv, stdin) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('changes()')) {
        return { stdout: `${opts.changes ?? '1'}\n` };
      }
      if (sql.includes('select count')) {
        return { stdout: `${opts.groups ?? '0'}\n` };
      }
      txns.push(stdin !== '' ? stdin : sql);
      return {};
    },
  });
  return { calls, runner, txns };
};

const noSleep = async () => {};
const doh200 = (): Promise<number> => Promise.resolve(200);

void test('add-profile new user happy path', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { calls, runner } = lifeRunner();
  ctx.runner = runner;
  const { calls: piCalls, fetchFn } = piFake();
  const { err, io, out } = makeIo();
  // a1x_new has no rows → acct from arg3; ECS = next free user number
  // (max is 10.200.2.1 → n=2 → next 3 → 200.3) + first octet
  assert.equal(
    await addProfile(ctx, ['a1x_new', 'vpn', 'a1x'], io, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    0,
  );
  assert.equal(errText(err), '');
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(
    usersLua.includes(
      '{ user="a1x_new", profile="vpn", dl="p-aaaabbbbccccdddd", ' +
        'path="/dns-0123456789abcdef", sni="fedcba9876543210.example.com", ' +
        'ecs="10.200.3.1/32", acct="a1x" },',
    ),
  );
  assert.equal(
    outText(out),
    [
      'profile vpn added to user a1x_new (ECS 10.200.3.1/32)',
      'Pi-hole group: none',
      'DoH test: HTTP 200 (expected 200)',
      'DoT test: 192.0.2.1',
      'DoH:     https://example.com/dns-0123456789abcdef',
      'DoT:     fedcba9876543210.example.com',
      'profile: https://example.com/p-aaaabbbbccccdddd/nxd_doh.mobileconfig',
      '',
    ].join('\n'),
  );
  // bare dnsdist --check-config (root — no sudo -u _dnsdist)
  const check = calls.find((c) => c.argv[0] === bin.dnsdist);
  assert.deepEqual(check?.argv, [
    bin.dnsdist,
    '--check-config',
    '-C',
    ctx.dnsdistConf,
  ]);
  // Pi-hole client add: ip without /32, group none → id 9, comment usr/prof
  const posts = piCalls.filter(
    (c) => c.url.endsWith('/clients') && c.init?.method === 'POST',
  );
  assert.equal(posts.length, 1);
  assert.deepEqual(JSON.parse(posts[0]?.init?.body ?? ''), {
    client: '10.200.3.1',
    comment: 'a1x_new/vpn',
    groups: [9],
    name: 'a1x_new/vpn',
  });
});

void test('add-profile existing user reuses acct and ecs', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = lifeRunner();
  ctx.runner = runner;
  const { fetchFn } = piFake();
  const { err, io, out } = makeIo();
  // 'liisa' resolves to a1x_liisa; acct comes from her rows; ECS keeps
  // her X.Y (200.1) and takes the next free octet (3)
  assert.equal(
    await addProfile(ctx, ['liisa', 'ads'], io, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    0,
  );
  assert.equal(errText(err), '');
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(usersLua.includes('ecs="10.200.1.3/32"'));
  assert.ok(outText(out).includes('Pi-hole group: ads\n'));
  // arg3 mismatch → belongs-to error before anything is written
  const { err: e2, io: i2 } = makeIo();
  assert.equal(
    await addProfile(ctx, ['liisa', 'newp', 'b2y'], i2, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    1,
  );
  assert.equal(errText(e2), 'user a1x_liisa belongs to account a1x\n');
});

void test('add-profile validation errors', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { err, io } = makeIo();
  assert.equal(await addProfile(ctx, [], io), 1);
  assert.equal(errText(err), 'usage: add-profile <user> [profile] [account]\n');
  err.length = 0;
  assert.equal(await addProfile(ctx, ['Liisa'], io), 1);
  assert.equal(errText(err), 'invalid name: Liisa\n');
  err.length = 0;
  assert.equal(await addProfile(ctx, ['liisa', 'Bad_Name'], io), 1);
  assert.equal(errText(err), 'use only a-z and 0-9 in names\n');
  err.length = 0;
  assert.equal(await addProfile(ctx, ['liisa', 'all'], io), 1);
  assert.equal(errText(err), '"all" is reserved (user-level own domains)\n');
  err.length = 0;
  assert.equal(await addProfile(ctx, ['liisa', 'kids'], io), 1);
  assert.equal(errText(err), 'profile kids already exists\n');
  err.length = 0;
  // new user without acct arg3
  assert.equal(await addProfile(ctx, ['a1x_new'], io), 1);
  assert.equal(errText(err), 'new user: give the account as third argument\n');
  err.length = 0;
  assert.equal(await addProfile(ctx, ['a1x_new', 'vpn', 'ghost'], io), 1);
  assert.equal(errText(err), 'unknown account: ghost\n');
});

void test('add-profile quota errors', async () => {
  // profile limit: a1x already has 3 profiles; max_profiles=3 → reached
  const tight = FIXTURE.accountsLua.replace(
    'max_profiles=20',
    'max_profiles=3',
  );
  const { ctx } = fixtureCtx({ accountsLua: tight, usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { err, io } = makeIo();
  assert.equal(await addProfile(ctx, ['liisa', 'vpn'], io), 1);
  assert.equal(errText(err), 'profile limit reached for a1x (3/3)\n');
  // out of users: a user at the last ECS number exhausts the space
  const full = `return {\n  { user="a1x_last", profile="default", dl="p-1", path="/p", sni="s", ecs="10.233.254.254/32", acct="a1x" },\n}\n`;
  const { ctx: ctx2 } = fixtureCtx({ usersLua: full });
  ctx2.runner = lifeRunner().runner;
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await addProfile(ctx2, ['a1x_new', 'vpn', 'a1x'], i2), 1);
  assert.equal(errText(e2), 'out of users\n');
  // out of addresses: user already at octet 254
  const oct = `return {\n  { user="a1x_liisa", profile="default", dl="p-1", path="/p", sni="s", ecs="10.200.1.254/32", acct="a1x" },\n}\n`;
  const { ctx: ctx3 } = fixtureCtx({ usersLua: oct });
  ctx3.runner = lifeRunner().runner;
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await addProfile(ctx3, ['liisa', 'vpn'], i3), 1);
  assert.equal(errText(e3), 'out of addresses for this user\n');
});

void test('add-profile ERR trap restores users.lua', async () => {
  const before = LIFE_USERS;
  // dnsdist check fails → restore + exit 1
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner({ checkCode: 1 }).runner;
  const { fetchFn } = piFake();
  const { err, io, out } = makeIo();
  assert.equal(
    await addProfile(ctx, ['a1x_new', 'vpn', 'a1x'], io, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    1,
  );
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), before);
  assert.equal(errText(err), 'failed, restoring old files\n');
  assert.equal(outText(out), '');
  // updateProfile failure → restore + its exit code
  const { ctx: ctx2 } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner: r2 } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: (argv) => (argv.includes('-d') ? { code: 1 } : {}),
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
    [PIHOL]: () => ({}),
  });
  ctx2.runner = r2;
  const { io: i2 } = makeIo();
  assert.equal(
    await addProfile(ctx2, ['a1x_new', 'vpn', 'a1x'], i2, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    1,
  );
  assert.equal(readFileSync(ctx2.usersLua, 'utf8'), before);
  // dohProbe transport failure → restore + curl-mapped code (7)
  const { ctx: ctx3 } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx3.runner = lifeRunner().runner;
  const { ExecError } = await import('../../../core/runtime/exec.ts');
  const { err: e3, io: i3 } = makeIo();
  assert.equal(
    await addProfile(ctx3, ['a1x_new', 'vpn', 'a1x'], i3, {
      dohProbe: () =>
        Promise.reject(
          new ExecError({ argv: ['curl'], code: 7, signal: null }),
        ),
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    7,
  );
  assert.equal(readFileSync(ctx3.usersLua, 'utf8'), before);
  assert.equal(errText(e3), 'failed, restoring old files\n');
});

void test('add-profile post-trap failures keep the row', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { fetchFn } = piFake({ postStatus: 500 });
  const { err, io } = makeIo();
  // pihole-client add fails after the trap is disarmed → exit 1, row stays
  assert.equal(
    await addProfile(ctx, ['a1x_new', 'vpn', 'a1x'], io, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    1,
  );
  assert.ok(readFileSync(ctx.usersLua, 'utf8').includes('user="a1x_new"'));
  assert.ok(errText(err).includes('Pi-hole API error'));
});

void test('add-profile own-link outcomes drive reloadlists', async () => {
  // changes()=0 → NO reloadlists (bash [ "0" = 0 ] short-circuits ||)
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { calls, runner } = lifeRunner({ changes: '0' });
  ctx.runner = runner;
  const { fetchFn } = piFake();
  const { io } = makeIo();
  assert.equal(
    await addProfile(ctx, ['a1x_new', 'vpn', 'a1x'], io, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    0,
  );
  assert.ok(!calls.some((c) => c.argv[0] === bin.pihole));
  // changes()=2 → reloadlists runs
  const { ctx: ctx2 } = fixtureCtx({ usersLua: LIFE_USERS });
  const { calls: c2, runner: r2 } = lifeRunner({ changes: '2' });
  ctx2.runner = r2;
  const { io: i2 } = makeIo();
  assert.equal(
    await addProfile(ctx2, ['a1x_new', 'vpn', 'a1x'], i2, {
      dohProbe: doh200,
      piFetch: fetchFn,
      sleep: noSleep,
    }),
    0,
  );
  assert.ok(c2.some((c) => c.argv[0] === bin.pihole));
});

void test('add-user both arg forms and qps', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  // install: applyLimit's tmp→limits.lua must REALLY land (asserted
  // below); updateProfile's install -d/file calls stay no-ops like
  // profileRunner — its openssl smime output never exists on disk
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dig]: () => ({ stdout: '192.0.2.1\n' }),
    [bin.dnsdist]: () => ({}),
    [bin.install]: (argv) =>
      argv.at(-1) === ctx.limitsLua ? installHandler(argv) : {},
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
    [bin.sudo]: () => ({}),
    [bin.systemctl]: () => ({}),
    [PIHOL]: (argv) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('changes()')) {
        return { stdout: '0\n' };
      }
      if (sql.includes('select count')) {
        return { stdout: '0\n' };
      }
      return {};
    },
  });
  ctx.runner = runner;
  const { fetchFn } = piFake();
  const deps = { dohProbe: doh200, piFetch: fetchFn, sleep: noSleep };
  // <account> <name> [qps] → a1x_newbie, qps 75 → rate limit applied
  const { err, io, out } = makeIo();
  assert.equal(await addUser(ctx, ['a1x', 'newbie', '75'], io, deps), 0);
  assert.equal(errText(err), '');
  const text = outText(out);
  // first 4 add-profile lines only (head -n 4), then rate-limit, then hint
  assert.ok(text.includes('profile default added to user a1x_newbie'));
  assert.ok(text.includes('DoT test: 192.0.2.1\n'));
  assert.ok(!text.includes('DoH:     '));
  assert.ok(text.includes('limit for a1x_newbie: 75 qps per profile\n'));
  assert.ok(text.includes('show links: show-profile a1x_newbie default\n'));
  assert.ok(readFileSync(ctx.usersLua, 'utf8').includes('user="a1x_newbie"'));
  assert.ok(readFileSync(ctx.limitsLua, 'utf8').includes('a1x_newbie = 75'));
  // <acct_name> [qps] form, qps 0 → no rate-limit call
  const { ctx: ctx2 } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx2.runner = runner;
  const { io: i2, out: o2 } = makeIo();
  assert.equal(await addUser(ctx2, ['a1x_quiet', '0'], i2, deps), 0);
  const text2 = outText(o2);
  assert.ok(!text2.includes('limit for'));
  assert.ok(text2.includes('show links: show-profile a1x_quiet default\n'));
});

void test('add-user validation and quota errors', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { err, io } = makeIo();
  assert.equal(await addUser(ctx, [], io), 1);
  assert.equal(
    errText(err),
    'usage: add-user <id> [qps]  or  add-user <account> <name> [qps]\n',
  );
  err.length = 0;
  assert.equal(await addUser(ctx, ['a1x'], io), 1); // account form needs name
  assert.equal(errText(err).includes('usage: add-user'), true);
  err.length = 0;
  assert.equal(await addUser(ctx, ['a1x', 'Bad_Name'], io), 1);
  assert.equal(
    errText(err),
    'name: a-z and 0-9, start with a letter, max 16 chars\n',
  );
  err.length = 0;
  assert.equal(await addUser(ctx, ['a1x', 'ok', 'x'], io), 1);
  assert.equal(errText(err), 'limit must be a number\n');
  err.length = 0;
  assert.equal(await addUser(ctx, ['a1x', 'liisa'], io), 1);
  assert.equal(errText(err), 'user already exists: a1x_liisa\n');
  err.length = 0;
  assert.equal(await addUser(ctx, ['ghost', 'x'], io), 1);
  assert.equal(errText(err), 'unknown account: ghost\n');
  // user limit: b2y has b2y_anna (1 user); max_users=1 → reached
  const tight = FIXTURE.accountsLua.replace('max_users=3', 'max_users=1');
  const { ctx: ctx2 } = fixtureCtx({ accountsLua: tight });
  ctx2.runner = lifeRunner().runner;
  const { err: e2, io: i2 } = makeIo();
  assert.equal(await addUser(ctx2, ['b2y', 'new'], i2), 1);
  assert.equal(errText(e2), 'user limit reached for b2y (1/1)\n');
});

void test('add-user masks add-profile failure like head -n 4', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: () => ({}),
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
    [bin.sudo]: () => ({}),
    [bin.systemctl]: () => ({}),
    [PIHOL]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  // dohProbe throws → addProfile restores + exits 7; the pipeline masks
  // the code (head exits 0) → rate-limit still runs and fails 'no such
  // user' because the row was restored → add-user exits 1 like bash
  const { ExecError } = await import('../../../core/runtime/exec.ts');
  assert.equal(
    await addUser(ctx, ['a1x', 'boom', '10'], io, {
      dohProbe: () =>
        Promise.reject(
          new ExecError({ argv: ['curl'], code: 7, signal: null }),
        ),
      piFetch: piFake().fetchFn,
      sleep: noSleep,
    }),
    1,
  );
  assert.ok(errText(err).includes('failed, restoring old files'));
  assert.ok(errText(err).includes('no such user: a1x_boom'));
  assert.ok(!readFileSync(ctx.usersLua, 'utf8').includes('a1x_boom'));
  assert.equal(outText(out), '');
});

void test('del-profile happy path cleans everything', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner, txns } = lifeRunner({ groups: '0' });
  ctx.runner = runner;
  // profile dir + uuid state exist before deletion
  mkdirSync(join(ctx.profileRoot, 'p-2222222222222222'), { recursive: true });
  writeFileSync(join(ctx.profileStateDir, 'a1x_liisa-kids.uuid'), 'u1\nu2\n');
  const { calls: piCalls, fetchFn } = piFake();
  const { err, io, out } = makeIo();
  io.in = inText('y\n');
  assert.equal(await delProfile(ctx, ['liisa', 'kids'], io, fetchFn), 0);
  assert.equal(errText(err), '');
  assert.equal(outText(out), 'deleted a1x_liisa/kids.\n');
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(!usersLua.includes('profile="kids"'));
  assert.ok(usersLua.includes('profile="default"'));
  // mobileconfig dir + uuid state + .bak all gone
  assert.equal(existsSync(join(ctx.profileRoot, 'p-2222222222222222')), false);
  assert.equal(
    existsSync(join(ctx.profileStateDir, 'a1x_liisa-kids.uuid')),
    false,
  );
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  // Pi-hole client DELETE for the ecs ip
  assert.ok(
    piCalls.some(
      (c) =>
        c.url.includes('/clients/10.200.1.2') && c.init?.method === 'DELETE',
    ),
  );
  // own groups absent → no drop transaction
  assert.equal(txns.length, 0);
});

void test('del-profile confirm outcomes and errors', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { fetchFn } = piFake();
  // 'n' → cancelled, row kept
  const { io: i1, out: o1 } = makeIo();
  i1.in = inText('n\n', true);
  assert.equal(await delProfile(ctx, ['liisa', 'kids'], i1, fetchFn), 1);
  assert.equal(outText(o1), 'cancelled\n');
  // EOF without newline → silent exit 1 (bash read under set -e)
  const { err: e2, io: i2, out: o2 } = makeIo();
  i2.in = inText('y');
  assert.equal(await delProfile(ctx, ['liisa', 'kids'], i2, fetchFn), 1);
  assert.equal(outText(o2), '');
  assert.equal(errText(e2), '');
  // arg errors
  const { err: e3, io: i3 } = makeIo();
  assert.equal(await delProfile(ctx, [], i3, fetchFn), 1);
  assert.equal(errText(e3), 'usage: del-profile <user> <profile>\n');
  const { err: e4, io: i4 } = makeIo();
  assert.equal(await delProfile(ctx, ['liisa', 'Bad'], i4, fetchFn), 1);
  assert.equal(errText(e4), 'invalid name: Bad\n');
  const { io: i5, out: o5 } = makeIo();
  assert.equal(await delProfile(ctx, ['liisa', 'nope'], i5, fetchFn), 1);
  assert.equal(outText(o5), 'profile not found: a1x_liisa/nope\n');
});

void test('del-profile check-config failure restores .bak', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner({ checkCode: 1 }).runner;
  const { io, out } = makeIo();
  io.in = inText('y\n');
  assert.equal(
    await delProfile(ctx, ['liisa', 'kids'], io, piFake().fetchFn),
    1,
  );
  // users.lua restored byte-for-byte via the real cp -p, .bak KEPT
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), LIFE_USERS);
  assert.equal(existsSync(`${ctx.usersLua}.bak`), true);
  assert.equal(outText(out), 'config check failed, old file restored\n');
});

void test('del-profile own groups drop + reload when present', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { calls, runner, txns } = lifeRunner({ groups: '1' });
  ctx.runner = runner;
  const { io } = makeIo();
  io.in = inText('yes\n');
  assert.equal(
    await delProfile(ctx, ['liisa', 'kids'], io, piFake().fetchFn),
    0,
  );
  assert.equal(txns.length, 1);
  assert.ok(txns[0]?.includes("'p_a1x_liisa_kids'"));
  assert.ok(txns[0]?.includes('DELETE FROM "group"'));
  assert.ok(calls.some((c) => c.argv[0] === bin.pihole)); // reloadlists
});

void test('del-user confirmPartial and full delete', async () => {
  const { ctx } = fixtureCtx({
    stats: {
      '20261113':
        'a1x_liisa/default 5\na1x_liisa/kids 3\na1x_matti/default 9\n',
    },
    usersLua: LIFE_USERS,
  });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: installHandler, // applyLimit's limits.lua rewrite is real
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
    [bin.sudo]: () => ({}),
    [bin.systemctl]: () => ({}),
    [PIHOL]: (argv) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('changes()')) {
        return { stdout: '0\n' };
      }
      if (sql.includes('select count')) {
        return { stdout: '0\n' };
      }
      return {};
    },
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  // empty stdin → 'cancelled' PRINTED (no set -e — not the silent eof);
  // the 'profiles in' line precedes the prompt like bash :11
  io.in = inText('');
  assert.equal(await delUser(ctx, ['liisa'], io, piFake().fetchFn), 1);
  assert.equal(
    outText(out),
    'profiles in a1x_liisa: default kids\ncancelled\n',
  );
  // 'ye' garbage → cancelled too
  const { io: i2, out: o2 } = makeIo();
  i2.in = inText('ye\n');
  assert.equal(await delUser(ctx, ['liisa'], i2, piFake().fetchFn), 1);
  assert.equal(outText(o2), 'profiles in a1x_liisa: default kids\ncancelled\n');
  // bare 'y' WITHOUT newline → PROCEEDS (partial input evaluated)
  const { io: i3, out: o3 } = makeIo();
  i3.in = inText('y');
  assert.equal(await delUser(ctx, ['liisa'], i3, piFake().fetchFn), 0);
  const text = outText(o3);
  assert.ok(text.startsWith('profiles in a1x_liisa: default kids\n'));
  assert.ok(text.includes('deleted a1x_liisa/default.\n'));
  assert.ok(text.includes('deleted a1x_liisa/kids.\n'));
  assert.ok(text.includes('user a1x_liisa deleted.\n'));
  // users.lua keeps only matti's row; limits key removed
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(!usersLua.includes('a1x_liisa'));
  assert.ok(usersLua.includes('a1x_matti'));
  assert.ok(!readFileSync(ctx.limitsLua, 'utf8').includes('a1x_liisa'));
});

void test('del-user not found and mid-loop stop', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  ctx.runner = lifeRunner().runner;
  const { io, out } = makeIo();
  assert.equal(await delUser(ctx, ['ghost'], io, piFake().fetchFn), 1);
  assert.equal(
    outText(out),
    'user not found: ghost (use the full id, e.g. nxd_public)\n',
  );
  // second profile's Pi-hole delete fails → 'stopped' after the first
  // profile was already deleted (bash: no set -e, per-profile ||).
  // kids' ecs is not an IP → pihole-client 'bad ip' exit 1 (del-profile
  // propagates it; delClient's DELETE itself ignores failures like bash)
  const badEcs = LIFE_USERS.replace('ecs="10.200.1.2/32"', 'ecs="bad"');
  const { ctx: ctx2 } = fixtureCtx({ usersLua: badEcs });
  ctx2.runner = lifeRunner().runner;
  const { io: i2, out: o2 } = makeIo();
  i2.in = inText('y\n');
  assert.equal(await delUser(ctx2, ['liisa'], i2, piFake().fetchFn), 1);
  const t2 = outText(o2);
  assert.ok(t2.includes('deleted a1x_liisa/default.\n'));
  assert.ok(t2.includes('stopped: could not delete kids\n'));
  assert.ok(!t2.includes('user a1x_liisa deleted.'));
  // bash parity: del-profile's sed runs BEFORE pihole-client, so the kids
  // row is gone even though its deletion "failed" — the user is left
  // with zero profiles (the documented no-last-profile-guard gap)
  const u2 = readFileSync(ctx2.usersLua, 'utf8');
  assert.ok(!u2.includes('a1x_liisa'));
});

void test('rotate-doh-path swaps path and rebuilds profile', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.install]: () => ({}),
    [bin.openssl]: opensslSeq(),
    [bin.pihole]: () => ({}),
  });
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await rotateDohPath(ctx, ['liisa', 'kids'], io), 0);
  assert.equal(errText(err), '');
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  // only the kids row's path changed; the / prefix comes from bash's
  // s#path="/$OLD"#path="/$NEW"# → path="/dns-<hex>"
  assert.ok(usersLua.includes('path="/dns-0123456789abcdef"'));
  assert.ok(usersLua.includes('path="/dns-old1"')); // default untouched
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  const text = outText(out);
  assert.ok(text.includes('profile updated for kids\n'));
  assert.ok(
    text.includes(
      'DoH path rotated for a1x_liisa/kids. install the profile again.\n',
    ),
  );
  // not found cases
  const { io: i2, out: o2 } = makeIo();
  assert.equal(await rotateDohPath(ctx, ['liisa', 'nope'], i2), 1);
  assert.equal(outText(o2), 'profile not found: a1x_liisa/nope\n');
});

void test('rotate-doh-path check-config failure restores', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({ code: 1 }),
    [bin.openssl]: opensslSeq(),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await rotateDohPath(ctx, ['liisa', 'kids'], io), 1);
  assert.equal(readFileSync(ctx.usersLua, 'utf8'), LIFE_USERS);
  assert.equal(existsSync(`${ctx.usersLua}.bak`), true);
  assert.equal(outText(out), 'config check failed, old file restored\n');
});

void test('rotate-dot-name swaps sni without update-profile', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { calls, runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dnsdist]: () => ({}),
    [bin.openssl]: opensslSeq(),
  });
  ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await rotateDotName(ctx, ['liisa', 'kids'], io), 0);
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(usersLua.includes('sni="0123456789abcdef.example.com"'));
  assert.ok(usersLua.includes('sni="old1.example.com"'));
  // no update-profile → no install/smime/x509 calls, only rand + check
  assert.ok(!calls.some((c) => c.argv[0] === bin.install));
  assert.ok(!calls.some((c) => c.argv[1] === 'smime' || c.argv[1] === 'x509'));
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  assert.equal(
    outText(out),
    'DoT name rotated for a1x_liisa/kids. show it with: show-profile a1x_liisa kids\n',
  );
});

void test('rotate-download-path swaps dl and removes old dir', async () => {
  const { ctx } = fixtureCtx({ usersLua: LIFE_USERS });
  const { runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.install]: () => ({}),
    [bin.openssl]: opensslSeq(),
  });
  ctx.runner = runner;
  mkdirSync(join(ctx.profileRoot, 'p-2222222222222222'), { recursive: true });
  const { io, out } = makeIo();
  assert.equal(await rotateDownloadPath(ctx, ['liisa', 'kids'], io), 0);
  const usersLua = readFileSync(ctx.usersLua, 'utf8');
  assert.ok(usersLua.includes('dl="p-0123456789abcdef"'));
  assert.ok(usersLua.includes('dl="p-1111111111111111"'));
  // old download dir removed, .bak gone, NO dnsdist check was run
  assert.equal(existsSync(join(ctx.profileRoot, 'p-2222222222222222')), false);
  assert.equal(existsSync(`${ctx.usersLua}.bak`), false);
  assert.equal(
    outText(out),
    'profile updated for kids\n' +
      'certificate valid until: Nov  3 12:00:00 2026 GMT\n' +
      'download path rotated for a1x_liisa/kids. old link is dead.\n',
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
