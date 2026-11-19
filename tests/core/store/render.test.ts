// Tests for core/store/render.ts — byte-exact output for canonical row
// sets, order/duplicate preservation, C-locale limit sorting, and the
// renderChecked publish validation.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { StoreRows } from '../../../core/store/import.ts';

import { NxdError } from '../../../core/runtime/errors.ts';
import {
  parseAccountRows,
  parseDebugRows,
  parseLimitRows,
  parseProfileRows,
} from '../../../core/store/import.ts';
import {
  renderChecked,
  renderDebugRows,
  renderLimitRows,
  renderProfileRows,
  renderStoreFiles,
} from '../../../core/store/render.ts';
import { FIXTURE } from '../../helpers.ts';

const ROWS: StoreRows = {
  accounts: parseAccountRows(FIXTURE.accountsLua),
  debug: parseDebugRows(FIXTURE.debugLua),
  limits: parseLimitRows(FIXTURE.limitsSortedLua),
  profiles: parseProfileRows(FIXTURE.usersLua),
};

void test('renderers reproduce the canonical fixture bytes', () => {
  assert.equal(renderProfileRows(ROWS.profiles), FIXTURE.usersLua);
  assert.equal(renderLimitRows(ROWS.limits), FIXTURE.limitsSortedLua);
  assert.equal(renderDebugRows(ROWS.debug), FIXTURE.debugLua);
  const all = renderStoreFiles(ROWS);
  assert.equal(all.usersLua, FIXTURE.usersLua);
  assert.equal(all.limitsLua, FIXTURE.limitsSortedLua);
  assert.equal(all.debugLua, FIXTURE.debugLua);
});

void test('unsorted limits input renders in C-locale sorted order', () => {
  // the shared fixture file order is deliberately unsorted
  const unsorted = parseLimitRows(FIXTURE.limitsLua);
  assert.equal(renderLimitRows(unsorted), FIXTURE.limitsSortedLua);
});

void test('profile and debug order is preserved, stats=false placement', () => {
  const rows = parseProfileRows(FIXTURE.usersLua);
  const flipped = [...rows].reverse();
  const out = renderProfileRows(flipped);
  assert.ok(out.indexOf('user="b2y_anna"') < out.indexOf('user="a1x_liisa"'));
  // stats=false sits between acct and the closing ' },'
  assert.ok(out.includes('acct="a1x", stats=false },'));
  const dbg = parseDebugRows(
    'return {\n  ["u_b"] = 1,\n  ["u_a"] = 2,\n  ["u_b"] = 3,\n}\n',
  );
  assert.equal(
    renderDebugRows(dbg),
    'return {\n  ["u_b"] = 1,\n  ["u_a"] = 2,\n  ["u_b"] = 3,\n}\n',
  );
});

void test('empty sets render the bare wrapper', () => {
  assert.equal(renderProfileRows([]), 'return {\n}\n');
  assert.equal(renderLimitRows([]), 'return {\n}\n');
  assert.equal(renderDebugRows([]), 'return {\n}\n');
});

void test('unsafe store values are refused before rendering', () => {
  const bad: StoreRows = {
    accounts: [],
    debug: [],
    limits: [],
    profiles: [
      {
        acct: 'a',
        dl: 'd"x',
        ecs: '',
        path: '/p',
        profile: 'p',
        sni: 's',
        statsOff: false,
        user: 'u',
      },
    ],
  };
  assert.throws(() => renderProfileRows(bad.profiles), /Lua-safe/);
  assert.throws(
    () => renderChecked(bad),
    (err: unknown) => err instanceof NxdError,
  );
});

void test('renderChecked catches rows the files cannot represent', () => {
  // an empty limits key is skipped by renderLimitsLua → re-parse loses it
  assert.throws(
    () =>
      renderChecked({
        accounts: [],
        debug: [],
        limits: [{ key: '', value: '1' }],
        profiles: [],
      }),
    /limits\.lua: rendered output does not match the store/,
  );
  // duplicate user/profile rows are rejected by the strict re-parse
  const p = ROWS.profiles[0];
  assert.ok(p);
  assert.throws(
    () =>
      renderChecked({
        accounts: [],
        debug: [],
        limits: [],
        profiles: [p, { ...p }],
      }),
    /duplicate user\/profile/,
  );
  // valid rows pass and return the rendered files
  const out = renderChecked(ROWS);
  assert.equal(out.usersLua, FIXTURE.usersLua);
});
