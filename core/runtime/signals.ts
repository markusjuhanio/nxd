// run cleanup once when SIGHUP, SIGINT or SIGTERM arrives, then exit with
// the shell signal status (128 + signal number). a second signal during
// cleanup exits immediately. the returned function removes the listeners.
export interface SignalSource {
  on(signal: NodeJS.Signals, listener: () => void): unknown;
  removeListener(signal: NodeJS.Signals, listener: () => void): unknown;
}

const SIGNAL_NUMBERS: [NodeJS.Signals, number][] = [
  ['SIGHUP', 1],
  ['SIGINT', 2],
  ['SIGTERM', 15],
];

const runCleanupThenExit = (
  cleanup: () => Promise<void> | void,
  exitAfterCleanup: () => void,
): void => {
  // a cleanup failure must not hide the signal exit.
  try {
    const cleanupResult = cleanup();
    if (cleanupResult instanceof Promise) {
      void cleanupResult.then(exitAfterCleanup, exitAfterCleanup);
    } else {
      exitAfterCleanup();
    }
  } catch {
    exitAfterCleanup();
  }
};

export const trapSignals = (
  cleanup: () => Promise<void> | void,
  exit: (code: number) => void = (code) => {
    process.exit(code);
  },
  source: SignalSource = process,
): (() => void) => {
  let cleanupStarted = false;
  const handleSignal = (signalNumber: number) => {
    const code = 128 + signalNumber;
    if (cleanupStarted) {
      exit(code);
      return;
    }

    cleanupStarted = true;
    runCleanupThenExit(cleanup, () => {
      exit(code);
    });
  };

  const handlers: [NodeJS.Signals, () => void][] = [];
  for (const [signalName, signalNumber] of SIGNAL_NUMBERS) {
    const handler = () => {
      handleSignal(signalNumber);
    };
    handlers.push([signalName, handler]);
    source.on(signalName, handler);
  }

  return () => {
    for (const [signalName, handler] of handlers) {
      source.removeListener(signalName, handler);
    }
  };
};
