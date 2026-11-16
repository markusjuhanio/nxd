// core/runtime/signals.ts — bash `trap … EXIT` parity for the exits a
// try/finally cannot reach: SIGINT/SIGTERM/SIGHUP run the cleanup once,
// then exit 128+signo (bash verified locally: EXIT trap on SIGTERM →
// status 143). Normal and error exits stay in the caller's try/finally —
// call unhook() there first so a late signal cannot run the cleanup a
// second time. A second signal during the cleanup exits immediately
// (128+its signo) like a bash trap interrupted mid-run.
export interface SignalSource {
  on(signal: NodeJS.Signals, listener: () => void): unknown;
  removeListener(signal: NodeJS.Signals, listener: () => void): unknown;
}

export const trapSignals = (
  cleanup: () => Promise<void> | void,
  exit: (code: number) => void = (code) => process.exit(code),
  source: SignalSource = process,
): (() => void) => {
  let ran = false;
  const on = (signo: number) => {
    const code = 128 + signo;
    if (ran) {
      exit(code);
      return;
    }
    ran = true;
    // cleanup may be async (umount); its own failure must not mask the
    // signal exit, so both promise arms end in exit
    const done = () => {
      exit(code);
    };
    try {
      const r = cleanup();
      if (r instanceof Promise) {
        void r.then(done, done);
      } else {
        done();
      }
    } catch {
      done();
    }
  };
  const handlers: [NodeJS.Signals, () => void][] = [
    [
      'SIGHUP',
      () => {
        on(1);
      },
    ],
    [
      'SIGINT',
      () => {
        on(2);
      },
    ],
    [
      'SIGTERM',
      () => {
        on(15);
      },
    ],
  ];
  for (const [sig, h] of handlers) {
    source.on(sig, h);
  }
  return () => {
    for (const [sig, h] of handlers) {
      source.removeListener(sig, h);
    }
  };
};
