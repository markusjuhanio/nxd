import type { Readable } from 'node:stream';

// The entry-point convention every commands/**/*.ts file copies:
//
//   if (isMainModule(import.meta.url)) {
//     await runEntry({ needsRoot: true, main });
//   }
//
// runEntry does the shared preamble: Node major check, sudo re-exec for
// root-only commands, then main(ctx, args, io) and process.exit(code).
// isMainModule keeps `main` importable by tests without running the command.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { ServerContext } from './context.ts';

import { padRight } from '../pure/format.ts';
import { bin } from './bin.ts';
import { serverContext } from './context.ts';
import { errText } from './errors.ts';
import { execCode, ExecError, run } from './exec.ts';
import { assertNodeMajor } from './node.ts';

export interface Io {
  err: { write(chunk: string): unknown };
  in?: Readable; // stdin for the confirm prompts
  out: { write(chunk: string): unknown };
  tty?: boolean; // true when stdout is a terminal
}

export const stdio: Io = {
  err: process.stderr,
  in: process.stdin,
  out: process.stdout,
  tty: process.stdout.isTTY,
};

// The `  <label> · <value>` row the check/scan commands print. The
// factory fixes each command's column width once; a label longer than
// width is never truncated (padRight only pads).
export const rowWriter = (
  io: Io,
  width: number,
): ((label: string, value: string) => void) => {
  return (label: string, value: string): void => {
    io.out.write(`  ${padRight(label, width)} · ${value}\n`);
  };
};

export type Main = (
  ctx: ServerContext,
  args: string[],
  io: Io,
) => number | Promise<number>;

export type ConfirmResult = 'eof' | 'no' | 'yes';

// raw-byte read shared by confirm: reads chunks up to the first '\n'
// or stream end, then returns the first line and whether a newline was
// seen. only spaces and tabs are trimmed — '\r' is kept, so a 'y\r'
// answer still fails the yes regex.
// reads raw bytes, NOT node:readline: readline emits a 'line' event
// even for trailing data without a newline, which would behave
// differently on `printf y | …` input.
// the prompt prints only when input is a terminal.
const readAnswer = async (
  io: Io,
  prompt: string,
): Promise<{ line: string; sawNl: boolean }> => {
  const input = io.in ?? process.stdin;
  if ((input as { isTTY?: boolean }).isTTY === true) {
    io.err.write(prompt);
  }

  const chunks: Buffer[] = [];
  let sawNl = false;

  try {
    for await (const chunk of input) {
      const buf: Buffer = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk as string);
      chunks.push(buf);
      if (buf.includes(0x0a)) {
        sawNl = true;
        break;
      }
    }
  } catch {
    /* a broken stdin reads as EOF */
  }

  const line = Buffer.concat(chunks)
    .toString('utf8')
    .split('\n', 1)[0]
    .replace(/^[ \t]+|[ \t]+$/g, '');
  return { line, sawNl };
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
  io: Io,
  prompt: string,
  opts?: { eofPartial?: boolean },
): Promise<ConfirmResult> => {
  const { line, sawNl } = await readAnswer(io, prompt);
  if (!sawNl && opts?.eofPartial !== true) {
    return 'eof';
  }
  return YES_RE.test(line) ? 'yes' : 'no';
};

// The shared tail of the yes/no command prompts: 'yes' → true, 'no'
// prints 'cancelled' and returns false, 'eof' (input ended before a
// newline, even after partial data) returns false silently — piped or
// closed input prints no 'cancelled' line.
export const confirmOrCancel = async (
  io: Io,
  prompt: string,
): Promise<boolean> => {
  const ans = await confirm(io, prompt);
  if (ans === 'no') {
    io.out.write('cancelled\n');
  }
  return ans === 'yes';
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
// a thrown NxdError or any other value prints errText and exits 1; a
// failed child program (ExecError) exits with the child's own exit code.
// runEntry uses it, and command tests call it directly.
export const runMain = async (
  main: Main,
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  try {
    return await main(ctx, args, io);
  } catch (err) {
    io.err.write(`${errText(err)}\n`);
    return err instanceof ExecError ? execCode(err) : 1;
  }
};

// Re-exec this entry point under sudo when not root. sudo gets the
// resolved .ts path + node binary explicitly so PATH and the symlinked
// /usr/local/bin name do not matter.
// Never returns: exits with the elevated child's status.
const elevate = async (): Promise<never> => {
  const script = realpathSync(process.argv[1] ?? '');
  const r = await run(
    [bin.sudo, process.execPath, script, ...process.argv.slice(2)],
    { allowFail: true, stderr: 'inherit', stdin: 'inherit', stdout: 'inherit' },
  );
  process.exit(execCode(r));
};

export const runEntry = async (opts: {
  main: Main;
  needsRoot: boolean;
}): Promise<void> => {
  assertNodeMajor();
  // a closed pipe (`file-check | head -n1` in check-all) kills the writer
  // silently; Node reports it as an async 'error' on stdout → exit quietly
  // instead of an uncaught stack trace
  process.stdout.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EPIPE') {
      process.exit(0);
    }
    throw err;
  });

  try {
    if (
      opts.needsRoot &&
      typeof process.getuid === 'function' &&
      process.getuid() !== 0
    ) {
      await elevate();
    }
  } catch (err) {
    process.stderr.write(`${errText(err)}\n`);
    process.exit(1);
  }

  const code = await runMain(
    opts.main,
    serverContext,
    process.argv.slice(2),
    stdio,
  );
  process.exit(code);
};
