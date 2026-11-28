// Tests for commands/checks/scan-discover.ts — usage error, the runJob
// record, the per-source summary lines and the all-fail exit. The fetch
// is a fake; no network runs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../../../commands/checks/scan-discover.ts';
import { runMain } from '../../../core/runtime/cli.ts';
import {
  bin,
  makeCtx,
  makeIo,
  makeRunner,
  stderrText,
  stdoutText,
} from '../../helpers.ts';

const NOW = Date.parse('2026-11-28T12:00:00Z');
const TRAFICOM = 'www.kyberturvallisuuskeskus.fi';
const RSS_URL = `https://${TRAFICOM}/feed/rss/fi`;

const discoverCtx = () => {
  const { ctx, dir } = makeCtx({}, NOW);
  ctx.runner = makeRunner({
    [bin.dig]: () => ({
      stdout: ';; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n',
    }),
  }).runner;
  ctx.sleep = () => Promise.resolve();
  return { ctx, dir };
};

const textRes = (text: string) => ({
  headers: { get: () => null },
  ok: true,
  status: 200,
  text: () => Promise.resolve(text),
});

const jobText = (dir: string): string =>
  readFileSync(join(dir, 'admin-audit', 'jobs', 'scan-discover'), 'utf8');

void test('scan-discover usage error on an unknown source', async () => {
  const { ctx } = discoverCtx();
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, ['bogus'], io), 1);
  assert.equal(stderrText(err), 'usage: scan-discover [ct|traficom]\n');
  assert.equal(stdoutText(out), '');
  const extra = makeIo();
  assert.equal(await runMain(main, ctx, ['ct', 'traficom'], extra.io), 1);
  assert.equal(stderrText(extra.err), 'usage: scan-discover [ct|traficom]\n');
});

void test('scan-discover prints per-source summaries and records job success', async () => {
  const { ctx, dir } = discoverCtx();
  ctx.discoverFetch = (url) => {
    if (url === RSS_URL) {
      return Promise.resolve(
        textRes('<?xml version="1.0"?><rss><channel></channel></rss>'),
      );
    }
    // crt.sh answers an empty cert array for every keyword
    return Promise.resolve(textRes('[]'));
  };
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.ok(text.startsWith('scan-discover\n'));
  assert.match(
    text,
    /^ {2}ct +· ok · raw 0 · matched 0 · queued 0 · seen 0 · flags 0 · invalid 0\n/m,
  );
  assert.match(text, /^ {2}traficom +· ok · raw 0/m);
  assert.match(jobText(dir), /^OK=\d+\n/m);
});

void test('scan-discover one-source selection and the skipped interval line', async () => {
  const { ctx } = discoverCtx();
  const calls: string[] = [];
  ctx.discoverFetch = (url) => {
    calls.push(url);
    if (url === RSS_URL) {
      return Promise.resolve(
        textRes('<?xml version="1.0"?><rss><channel></channel></rss>'),
      );
    }
    return Promise.resolve(textRes('[]'));
  };
  const first = makeIo();
  assert.equal(await runMain(main, ctx, ['ct'], first.io), 0);
  const text = stdoutText(first.out);
  assert.match(text, /^ {2}ct +· ok/m);
  assert.equal(text.includes('traficom'), false);
  // a second ct run inside 20 h prints the skipped line
  const second = makeIo();
  assert.equal(await runMain(main, ctx, ['ct'], second.io), 0);
  assert.match(stdoutText(second.out), /^ {2}ct +· skipped\n/m);
});

void test('scan-discover exits non-zero when every selected source fails', async () => {
  const { ctx, dir } = discoverCtx();
  ctx.discoverFetch = () => Promise.reject(new Error('network down'));
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 1);
  const text = stdoutText(out);
  assert.match(text, /^ {2}ct +· failed\n/m);
  assert.match(text, /^ {2}traficom +· failed\n/m);
  assert.match(stderrText(err), /every selected discovery source failed/);
  assert.match(
    jobText(dir),
    /^ERR=\d+\nMSG=every selected discovery source failed/m,
  );
});

void test('scan-discover one failing source still exits zero', async () => {
  const { ctx } = discoverCtx();
  ctx.discoverFetch = (url) => {
    if (url === RSS_URL) {
      return Promise.resolve(
        textRes('<?xml version="1.0"?><rss><channel></channel></rss>'),
      );
    }
    return Promise.reject(new Error('crt.sh down'));
  };
  const { err, io, out } = makeIo();
  assert.equal(await runMain(main, ctx, [], io), 0);
  assert.equal(stderrText(err), '');
  const text = stdoutText(out);
  assert.match(text, /^ {2}ct +· failed\n/m);
  assert.match(text, /^ {2}traficom +· ok/m);
});
