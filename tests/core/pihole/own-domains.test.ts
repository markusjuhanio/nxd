// Data tests for core/pihole/own-domains.ts — the typed contract the
// API will call: resolveOwnTarget's NxdError kinds (own_args,
// own-domains.inc:24-51), requireOwnDomain (own_parse :53-61), the
// listing (own_list :141-144 + own_show_name :64) and the write side
// (:66-100,:103-176). Command-level stdout/exit coverage lives in
// tests/commands/users/.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { OwnTarget } from '../../../core/pihole/own-domains.ts';
import type { OwnDomainRow } from '../../../core/store/db.ts';

import {
  addOwnDomain,
  deleteOwnDomain,
  listOwnDomains,
  ownDrop,
  ownHasGroups,
  ownIps,
  ownLinkProfile,
  ownStoreDrop,
  parseOwnGroup,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../../core/pihole/own-domains.ts';
import { errText, NxdError } from '../../../core/runtime/errors.ts';
import {
  insertOwnDomainRow,
  listOwnDomainRows,
  openStore,
  readStore,
} from '../../../core/store/db.ts';
import {
  bin,
  FIXTURE,
  installHandler,
  makeCtx,
  makeRunner,
  seedStore,
} from '../../helpers.ts';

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

// ---------- store mirror (roadmap 2b A2) ----------

void test('parseOwnGroup inverts ownGroup', () => {
  assert.deepEqual(parseOwnGroup('p_a1x_liisa_kids'), {
    action: null,
    level: 'profile',
    target: 'a1x_liisa/kids',
  });
  assert.deepEqual(parseOwnGroup('ua_a1x_liisa'), {
    action: 'allow',
    level: 'user',
    target: 'a1x_liisa',
  });
  assert.deepEqual(parseOwnGroup('ud_a1x_liisa'), {
    action: 'deny',
    level: 'user',
    target: 'a1x_liisa',
  });
  assert.deepEqual(parseOwnGroup('aa_a1x'), {
    action: 'allow',
    level: 'account',
    target: 'a1x',
  });
  assert.deepEqual(parseOwnGroup('ad_a1x'), {
    action: 'deny',
    level: 'account',
    target: 'a1x',
  });
  // non-own groups and malformed own-ish names → null
  for (const g of [
    'Default',
    'ads',
    'p_',
    'p_x',
    'p_a1x_liisa_',
    'ua_',
    'xx_a1x',
    'UA_a1x',
  ]) {
    assert.equal(parseOwnGroup(g), null, g);
  }
});

const ownRow = (
  level: OwnDomainRow['level'],
  target: string,
  over: Partial<OwnDomainRow> = {},
): OwnDomainRow => {
  return {
    action: 'allow',
    comment: 'own',
    kind: 'exact',
    level,
    name: 'example.com',
    target,
    ...over,
  };
};

const auditLog = (ctx: { adminAuditDir: string }): string => {
  return readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
};

void test('addOwnDomain writes the own_domains row after reload', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx);
  const { runner } = makeRunner({
    [bin.pihole]: () => ({}),
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '5\n' };
      }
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
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      target: 'a1x_liisa/kids',
    },
  ]);
  // the store write is audited like every other store write
  assert.ok(
    auditLog(ctx).includes(
      'own-domain deny profile a1x_liisa/kids example.com',
    ),
  );
  // a regex rule stores kind 'regex' + the bare name
  await addOwnDomain(ctx, t, 'allow', {
    kind: 'regex',
    name: 'bad.com',
    pattern: '(\\.|^)bad\\.com$',
  });
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      action: 'allow',
      comment: 'own',
      kind: 'regex',
      level: 'profile',
      name: 'bad.com',
      target: 'a1x_liisa/kids',
    },
    {
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      target: 'a1x_liisa/kids',
    },
  ]);
  // a re-add collapses on the UNIQUE key — still one row per action
  await addOwnDomain(ctx, t, 'deny', DOM);
  assert.equal(readStore(ctx.dataDb, listOwnDomainRows)?.length, 2);
});

void test('deleteOwnDomain removes both store actions for name+kind', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx);
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  const db = openStore(ctx.dataDb);
  try {
    insertOwnDomainRow(db, ownRow('account', 'a1x'));
    insertOwnDomainRow(db, ownRow('account', 'a1x', { action: 'deny' }));
    // an unrelated level+target row that must survive
    insertOwnDomainRow(db, ownRow('user', 'a1x_liisa', { name: 'other.com' }));
  } finally {
    db.close();
  }
  const { runner } = makeRunner({
    [bin.pihole]: () => ({}),
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '3\n' };
      }
      return {};
    },
  });
  ctx.runner = runner;
  assert.equal(await deleteOwnDomain(ctx, t, DOM), true);
  // both actions of the name+kind went; the user row is untouched
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      target: 'a1x_liisa',
    },
  ]);
  assert.ok(auditLog(ctx).includes('own-domain del account a1x example.com'));
});

void test('deleteOwnDomain cleans a store orphan when Pi-hole has no rule', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx);
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  const db = openStore(ctx.dataDb);
  try {
    insertOwnDomainRow(db, ownRow('account', 'a1x'));
  } finally {
    db.close();
  }
  // Pi-hole count 0 → the command still reports "no rule" but the
  // orphaned store row goes (a previous store write failed post-delete)
  const { runner } = makeRunner({
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '0\n' };
      }
      return {};
    },
  });
  ctx.runner = runner;
  assert.equal(await deleteOwnDomain(ctx, t, DOM), false);
  assert.equal(readStore(ctx.dataDb, listOwnDomainRows)?.length, 0);
});

void test('a failed Pi-hole transaction leaves the store untouched', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx);
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  const db = openStore(ctx.dataDb);
  try {
    insertOwnDomainRow(db, ownRow('account', 'a1x'));
  } finally {
    db.close();
  }
  const { runner } = makeRunner({
    [PIHOL]: (argv) => {
      const last = argv.at(-1) ?? '';
      if (last.includes('select count')) {
        return { stdout: '3\n' };
      }
      return { code: 1, stderr: 'locked\n' };
    },
  });
  ctx.runner = runner;
  assert.equal(await deleteOwnDomain(ctx, t, DOM), false);
  // the store row survives — the delete never landed in Pi-hole
  assert.equal(readStore(ctx.dataDb, listOwnDomainRows)?.length, 1);
});

void test('a failed Pi-hole count leaves the store untouched', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx);
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  const db = openStore(ctx.dataDb);
  try {
    insertOwnDomainRow(db, ownRow('account', 'a1x'));
  } finally {
    db.close();
  }
  // the count query itself fails (locked/broken gravity.db) — bash's
  // || context reads it as "no rule", but the store must NOT treat an
  // unanswered count like a real 0 and drop the mirror row
  const { runner } = makeRunner({
    [PIHOL]: () => ({ code: 1, stderr: 'database is locked\n' }),
  });
  ctx.runner = runner;
  assert.equal(await deleteOwnDomain(ctx, t, DOM), false);
  assert.equal(readStore(ctx.dataDb, listOwnDomainRows)?.length, 1);
});

void test('ownStoreDrop removes only the level target rows', async () => {
  const { ctx } = makeCtx({ usersLua: FIXTURE.usersLua });
  seedStore(ctx);
  ctx.runner = makeRunner({ [bin.install]: installHandler }).runner;
  const db = openStore(ctx.dataDb);
  try {
    insertOwnDomainRow(db, ownRow('profile', 'a1x_liisa/kids'));
    insertOwnDomainRow(
      db,
      ownRow('profile', 'a1x_liisa/kids', { name: 'other.com' }),
    );
    insertOwnDomainRow(db, ownRow('profile', 'a1x_liisa/default'));
    insertOwnDomainRow(db, ownRow('user', 'a1x_liisa'));
  } finally {
    db.close();
  }
  const t = target('profile', {
    label: 'a1x_liisa/kids',
    prof: 'kids',
    usr: 'a1x_liisa',
  });
  await ownStoreDrop(ctx, t);
  assert.deepEqual(
    readStore(ctx.dataDb, listOwnDomainRows)?.map(
      (r) => `${r.level}:${r.target}:${r.name}`,
    ),
    ['profile:a1x_liisa/default:example.com', 'user:a1x_liisa:example.com'],
  );
  assert.ok(auditLog(ctx).includes('own-domain drop profile a1x_liisa/kids'));
  // a second drop finds nothing — count-gated, no extra audit line
  const before = auditLog(ctx).length;
  await ownStoreDrop(ctx, t);
  assert.equal(auditLog(ctx).length, before);
});
