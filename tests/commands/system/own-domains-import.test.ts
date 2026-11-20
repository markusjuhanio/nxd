// Tests for commands/system/own-domains-import.ts — dry run prints the
// report and writes nothing (not even the database); apply replaces
// own_domains in one audited transaction and is safe to re-run; bad
// args are a usage error.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/own-domains-import.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { listOwnDomainRows, openStore } from '../../../core/store/db.ts';
import {
  dropStore,
  errText,
  FIXTURE,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;
const F = '\x1f'; // the importer's char(31) field separator
// the wire format: each row is hex(char(31)-joined fields) — the
// sqlite3 CLI prints control chars as caret text, so the queries wrap
// every row in hex() and the importer decodes each output line
const hex = (s: string): string => {
  return Buffer.from(s, 'utf8').toString('hex').toUpperCase();
};

// one CLI own rule in two own groups + one admin rule in Default
const LIST =
  hex(`1${F}0${F}cli.example.com${F}1${F}own`) +
  '\n' +
  hex(`2${F}1${F}ads.example.com${F}1${F}admin reason`) +
  '\n';
const LINKS =
  hex(`1${F}11${F}p_a1x_liisa_kids`) +
  '\n' +
  hex(`1${F}12${F}ua_a1x_liisa`) +
  '\n' +
  hex(`2${F}1${F}Default`) +
  '\n';

const pihole = () => {
  return makeRunner({
    [PIHOL]: (argv) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('domainlist_by_group')) {
        return { stdout: LINKS };
      }
      if (sql.includes('FROM domainlist')) {
        return { stdout: LIST };
      }
      return { stdout: '' };
    },
  });
};

const REPORT =
  'own_domains: 3 rows (account 0, profile 1, service 1, user 1)\n' +
  'service rules: 1\n' +
  '  deny ads.example.com — admin reason [Default]\n' +
  'skipped: 0 (disabled 0, invalid 0, noncanonical 0, ungrouped 0)\n' +
  'notes: 0 (foreign-comment 0, mismatch 0, own-comment 0, unknown-target 0)\n';

void test('dry run prints the report and writes nothing', async () => {
  const { ctx } = fixtureCtx({ usersLua: FIXTURE.usersLua });
  dropStore(ctx); // fixtureCtx seeds the store; dry run must not create it
  const { runner } = pihole();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = outText(out);
  assert.ok(text.includes(REPORT));
  assert.ok(
    text.includes(
      "dry run — nothing written; run 'own-domains-import apply' to write\n",
    ),
  );
  assert.equal(errText(err), '');
  assert.equal(existsSync(ctx.dataDb), false);
  assert.equal(existsSync(join(ctx.adminAuditDir, 'data.log')), false);
});

void test('apply writes own_domains, audits and prints the database', async () => {
  const { ctx } = fixtureCtx({ usersLua: FIXTURE.usersLua });
  const { runner } = pihole();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['apply'], io), 0);
  const text = outText(out);
  assert.ok(text.includes(REPORT));
  assert.ok(text.includes(`database: ${ctx.dataDb}\n`));
  assert.equal(errText(err), '');
  const db = openStore(ctx.dataDb);
  try {
    assert.deepEqual(listOwnDomainRows(db), [
      {
        action: 'allow',
        comment: 'own',
        kind: 'exact',
        level: 'profile',
        name: 'cli.example.com',
        target: 'a1x_liisa/kids',
      },
      {
        action: 'deny',
        comment: 'admin reason',
        kind: 'exact',
        level: 'service',
        name: 'ads.example.com',
        target: '',
      },
      {
        action: 'allow',
        comment: 'own',
        kind: 'exact',
        level: 'user',
        name: 'cli.example.com',
        target: 'a1x_liisa',
      },
    ]);
  } finally {
    db.close();
  }
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / own-domains-import apply\n$/);
});

void test('a second apply reproduces the same rows and report', async () => {
  const { ctx } = fixtureCtx({ usersLua: FIXTURE.usersLua });
  const { runner } = pihole();
  ctx.runner = runner;
  const first = makeIo();
  assert.equal(await runMain(main, ctx, ['apply'], first.io), 0);
  const second = makeIo();
  assert.equal(await runMain(main, ctx, ['apply'], second.io), 0);
  assert.equal(outText(second.out), outText(first.out));
  const db = openStore(ctx.dataDb);
  try {
    assert.equal(listOwnDomainRows(db).length, 3);
  } finally {
    db.close();
  }
  // two audited applies — the log grows by one line each
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.equal(log.trimEnd().split('\n').length, 2);
});

void test('bad args are a usage error', async () => {
  const { ctx } = fixtureCtx({ usersLua: FIXTURE.usersLua });
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['bogus'], io), 1);
  assert.equal(errText(err), 'usage: own-domains-import [apply]\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['apply', 'x'], io2), 1);
  assert.equal(errText(err2), 'usage: own-domains-import [apply]\n');
});
