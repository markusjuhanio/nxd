import Fastify from 'fastify';
import assert from 'node:assert/strict';
import test from 'node:test';

import { errorHandler, notFoundHandler } from '../../../api/server/handlers.ts';
import { NxdError, type NxdErrorKind } from '../../../core/runtime/errors.ts';

const buildApp = async () => {
  const app = Fastify();
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);
  app.get('/nxd/:kind', (request) => {
    const { kind } = request.params as { kind: string };
    throw new NxdError(kind as NxdErrorKind, `msg:${kind}`);
  });
  app.get('/err400', () => {
    throw Object.assign(new Error('bad input'), { statusCode: 400 });
  });
  app.get('/err500', () => {
    throw new Error('internal secret');
  });
  await app.ready();
  return app;
};

void test('errorHandler maps all NxdErrorKind values to expected status codes', async () => {
  const cases: [NxdErrorKind, number][] = [
    ['conflict', 409],
    ['failed', 500],
    ['forbidden', 403],
    ['invalid', 400],
    ['limit', 409],
    ['not-found', 404],
    ['unauthorized', 401],
    ['usage', 400],
  ];

  const app = await buildApp();
  try {
    for (const [kind, expectedStatus] of cases) {
      const res = await app.inject({ method: 'GET', url: `/nxd/${kind}` });
      assert.equal(res.statusCode, expectedStatus);
      assert.deepEqual(res.json(), { error: `msg:${kind}` });
    }
  } finally {
    await app.close();
  }
});

void test('errorHandler returns 500 unexpected nxd error for unknown NxdErrorKind', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({ method: 'GET', url: '/nxd/other' });
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.json(), { error: 'unexpected nxd error' });
  } finally {
    await app.close();
  }
});

void test('errorHandler handles non-NxdError 4xx and 5xx errors', async () => {
  const app = await buildApp();
  try {
    const res400 = await app.inject({ method: 'GET', url: '/err400' });
    assert.equal(res400.statusCode, 400);
    assert.deepEqual(res400.json(), { error: 'bad input' });

    const res500 = await app.inject({ method: 'GET', url: '/err500' });
    assert.equal(res500.statusCode, 500);
    assert.deepEqual(res500.json(), { error: 'unexpected error' });
  } finally {
    await app.close();
  }
});

void test('notFoundHandler returns 404 not found', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({ method: 'GET', url: '/missing' });
    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.json(), { error: 'not found' });
  } finally {
    await app.close();
  }
});
