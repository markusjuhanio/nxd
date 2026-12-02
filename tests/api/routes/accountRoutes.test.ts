import Fastify from 'fastify';
import assert from 'node:assert/strict';
// tests/api/routes/accountRoutes.test.ts — only the rejections that
// happen before the handler's ctl() call (which would spawn real sudo):
// validAccountId rejects inside the handler, the schema's maxLength
// rejects before it.
import test from 'node:test';

import { accountRoutes } from '../../../api/routes/accountRoutes.ts';

const buildApp = async () => {
  const app = Fastify();
  for (const r of accountRoutes) {
    await app.register(r);
  }
  await app.ready();
  return app;
};

void test('GET /account/A1x rejects an uppercase account id', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({ method: 'GET', url: '/account/A1x' });
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.json(), { error: 'invalid account ID: A1x' });
  } finally {
    await app.close();
  }
});

void test('GET /account with a 17-char id fails the schema maxLength', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/account/abcdefghijklmnopq',
    });
    assert.equal(res.statusCode, 400);
  } finally {
    await app.close();
  }
});
