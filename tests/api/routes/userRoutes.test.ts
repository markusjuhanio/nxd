import Fastify from 'fastify';
import assert from 'node:assert/strict';
// tests/api/routes/userRoutes.test.ts — only the rejections that
// happen before the handler's ctl() call (which would spawn real sudo):
// the schema's patterns reject bad shapes before it.
import test from 'node:test';

import { userRoutes } from '../../../api/routes/userRoutes.ts';

const buildApp = async () => {
  const app = Fastify();
  for (const r of userRoutes) {
    await app.register(r);
  }
  await app.ready();
  return app;
};

void test('GET /accounts/A1x fails the schema pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({ method: 'GET', url: '/accounts/A1x' });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /accountId/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts with a 17-char id fails the schema pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/abcdefghijklmnopq',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /accountId/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/A1x/users fails the schema pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({ method: 'GET', url: '/accounts/A1x/users' });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /accountId/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/A1x/users with a 17-char id fails the schema pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/abcdefghijklmnopq/users',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /accountId/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/A1x/users/1-2-3 fails the schema pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/A1x/users/1-2-3',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /accountId/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/A1x/users/1-2-3 with a 17-char id fails the schema pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/abcdefghijklmnopq/users/1-2-3',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /accountId/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/a1x/users/1-2-3 fails the userName pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/a1x/users/1-2-3',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /userName/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/a1x/users/A1x fails the userName pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/a1x/users/A1x',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /userName/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/A1x/users/liisa/profiles/default fails the schema pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/A1x/users/liisa/profiles/default',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /accountId/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/a1x/users/A1x/profiles/default fails the userName pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/a1x/users/A1x/profiles/default',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /userName/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/a1x/users/liisa/profiles/my_profile fails the profile pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/a1x/users/liisa/profiles/my_profile',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /profile/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/a1x/usage/1.5 fails the days pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/a1x/usage/1.5',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /days/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/a1x/usage/0x10 fails the days pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/a1x/usage/0x10',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /days/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/a1x/usage/abc fails the days number type', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/a1x/usage/abc',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /days/);
  } finally {
    await app.close();
  }
});

void test('GET /accounts/A1x/usage/30 fails the schema pattern', async () => {
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/accounts/A1x/usage/30',
    });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /accountId/);
  } finally {
    await app.close();
  }
});
