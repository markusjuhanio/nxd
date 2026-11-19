// Tests for core/store/import.ts — the strict parsers behind
// data-import. Canonical fixture text is accepted; wrong wrappers, bad
// row shapes, unknown field order, unsafe characters and non-canonical
// limits/debug lines are each rejected with the line number; missing
// files are empty sets.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NxdError } from '../../../core/runtime/errors.ts';
import {
  parseAccountRows,
  parseDebugRows,
  parseLimitRows,
  parseProfileRows,
} from '../../../core/store/import.ts';
import { FIXTURE } from '../../helpers.ts';

const rejects = (fn: () => unknown, re: RegExp): void => {
  assert.throws(fn, (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.match(err.message, re);
    return true;
  });
};

void test('parseProfileRows accepts the canonical fixture', () => {
  const rows = parseProfileRows(FIXTURE.usersLua);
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
  assert.equal(rows[2]?.statsOff, true);
  assert.equal(rows[3]?.acct, 'b2y');
});

void test('parseProfileRows rejects non-canonical input with line numbers', () => {
  rejects(
    () => parseProfileRows('return {\nnot a row\n}\n'),
    /users\.lua: line 2 is not a canonical row/,
  );
  rejects(
    () => parseProfileRows('return {\n  { user="a" },\n}\n'),
    /users\.lua: line 2 is not a canonical row/,
  );
  // field order is fixed — profile before user is rejected
  rejects(
    () =>
      parseProfileRows(
        'return {\n' +
          '  { profile="default", user="a1x_liisa", dl="d", path="/p", sni="s", ecs="", acct="a1x" },\n' +
          '}\n',
      ),
    /users\.lua: line 2 is not a canonical row/,
  );
  // a backslash in a value would corrupt the generated file
  rejects(
    () =>
      parseProfileRows(
        'return {\n' +
          '  { user="a1x_liisa", profile="default", dl="d\\x", path="/p", sni="s", ecs="", acct="a1x" },\n' +
          '}\n',
      ),
    /users\.lua: line 2: unsafe value/,
  );
  rejects(
    () =>
      parseProfileRows(
        'return {\n' +
          '  { user="a1x_liisa", profile="default", dl="d", path="/p", sni="s", ecs="", acct="a1x" },\n' +
          '  { user="a1x_liisa", profile="default", dl="d9", path="/p9", sni="s9", ecs="", acct="a1x" },\n' +
          '}\n',
      ),
    /users\.lua: line 3: duplicate user\/profile/,
  );
  // a value containing the flag text is data, not the stats flag
  const tricky = parseProfileRows(
    'return {\n' +
      '  { user="u", profile="p", dl="x, stats=false", path="/p", sni="s", ecs="", acct="a" },\n' +
      '}\n',
  );
  assert.equal(tricky[0]?.statsOff, false);
  assert.equal(tricky[0]?.dl, 'x, stats=false');
  rejects(() => parseProfileRows('return {\n'), /last line is not '\}'/);
  rejects(() => parseProfileRows('x = 1\n'), /line 1 is not 'return \{'/);
  rejects(() => parseProfileRows(''), /line 1 is not 'return \{'/);
});

void test('parseAccountRows accepts the fixture and rejects bad rows', () => {
  const rows = parseAccountRows(FIXTURE.accountsLua);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    contact: 'a1x@example.com',
    id: 'a1x',
    maxProfiles: '20',
    maxUsers: '5',
  });
  rejects(
    () => parseAccountRows('return {\n  { id="a1x" },\n}\n'),
    /accounts\.lua: line 2 is not a canonical row/,
  );
  rejects(
    () =>
      parseAccountRows(
        'return {\n  { id="a1x", contact="c", max_users=5, max_profiles=20 },\n' +
          '  { id="a1x", contact="c2", max_users=5, max_profiles=20 },\n}\n',
      ),
    /accounts\.lua: line 3: duplicate id/,
  );
  rejects(
    () =>
      parseAccountRows(
        'return {\n  { id="a1x", contact="c\\x", max_users=5, max_profiles=20 },\n}\n',
      ),
    /accounts\.lua: line 2: unsafe value/,
  );
});

void test('parseLimitRows accepts canonical entries, rejects the rest', () => {
  const rows = parseLimitRows(FIXTURE.limitsLua);
  assert.deepEqual(rows, [
    { key: 'a1x_liisa', value: '100' },
    { key: '@a1x', value: '500' },
    { key: '_ip', value: '50' },
    { key: 'b2y_anna', value: '0' },
  ]);
  // leading zeros are preserved verbatim
  assert.deepEqual(parseLimitRows('return {\n  k = 007,\n}\n'), [
    { key: 'k', value: '007' },
  ]);
  rejects(
    () => parseLimitRows('return {\n  k = abc,\n}\n'),
    /limits\.lua: line 2 is not a canonical entry/,
  );
  rejects(
    () => parseLimitRows('return {\n  ["u"] = 1,\n}\n'),
    /limits\.lua: line 2 is not a canonical entry/,
  );
  rejects(
    () => parseLimitRows('return {\n  k=1,\n}\n'),
    /limits\.lua: line 2 is not a canonical entry/,
  );
  rejects(
    () => parseLimitRows('return {\n  k = 1,\n  k = 2,\n}\n'),
    /limits\.lua: line 3: duplicate key/,
  );
});

void test('parseDebugRows keeps order and duplicates', () => {
  const rows = parseDebugRows(FIXTURE.debugLua);
  assert.deepEqual(rows, [{ epoch: '1893456000', user: 'a1x_liisa' }]);
  assert.deepEqual(
    parseDebugRows(
      'return {\n  ["u_b"] = 1,\n  ["u_a"] = 2,\n  ["u_b"] = 3,\n}\n',
    ),
    [
      { epoch: '1', user: 'u_b' },
      { epoch: '2', user: 'u_a' },
      { epoch: '3', user: 'u_b' },
    ],
  );
  rejects(
    () => parseDebugRows('return {\n  ["U"] = 1,\n}\n'),
    /debug\.lua: line 2 is not a canonical entry/,
  );
  rejects(
    () => parseDebugRows('return {\n  ["u"]=1,\n}\n'),
    /debug\.lua: line 2 is not a canonical entry/,
  );
});

void test('missing files import as empty sets', () => {
  assert.deepEqual(parseProfileRows(null), []);
  assert.deepEqual(parseAccountRows(null), []);
  assert.deepEqual(parseLimitRows(null), []);
  assert.deepEqual(parseDebugRows(null), []);
});
