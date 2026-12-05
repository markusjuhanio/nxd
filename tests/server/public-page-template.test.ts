import assert from 'node:assert/strict';
// tests/server/public-page-template.test.ts — the static template keeps
// the two build placeholders and uses only local font assets. Visual
// design is not asserted here.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const publicDir = join(process.cwd(), 'server/public');
const template = readFileSync(
  join(publicDir, 'public-page.template.html'),
  'utf8',
);

void test('public page template keeps the build placeholders in order', () => {
  for (const needle of ['@@TABS@@', '@@CARDS@@']) {
    assert.equal(template.split(needle).length - 1, 1, needle);
  }
  assert.ok(template.indexOf('@@TABS@@') < template.indexOf('@@CARDS@@'));
  const lines = template.split('\n');
  const tabsLine = lines.findIndex((line) => line.includes('@@TABS@@'));
  const cardsLine = lines.findIndex((line) => line.includes('@@CARDS@@'));
  assert.notStrictEqual(tabsLine, -1);
  assert.notStrictEqual(cardsLine, -1);
  assert.notStrictEqual(tabsLine, cardsLine);
});

void test('public page template loads no external script or style assets', () => {
  assert.doesNotMatch(template, /<script\b[^>]*\bsrc\s*=/i);
  assert.doesNotMatch(template, /<link\b/i);
  assert.doesNotMatch(template, /@import\b/i);
});

void test('public page template font URLs match the local font files', () => {
  const urls = [...template.matchAll(/url\(([^)]+)\)/g)].map((m) =>
    m[1].replaceAll('"', '').replaceAll("'", ''),
  );
  assert.ok(urls.length > 0);
  for (const url of urls) {
    assert.ok(url.startsWith('/fonts/'), url);
    assert.ok(existsSync(join(publicDir, 'fonts', url.slice(7))), url);
  }
  const files = readdirSync(join(publicDir, 'fonts'))
    .filter((n) => n.endsWith('.woff2'))
    .sort();
  const used = urls.map((u) => u.slice(7)).sort();
  assert.deepEqual(used, files);
});
