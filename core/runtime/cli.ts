import type { Readable } from 'node:stream';

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { ServerContext } from './context.ts';

import { padRight } from '../pure/format.ts';
import { programPaths } from './bin.ts';
import { serverContext } from './context.ts';
import { errorText } from './errors.ts';
import { ExecError, exitCodeForChildResult, run } from './exec.ts';
import { assertRequiredNodeMajor } from './node.ts';

export interface CommandStreams {
  stderr: { write(chunk: string): unknown };
  stdin?: Readable;
  stdout: { write(chunk: string): unknown };
  stdoutIsTerminal?: boolean;
}

export const processStreams: CommandStreams = {
  stderr: process.stderr,
  stdin: process.stdin,
  stdout: process.stdout,
  stdoutIsTerminal: process.stdout.isTTY,
};

// builds the shared `  <label> · <value>` row writer.
// long labels are not truncated.
export const createRowWriter = (
  streams: CommandStreams,
  width: number,
): ((label: string, value: string) => void) => {
  return (label: string, value: string): void => {
    streams.stdout.write(`  ${padRight(label, width)} · ${value}\n`);
  };
};

export type CommandMain = (
  context: ServerContext,
  commandArguments: string[],
  streams: CommandStreams,
) => number | Promise<number>;

export type ConfirmResult = 'eof' | 'no' | 'yes';

// reads raw input through the first newline; an unterminated line stays
// distinguishable. only spaces and tabs are trimmed, so a carriage return
// stays in the answer. the prompt is written only for terminal input.
const readAnswer = async (
  streams: CommandStreams,
  prompt: string,
): Promise<{ line: string; sawNewline: boolean }> => {
  const input = streams.stdin ?? process.stdin;
  if ((input as { isTTY?: boolean }).isTTY === true) {
    streams.stderr.write(prompt);
  }

  const chunks: Buffer[] = [];
  let sawNewline = false;

  try {
    for await (const chunk of input) {
      const chunkBuffer: Buffer = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk as string);
      chunks.push(chunkBuffer);
      if (chunkBuffer.includes(0x0a)) {
        sawNewline = true;
        break;
      }
    }
  } catch {
    // treat broken input as end of input.
  }

  const line = Buffer.concat(chunks)
    .toString('utf8')
    .split('\n', 1)[0]
    .replace(/^[ \t]+|[ \t]+$/g, '');
  return { line, sawNewline };
};

const YES_PATTERN = /^[yY]([eE][sS])?$/;

// returns 'eof' when input ends before a newline, unless eofPartial keeps
// the partial answer. otherwise the trimmed line is tested as yes or no.
export const confirm = async (
  streams: CommandStreams,
  prompt: string,
  options?: { eofPartial?: boolean },
): Promise<ConfirmResult> => {
  const { line, sawNewline } = await readAnswer(streams, prompt);
  if (!sawNewline && options?.eofPartial !== true) {
    return 'eof';
  }
  return YES_PATTERN.test(line) ? 'yes' : 'no';
};

// prints 'cancelled' only for an explicit no; eof stays silent.
export const confirmOrCancel = async (
  streams: CommandStreams,
  prompt: string,
): Promise<boolean> => {
  const answer = await confirm(streams, prompt);
  if (answer === 'no') {
    streams.stdout.write('cancelled\n');
  }
  return answer === 'yes';
};

// compare realpaths so a symlinked command path still matches.
export const isMainModule = (moduleUrl: string): boolean => {
  const entry = process.argv.at(1);
  if (entry === undefined) {
    return false;
  }
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
};

// returns the command result; a thrown error prints to stderr and becomes
// an exit code.
export const runMain = async (
  main: CommandMain,
  context: ServerContext,
  commandArguments: string[],
  streams: CommandStreams,
): Promise<number> => {
  try {
    return await main(context, commandArguments, streams);
  } catch (error) {
    streams.stderr.write(`${errorText(error)}\n`);
    return error instanceof ExecError ? exitCodeForChildResult(error) : 1;
  }
};

// re-exec the resolved entry under sudo and exit with the elevated child's
// status.
const rerunWithSudo = async (): Promise<never> => {
  const entryPath = realpathSync(process.argv[1] ?? '');
  const result = await run(
    [programPaths.sudo, process.execPath, entryPath, ...process.argv.slice(2)],
    { allowFail: true, stderr: 'inherit', stdin: 'inherit', stdout: 'inherit' },
  );
  process.exit(exitCodeForChildResult(result));
};

export const runEntry = async (options: {
  main: CommandMain;
  needsRoot: boolean;
}): Promise<void> => {
  assertRequiredNodeMajor();
  // a closed pipe reports EPIPE asynchronously; exit quietly like a normal
  // command-line writer instead of printing a stack trace.
  process.stdout.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') {
      process.exit(0);
    }
    throw error;
  });

  try {
    if (
      options.needsRoot &&
      typeof process.getuid === 'function' &&
      process.getuid() !== 0
    ) {
      await rerunWithSudo();
    }
  } catch (error) {
    process.stderr.write(`${errorText(error)}\n`);
    process.exit(1);
  }

  const exitCode = await runMain(
    options.main,
    serverContext,
    process.argv.slice(2),
    processStreams,
  );
  process.exit(exitCode);
};
