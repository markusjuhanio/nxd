import assert from 'node:assert/strict';
// tests/core/runtime/signals.test.ts — trapSignals() covers the bash
// `trap … EXIT` cases finally{} cannot reach: each of
// SIGINT/SIGTERM/SIGHUP runs the cleanup once and exits 128+signo.
// The signal source is an injected EventEmitter so no real signals
// (or other listeners on process) are involved.
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import { trapSignals } from '../../../core/runtime/signals.ts';

const tick = (): Promise<void> => {
  return new Promise((r) => {
    setImmediate(r);
  });
};

void test('trapSignals: each signal runs cleanup once, exits 128+signo', async () => {
  for (const [sig, code] of [
    ['SIGHUP', 129],
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const) {
    const src = new EventEmitter();
    let cleanups = 0;
    const exits: number[] = [];
    const unhook = trapSignals(
      () => {
        cleanups++;
      },
      (c) => exits.push(c),
      src,
    );
    src.emit(sig);
    await tick();
    assert.equal(cleanups, 1);
    assert.deepEqual(exits, [code]);
    // unhook on the normal path: a later signal does nothing
    unhook();
    src.emit(sig);
    await tick();
    assert.equal(cleanups, 1, `${sig} after unhook`);
    assert.deepEqual(exits, [code]);
  }
});

void test('trapSignals: async cleanup finishes before exit', async () => {
  const src = new EventEmitter();
  const order: string[] = [];
  trapSignals(
    async () => {
      await tick();
      order.push('cleanup');
    },
    (c) => order.push(`exit${c}`),
    src,
  );
  src.emit('SIGINT');
  await tick();
  await tick();
  assert.deepEqual(order, ['cleanup', 'exit130']);
});

void test('trapSignals: second signal during cleanup does not re-run', async () => {
  const src = new EventEmitter();
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  let cleanups = 0;
  const exits: number[] = [];
  trapSignals(
    () => {
      cleanups++;
      return gate;
    },
    (c) => exits.push(c),
    src,
  );
  src.emit('SIGTERM');
  src.emit('SIGINT');
  assert.equal(cleanups, 1);
  assert.deepEqual(exits, [130]); // the second signal kills on the spot
  release();
  await tick();
  // the first cleanup still completes its exit — in production the
  // process already died at the first exit() call
  assert.deepEqual(exits, [130, 143]);
});

void test('trapSignals: cleanup failure does not mask the exit', async () => {
  const src = new EventEmitter();
  const exits: number[] = [];
  trapSignals(
    () => {
      throw new Error('cleanup broke');
    },
    (c) => exits.push(c),
    src,
  );
  src.emit('SIGTERM');
  await tick();
  assert.deepEqual(exits, [143]);
});
