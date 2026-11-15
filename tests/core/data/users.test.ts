// Tests for core/data/users.ts — the users.lua row format is pinned by
// add-profile.sh:61: `{ user="U", profile="P", dl=…, path=…, sni=…,
// ecs=…, acct=… }` and resolve-user.inc:5-19 semantics.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  accountRowStats,
  acctLines,
  luaField,
  parseUsersLua,
  resolveUser,
  userProfilePairs,
} from '../../../core/data/users.ts';
import { FIXTURE } from '../../helpers.ts';

void test('luaField', () => {
  const row = FIXTURE.usersLua.split('\n')[1];
  assert.equal(luaField(row, 'user'), 'a1x_liisa');
  assert.equal(luaField(row, 'profile'), 'default');
  assert.equal(luaField(row, 'acct'), 'a1x');
  assert.equal(luaField(row, 'ecs'), '10.200.1.1/32');
  assert.equal(luaField(row, 'missing'), '');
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
