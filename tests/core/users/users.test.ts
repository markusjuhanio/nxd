// Tests for core/users/users.ts — the users.lua row format is pinned by
// add-profile.sh:61: `{ user="U", profile="P", dl=…, path=…, sni=…,
// ecs=…, acct=… }` and resolve-user.inc:5-19 semantics.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NxdError } from '../../../core/runtime/errors.ts';
import { ExecError } from '../../../core/runtime/exec.ts';
import {
  accountRowStats,
  acctLines,
  deleteProfileRows,
  firstProfileRowLine,
  getUser,
  insertProfileRow,
  listUsers,
  luaField,
  luaFields,
  parseUsersLua,
  profileRowNeedle,
  replaceProfileField,
  requireUser,
  resolveUser,
  setStatsFlag,
  userProfilePairs,
} from '../../../core/users/users.ts';
import {
  bin,
  FIXTURE,
  fixtureCtx,
  makeRunner,
  piholeHandler,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

void test('luaField', () => {
  const row = FIXTURE.usersLua.split('\n')[1];
  assert.equal(luaField(row, 'user'), 'a1x_liisa');
  assert.equal(luaField(row, 'profile'), 'default');
  assert.equal(luaField(row, 'acct'), 'a1x');
  assert.equal(luaField(row, 'ecs'), '10.200.1.1/32');
  assert.equal(luaField(row, 'missing'), '');
});

void test('luaFields collects every non-empty match in order', () => {
  const line = '{ user="u1", dl="d", user="u2", user="", user="u3" }';
  assert.deepEqual(luaFields(line, 'user'), ['u1', 'u2', 'u3']);
  assert.deepEqual(luaFields(line, 'missing'), []);
});

void test('parseUsersLua', () => {
  const rows = parseUsersLua(FIXTURE.usersLua);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], {
    acct: 'a1x',
    dl: 'd1',
    ecs: '10.200.1.1/32',
    path: '/p1',
    profile: 'default',
    sni: 's1.example.com',
    statsOff: false,
    user: 'a1x_liisa',
  });
  assert.equal(rows[2].statsOff, true); // stats=false flag
  assert.equal(rows[3].statsOff, false);
  // non-row lines (return {, }) are skipped
  assert.equal(parseUsersLua('return {\n}\n').length, 0);
});

void test('acctLines / accountRowStats', () => {
  const lines = acctLines(FIXTURE.usersLua, 'a1x');
  assert.equal(lines.length, 3);
  const s = accountRowStats(FIXTURE.usersLua, 'a1x');
  assert.deepEqual(s, { profiles: 3, users: 2 }); // liisa×2 + matti
  assert.deepEqual(accountRowStats(FIXTURE.usersLua, 'b2y'), {
    profiles: 1,
    users: 1,
  });
  assert.deepEqual(accountRowStats(FIXTURE.usersLua, 'none'), {
    profiles: 0,
    users: 0,
  });
});

void test('resolveUser', () => {
  const rows = parseUsersLua(FIXTURE.usersLua);
  // full id passes through
  assert.deepEqual(resolveUser(rows, 'a1x_liisa'), {
    ok: true,
    user: 'a1x_liisa',
  });
  // unique short name resolves via <acct>_<name>
  assert.deepEqual(resolveUser(rows, 'liisa'), {
    ok: true,
    user: 'a1x_liisa',
  });
  assert.deepEqual(resolveUser(rows, 'anna'), {
    ok: true,
    user: 'b2y_anna',
  });
  // unknown name passes through unchanged (caller reports not found)
  assert.deepEqual(resolveUser(rows, 'ghost'), {
    ok: true,
    user: 'ghost',
  });
  // invalid charset rejected
  assert.deepEqual(resolveUser(rows, 'Liisa'), {
    message: 'invalid name: Liisa',
    ok: false,
  });
  assert.deepEqual(resolveUser(rows, 'a-b'), {
    message: 'invalid name: a-b',
    ok: false,
  });
});

void test('userProfilePairs', () => {
  // update-all-profiles.sh:4-5 — every user="…", profile="…" adjacent
  // pair in file order
  assert.deepEqual(userProfilePairs(FIXTURE.usersLua), [
    ['a1x_liisa', 'default'],
    ['a1x_liisa', 'kids'],
    ['a1x_matti', 'default'],
    ['b2y_anna', 'default'],
  ]);
});

void test('userProfilePairs crafted rows', () => {
  const text = [
    'return {',
    // non-adjacent user=/profile= fields → the bash grep misses them too
    '  { user="u1", dl="d", profile="p1" },',
    // two adjacent pairs on one line → two pairs, in order
    '  { user="u2", profile="p2" } { user="u3", profile="p3" },',
    // user-side closing quote missing → skipped (", profile=" literal fails)
    '  { user="u4, profile="p4" },',
    // profile-side closing quote missing at EOL → pair still extracted
    '  { user="u5", profile="kids',
    '}',
    '',
  ].join('\n');
  assert.deepEqual(userProfilePairs(text), [
    ['u2', 'p2'],
    ['u3', 'p3'],
    ['u5', 'kids'],
  ]);
});

void test('resolveUser ambiguity', () => {
  const text = `return {
  { user="a1x_sam", profile="default", dl="d", path="/p", sni="s", ecs="10.200.1.1/32", acct="a1x" },
  { user="b2y_sam", profile="default", dl="d", path="/p", sni="s", ecs="10.201.1.1/32", acct="b2y" },
}
`;
  const rows = parseUsersLua(text);
  const r = resolveUser(rows, 'sam');
  assert.equal(r.ok, false);
  assert.equal(
    r.message,
    'Several users named sam: a1x_sam b2y_sam. Use the full id.',
  );
});

// ---------- S7 lifecycle row surgery ----------

void test('profileRowNeedle / firstProfileRowLine', () => {
  assert.equal(
    profileRowNeedle('a1x_liisa', 'kids'),
    'user="a1x_liisa", profile="kids"',
  );
  const row = firstProfileRowLine(FIXTURE.usersLua, 'a1x_liisa', 'kids');
  assert.ok(row !== null);
  assert.ok(row.includes('dl="d2"'));
  // first match wins when duplicates exist (grep | head -n1)
  const dup = `return {\n  { user="u", profile="p", dl="a" },\n  { user="u", profile="p", dl="b" },\n}\n`;
  assert.ok(firstProfileRowLine(dup, 'u', 'p')?.includes('dl="a"'));
  // non-adjacent fields are not a match — same as the bash grep
  const nonAdj = `return {\n  { user="u", dl="d", profile="p" },\n}\n`;
  assert.equal(firstProfileRowLine(nonAdj, 'u', 'p'), null);
});

void test('deleteProfileRows removes every needle line', () => {
  const out = deleteProfileRows(FIXTURE.usersLua, 'a1x_liisa', 'kids');
  assert.ok(!out.includes('profile="kids"'));
  assert.ok(out.includes('profile="default"'));
  assert.ok(out.includes('b2y_anna'));
  // sed /d parity: the closing brace and other rows stay byte-identical
  assert.ok(out.endsWith('}\n'));
  assert.equal(out.split('\n').length, FIXTURE.usersLua.split('\n').length - 1);
  // deleting the last row leaves a valid empty table
  const one = `return {\n  { user="u", profile="p" },\n}\n`;
  assert.equal(deleteProfileRows(one, 'u', 'p'), 'return {\n}\n');
});

void test('replaceProfileField swaps first key="old" per needle line', () => {
  const out = replaceProfileField(
    FIXTURE.usersLua,
    'a1x_liisa',
    'kids',
    'path',
    '/p2',
    '/dns-new',
  );
  assert.ok(out.includes('path="/dns-new"'));
  assert.ok(!out.includes('path="/p2"'));
  // other rows untouched
  assert.ok(out.includes('path="/p1"'));
  assert.ok(out.includes('path="/p3"'));
  // a needle line without the field is unchanged (sed s### no-match)
  const noField = `return {\n  { user="u", profile="p", dl="d" },\n}\n`;
  assert.equal(
    replaceProfileField(noField, 'u', 'p', 'path', '/x', '/y'),
    noField,
  );
  // replacement text is literal — no $-pattern expansion
  const dollar = `return {\n  { user="u", profile="p", path="/a$&b" },\n}\n`;
  assert.ok(
    replaceProfileField(dollar, 'u', 'p', 'path', '/a$&b', '/c').includes(
      'path="/c"',
    ),
  );
});

void test('insertProfileRow inserts before the last record', () => {
  const f = {
    acct: 'a1x',
    dl: 'p-deadbeef',
    dohPath: 'dns-cafe',
    ecs: '10.200.9.3/32',
    profile: 'vpn',
    sniHost: 'f00d.example.com',
    user: 'a1x_new',
  };
  const out = insertProfileRow(FIXTURE.usersLua, f);
  const expected =
    '  { user="a1x_new", profile="vpn", dl="p-deadbeef", ' +
    'path="/dns-cafe", sni="f00d.example.com", ecs="10.200.9.3/32", ' +
    'acct="a1x" },';
  assert.ok(out.includes(expected));
  // inserted BEFORE the closing brace, after the last row
  const lines = out.split('\n');
  assert.equal(lines.at(-2), '}');
  assert.equal(lines.at(-3), expected);
  assert.ok(lines.at(-4)?.includes('b2y_anna'));
  assert.ok(out.endsWith('}\n'));
  // empty file → sed '$i' inserts nothing
  assert.equal(insertProfileRow('', f), '');
  // no trailing newline is preserved
  const noNl = 'return {\n}';
  const out2 = insertProfileRow(noNl, f);
  assert.ok(out2.includes(expected));
  assert.ok(!out2.endsWith('\n'));
});

void test('setStatsFlag (set-stats.sh:13,15)', () => {
  const text = FIXTURE.usersLua;
  // on: strip ', stats=false' from the user's lines only
  const on = setStatsFlag(text, 'a1x_matti', false);
  assert.ok(!on.includes('stats=false'));
  assert.ok(on.includes('user="a1x_liisa"'));
  // off: re-add ', stats=false }' at the first ' }' of user lines
  const off = setStatsFlag(on, 'a1x_matti', true);
  assert.ok(
    off.includes(
      'user="a1x_matti", profile="default", dl="d3", path="/p3", sni="s3.example.com", ecs="10.200.2.1/32", acct="a1x", stats=false }',
    ),
  );
  // other users untouched
  assert.ok(
    !off
      .split('\n')
      .find((l) => l.includes('a1x_liisa'))
      ?.includes('stats=false'),
  );
});

void test('accountRowStats (set-quota.sh:16-17)', () => {
  const s = accountRowStats(FIXTURE.usersLua, 'a1x');
  assert.deepEqual(s, { profiles: 3, users: 2 }); // liisa×2 rows, matti×1
  assert.deepEqual(accountRowStats(FIXTURE.usersLua, 'b2y'), {
    profiles: 1,
    users: 1,
  });
  assert.deepEqual(accountRowStats('', 'a1x'), { profiles: 0, users: 0 });
});

// ---------- typed read functions (core/commands split, step 1) ----------

void test('requireUser resolves, rejects and reports missing', () => {
  assert.equal(requireUser(FIXTURE.usersLua, 'a1x_liisa'), 'a1x_liisa');
  assert.equal(requireUser(FIXTURE.usersLua, 'liisa'), 'a1x_liisa');
  assert.throws(
    () => requireUser(FIXTURE.usersLua, 'Liisa'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'invalid');
      assert.equal(err.message, 'invalid name: Liisa');
      return true;
    },
  );
  assert.throws(
    () => requireUser(FIXTURE.usersLua, 'ghost'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'not-found');
      assert.equal(err.message, 'user not found: ghost');
      return true;
    },
  );
  const dup = `return {
  { user="a1x_sam", profile="p", dl="d", path="/p", sni="s", ecs="10.200.1.1/32", acct="a1x" },
  { user="b2y_sam", profile="p", dl="d", path="/p", sni="s", ecs="10.201.1.1/32", acct="b2y" },
}
`;
  assert.throws(
    () => requireUser(dup, 'sam'),
    (err) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'invalid');
      assert.equal(
        err.message,
        'Several users named sam: a1x_sam b2y_sam. Use the full id.',
      );
      return true;
    },
  );
});

void test('listUsers returns rows with resolved limits in file order', () => {
  const { ctx } = fixtureCtx();
  assert.deepEqual(listUsers(ctx), [
    {
      account: 'a1x',
      accountLimit: '500',
      ecs: '10.200.1.1/32',
      profile: 'default',
      user: 'a1x_liisa',
      userLimit: '100',
    },
    {
      account: 'a1x',
      accountLimit: '500',
      ecs: '10.200.1.2/32',
      profile: 'kids',
      user: 'a1x_liisa',
      userLimit: '100',
    },
    {
      account: 'a1x',
      accountLimit: '500',
      ecs: '10.200.2.1/32',
      profile: 'default',
      user: 'a1x_matti',
      userLimit: undefined,
    },
    {
      account: 'b2y',
      accountLimit: undefined,
      ecs: '10.201.1.1/32',
      profile: 'default',
      user: 'b2y_anna',
      userLimit: '0',
    },
  ]);
});

void test('getUser returns account, limits and grouped profiles', async () => {
  const { ctx } = fixtureCtx();
  const { calls, runner } = makeRunner({
    [PIHOL]: piholeHandler({ groups: { '10.200.1.1': 'Kids' } }),
  });
  ctx.runner = runner;
  const d = await getUser(ctx, 'liisa');
  assert.deepEqual(d, {
    account: 'a1x',
    accountLimit: '500',
    profiles: [
      { ecs: '10.200.1.1/32', group: 'Kids', profile: 'default' },
      { ecs: '10.200.1.2/32', group: 'Default', profile: 'kids' },
    ],
    user: 'a1x_liisa',
    userLimit: '100',
  });
  assert.equal(calls.length, 2); // one query per profile row
  // matti: no per-user limit, shared account limit applies
  const m = await getUser(ctx, 'a1x_matti');
  assert.equal(m.userLimit, undefined);
  assert.equal(m.accountLimit, '500');
});

void test('getUser throws typed errors and propagates db failure', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = makeRunner({});
  ctx.runner = runner;
  await assert.rejects(getUser(ctx, 'ghost'), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'not-found');
    assert.equal(err.message, 'user not found: ghost');
    return true;
  });
  await assert.rejects(getUser(ctx, 'Liisa'), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'invalid');
    return true;
  });
  // strict clientGroups: a failing pihole-FTL is an ExecError, not 'Default'
  const { runner: fail } = makeRunner({ [PIHOL]: () => ({ code: 3 }) });
  ctx.runner = fail;
  await assert.rejects(getUser(ctx, 'liisa'), ExecError);
});
