// Tests for commands/users/show-domains.ts — exact stdout/stderr/exit
// code via runMain (ported from the deleted core command test, S13a).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { main } from '../../../commands/users/show-domains.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  errText,
  fixtureCtx,
  makeIo,
  makeRunner,
  outText,
} from '../../helpers.ts';

const PIHOL = bin.piholeFtl;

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
  assert.equal(await runMain(main, ctx, ['liisa'], io), 0);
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
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 0);
  // single-level form titles "own domains · <label>" (show-domains.sh:34)
  assert.equal(
    outText(out),
    'own domains · a1x_liisa/kids · 1\n  deny *.bad.com\n',
  );
  const { io: io2, out: out2 } = makeIo();
  assert.equal(await runMain(main, ctx, ['@a1x'], io2), 0);
  assert.equal(
    outText(out2),
    'own domains · @a1x · 2\n  allow acct.example.com\n  deny blocked.example.com\n',
  );
  // a domain argument is refused with the usage line (show-domains.sh:34)
  const { err: err3, io: io3 } = makeIo();
  assert.equal(await runMain(main, ctx, ['liisa', 'kids', 'a.com'], io3), 1);
  assert.equal(
    errText(err3),
    'usage: show-domains <user> [profile|all]  or  @<account>\n',
  );
  // an INVALID domain reports its parse error first (own_args order)
  const { err: err4, io: io4 } = makeIo();
  assert.equal(
    await runMain(main, ctx, ['liisa', 'kids', 'bad_domain!'], io4),
    1,
  );
  assert.equal(errText(err4), 'invalid domain: bad_domain!\n');
  const { err: err5, io: io5 } = makeIo();
  assert.equal(await runMain(main, ctx, [], io5), 1);
  assert.equal(
    errText(err5),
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
  assert.equal(await runMain(main, ctx, ['liisa', 'kids'], io), 0);
  assert.equal(outText(out), 'own domains · a1x_liisa/kids · 0\n  none\n');
});
