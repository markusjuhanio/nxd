// Tests for commands/system/lists-import.ts — dry run prints the
// per-list category report and writes nothing; apply replaces the
// lists table in one audited transaction; bad args are a usage error.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/system/lists-import.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { listListRows, openStore } from '../../../core/store/db.ts';
import {
  dropStore,
  errText,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;
const F = '\x1f'; // the shared char(31) field separator (db.ts SEP)

const hex = (s: string): string => {
  return Buffer.from(s, 'utf8').toString('hex').toUpperCase();
};

const URL = 'https://big.oisd.nl';
const FILE_URL = 'file:///opt/nxd/dns/lists/fi-ads.txt';
const LIST =
  hex(`1${F}${URL}${F}1`) + '\n' + hex(`2${F}${FILE_URL}${F}1`) + '\n';
const LINKS = hex(`1${F}1${F}Default`) + '\n' + hex(`2${F}3${F}ads`) + '\n';

const pihole = () => {
  return makeRunner({
    [PIHOL]: (argv) => {
      const sql = argv.at(-1) ?? '';
      if (sql.includes('adlist_by_group')) {
        return { stdout: LINKS };
      }
      if (sql.includes('FROM adlist')) {
        return { stdout: LIST };
      }
      return { stdout: '' };
    },
  });
};

const REPORT =
  'lists: 2 rows\n' +
  `  ads ${FILE_URL} [ads]\n` +
  `  ads ${URL} [Default]\n` +
  'skipped: 0 (disabled 0, invalid 0)\n' +
  'not in catalog: 0\n' +
  'not in adlist: 13\n';

void test('dry run prints the report and writes nothing', async () => {
  const { ctx } = fixtureCtx();
  dropStore(ctx); // fixtureCtx seeds the store; dry run must not create it
  const { runner } = pihole();
  ctx.runner = runner;
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  const text = outText(out);
  assert.ok(text.includes(REPORT));
  // every catalog url missing from adlist is listed for review
  assert.ok(
    text.includes(
      '  https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/popupads.txt\n',
    ),
  );
  assert.ok(
    text.includes(
      "dry run — nothing written; run 'lists-import apply' to write\n",
    ),
  );
  assert.equal(errText(err), '');
  assert.equal(existsSync(ctx.dataDb), false);
  assert.equal(existsSync(join(ctx.adminAuditDir, 'data.log')), false);
});

void test('apply writes the lists table, audits and prints the database', async () => {
  const { ctx } = fixtureCtx();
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
    assert.deepEqual(listListRows(db), [
      {
        category: 'ads',
        lastError: '',
        lastOk: '0',
        nameCount: 0,
        url: FILE_URL,
      },
      {
        category: 'ads',
        lastError: '',
        lastOk: '0',
        nameCount: 0,
        url: URL,
      },
    ]);
  } finally {
    db.close();
  }
  const log = readFileSync(join(ctx.adminAuditDir, 'data.log'), 'utf8');
  assert.match(log, / lists-import apply\n$/);
});

void test('a second apply resets the status columns', async () => {
  const { ctx } = fixtureCtx();
  const { runner } = pihole();
  ctx.runner = runner;
  const first = makeIo();
  assert.equal(await runMain(main, ctx, ['apply'], first.io), 0);
  const second = makeIo();
  assert.equal(await runMain(main, ctx, ['apply'], second.io), 0);
  assert.equal(outText(second.out), outText(first.out));
});

void test('bad args are a usage error', async () => {
  const { ctx } = fixtureCtx();
  const { err, io } = makeIo();
  assert.equal(await runMain(main, ctx, ['bogus'], io), 1);
  assert.equal(errText(err), 'usage: lists-import [apply]\n');
  const { err: err2, io: io2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['apply', 'x'], io2), 1);
  assert.equal(errText(err2), 'usage: lists-import [apply]\n');
});
