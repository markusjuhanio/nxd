// Tests for core/store/audit.ts — appendDataAudit line format, actor
// selection and adminAuditDir creation.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { appendDataAudit } from '../../../core/store/audit.ts';
import { fixtureCtx } from '../../helpers.ts';

const auditLines = (ctx: { adminAuditDir: string }): string[] => {
  const p = join(ctx.adminAuditDir, 'data.log');
  return existsSync(p) ? readFileSync(p, 'utf8').trimEnd().split('\n') : [];
};

void test('appends "<isoLocal> <actor> <what>" to data.log', () => {
  const { ctx } = fixtureCtx();
  appendDataAudit(ctx, 'rate-limit @a1x 200');
  const lines = auditLines(ctx);
  assert.equal(lines.length, 1);
  // 2026-11-14T12:00:00+02:00 <actor> rate-limit @a1x 200
  assert.match(
    lines[0],
    /^2026-11-14T12:00:00[+-]\d{2}:\d{2} \S+ rate-limit @a1x 200$/,
  );
});

void test('actor is SUDO_USER, then USER, then unknown', () => {
  const saved = {
    SUDO_USER: process.env.SUDO_USER,
    USER: process.env.USER,
  };
  try {
    const { ctx } = fixtureCtx();
    process.env.SUDO_USER = 'sudoer';
    process.env.USER = 'plain';
    appendDataAudit(ctx, 'a');
    process.env.SUDO_USER = '';
    appendDataAudit(ctx, 'b');
    Reflect.deleteProperty(process.env, 'SUDO_USER');
    Reflect.deleteProperty(process.env, 'USER');
    appendDataAudit(ctx, 'c');
    const actors = auditLines(ctx).map((l) => l.split(' ')[1]);
    assert.deepEqual(actors, ['sudoer', 'plain', 'unknown']);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) {
        Reflect.deleteProperty(process.env, k);
      } else {
        process.env[k] = v;
      }
    }
  }
});

void test('CR/LF inside actor or what is stripped — the log stays one line', () => {
  const saved = process.env.SUDO_USER;
  try {
    const { ctx } = fixtureCtx();
    process.env.SUDO_USER = 'su\ndoer';
    appendDataAudit(ctx, 'add-profile a1x_liisa kids\r\nforged line');
    const lines = auditLines(ctx);
    assert.equal(lines.length, 1);
    assert.match(
      lines[0],
      /^2026-11-14T12:00:00[+-]\d{2}:\d{2} sudoer add-profile a1x_liisa kidsforged line$/,
    );
  } finally {
    if (saved === undefined) {
      Reflect.deleteProperty(process.env, 'SUDO_USER');
    } else {
      process.env.SUDO_USER = saved;
    }
  }
});

void test('creates adminAuditDir when missing', () => {
  const { ctx } = fixtureCtx();
  // fixtureCtx's makeCtx does not create adminAuditDir — remove it if a
  // previous append created it, then append must mkdir it.
  rmSync(ctx.adminAuditDir, { force: true, recursive: true });
  assert.equal(existsSync(ctx.adminAuditDir), false);
  appendDataAudit(ctx, 'x');
  assert.equal(existsSync(join(ctx.adminAuditDir, 'data.log')), true);
});
