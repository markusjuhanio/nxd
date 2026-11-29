import Fastify from 'fastify';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { healthcheck } from '../../api/routes/system.ts';

void test('/health returns ok', async () => {
  const app = Fastify();
  await app.register(healthcheck);
  await app.ready();

  try {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ok: true });
  } finally {
    await app.close();
  }
});
