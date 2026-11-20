// Data tests for core/pihole/own-domains.ts — the typed contract the
// API will call: resolveOwnTarget's NxdError kinds (own_args,
// own-domains.inc:24-51), requireOwnDomain (own_parse :53-61), the
// listing (own_list :141-144 + own_show_name :64) and the write side
// (:66-100,:103-176). Command-level stdout/exit coverage lives in
// tests/commands/users/.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { OwnTarget } from '../../../core/pihole/own-domains.ts';

import {
  addOwnDomain,
  deleteOwnDomain,
  listOwnDomains,
  ownDrop,
  ownHasGroups,
  ownIps,
  ownLinkProfile,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../../core/pihole/own-domains.ts';
import { errText, NxdError } from '../../../core/runtime/errors.ts';
import { bin, FIXTURE, makeCtx, makeRunner, seedStore } from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

const kind = (fn: () => unknown): { kind: string; message: string } => {
  try {
    fn();
  } catch (err) {
    assert.ok(
      err instanceof NxdError,
      `expected NxdError, got ${errText(err)}`,
    );
    return { kind: err.kind, message: err.message };
  }
  assert.fail('expected a throw');
};

void test('resolveOwnTarget account form', () => {
  const { ctx } = makeCtx();
  seedStore(ctx); // account rows live in the store since b2-2
  const t = resolveOwnTarget(ctx, { acct: 'a1x' });
  assert.equal(t.level, 'account');
  assert.equal(t.acct, 'a1x');
  assert.equal(t.label, '@a1x');
  // unknown account
  assert.deepEqual(
    kind(() => resolveOwnTarget(ctx, { acct: 'none' })),
    {
      kind: 'not-found',
      message: 'unknown account: none',
    },
  );
  // invalid name (@ allows only a-z0-9)
  assert.deepEqual(
    kind(() => resolveOwnTarget(ctx, { acct: 'Bad' })),
    {
      kind: 'invalid',
      message: 'invalid name: Bad',
    },
  );
});

void test('resolveOwnTarget user/profile forms', () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx); // users/profiles rows live in the store since b3-1
  // <user> all → user level
  const t1 = resolveOwnTarget(ctx, { profile: 'all', user: 'liisa' });
  assert.equal(t1.level, 'user');
  assert.equal(t1.usr, 'a1x_liisa');
  assert.equal(t1.label, 'a1x_liisa (all profiles)');
  // <user> <profile> → profile level
  const t2 = resolveOwnTarget(ctx, { profile: 'kids', user: 'liisa' });
  assert.equal(t2.level, 'profile');
  assert.equal(t2.prof, 'kids');
  assert.equal(t2.label, 'a1x_liisa/kids');
  // profile not found
  assert.deepEqual(
    kind(() => resolveOwnTarget(ctx, { profile: 'nope', user: 'liisa' })),
    { kind: 'not-found', message: 'profile not found: a1x_liisa/nope' },
  );
  // user not found (resolve_user passes unknown names through)
  assert.deepEqual(
    kind(() => resolveOwnTarget(ctx, { profile: 'x', user: 'ghost' })),
    { kind: 'not-found', message: 'user not found: ghost' },
  );
  // invalid user name
  assert.deepEqual(
    kind(() => resolveOwnTarget(ctx, { profile: 'x', user: 'bad!' })),
    { kind: 'invalid', message: 'invalid name: bad!' },
  );
});

void test('requireOwnDomain parses and rejects', () => {
  const d = requireOwnDomain('*.Example.COM.');
  assert.equal(d.kind, 'regex');
  assert.equal(d.name, 'example.com');
  assert.equal(d.pattern, '(\\.|^)example\\.com$');
  assert.deepEqual(
    kind(() => requireOwnDomain('not a domain')),
    {
      kind: 'invalid',
      message: 'invalid domain: not a domain',
    },
  );
});

const target = (
  level: OwnTarget['level'],
  extra: Partial<OwnTarget> = {},
): OwnTarget => {
  return {
    acct: '',
    label: '',
    level,
    prof: '',
    usr: '',
    ...extra,
  };
};

void test('listOwnDomains SQL and own_show_name', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx); // users/profiles rows live in the store since b3-1
  const { calls, runner } = makeRunner({
    [PIHOL]: () => ({
      stdout: 'allow|example.com\ndeny|(\\.|^)bad\\.com$\nallow|plain.org\n',
    }),
  });
  ctx.runner = runner;
  const lines = await listOwnDomains(ctx, target('user', { usr: 'a1x_liisa' }));
  // sqlite -list '|' → sed 's/|/ /' → 'allow example.com'; the regex-kind
  // row ' (\.|^)bad\.com$' prints as ' *.bad.com' (own_show_name)
  assert.deepEqual(lines, [
    'allow example.com',
    'deny *.bad.com',
    'allow plain.org',
  ]);
  // the SQL carries the level's groups: ua_/ud_ for user level
  const sql = calls[0]?.argv.at(-1) ?? '';
  assert.ok(sql.includes("'ua_a1x_liisa', 'ud_a1x_liisa'"));
});

// ---------- write side (own-domains.inc:66-176) ----------

void test('ownIps level filters and allow default/ads split', () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx); // users/profiles rows live in the store since b3-1
  // user level: all of the user's rows; allow keeps default/ads only
  // (a1x_liisa has default 10.200.1.1 + kids 10.200.1.2)
  const u = target('user', {
    label: 'a1x_liisa (all profiles)',
    usr: 'a1x_liisa',
  });
  assert.equal(ownIps(ctx, u, 'deny'), "'10.200.1.1','10.200.1.2'");
  assert.equal(ownIps(ctx, u, 'allow'), "'10.200.1.1'");
  // profile level: that one row only
  const p = target('profile', {
    label: 'a1x_liisa/kids',
    prof: 'kids',
    usr: 'a1x_liisa',
  });
  assert.equal(ownIps(ctx, p, 'allow'), "'10.200.1.2'");
  assert.equal(ownIps(ctx, p, 'deny'), "'10.200.1.2'");
  // account level: acct rows; allow keeps default/ads (matti's row is
  // stats=false but still counts — the filter is on profile only)
  const a = target('account', { acct: 'a1x', label: '@a1x' });
  assert.equal(
    ownIps(ctx, a, 'deny'),
    "'10.200.1.1','10.200.1.2','10.200.2.1'",
  );
  assert.equal(ownIps(ctx, a, 'allow'), "'10.200.1.1','10.200.2.1'");
  // no rows → '' (callers emit IN (''))
  const none = target('account', { acct: 'b2y', label: '@b2y' });
  assert.equal(ownIps(ctx, none, 'deny'), "'10.201.1.1'");
  const ghost = target('user', { label: 'ghost', usr: 'ghost' });
  assert.equal(ownIps(ctx, ghost, 'deny'), '');
});

const DOM = {
  kind: 'exact' as const,
  name: 'example.com',
  pattern: 'example.com',
};

void test('addOwnDomain transaction SQL via stdin + reload', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx); // users/profiles rows live in the store since b3-1
  let txn = '';
  const { calls, runner } = makeRunner({
    [bin.pihole]: () => ({}),
    [PIHOL]: (argv, stdin) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '5\n' };
      }
      txn = stdin;
      return {};
    },
  });
  ctx.runner = runner;
  const t = target('profile', {
    label: 'a1x_liisa/kids',
    prof: 'kids',
    usr: 'a1x_liisa',
  });
  await addOwnDomain(ctx, t, 'deny', DOM);
  // count query: argv carries the SQL, -bail present
  const countArgv = calls[0]?.argv ?? [];
  assert.ok((countArgv.at(-1) ?? '').includes("g.name = 'p_a1x_liisa_kids'"));
  assert.ok(countArgv.includes('-bail'));
  // transaction went to stdin, argv ends at the db path
  const txnArgv = calls[1]?.argv ?? [];
  assert.equal(txnArgv.at(-1), ctx.gravityDb);
  assert.ok(txn.includes('BEGIN;'));
  assert.ok(txn.includes('COMMIT;'));
  // deny exact → type 1; group p_<u>_<p>; comment 'own'; profile row ip
  assert.ok(
    txn.includes(
      "INSERT OR IGNORE INTO \"group\" (name, enabled, description) VALUES ('p_a1x_liisa_kids', 1, 'own domains: a1x_liisa/kids');",
    ),
  );
  assert.ok(txn.includes("SELECT 1, 'example.com', 1, 'own'"));
  assert.ok(txn.includes("c.ip IN ('10.200.1.2')"));
  assert.ok(txn.includes('group_id = 0'));
  // the reload runs inside addOwnDomain now (was the command's job)
  assert.ok(
    calls.some(
      (c) => c.argv[0] === bin.pihole && c.argv.includes('reloadlists'),
    ),
  );
});

void test('addOwnDomain rule limit and strict count', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx); // users/profiles rows live in the store since b3-1
  const { runner } = makeRunner({
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '200\n' };
      }
      return {};
    },
  });
  ctx.runner = runner;
  const t = target('user', {
    label: 'a1x_liisa (all profiles)',
    usr: 'a1x_liisa',
  });
  await assert.rejects(addOwnDomain(ctx, t, 'allow', DOM), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'limit');
    assert.equal(
      err.message,
      'rule limit reached (200) for a1x_liisa (all profiles)',
    );
    return true;
  });
  // a failing count query throws (strict, own_add runs under set -e)
  const { runner: r2 } = makeRunner({
    [PIHOL]: () => ({ code: 1, stderr: 'sqlite error\n' }),
  });
  ctx.runner = r2;
  await assert.rejects(
    addOwnDomain(ctx, t, 'allow', DOM),
    /exited with code 1/,
  );
});

void test('deleteOwnDomain count gate and transaction status', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx); // users/profiles rows live in the store since b3-1
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  // count 0 → false, no transaction issued
  let txns = 0;
  const { runner } = makeRunner({
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '0\n' };
      }
      txns++;
      return {};
    },
  });
  ctx.runner = runner;
  assert.equal(await deleteOwnDomain(ctx, t, DOM), false);
  assert.equal(txns, 0);
  // count > 0 → transaction; non-zero txn → false (bash own_del || …)
  const { runner: r2 } = makeRunner({
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '3\n' };
      }
      return { code: 1, stderr: 'locked\n' };
    },
  });
  ctx.runner = r2;
  assert.equal(await deleteOwnDomain(ctx, t, DOM), false);
  // success → true and the reload runs inside deleteOwnDomain
  const { calls, runner: r3 } = makeRunner({
    [bin.pihole]: () => ({}),
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '3\n' };
      }
      return {};
    },
  });
  ctx.runner = r3;
  assert.equal(await deleteOwnDomain(ctx, t, DOM), true);
  assert.ok(
    calls.some(
      (c) => c.argv[0] === bin.pihole && c.argv.includes('reloadlists'),
    ),
  );
});

void test('ownHasGroups and ownDrop', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx); // users/profiles rows live in the store since b3-1
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  let dropSql = '';
  const { runner } = makeRunner({
    [PIHOL]: (argv, stdin) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '2\n' };
      }
      dropSql = stdin;
      return {};
    },
  });
  ctx.runner = runner;
  assert.equal(await ownHasGroups(ctx, t), true);
  // ownDrop transaction: 4 deletes over aa_/ad_ groups via stdin
  await ownDrop(ctx, t);
  assert.ok(dropSql.includes('BEGIN;'));
  assert.ok(dropSql.includes("'aa_a1x', 'ad_a1x'"));
  assert.ok(dropSql.includes('DELETE FROM "group"'));
  assert.ok(dropSql.includes('COMMIT;'));
  // count 0 → false; spawn failure → false (if-condition parity)
  const { runner: r2 } = makeRunner({
    [PIHOL]: () => ({ stdout: '0\n' }),
  });
  ctx.runner = r2;
  assert.equal(await ownHasGroups(ctx, t), false);
  const { runner: r3 } = makeRunner({
    [PIHOL]: () => ({ code: 1 }),
  });
  ctx.runner = r3;
  assert.equal(await ownHasGroups(ctx, t), false);
});

void test('ownLinkProfile groups per profile kind', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx); // users/profiles rows live in the store since b3-1
  let sql = '';
  const { runner } = makeRunner({
    [PIHOL]: (argv) => {
      sql = argv.at(-1) ?? '';
      return { stdout: '3\n' };
    },
  });
  ctx.runner = runner;
  // kids → no ua_/aa_ allow groups
  assert.equal(await ownLinkProfile(ctx, 'a1x_liisa', 'kids'), 3);
  assert.ok(sql.includes("c.ip = '10.200.1.2'"));
  assert.ok(sql.includes("'p_a1x_liisa_kids', 'ud_a1x_liisa', 'ad_a1x'"));
  assert.ok(!sql.includes("'ua_a1x_liisa'"));
  // default → allow groups added
  assert.equal(await ownLinkProfile(ctx, 'a1x_liisa', 'default'), 3);
  assert.ok(
    sql.includes(
      "'p_a1x_liisa_default', 'ud_a1x_liisa', 'ad_a1x', 'ua_a1x_liisa', 'aa_a1x'",
    ),
  );
  // no matching row / no ecs → 0 without a query
  const { calls, runner: r2 } = makeRunner({});
  ctx.runner = r2;
  assert.equal(await ownLinkProfile(ctx, 'ghost', 'x'), 0);
  assert.equal(calls.length, 0);
});
