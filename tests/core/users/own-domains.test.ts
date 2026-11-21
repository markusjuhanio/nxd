// Data tests for core/users/own-domains.ts — the typed contract the
// commands call: resolveOwnTarget's NxdError kinds (service included),
// requireOwnDomain, the store listing (order + "*.name" rendering) and
// the store-only write side (cap semantics, audit, delete, drops).
// Command-level stdout/exit coverage lives in tests/commands/users/.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import type { OwnDomainRow } from '../../../core/store/db.ts';
import type { OwnTarget } from '../../../core/users/own-domains.ts';

import { errText, NxdError } from '../../../core/runtime/errors.ts';
import {
  insertOwnDomainRow,
  listOwnDomainRows,
  openStore,
  readStore,
} from '../../../core/store/db.ts';
import {
  addOwnDomain,
  deleteOwnDomain,
  listOwnDomains,
  ownStoreDrop,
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
      `expected NxdError, got ${errText(err)}`,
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

void test('resolveOwnTarget service form', () => {
  const { ctx } = fixtureCtx();
  const t = resolveOwnTarget(ctx, { service: true });
  assert.equal(t.level, 'service');
  assert.equal(t.label, 'service');
  // ownStoreKey's target form: '' — the level's rows apply globally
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
  // a write-free run leaves no data.log at all — '' reads as "no line"
  const p = join(ctx.adminAuditDir, 'data.log');
  return existsSync(p) ? readFileSync(p, 'utf8') : '';
};

void test('listOwnDomains order, "*.name" rendering and level filter', () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    // the gravity ORDER BY (type % 2, domain) maps to: allow before
    // deny, regex before exact, then name
    ownRow('user', 'a1x_liisa', { action: 'deny', name: 'x.example.com' }),
    ownRow('user', 'a1x_liisa', { name: 'z.example.com' }),
    ownRow('user', 'a1x_liisa', { action: 'deny', name: 'a.example.com' }),
    ownRow('user', 'a1x_liisa', {
      kind: 'regex',
      name: 'wild.example.com',
    }),
    ownRow('user', 'a1x_liisa', {
      action: 'deny',
      kind: 'regex',
      name: 'bad.example.com',
    }),
    // other levels/targets are filtered out
    ownRow('profile', 'a1x_liisa/kids', { name: 'other.example.com' }),
    ownRow('service', '', { action: 'deny', name: 'svc.example.com' }),
  ]);
  const lines = listOwnDomains(ctx, target('user', { usr: 'a1x_liisa' }));
  assert.deepEqual(lines, [
    'allow *.wild.example.com',
    'allow z.example.com',
    'deny *.bad.example.com',
    'deny a.example.com',
    'deny x.example.com',
  ]);
  // the service level lists its ''-target rows
  assert.deepEqual(listOwnDomains(ctx, target('service')), [
    'deny svc.example.com',
  ]);
});

void test('listOwnDomains on a missing store is an empty list', () => {
  const { ctx } = makeCtx({});
  assert.deepEqual(listOwnDomains(ctx, target('user', { usr: 'ghost' })), []);
});

const DOM = {
  kind: 'exact' as const,
  name: 'example.com',
  pattern: 'example.com',
};

void test('addOwnDomain writes the row and audits', async () => {
  const { ctx } = fixtureCtx();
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

void test('addOwnDomain cap: profile counts both actions together', async () => {
  const { ctx } = fixtureCtx();
  const t = target('profile', {
    label: 'a1x_liisa/kids',
    prof: 'kids',
    usr: 'a1x_liisa',
  });
  // 199 allow + 1 deny = 200 → the next add at either action hits the
  // limit (the old p_ group held both actions)
  const db = openStore(ctx.dataDb);
  try {
    for (let i = 0; i < 199; i++) {
      insertOwnDomainRow(
        db,
        ownRow('profile', 'a1x_liisa/kids', { name: `a${i}.example.com` }),
      );
    }
    insertOwnDomainRow(
      db,
      ownRow('profile', 'a1x_liisa/kids', {
        action: 'deny',
        name: 'd.example.com',
      }),
    );
  } finally {
    db.close();
  }
  await assert.rejects(addOwnDomain(ctx, t, 'allow', DOM), (err: unknown) => {
    assert.ok(err instanceof NxdError);
    assert.equal(err.kind, 'limit');
    assert.equal(err.message, 'rule limit reached (200) for a1x_liisa/kids');
    return true;
  });
});

void test('addOwnDomain cap: user/account count per action', async () => {
  const { ctx } = fixtureCtx();
  const t = target('user', {
    label: 'a1x_liisa (all profiles)',
    usr: 'a1x_liisa',
  });
  // 200 deny rows still leave room for an allow — user/account cap
  // per action (the ua_/ud_ groups were counted separately)
  const db = openStore(ctx.dataDb);
  try {
    for (let i = 0; i < 200; i++) {
      insertOwnDomainRow(
        db,
        ownRow('user', 'a1x_liisa', {
          action: 'deny',
          name: `d${i}.example.com`,
        }),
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
        'rule limit reached (200) for a1x_liisa (all profiles)',
      );
      return true;
    },
  );
});

void test('deleteOwnDomain removes both store actions for name+kind', async () => {
  const { ctx } = fixtureCtx();
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  ownRows(ctx, [
    ownRow('account', 'a1x'),
    ownRow('account', 'a1x', { action: 'deny' }),
    // an unrelated level+target row that must survive
    ownRow('user', 'a1x_liisa', { name: 'other.com' }),
  ]);
  assert.equal(await deleteOwnDomain(ctx, t, DOM), true);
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

void test('deleteOwnDomain absent rule and missing store → false', async () => {
  const { ctx } = fixtureCtx();
  const t = target('account', { acct: 'a1x', label: '@a1x' });
  // a rule for a different name stays untouched, no audit line
  ownRows(ctx, [ownRow('account', 'a1x', { name: 'other.com' })]);
  assert.equal(await deleteOwnDomain(ctx, t, DOM), false);
  assert.equal(readStore(ctx.dataDb, listOwnDomainRows)?.length, 1);
  assert.equal(auditLog(ctx).includes('own-domain del'), false);
  // a missing store reads as "no rule" like the failed gravity read
  const { ctx: bare } = makeCtx({});
  assert.equal(await deleteOwnDomain(bare, t, DOM), false);
});

void test('ownStoreDrop removes the level rows only', async () => {
  const { ctx } = fixtureCtx();
  ownRows(ctx, [
    ownRow('user', 'a1x_liisa'),
    ownRow('user', 'a1x_liisa', { action: 'deny' }),
    ownRow('profile', 'a1x_liisa/kids', { name: 'other.com' }),
    ownRow('account', 'a1x', { name: 'third.com' }),
  ]);
  await ownStoreDrop(ctx, target('user', { usr: 'a1x_liisa' }));
  assert.deepEqual(
    (readStore(ctx.dataDb, listOwnDomainRows) ?? []).map(
      (r) => `${r.level}:${r.target}:${r.name}`,
    ),
    ['account:a1x:third.com', 'profile:a1x_liisa/kids:other.com'],
  );
  assert.ok(auditLog(ctx).includes('own-domain drop user a1x_liisa'));
  // a level with no rows writes nothing (no audit, no publish)
  const before = auditLog(ctx);
  await ownStoreDrop(ctx, target('account', { acct: 'b2y' }));
  assert.equal(auditLog(ctx), before);
  // missing store → no-op like the count-0 path
  const { ctx: bare } = makeCtx({});
  await ownStoreDrop(bare, target('user', { usr: 'ghost' }));
});
