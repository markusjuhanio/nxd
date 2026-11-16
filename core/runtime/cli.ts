import type { Readable } from 'node:stream';

// core/runtime/cli.ts — the entry-point convention every dns/scripts/*.ts command
// copies (docs/plans/ts-core.md → core layout):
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

import { serverContext } from './context.ts';
import { elevate } from './elevate.ts';
import { assertNodeMajor } from './node.ts';

export interface Io {
  err: { write(chunk: string): unknown };
  in?: Readable; // bash stdin for `read` prompts (confirm)
  out: { write(chunk: string): unknown };
  tty?: boolean; // bash [ -t 1 ] — true when stdout is a terminal
}

export const stdio: Io = {
  err: process.stderr,
  in: process.stdin,
  out: process.stdout,
  tty: process.stdout.isTTY,
};

export type Main = (
  ctx: ServerContext,
  args: string[],
  io: Io,
) => number | Promise<number>;

export type ConfirmResult = 'eof' | 'no' | 'yes';

// Raw-byte read shared by confirm/confirmPartial: collects chunks to the
// first '\n' or stream end, then returns the first line IFS-trimmed of
// [ \t] only (\r is not IFS and still fails the regex) plus whether a
// newline was seen. Reads raw bytes — NOT node:readline, which emits a
// 'line' event for unterminated trailing data and would diverge on
// `printf y | …`. The prompt prints only when input is a terminal, like
// bash -p.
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

// bash `read -r -p "<prompt>" ANS` + [[ "$ANS" =~ ^[yY]([eE][sS])?$ ]]
// (allow-domain.sh:14-15, del-account.sh:17-18). Three outcomes because
// `read` returns non-zero when the stream ends before a newline — even
// after partial data — and the callers' set -e then exits silently with
// no 'cancelled' line.
export const confirm = async (
  io: Io,
  prompt: string,
): Promise<ConfirmResult> => {
  const { line, sawNl } = await readAnswer(io, prompt);
  if (!sawNl) {
    return 'eof';
  }
  return YES_RE.test(line) ? 'yes' : 'no';
};

// Same read+regex as confirm but for bash `read` in a script WITHOUT
// set -e (del-user.sh:12-13 — the only ported command like that): EOF
// keeps the partial line and the [[ =~ ]] check still runs, so empty
// input reaches 'cancelled' and a trailing 'y' without newline confirms.
// There is no 'eof' outcome.
export const confirmPartial = async (
  io: Io,
  prompt: string,
): Promise<'no' | 'yes'> => {
  const { line } = await readAnswer(io, prompt);
  return YES_RE.test(line) ? 'yes' : 'no';
};

// argv[1] may be a symlink (/usr/local/bin/x → /opt/nxd/dns/scripts/…/x.ts);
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

export const runEntry = async (opts: {
  main: Main;
  needsRoot: boolean;
}): Promise<void> => {
  assertNodeMajor();
  // bash parity: a closed pipe (`file-check | head -n1` in check-all.sh)
  // kills the writer with SIGPIPE silently; Node reports it as an async
  // 'error' on stdout → exit quietly instead of an uncaught stack trace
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
    const code = await opts.main(serverContext, process.argv.slice(2), stdio);
    process.exit(code);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${msg}\n`);
    process.exit(1);
  }
};
