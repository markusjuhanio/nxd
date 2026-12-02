import Fastify from 'fastify';
import assert from 'node:assert/strict';
import test from 'node:test';

import { systemRoutes } from '../../../api/routes/systemRoutes.ts';

void test('GET /health returns ok', async () => {
  const app = Fastify();
  for (const r of systemRoutes) {
    await app.register(r);
  }
  await app.ready();
  try {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ok: true });
  } finally {
    await app.close();
  }
});
