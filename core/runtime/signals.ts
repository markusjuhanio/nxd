// Cleanup on the exits a try/finally cannot reach: SIGINT/SIGTERM/SIGHUP
// run the cleanup once, then exit with 128 plus the signal number. Normal
// and error exits stay in the caller's try/finally — call unhook() there
// first so a late signal cannot run the cleanup a second time. A second
// signal during the cleanup exits immediately with 128 plus its signal number.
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
  const handleSignal = (signalNumber: number) => {
    const code = 128 + signalNumber;
    if (ran) {
      exit(code);
      return;
    }

    ran = true;

    // cleanup may be async (umount); if it fails, that failure must not
    // hide the signal exit, so both outcomes of the promise end in exit
    const done = () => {
      exit(code);
    };

    try {
      const cleanupResult = cleanup();
      if (cleanupResult instanceof Promise) {
        void cleanupResult.then(done, done);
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
        handleSignal(1);
      },
    ],
    [
      'SIGINT',
      () => {
        handleSignal(2);
      },
    ],
    [
      'SIGTERM',
      () => {
        handleSignal(15);
      },
    ],
  ];

  for (const [signalName, handler] of handlers) {
    source.on(signalName, handler);
  }

  return () => {
    for (const [signalName, handler] of handlers) {
      source.removeListener(signalName, handler);
    }
  };
};
