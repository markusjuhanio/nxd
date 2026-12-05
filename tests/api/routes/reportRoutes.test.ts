import Fastify from 'fastify';
import assert from 'node:assert/strict';
// tests/api/routes/reportRoutes.test.ts — only paths that never reach
// ctl() (which would spawn real sudo): the body schema and the JSON
// content-type gate reject bad input first, and the honeypot answers
// before the handler calls ctl.
import test from 'node:test';

import { reportRoutes } from '../../../api/routes/reportRoutes.ts';

const buildApp = async () => {
  const app = Fastify();
  for (const r of reportRoutes) {
    await app.register(r, { prefix: '/api' });
  }
  await app.ready();
  return app;
};

const postJson = (
  app: Awaited<ReturnType<typeof buildApp>>,
  payload: unknown,
) =>
  app.inject({
    headers: { 'content-type': 'application/json' },
    method: 'POST',
    payload: payload as Record<string, unknown>,
    url: '/api/report',
  });

void test('POST /api/report without a domain fails the body schema', async () => {
  const app = await buildApp();
  try {
    const res = await postJson(app, {});
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /domain/);
  } finally {
    await app.close();
  }
});

void test('POST /api/report with a non-object body fails the body schema', async () => {
  const app = await buildApp();
  try {
    const res = await postJson(app, 'example.com');
    assert.equal(res.statusCode, 400);
  } finally {
    await app.close();
  }
});

void test('POST /api/report with an empty domain fails the body schema', async () => {
  const app = await buildApp();
  try {
    const res = await postJson(app, { domain: '' });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /domain/);
  } finally {
    await app.close();
  }
});

void test('POST /api/report with an over-long domain fails the body schema', async () => {
  const app = await buildApp();
  try {
    const res = await postJson(app, { domain: 'a'.repeat(2049) });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /domain/);
  } finally {
    await app.close();
  }
});

void test('POST /api/report with a control character fails the body schema', async () => {
  const app = await buildApp();
  try {
    const res = await postJson(app, { domain: 'example.com\n' });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /domain/);
  } finally {
    await app.close();
  }
});

// fastify's bundled ajv runs coerceTypes (build-validation.js): a
// non-string website coerces to a string, so this reaches the handler
// as a filled honeypot — answered before ctl() like a real submit
void test('POST /api/report coerces a non-string website into the honeypot', async () => {
  const app = await buildApp();
  try {
    const res = await postJson(app, { domain: 'example.com', website: 5 });
    // 5 coerces to '5' — a filled honeypot, answered like a real submit
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body), {
      host: 'example.com',
      status: 'received',
    });
  } finally {
    await app.close();
  }
});

void test('POST /api/report with a non-JSON content type is rejected', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      method: 'POST',
      payload: 'domain=example.com',
      url: '/api/report',
    });
    assert.ok(res.statusCode >= 400 && res.statusCode < 500);
  } finally {
    await app.close();
  }
});
