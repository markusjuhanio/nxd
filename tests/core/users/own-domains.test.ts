// Data tests for core/users/own-domains.ts — the typed contract the
// commands call: resolveOwnTarget's NxdError kinds,
// requireOwnDomain, the store listing (order + "*.name" rendering) and
// the store-only write side (cap semantics, audit, delete).
// Command-level stdout/exit coverage lives in tests/commands/users/.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { OwnDomainRow } from '../../../core/store/tables/own-domains.ts';
import type { OwnTarget } from '../../../core/users/own-domains.ts';

import { errorText, NxdError } from '../../../core/runtime/errors.ts';
import { openStore, readStore } from '../../../core/store/db.ts';
import {
  insertOwnDomainRow,
  listOwnDomainRows,
} from '../../../core/store/tables/own-domains.ts';
import {
  addOwnDomain,
  deleteOwnDomain,
  listOwnDomains,
  requireOwnDomain,
  resolveOwnTarget,
} from '../../../core/users/own-domains.ts';
import { fixtureCtx, makeCtx, ownRows } from '../../helpers.ts';

const kind = (fn: () => unknown): { kind: string; message: string } => {
  try {
    fn();
  } catch (err) {
    assert.ok(
      err instanceof NxdError,
      `expected NxdError, got ${errorText(err)}`,
    );
    return { kind: err.kind, message: err.message };
  }
  assert.fail('expected a throw');
};

void test('resolveOwnTarget account form', () => {
  const { ctx } = fixtureCtx();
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
  const { ctx } = fixtureCtx();
  // <account> <user> all → user level
  const t1 = resolveOwnTarget(ctx, {
    account: 'a1x',
    profile: 'all',
    user: 'liisa',
  });
  assert.equal(t1.level, 'user');
  assert.equal(t1.user, 'liisa');
  assert.equal(t1.label, 'a1x/liisa (all profiles)');
  // <account> <user> <profile> → profile level
  const t2 = resolveOwnTarget(ctx, {
    account: 'a1x',
    profile: 'kids',
    user: 'liisa',
  });
  assert.equal(t2.level, 'profile');
  assert.equal(t2.profile, 'kids');
  assert.equal(t2.label, 'a1x/liisa/kids');
  // profile not found
  assert.deepEqual(
    kind(() =>
      resolveOwnTarget(ctx, { account: 'a1x', profile: 'nope', user: 'liisa' }),
    ),
    { kind: 'not-found', message: 'profile not found: a1x/liisa/nope' },
  );
  // user not found
  assert.deepEqual(
    kind(() =>
      resolveOwnTarget(ctx, { account: 'a1x', profile: 'x', user: 'ghost' }),
    ),
    { kind: 'not-found', message: 'user not found: a1x/ghost' },
  );
  // a name outside the charset is just a missing pair — the commands
  // validate the argument shapes before calling
  assert.deepEqual(
    kind(() =>
      resolveOwnTarget(ctx, { account: 'a1x', profile: 'x', user: 'bad!' }),
    ),
    { kind: 'not-found', message: 'user not found: a1x/bad!' },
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
    profile: '',
    user: '',
    ...extra,
  };
};

const ownRow = (
  level: OwnDomainRow['level'],
  key: { acct: string; profile?: string; user?: string },
  over: Partial<OwnDomainRow> = {},
): OwnDomainRow => {
  return {
    acct: key.acct,
    action: 'allow',
    comment: 'own',
    kind: 'exact',
    level,
    name: 'example.com',
    profile: key.profile ?? '',
    user: key.user ?? '',
    ...over,
  };
};

const auditLog = (ctx: { adminAuditDir: string }): string => {
  // a write-free run leaves no data.log at all — '' reads as "no line"
  const p = join(ctx.adminAuditDir, 'data.log');
  return existsSync(p) ? readFileSync(p, 'utf8') : '';
};

void test('listOwnDomains order, "*.name" rendering and level filter', () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    // the gravity ORDER BY (type % 2, domain) maps to: allow before
    // deny, regex before exact, then name
    ownRow(
      'user',
      { acct: 'a1x', user: 'liisa' },
      { action: 'deny', name: 'x.example.com' },
    ),
    ownRow('user', { acct: 'a1x', user: 'liisa' }, { name: 'z.example.com' }),
    ownRow(
      'user',
      { acct: 'a1x', user: 'liisa' },
      { action: 'deny', name: 'a.example.com' },
    ),
    ownRow(
      'user',
      { acct: 'a1x', user: 'liisa' },
      {
        kind: 'regex',
        name: 'wild.example.com',
      },
    ),
    ownRow(
      'user',
      { acct: 'a1x', user: 'liisa' },
      {
        action: 'deny',
        kind: 'regex',
        name: 'bad.example.com',
      },
    ),
    // other levels/targets are filtered out
    ownRow(
      'profile',
      { acct: 'a1x', profile: 'kids', user: 'liisa' },
      { name: 'other.example.com' },
    ),
  ]);
  const lines = listOwnDomains(ctx, {
    acct: 'a1x',
    level: 'user',
    profile: '',
    user: 'liisa',
  });
  assert.deepEqual(lines, [
    'allow *.wild.example.com',
    'allow z.example.com',
    'deny *.bad.example.com',
    'deny a.example.com',
    'deny x.example.com',
  ]);
});

void test('listOwnDomains on a missing store is an empty list', () => {
  const { ctx } = makeCtx({});
  assert.deepEqual(
    listOwnDomains(ctx, {
      acct: 'a1x',
      level: 'user',
      profile: '',
      user: 'ghost',
    }),
    [],
  );
});

const DOM = {
  kind: 'exact' as const,
  name: 'example.com',
  pattern: 'example.com',
};

void test('addOwnDomain writes the row and audits', async () => {
  const { ctx } = fixtureCtx();
  const t = target('profile', {
    acct: 'a1x',
    label: 'a1x/liisa/kids',
    profile: 'kids',
    user: 'liisa',
  });
  assert.equal(await addOwnDomain(ctx, t, 'deny', DOM), true);
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      profile: 'kids',
      user: 'liisa',
    },
  ]);
  assert.ok(
    auditLog(ctx).includes(
      'own-domain deny profile a1x liisa kids example.com',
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
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'regex',
      level: 'profile',
      name: 'bad.com',
      profile: 'kids',
      user: 'liisa',
    },
    {
      acct: 'a1x',
      action: 'deny',
      comment: 'own',
      kind: 'exact',
      level: 'profile',
      name: 'example.com',
      profile: 'kids',
      user: 'liisa',
    },
  ]);
  // a re-add collapses on the UNIQUE key — still one row per action;
  // false = already present (the commands print 'already present')
  assert.equal(await addOwnDomain(ctx, t, 'deny', DOM), false);
  assert.equal(readStore(ctx.dataDb, listOwnDomainRows)?.length, 2);
});

void test('addOwnDomain cap: profile counts both actions together', async () => {
  const { ctx } = fixtureCtx();
  const t = target('profile', {
    acct: 'a1x',
    label: 'a1x/liisa/kids',
    profile: 'kids',
    user: 'liisa',
  });
  // 199 allow + 1 deny = 200 → the next add at either action hits the
  // limit (the old p_ group held both actions)
  const db = openStore(ctx.dataDb);
  try {
    for (let i = 0; i < 199; i++) {
      insertOwnDomainRow(
        db,
        ownRow(
          'profile',
          { acct: 'a1x', profile: 'kids', user: 'liisa' },
          { name: `a${i}.example.com` },
        ),
      );
    }
    insertOwnDomainRow(
      db,
      ownRow(
        'profile',
        { acct: 'a1x', profile: 'kids', user: 'liisa' },
        {
          action: 'deny',
          name: 'd.example.com',
        },
      ),
    );
  } finally {
    db.close();
  }
  await assert.rejects(addOwnDomain(ctx, t, 'allow', DOM), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'limit');
    assert.equal(err.message, 'rule limit reached (200) for a1x/liisa/kids');
    return true;
  });
});

void test('addOwnDomain cap: user/account count per action', async () => {
  const { ctx } = fixtureCtx();
  const t = target('user', {
    acct: 'a1x',
    label: 'a1x/liisa (all profiles)',
    user: 'liisa',
  });
  // 200 deny rows still leave room for an allow — user/account cap
  // per action (the ua_/ud_ groups were counted separately)
  const db = openStore(ctx.dataDb);
  try {
    for (let i = 0; i < 200; i++) {
      insertOwnDomainRow(
        db,
        ownRow(
          'user',
          { acct: 'a1x', user: 'liisa' },
          {
            action: 'deny',
            name: `d${i}.example.com`,
          },
        ),
      );
    }
  } finally {
    db.close();
  }
  await addOwnDomain(ctx, t, 'allow', DOM); // 1st allow — under the cap
  assert.equal(readStore(ctx.dataDb, listOwnDomainRows)?.length, 201);
  // ...but a 201st deny hits the cap
  await assert.rejects(
    addOwnDomain(ctx, t, 'deny', { ...DOM, name: 'other.example.com' }),
    (err: unknown) => {
      assert.ok(err instanceof NxdError);
      assert.equal(err.kind, 'limit');
      assert.equal(
        err.message,
        'rule limit reached (200) for a1x/liisa (all profiles)',
      );
      return true;
    },
  );
});

void test('deleteOwnDomain removes both store actions for name+kind', async () => {
  const { ctx } = fixtureCtx();
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  ownRows(ctx, [
    ownRow('account', { acct: 'a1x' }),
    ownRow('account', { acct: 'a1x' }, { action: 'deny' }),
    // an unrelated level+target row that must survive
    ownRow('user', { acct: 'a1x', user: 'liisa' }, { name: 'other.com' }),
  ]);
  assert.equal(await deleteOwnDomain(ctx, t, DOM), true);
  assert.deepEqual(readStore(ctx.dataDb, listOwnDomainRows) ?? [], [
    {
      acct: 'a1x',
      action: 'allow',
      comment: 'own',
      kind: 'exact',
      level: 'user',
      name: 'other.com',
      profile: '',
      user: 'liisa',
    },
  ]);
  // the audit line keys on the empty user/profile components too
  assert.ok(auditLog(ctx).includes('own-domain del account a1x   example.com'));
});

void test('deleteOwnDomain absent rule and missing store → false', async () => {
  const { ctx } = fixtureCtx();
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  // a rule for a different name stays untouched, no audit line
  ownRows(ctx, [ownRow('account', { acct: 'a1x' }, { name: 'other.com' })]);
  assert.equal(await deleteOwnDomain(ctx, t, DOM), false);
  assert.equal(readStore(ctx.dataDb, listOwnDomainRows)?.length, 1);
  assert.equal(auditLog(ctx).includes('own-domain del'), false);
  // a missing store reads as "no rule" like the failed gravity read
  const { ctx: bare } = makeCtx({});
  assert.equal(await deleteOwnDomain(bare, t, DOM), false);
});
