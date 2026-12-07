// Tests for core/runtime/exec*.ts — all children are fakes injected via Runner, so no
// real program is spawned. Contract: "exec.ts API" — docs/ki/core/01-shared-core.md.
// Pipe stages exit only on stdin 'end' (real pipeline semantics) so data-flow
// assertions are deterministic.
import type { SpawnOptions } from 'node:child_process';

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { constants } from 'node:os';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';

import type { Runner, SpawnedChild } from '../../../core/runtime/exec.ts';

import { pipe } from '../../../core/runtime/exec-pipe.ts';
import { stream } from '../../../core/runtime/exec-stream.ts';
import {
  ExecError,
  exitCodeForChildResult,
  run,
} from '../../../core/runtime/exec.ts';

class FakeChild extends EventEmitter {
  exit(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.stdout.end();
    this.stderr.end();
    this.stdin.end();
    setImmediate(() => this.emit('close', code, signal));
  }
  kill(signal: NodeJS.Signals | number = 'SIGTERM'): boolean {
    this.signals.push(signal);
    const sig = signal === 'SIGKILL' ? 'SIGKILL' : (signal as NodeJS.Signals);
    // real 'close' fires only after the stdio streams flushed — setImmediate
    // models that (microtasks would race ahead of stream 'data' events)
    setImmediate(() => this.emit('close', null, sig));
    return true;
  }
  pid = 4321;
  signals: (NodeJS.Signals | number)[] = [];
  stderr = new PassThrough();
  stdin = new PassThrough();
  stdout = new PassThrough();
}

interface SpawnCall {
  argv: string[];
  child: FakeChild;
  options: SpawnOptions;
}

const makeRunner = (
  handler: (call: SpawnCall) => void,
): {
  calls: SpawnCall[];
  runner: Runner;
} => {
  const calls: SpawnCall[] = [];
  return {
    calls,
    runner: {
      spawn(argv: string[], options: SpawnOptions): SpawnedChild {
        const child = new FakeChild();
        const call: SpawnCall = { argv, child, options };
        calls.push(call);
        handler(call);
        return child;
      },
    },
  };
};

// A pipe stage that consumes stdin to EOF, then writes `out` and exits `code`.
// Stage index 0 has stdin 'ignore' (no data/end ever) → falls back to a
// setImmediate trigger, like a real producer that doesn't read stdin.
const catStage = (
  call: SpawnCall,
  index: number,
  out: string,
  code = 0,
): void => {
  const c = call.child;
  const finish = () => {
    if (out) {
      c.stdout.write(out);
    }
    c.exit(code);
  };
  if (index === 0) {
    setImmediate(finish);
  } else {
    c.stdin.on('end', finish);
    c.stdin.resume(); // drain so 'end' can fire
  }
};

// --- run() -----------------------------------------------------------------

void test('run resolves stdout/code on success', async () => {
  const { calls, runner } = makeRunner((c) => {
    c.child.stdout.write('hello\n');
    c.child.exit(0);
  });
  const r = await run(['prog', 'arg'], { runner });
  assert.equal(r.stdout, 'hello\n');
  assert.equal(r.stderr, '');
  assert.equal(r.code, 0);
  assert.equal(r.signal, null);
  assert.deepEqual(calls[0].argv, ['prog', 'arg']);
  assert.deepEqual(calls[0].options.stdio, ['ignore', 'pipe', 'inherit']); // defaults
});

void test('run rejects ExecError on non-zero exit', async () => {
  const { runner } = makeRunner((c) => {
    c.child.exit(1);
  });
  await assert.rejects(run(['false-ish'], { runner }), (e: unknown) => {
    assert.ok(e instanceof ExecError);
    assert.equal(e.code, 1);
    assert.equal(e.argv[0], 'false-ish');
    assert.match(e.message, /^false-ish exited with code 1$/);
    return true;
  });
});

void test('run allowFail resolves non-zero and signal', async () => {
  const r1 = await run(['f'], {
    allowFail: true,
    runner: makeRunner((c) => {
      c.child.exit(1);
    }).runner,
  });
  assert.equal(r1.code, 1);
  const r2 = await run(['k'], {
    allowFail: true,
    runner: makeRunner((c) => {
      c.child.exit(null, 'SIGTERM');
    }).runner,
  });
  assert.equal(r2.signal, 'SIGTERM');
});

void test('run allowFail still rejects spawn errors and timeouts', async () => {
  const spawnRunner = makeRunner((c) => {
    queueMicrotask(() => c.child.emit('error', new Error('spawn nope ENOENT')));
  }).runner;
  await assert.rejects(
    run(['nope'], { allowFail: true, runner: spawnRunner }),
    ExecError,
  );

  const slowRunner = makeRunner(() => {}).runner; // child never exits
  await assert.rejects(
    run(['slow'], {
      allowFail: true,
      killAfterMs: 5,
      runner: slowRunner,
      timeoutMs: 20,
    }),
    (e: unknown) => {
      assert.ok(e instanceof ExecError);
      assert.equal(e.timedOut, true);
      return true;
    },
  );
});

void test('run input goes to child stdin then EOF; never argv/env', async () => {
  let got = '';
  let ended = false;
  const { calls, runner } = makeRunner((c) => {
    c.child.stdin.on('data', (d: Buffer) => (got += d.toString()));
    c.child.stdin.on('end', () => {
      ended = true;
      c.child.exit(0); // exit only after stdin was consumed, like a real child
    });
    c.child.stdin.resume();
  });
  await run(['jq', '-n'], { input: 's3cret-body', runner });
  assert.equal(got, 's3cret-body');
  assert.equal(ended, true);
  assert.equal(calls[0].options.stdio?.[0], 'pipe');
  assert.ok(!calls[0].argv.includes('s3cret-body'));
  assert.ok(!JSON.stringify(calls[0].options.env).includes('s3cret-body'));
});

void test('run env merges ephemerally; process.env untouched', async () => {
  const before = { ...process.env };
  const { calls, runner } = makeRunner((c) => {
    c.child.exit(0);
  });
  await run(['prog'], { env: { NXD_TEST_VAR: 'x1' }, runner });
  assert.equal(
    (calls[0].options.env as Record<string, string>).NXD_TEST_VAR,
    'x1',
  );
  assert.equal(
    (calls[0].options.env as Record<string, string>).PATH,
    process.env.PATH,
  );
  assert.deepEqual({ ...process.env }, before);
  assert.equal(process.env.NXD_TEST_VAR, undefined);
});

void test('run stderr modes', async () => {
  // default: inherit (bash parity) — stdio[2] 'inherit', nothing captured
  const d = makeRunner((c) => {
    c.child.stderr.write('oops\n');
    c.child.stdout.write('out\n');
    c.child.exit(0);
  });
  const rd = await run(['p'], { runner: d.runner });
  assert.equal(rd.stderr, '');
  assert.equal(rd.stdout, 'out\n');
  assert.equal(d.calls[0].options.stdio?.[2], 'inherit');

  // capture
  const cap = makeRunner((c) => {
    c.child.stderr.write('oops\n');
    c.child.stdout.write('out\n');
    c.child.exit(0);
  });
  const rc = await run(['p'], { runner: cap.runner, stderr: 'capture' });
  assert.equal(rc.stderr, 'oops\n');
  assert.equal(rc.stdout, 'out\n');

  // merge = 2>&1 → stderr lands in stdout (arrival order is best-effort)
  const mg = makeRunner((c) => {
    c.child.stderr.write('oops\n');
    c.child.stdout.write('out\n');
    c.child.exit(0);
  });
  const rm = await run(['p'], { runner: mg.runner, stderr: 'merge' });
  assert.equal(rm.stdout, 'out\noops\n');
  assert.equal(rm.stderr, '');

  // ignore
  const ig = makeRunner((c) => {
    c.child.exit(0);
  });
  const ri = await run(['p'], { runner: ig.runner, stderr: 'ignore' });
  assert.equal(ig.calls[0].options.stdio?.[2], 'ignore');
  assert.equal(ri.stderr, '');
});

void test('run capture has no hidden size cap (>1 MB succeeds)', async () => {
  const { runner } = makeRunner((c) => {
    c.child.stdout.write('x'.repeat(2 * 1024 * 1024));
    c.child.exit(0);
  });
  const r = await run(['big-ok'], { runner }); // no maxBufferBytes → uncapped
  assert.equal(r.stdout.length, 2 * 1024 * 1024);
  assert.equal(r.code, 0);
});

void test('run maxBufferBytes kills loudly, never truncates', async () => {
  const { calls, runner } = makeRunner((c) => {
    c.child.stdout.write('x'.repeat(100));
    // no exit — the overflow kill is what ends the child
  });
  await assert.rejects(
    run(['big'], { maxBufferBytes: 10, runner }),
    (e: unknown) => {
      assert.ok(e instanceof ExecError);
      assert.equal(e.outputLimit, true);
      assert.match(e.message, /buffer limit/);
      return true;
    },
  );
  assert.ok(calls[0].child.signals.length > 0); // child was killed
});

void test('shell argv[0] rejected unless allowShell', async () => {
  const { calls, runner } = makeRunner((c) => {
    c.child.exit(0);
  });
  // every shell basename rejects, whatever the args: -c, script operand,
  // stdin-fed forms, option tricks, case variants, the wider shell set
  for (const argv of [
    ['bash'],
    ['bash', '-c', 'ls'],
    ['/bin/bash', 'script.sh'],
    ['BASH', '-c', 'ls'], // case-insensitive filesystems resolve it
    ['sh'],
    ['dash', '-s'],
    ['zsh', '--emulate', 'sh', '-c', 'ls'],
    ['fish', '-c', 'ls'],
    ['ksh', 'script'],
    ['ash', '-c', 'ls'],
    ['csh', '-c', 'ls'],
    ['tcsh', '-c', 'ls'],
    ['bash', 'script.sh', '-c'],
    ['bash', '+o', 'pipefail', '-c', 'ls'],
  ]) {
    await assert.rejects(
      run(argv, { runner }),
      /shell argv\[0\] is not allowed/,
    );
  }
  assert.equal(calls.length, 0); // nothing was spawned
  // allowShell: true is the explicit escape hatch; no current caller
  // needs it (deploy.ts's bash -n loop was removed at S12)
  await run(['bash', '-c', 'echo hi'], { allowShell: true, runner });
  assert.equal(calls.length, 1);
  // launcher-wrapped stays allowed — basename is env/sudo, not a shell
  // (documented limitation: convention + review covers it)
  await run(['env', 'bash', '-c', 'ls'], { runner });
  assert.equal(calls.length, 2);
});

void test('pipe and stream apply the same shell guard', async () => {
  const { runner } = makeRunner((c) => {
    c.child.exit(0);
  });
  await assert.rejects(
    pipe([['ok'], ['bash', '-c', 'x']], { runner }),
    /shell argv\[0\]/,
  );
  // allowShell applies to every stage
  const r = await pipe([['ok'], ['bash', 'deploy.sh']], {
    allowShell: true,
    runner,
  });
  assert.equal(r.stages.length, 2);
  // stream throws synchronously
  assert.throws(
    () => stream(['sh', '-c', 'x'], { onLine: () => {}, runner }),
    /shell argv\[0\]/,
  );
});

// --- pipe() ----------------------------------------------------------------

void test('pipe wires N stages stdin→stdout→stdin', async () => {
  const stage1In: string[] = [];
  const stage2In: string[] = [];
  const { runner } = makeRunner((call) => {
    const name = call.argv[0];
    if (name === 's0') {
      setImmediate(() => {
        call.child.stdout.write('a\nb\n');
        call.child.exit(0);
      });
    } else if (name === 's1') {
      call.child.stdin.on('data', (d: Buffer) => stage1In.push(d.toString()));
      call.child.stdin.on('end', () => {
        call.child.stdout.write('mid\n');
        call.child.exit(0);
      });
      call.child.stdin.resume();
    } else {
      call.child.stdin.on('data', (d: Buffer) => stage2In.push(d.toString()));
      call.child.stdin.on('end', () => {
        call.child.stdout.write('last\n');
        call.child.exit(0);
      });
      call.child.stdin.resume();
    }
  });
  const r = await pipe([['s0'], ['s1'], ['s2']], { runner });
  assert.equal(r.last.code, 0);
  assert.equal(r.last.stdout, 'last\n');
  assert.equal(r.stages.length, 3);
  assert.deepEqual(
    r.stages.map((s) => s.code),
    [0, 0, 0],
  );
  assert.equal(stage1In.join(''), 'a\nb\n'); // stage0 → stage1
  assert.equal(stage2In.join(''), 'mid\n'); // stage1 → stage2
});

void test('pipe input feeds only the first stage', async () => {
  const inputs: Record<string, string> = { a: '', b: '' };
  const { runner } = makeRunner((call) => {
    const name = call.argv[0] as 'a' | 'b';
    call.child.stdin.on('data', (d: Buffer) => (inputs[name] += d.toString()));
    call.child.stdin.on('end', () => {
      if (name === 'a') {
        call.child.stdout.write('x\n');
      }
      call.child.exit(0);
    });
    call.child.stdin.resume();
  });
  await pipe([['a'], ['b']], { input: 'first-only', runner });
  assert.equal(inputs.a, 'first-only');
  assert.equal(inputs.b, 'x\n'); // second stage got stage0's stdout, not input
});

void test('pipe rejects with failing stage index; pipefail picks rightmost', async () => {
  // last stage fails → stage 1
  const r1 = makeRunner((call) => {
    if (call.argv[0] === 'ok') {
      setImmediate(() => {
        call.child.stdout.write('d\n');
        call.child.exit(0);
      });
    } else {
      call.child.stdin.resume();
      call.child.stdin.on('end', () => {
        call.child.exit(3);
      });
    }
  });
  await assert.rejects(
    pipe([['ok'], ['bad']], { runner: r1.runner }),
    (e: unknown) => {
      assert.ok(e instanceof ExecError);
      assert.equal(e.stage, 1);
      assert.equal(e.code, 3);
      return true;
    },
  );

  // middle stage fails: without pipefail the pipeline still resolves (bash parity)
  const r2 = makeRunner((call) => {
    const i = ['a', 'b', 'c'].indexOf(call.argv[0]);
    catStage(call, i, i === 1 ? '' : 'd\n', i === 1 ? 1 : 0);
  });
  const res = await pipe([['a'], ['b'], ['c']], { runner: r2.runner });
  assert.equal(res.last.code, 0);
  assert.deepEqual(
    res.stages.map((s) => s.code),
    [0, 1, 0],
  );

  // with pipefail the RIGHTMOST failing stage is reported (bash parity)
  const r3 = makeRunner((call) => {
    const i = ['a', 'b', 'c'].indexOf(call.argv[0]);
    catStage(call, i, '', i === 0 ? 1 : i === 1 ? 1 : 2);
  });
  await assert.rejects(
    pipe([['a'], ['b'], ['c']], { pipefail: true, runner: r3.runner }),
    (e: unknown) => {
      assert.ok(e instanceof ExecError);
      assert.equal(e.stage, 2);
      assert.equal(e.code, 2);
      return true;
    },
  );
});

void test('pipe allowFail resolves stage failures but not operational ones', async () => {
  const r = makeRunner((call) => {
    const i = call.argv[0] === 'a' ? 0 : 1;
    catStage(call, i, i === 0 ? 'd\n' : '', i === 1 ? 7 : 0);
  });
  const res = await pipe([['a'], ['b']], { allowFail: true, runner: r.runner });
  assert.equal(res.last.code, 7);
  assert.equal(res.stages[1].code, 7);

  // a middle-stage timeout still rejects under allowFail+pipefail
  const slow = makeRunner((call) => {
    if (call.argv[0] === 'a') {
      setImmediate(() => {
        call.child.stdout.write('d\n');
        call.child.exit(0);
      });
    }
    // 'b' never exits → its own timeout fires
  });
  await assert.rejects(
    pipe([['a'], ['b']], {
      allowFail: true,
      killAfterMs: 5,
      pipefail: true,
      runner: slow.runner,
      timeoutMs: 20,
    }),
    (e: unknown) => {
      assert.ok(e instanceof ExecError);
      assert.equal(e.timedOut, true);
      assert.equal(e.stage, 1);
      return true;
    },
  );
});

void test('pipe stderr capture per stage and merge into the stream', async () => {
  const cap = makeRunner((call) => {
    call.child.stderr.write(`err-${call.argv[0]}\n`);
    catStage(call, ['a', 'b'].indexOf(call.argv[0]), 'd\n');
  });
  const rc = await pipe([['a'], ['b']], {
    runner: cap.runner,
    stderr: 'capture',
  });
  assert.equal(rc.stages[0].stderr, 'err-a\n');
  assert.equal(rc.stages[1].stderr, 'err-b\n');
  assert.equal(rc.last.stderr, 'err-b\n');

  // merge: stage0's stderr joins what stage1 reads
  const got: string[] = [];
  const mg = makeRunner((call) => {
    if (call.argv[0] === 'a') {
      setImmediate(() => {
        call.child.stderr.write('E\n');
        call.child.stdout.write('O\n');
        call.child.exit(0);
      });
    } else {
      call.child.stdin.on('data', (d: Buffer) => got.push(d.toString()));
      call.child.stdin.on('end', () => {
        call.child.exit(0);
      });
      call.child.stdin.resume();
    }
  });
  await pipe([['a'], ['b']], { runner: mg.runner, stderr: 'merge' });
  const joined = got.join('');
  assert.ok(joined.includes('O\n'));
  assert.ok(joined.includes('E\n'));
});

void test('pipe middle-stage spawn failure rejects even without pipefail', async () => {
  // stage 'b' cannot spawn; 'c' would exit 0 on empty input — the pipeline
  // must not report success on truncated data
  const { runner } = makeRunner((call) => {
    if (call.argv[0] === 'a') {
      setImmediate(() => {
        call.child.stdout.write('d\n');
        call.child.exit(0);
      });
    } else if (call.argv[0] === 'b') {
      queueMicrotask(() =>
        call.child.emit('error', new Error('spawn b ENOENT')),
      );
    } else {
      call.child.stdin.resume();
      call.child.stdin.on('end', () => {
        call.child.exit(0);
      });
    }
  });
  await assert.rejects(
    pipe([['a'], ['b'], ['c']], { runner }),
    (e: unknown) => {
      assert.ok(e instanceof ExecError);
      assert.equal(e.stage, 1);
      return true;
    },
  );
});

void test('pipe destroys upstream stdout when a later stage exits early', async () => {
  // 'b' exits without reading; 'a' keeps producing until its reader is cut —
  // the fake dies of SIGPIPE on stdout 'close' like a real program
  const { calls, runner } = makeRunner((call) => {
    if (call.argv[0] === 'a') {
      call.child.stdout.on('close', () => {
        call.child.exit(null, 'SIGPIPE');
      });
    } else {
      setImmediate(() => {
        call.child.exit(1);
      });
    }
  });
  await assert.rejects(pipe([['a'], ['b']], { runner }), (e: unknown) => {
    assert.ok(e instanceof ExecError);
    assert.equal(e.stage, 1);
    assert.equal(e.code, 1);
    return true;
  });
  assert.equal(calls[0].child.stdout.destroyed, true);
  assert.deepEqual(calls[0].child.signals, []); // stream teardown, not kill()
});

void test('pipe destroys upstream stdout when a later stage fails to spawn', async () => {
  // a real spawn failure emits 'error' then 'close'; the cut reader stops 'a'
  const { calls, runner } = makeRunner((call) => {
    if (call.argv[0] === 'a') {
      call.child.stdout.on('close', () => {
        call.child.exit(null, 'SIGPIPE');
      });
    } else {
      queueMicrotask(() => {
        call.child.emit('error', new Error('spawn b ENOENT'));
        call.child.emit('close', null, null);
      });
    }
  });
  await assert.rejects(pipe([['a'], ['b']], { runner }), (e: unknown) => {
    assert.ok(e instanceof ExecError);
    assert.equal(e.stage, 1);
    assert.equal(e.code, null);
    assert.equal(e.message, 'b: spawn b ENOENT');
    return true;
  });
  assert.equal(calls[0].child.stdout.destroyed, true);
});

void test('pipe rejects single-stage lists', async () => {
  await assert.rejects(
    pipe([['only-one']], { runner: makeRunner(() => {}).runner }),
    /at least 2/,
  );
});

// --- stream() ---------------------------------------------------------------

void test('stream onLine splits stdout; closed resolves', async () => {
  const lines: string[] = [];
  const { runner } = makeRunner((c) => {
    c.child.stdout.write('one\ntwo\nthree');
    c.child.stdout.end();
    c.child.exit(0);
  });
  const h = stream(['tail', '-f', 'x'], {
    onLine: (l) => lines.push(l),
    runner,
  });
  const res = await h.closed;
  assert.deepEqual(lines, ['one', 'two', 'three']); // trailing partial line too
  assert.equal(res.code, 0);
});

void test('stream kill sends SIGTERM; onStderr receives chunks', async () => {
  const errs: string[] = [];
  const { calls, runner } = makeRunner((c) => {
    c.child.stderr.write('warn\n');
    c.child.stderr.end();
    // never exits on its own
  });
  const h = stream(['journalctl', '-f'], {
    onLine: () => {},
    onStderr: (s) => errs.push(s),
    runner,
  });
  h.kill();
  const res = await h.closed;
  assert.equal(res.signal, 'SIGTERM');
  assert.ok(calls[0].child.signals.includes('SIGTERM'));
  assert.equal(errs.join(''), 'warn\n');
});

void test('stream hooks install once, not per stream', async () => {
  const { runner } = makeRunner((c) => {
    c.child.exit(0);
  });
  const before = {
    exit: process.listenerCount('exit'),
    sigint: process.listenerCount('SIGINT'),
    sigterm: process.listenerCount('SIGTERM'),
  };
  const h1 = stream(['a'], { onLine: () => {}, runner });
  const h2 = stream(['b'], { killOnExit: false, onLine: () => {}, runner });
  const h3 = stream(['c'], { onLine: () => {}, runner });
  // at most one shared hook set is ever added — never one per stream()
  assert.ok(process.listenerCount('exit') <= before.exit + 1);
  assert.ok(process.listenerCount('SIGINT') <= before.sigint + 1);
  assert.ok(process.listenerCount('SIGTERM') <= before.sigterm + 1);
  await Promise.all([h1.closed, h2.closed, h3.closed]);
});

void test('stream closed rejects ExecError on a failed spawn', async () => {
  const { runner } = makeRunner((c) => {
    setImmediate(() => c.child.emit('error', new Error('spawn tail ENOENT')));
  });
  const h = stream(['tail', '-f', 'x'], { onLine: () => {}, runner });
  await assert.rejects(h.closed, (err: unknown) => {
    assert.ok(err instanceof ExecError);
    assert.equal(err.message, 'tail -f x: spawn tail ENOENT');
    assert.equal(err.code, null);
    assert.equal(err.signal, null);
    return true;
  });
});

void test('exitCodeForChildResult maps an ExecError to the shell exit status', () => {
  const mk = (code: number | null, signal: NodeJS.Signals | null) =>
    new ExecError({ argv: ['prog'], code, signal });
  assert.equal(exitCodeForChildResult(mk(3, null)), 3);
  assert.equal(exitCodeForChildResult(mk(0, null)), 0);
  // no code and no signal -> bash's generic failure status
  assert.equal(exitCodeForChildResult(mk(null, null)), 1);
  // a signal death maps to 128 + signo like bash's $? does
  assert.equal(
    exitCodeForChildResult(mk(null, 'SIGTERM')),
    128 + constants.signals.SIGTERM,
  );
  // an exit code wins over a signal
  assert.equal(exitCodeForChildResult(mk(2, 'SIGTERM')), 2);
});
