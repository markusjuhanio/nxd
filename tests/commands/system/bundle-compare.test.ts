// Tests for commands/system/bundle-compare.ts — arg validation, the
// report golden and the exit codes (0 clean, 1 on any differ/error/
// drift/missing record or missing list file). Same fake dig/pihole-FTL
// shape as the core test, trimmed to the fixtures the report needs.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { SpawnHandler } from '../../helpers.ts';

import { main } from '../../../commands/system/bundle-compare.ts';
import { categoryMask } from '../../../core/cdb/records.ts';
import { listFileName } from '../../../core/lists/sources.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import { openStore, replaceListRows } from '../../../core/store/db.ts';
import {
  bin,
  blkEntry,
  errText,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
  seedBundle,
} from '../../helpers.ts';

const ADS = categoryMask(['ads']);
const LIST_URL = 'https://big.oisd.nl';
const F = '\x1f';

const hex = (s: string): string => {
  return Buffer.from(s, 'utf8').toString('hex').toUpperCase();
};
const ad = (id: number, url: string, enabled: number): string =>
  hex(`${id}${F}${url}${F}${enabled}`);
const lk = (rowId: number, gid: number, name: string): string =>
  hex(`${rowId}${F}${gid}${F}${name}`);

const piHandler = (adlist: string, adlistLinks: string): SpawnHandler => {
  return (argv) => {
    const sql = argv.at(-1) ?? '';
    if (sql.includes('group_concat')) {
      const m = /c\.ip='([^']+)'/.exec(sql);
      const ip = m?.[1] ?? '';
      const groups: Record<string, string> = {
        '10.200.1.1': 'Default,ads',
        '10.200.1.2': 'Kids',
        '10.201.1.1': 'Default',
      };
      return { stdout: `${groups[ip] ?? ''}\n` };
    }
    if (sql.includes('adlist_by_group')) {
      return { stdout: adlistLinks };
    }
    if (sql.includes('FROM adlist')) {
      return { stdout: adlist };
    }
    return { stdout: '' };
  };
};

const digText = (qname: string, addrs: string[]): string => {
  let s =
    `;; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n` +
    `;; flags: qr rd ra; QUERY: 1, ANSWER: ${addrs.length}, ` +
    `AUTHORITY: 0, ADDITIONAL: 1\n\n` +
    `;; QUESTION SECTION:\n;${qname}. IN A\n\n`;
  if (addrs.length > 0) {
    s += ';; ANSWER SECTION:\n';
    for (const a of addrs) {
      s += `${qname}. 0 IN A ${a}\n`;
    }
  }
  return s;
};

// The clean fixture: one ads list with a below and an exact name, the
// matching blocklist seed, Pi-hole answers agreeing with the CDB.
const cleanCtx = () => {
  const t = fixtureCtx();
  seedBundle(t.ctx, {
    blocklist: [
      blkEntry('below.example.com', 0, ADS),
      blkEntry('exact.example.com', ADS, 0),
    ],
  });
  const db = openStore(t.ctx.dataDb);
  try {
    replaceListRows(db, [{ category: 'ads', url: LIST_URL }]);
  } finally {
    db.close();
  }
  mkdirSync(t.ctx.listsDir, { recursive: true });
  writeFileSync(
    join(t.ctx.listsDir, listFileName(LIST_URL)),
    '||below.example.com^\nexact.example.com\n',
  );
  const { runner } = makeRunner({
    [bin.dig]: (argv) => {
      const q = argv.at(-2) ?? '';
      const blocked =
        q === 'below.example.com' ||
        q === 'nxdcmp.below.example.com' ||
        q === 'exact.example.com';
      return { stdout: digText(q, blocked ? ['0.0.0.0'] : []) };
    },
    [bin.piholeFtl]: piHandler(
      `${ad(1, LIST_URL, 1)}\n`,
      `${lk(1, 1, 'Default')}\n`,
    ),
  });
  t.ctx.runner = runner;
  return t;
};

void test('usage: bad args print the usage line, exit 1', async () => {
  const { ctx } = cleanCtx();
  for (const args of [['x'], ['0'], ['10001'], ['1', '2'], ['-3']]) {
    const { err, io } = makeIo();
    assert.equal(await runMain(main, ctx, args, io), 1, args.join(' '));
    assert.equal(errText(err), 'usage: bundle-compare [names-per-list]\n');
  }
});

void test('clean run prints the report, exit 0', async () => {
  const { ctx } = cleanCtx();
  const { io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(
    outText(out),
    'bundle: -\n' +
      'lists: 1 rows, 2 names sampled, 0 missing files\n' +
      `  ads ${LIST_URL}: 2 of 2 names\n` +
      'names: 2 (2 list + 0 own) — each as <name> and nxdcmp.<name>\n' +
      'profiles: 4 compared, 0 refused, 0 without a users.cdb record\n' +
      '  a1x_liisa/default ecs 10.200.1.1 groups Default,ads\n' +
      '  a1x_liisa/kids ecs 10.200.1.2 groups Kids\n' +
      '  a1x_matti/default ecs 10.200.2.1 groups no client\n' +
      '  b2y_anna/default ecs 10.201.1.1 groups Default\n' +
      'pairs: 16\n' +
      'blocked: 12\n' +
      'allowed: 4\n' +
      'differ: 0\n' +
      'errors: 0\n' +
      'drift: 0 (lists 0, own 0, skipped 0)\n',
  );
});

void test('a differ prints its line and exits 1', async () => {
  const t = cleanCtx();
  // flip one answer: pihole blocks a name the CDB allows
  const { runner } = makeRunner({
    [bin.dig]: (argv) => {
      const q = argv.at(-2) ?? '';
      const blocked =
        q === 'below.example.com' ||
        q === 'nxdcmp.below.example.com' ||
        q === 'exact.example.com' ||
        q === 'nxdcmp.exact.example.com'; // cdb allows this one
      return { stdout: digText(q, blocked ? ['0.0.0.0'] : []) };
    },
    [bin.piholeFtl]: piHandler(
      `${ad(1, LIST_URL, 1)}\n`,
      `${lk(1, 1, 'Default')}\n`,
    ),
  });
  t.ctx.runner = runner;
  const { io, out } = makeIo();
  assert.equal(await runMain(main, t.ctx, ['10'], io), 1);
  const text = outText(out);
  assert.ok(text.includes('differ: 4\n'));
  assert.ok(
    text.includes(
      'differ a1x_liisa/default nxdcmp.exact.example.com: pihole blocked · cdb allowed · no match\n',
    ),
  );
});

void test('the names-per-list arg caps the sample', async () => {
  const t = cleanCtx();
  const { io, out } = makeIo();
  assert.equal(await runMain(main, t.ctx, ['1'], io), 0);
  // perList 1 → stride picks only the first of the 2 names
  assert.ok(outText(out).includes('lists: 1 rows, 1 names sampled'));
  assert.ok(outText(out).includes('names: 1 (1 list + 0 own)'));
});
