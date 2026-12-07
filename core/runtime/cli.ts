import type { Readable } from 'node:stream';

// The entry-point convention every commands/**/*.ts file copies:
//
//   if (isMainModule(import.meta.url)) {
//     await runEntry({ needsRoot: true, main });
//   }
//
// runEntry does the shared preamble: Node major check, sudo re-exec for
// root-only commands, then main(context, commandArguments, streams) and process.exit(code).
// isMainModule keeps `main` importable by tests without running the command.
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
  stdin?: Readable; // input for the confirm prompts
  stdout: { write(chunk: string): unknown };
  stdoutIsTerminal?: boolean;
}

export const processStreams: CommandStreams = {
  stderr: process.stderr,
  stdin: process.stdin,
  stdout: process.stdout,
  stdoutIsTerminal: process.stdout.isTTY,
};

// The `  <label> · <value>` row the check/scan commands print. The
// factory fixes each command's column width once; a label longer than
// width is never truncated (padRight only pads).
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

// Shared prompt input reader. It reads raw bytes up to the first newline
// or the end of the stream, then returns the first line and whether a
// newline was seen. Only spaces and tabs are trimmed. A carriage return
// stays in the answer, so 'y\r' is not a yes answer.
// This does not use node:readline because readline also reports trailing
// input without a newline as a line. That would change piped-input behavior.
// The prompt is written only when input is a terminal.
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
    /* a broken input stream is treated as end of input */
  }

  const line = Buffer.concat(chunks)
    .toString('utf8')
    .split('\n', 1)[0]
    .replace(/^[ \t]+|[ \t]+$/g, '');
  return { line, sawNewline };
};

const YES_RE = /^[yY]([eE][sS])?$/;

// Answers a yes/no prompt. Three outcomes because a stream that ends
// before a newline — even after partial data — returns 'eof', so callers
// can exit silently with no 'cancelled' line; otherwise the trimmed line
// is 'yes' when it matches /^[yY]([eE][sS])?$/ and 'no' when it does not.
// { eofPartial: true } keeps the partial line on EOF instead: the yes
// regex still runs (empty → 'no', bare 'y' → 'yes') and 'eof' is never
// returned — deploy's apply prompt is the only caller that passes it.
export const confirm = async (
  streams: CommandStreams,
  prompt: string,
  options?: { eofPartial?: boolean },
): Promise<ConfirmResult> => {
  const { line, sawNewline } = await readAnswer(streams, prompt);
  if (!sawNewline && options?.eofPartial !== true) {
    return 'eof';
  }
  return YES_RE.test(line) ? 'yes' : 'no';
};

// The shared tail of the yes/no command prompts: 'yes' → true, 'no'
// prints 'cancelled' and returns false, 'eof' (input ended before a
// newline, even after partial data) returns false silently — piped or
// closed input prints no 'cancelled' line.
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

// argv[1] may be a symlink (/usr/local/bin/x → /opt/nxd/commands/…/x.ts);
// compare realpaths so both invocation forms count as "the main module".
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

// The one error → exit-code + stderr mapping every command goes through:
// a thrown NxdError or any other value prints errorText and exits 1; a
// failed child program (ExecError) exits with the child's own exit code.
// runEntry uses it, and command tests call it directly.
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

// Re-exec this entry point under sudo when not root. sudo gets the
// resolved .ts path + node binary explicitly so PATH and the symlinked
// /usr/local/bin name do not matter.
// Never returns: exits with the elevated child's status.
const rerunWithSudo = async (): Promise<never> => {
  const script = realpathSync(process.argv[1] ?? '');
  const result = await run(
    [programPaths.sudo, process.execPath, script, ...process.argv.slice(2)],
    { allowFail: true, stderr: 'inherit', stdin: 'inherit', stdout: 'inherit' },
  );
  process.exit(exitCodeForChildResult(result));
};

export const runEntry = async (options: {
  main: CommandMain;
  needsRoot: boolean;
}): Promise<void> => {
  assertRequiredNodeMajor();
  // a closed pipe (`file-check | head -n1` in check-all) kills the writer
  // silently; Node reports it as an async 'error' on stdout → exit quietly
  // instead of an uncaught stack trace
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

  const code = await runMain(
    options.main,
    serverContext,
    process.argv.slice(2),
    processStreams,
  );
  process.exit(code);
};
