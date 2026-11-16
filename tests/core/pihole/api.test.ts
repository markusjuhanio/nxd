// Tests for core/pihole/api.ts — the fetch-based Pi-hole REST client
// (pihole-client.sh parity): password only in the /auth body, sid
// header on the rest, DELETE-then-POST /clients, ignored failures.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type {
  PiFetch,
  PiFetchInit,
  PiResponse,
} from '../../../core/pihole/api.ts';

import { piApi } from '../../../core/pihole/api.ts';
import { makeCtx, makeRunner } from '../../helpers.ts';

const res = (status: number, data: unknown = {}): PiResponse => ({
  json: () => Promise.resolve(data),
  ok: status >= 200 && status < 300,
  status,
});

interface Call {
  init?: PiFetchInit;
  url: string;
}

const fakeFetch = (
  handler: (call: Call) => PiResponse | Promise<PiResponse>,
): { calls: Call[]; fetchFn: PiFetch } => {
  const calls: Call[] = [];
  const fetchFn: PiFetch = async (url, init) => {
    const call = { init, url };
    calls.push(call);
    return handler(call);
  };
  return { calls, fetchFn };
};

// /auth → sid, /groups → [{id:7,name:'Kids'},{id:5,name:'Default'}],
// everything else → 201 {}
const okApi = () =>
  fakeFetch(({ init, url }) => {
    if (url.endsWith('/auth') && init?.method === 'POST') {
      return res(200, { session: { sid: 's1' } });
    }
    if (url.endsWith('/groups')) {
      return res(200, {
        groups: [
          { id: 7, name: 'Kids' },
          { id: 5, name: 'Default' },
        ],
      });
    }
    return res(201);
  });

void test('addClient: auth, groups, delete, post, logout', async () => {
  const { ctx } = makeCtx({ piholeApiPass: 'pw\n' }, 1700000000000);
  const { calls: execCalls, runner } = makeRunner({});
  ctx.runner = runner;
  const { calls: fc, fetchFn } = okApi();
  const api = piApi(ctx, fetchFn);
  await api.addClient('10.1.2.3', 'Kids', 'u/p');
  await api.close();
  // no child processes — the whole client is fetch-based
  assert.equal(execCalls.length, 0);
  // POST /auth first: password only in the JSON body
  assert.equal(fc[0]?.url, 'http://127.0.0.1:8080/api/auth');
  assert.equal(fc[0]?.init?.method, 'POST');
  assert.deepEqual(JSON.parse(fc[0]?.init?.body ?? ''), { password: 'pw' });
  // sid header on every call after login
  for (const c of fc.slice(1)) {
    assert.ok(c.init);
    assert.equal(c.init.headers?.sid, 's1');
    assert.equal(c.init.redirect, 'manual');
  }
  // GET /groups → DELETE /clients/<ip> → POST /clients → DELETE /auth
  assert.deepEqual(
    fc.map((c) => `${c.init?.method ?? 'GET'} ${c.url.split('/api')[1]}`),
    [
      'POST /auth',
      'GET /groups',
      'DELETE /clients/10.1.2.3',
      'POST /clients',
      'DELETE /auth',
    ],
  );
  const post = JSON.parse(fc[3]?.init?.body ?? '') as {
    client: string;
    comment: string;
    groups: number[];
    name: string;
  };
  assert.deepEqual(post, {
    client: '10.1.2.3',
    comment: 'u/p',
    groups: [7],
    name: 'u/p',
  });
});

void test('addClient validates ip before any fetch', async () => {
  const { ctx } = makeCtx({ piholeApiPass: 'pw' }, 1700000000000);
  const { calls, fetchFn } = okApi();
  const api = piApi(ctx, fetchFn);
  await assert.rejects(api.addClient('10.1.2.3/x', 'Kids', 'c'), /bad ip/);
  assert.equal(calls.length, 0);
});

void test('addClient bad group after login', async () => {
  const { ctx } = makeCtx({ piholeApiPass: 'pw' }, 1700000000000);
  const { calls, fetchFn } = okApi();
  const api = piApi(ctx, fetchFn);
  await assert.rejects(
    api.addClient('10.1.2.3', 'bad group!', 'c'),
    /bad group/,
  );
  assert.equal(calls.length, 1); // only the /auth login
  assert.ok(calls[0]?.url.endsWith('/auth'));
});

void test('addClient group not found variants', async () => {
  const { ctx } = makeCtx({ piholeApiPass: 'pw' }, 1700000000000);
  // groups list without the name
  const a = fakeFetch(({ init, url }) =>
    url.endsWith('/auth') && init?.method === 'POST'
      ? res(200, { session: { sid: 's' } })
      : url.endsWith('/groups')
        ? res(200, { groups: [{ id: 1, name: 'Other' }] })
        : res(201),
  );
  await assert.rejects(
    piApi(ctx, a.fetchFn).addClient('10.1.2.3', 'Kids', 'c'),
    /group not found: Kids/,
  );
  // non-JSON /groups body lands on the same message
  const b = fakeFetch(({ init, url }) =>
    url.endsWith('/auth') && init?.method === 'POST'
      ? res(200, { session: { sid: 's' } })
      : url.endsWith('/groups')
        ? res(200, 'oops')
        : res(201),
  );
  await assert.rejects(
    piApi(ctx, b.fetchFn).addClient('10.1.2.3', 'Kids', 'c'),
    /group not found: Kids/,
  );
});

void test('login failure and retry', async () => {
  const { ctx } = makeCtx({ piholeApiPass: 'pw' }, 1700000000000);
  let authCalls = 0;
  const { calls, fetchFn } = fakeFetch(({ init, url }) => {
    if (url.endsWith('/auth') && init?.method === 'POST') {
      authCalls++;
      return res(200, {});
    }
    return res(201);
  });
  const api = piApi(ctx, fetchFn);
  await assert.rejects(api.addClient('10.1.2.3', 'Kids', 'c'), /login failed/);
  await assert.rejects(api.addClient('10.1.2.3', 'Kids', 'c'), /login failed/);
  assert.equal(authCalls, 2); // '' sid retries like per-invocation bash
  assert.equal(calls.length, 2);
  // close after failed login: no DELETE /auth
  await api.close();
  assert.equal(calls.length, 2);
});

void test('POST /clients status mapping', async () => {
  const { ctx } = makeCtx({ piholeApiPass: 'pw' }, 1700000000000);
  const { fetchFn } = okApi();
  const api = piApi(ctx, fetchFn);
  await api.addClient('10.1.2.3', 'Kids', 'c'); // warm the session
  // 500 on the POST
  const a = fakeFetch(({ init, url }) =>
    url.endsWith('/auth') && init?.method === 'POST'
      ? res(200, { session: { sid: 's' } })
      : url.endsWith('/groups')
        ? res(200, { groups: [{ id: 7, name: 'Kids' }] })
        : url.endsWith('/clients') && init?.method === 'POST'
          ? res(500)
          : res(200),
  );
  await assert.rejects(
    piApi(ctx, a.fetchFn).addClient('10.1.2.3', 'Kids', 'c'),
    /HTTP 500/,
  );
  // connection failure → HTTP 000 (curl http_code parity)
  const b = fakeFetch(({ init, url }) => {
    if (url.endsWith('/auth') && init?.method === 'POST') {
      return res(200, { session: { sid: 's' } });
    }
    if (url.endsWith('/groups')) {
      return res(200, { groups: [{ id: 7, name: 'Kids' }] });
    }
    if (url.endsWith('/clients') && init?.method === 'POST') {
      throw new Error('ECONNREFUSED');
    }
    return res(200);
  });
  await assert.rejects(
    piApi(ctx, b.fetchFn).addClient('10.1.2.3', 'Kids', 'c'),
    /HTTP 000/,
  );
  await api.close();
});

void test('delClient ignores every DELETE failure', async () => {
  const { ctx } = makeCtx({ piholeApiPass: 'pw' }, 1700000000000);
  const a = fakeFetch(({ init, url }) =>
    url.endsWith('/auth') && init?.method === 'POST'
      ? res(200, { session: { sid: 's' } })
      : res(500),
  );
  const api = piApi(ctx, a.fetchFn);
  await api.delClient('10.1.2.3'); // DELETE 500 → still resolves
  await assert.rejects(api.delClient('bad/ip'), /bad ip/);
  await api.close();
});

void test('close never throws and deletes the session once', async () => {
  const { ctx } = makeCtx({ piholeApiPass: 'pw' }, 1700000000000);
  const { calls, fetchFn } = okApi();
  const api = piApi(ctx, fetchFn);
  await api.close(); // never logged in → no DELETE
  assert.equal(calls.length, 0);
  await api.addClient('10.1.2.3', 'Kids', 'c');
  await api.close();
  await api.close(); // second close: sid cleared, no repeat DELETE
  const authDeletes = calls.filter(
    (c) => c.url.endsWith('/auth') && c.init?.method === 'DELETE',
  );
  assert.equal(authDeletes.length, 1);
  assert.equal(authDeletes[0]?.init?.headers?.sid, 's1');
});
