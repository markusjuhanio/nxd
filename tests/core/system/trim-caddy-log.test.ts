// Tests for core/system/trim-caddy-log.ts — command tests ported from tests/dns/scripts/entry.test.ts (S13b).

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { trimCaddyLog } from '../../../core/system/trim-caddy-log.ts';
import {
  bin,
  findHandler,
  FIXTURE_NOW,
  makeCtx,
  makeIo,
  makeRunner,
} from '../../helpers.ts';

const NOW = FIXTURE_NOW;

void test('trim-caddy-log', async () => {
  const { ctx } = makeCtx({}, NOW);
  mkdirSync(ctx.caddyLogDir, { recursive: true });
  const mk = (path: string, ageMs: number) => {
    writeFileSync(path, 'x');
    const t = new Date(Date.now() - ageMs);
    utimesSync(path, t, t);
  };
  const oldGz = join(ctx.caddyLogDir, 'access-2026-11-14T10.log.gz');
  const newGz = join(ctx.caddyLogDir, 'access-2026-11-14T11.log.gz');
  const otherGz = join(ctx.caddyLogDir, 'other-2026-11-14.log.gz');
  mk(oldGz, 2 * 86400000); // older than 1440 min → deleted
  mk(newGz, 60000); // fresh → kept
  mk(otherGz, 2 * 86400000); // name mismatch → kept
  const caddyDir = join(ctx.log2ramDir, 'caddy');
  const piholeDir = join(ctx.log2ramDir, 'pihole');
  mkdirSync(caddyDir, { recursive: true });
  mkdirSync(piholeDir, { recursive: true });
  writeFileSync(join(caddyDir, 'access-2026-11-14.log'), 'x');
  writeFileSync(join(caddyDir, 'notes.txt'), 'x');
  writeFileSync(join(piholeDir, 'pihole.log.1'), 'x');
  writeFileSync(join(piholeDir, 'other.log'), 'x');
  const { calls, runner } = makeRunner({ [bin.find]: findHandler });
  ctx.runner = runner;
  const { io } = makeIo();
  assert.equal(await trimCaddyLog(ctx, [], io), 0);
  // the find argv matches trim-caddy-log.sh:8
  assert.deepEqual(calls[0]?.argv, [
    bin.find,
    ctx.caddyLogDir,
    '-name',
    'access-*.log.gz',
    '-mmin',
    '+1440',
    '-delete',
  ]);
  assert.equal(existsSync(oldGz), false);
  assert.equal(existsSync(newGz), true);
  assert.equal(existsSync(otherGz), true);
  // the log2ram rm -f globs (trim-caddy-log.sh:11)
  assert.equal(existsSync(join(caddyDir, 'access-2026-11-14.log')), false);
  assert.equal(existsSync(join(caddyDir, 'notes.txt')), true);
  assert.equal(existsSync(join(piholeDir, 'pihole.log.1')), false);
  assert.equal(existsSync(join(piholeDir, 'other.log')), true);
});
