// tests/helpers.ts — fixtures shared by the core and entry-point tests:
// a temp-dir ServerContext, captured Io, and a Runner whose FakeChildren
// answer the external programs the S2 commands spawn (pihole-FTL, the
// check-ports grep pipeline, tail). No real program is executed.
import type { SpawnOptions } from 'node:child_process';

import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';

import type { Io } from '../core/cli.ts';
import type { ServerContext } from '../core/context.ts';
import type { Runner, SpawnedChild } from '../core/exec.ts';

import { bin } from '../core/bin.ts';

export class FakeChild extends EventEmitter {
  exit(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.stdout.end();
    this.stderr.end();
    this.stdin.end();
    setImmediate(() => this.emit('close', code, signal));
  }
  kill(): boolean {
    setImmediate(() => this.emit('close', null, 'SIGTERM'));
    return true;
  }
  pid = 4321;
  stderr = new PassThrough();
  stdin = new PassThrough();
  stdout = new PassThrough();
}

export interface SpawnCall {
  argv: string[];
  child: FakeChild;
  options: SpawnOptions;
}

// handlers keyed by argv[0]; a handler sees the argv and the child's stdin
// text (for pipe stages like grep) and returns what the child should print
// + its exit code.
export type SpawnHandler = (
  argv: string[],
  stdinText: string,
) => { code?: number; stderr?: string; stdout?: string } | undefined;

export function makeRunner(handlers: Partial<Record<string, SpawnHandler>>): {
  calls: SpawnCall[];
  runner: Runner;
} {
  const calls: SpawnCall[] = [];
  return {
    calls,
    runner: {
      spawn(argv: string[], options: SpawnOptions): SpawnedChild {
        const child = new FakeChild();
        calls.push({ argv, child, options });
        const respond = (stdinText: string) => {
          const handler = handlers[argv[0]];
          const res = handler?.(argv, stdinText) ?? {};
          if (res.stdout !== undefined && res.stdout !== '') {
            child.stdout.write(res.stdout);
          }
          if (res.stderr !== undefined && res.stderr !== '') {
            child.stderr.write(res.stderr);
          }
          child.exit(res.code ?? 0);
        };
        // stdio[0] 'pipe' means the parent feeds stdin (pipe() stages);
        // 'ignore'/'inherit' see immediate EOF like /dev/null.
        const stdio = options.stdio;
        const stdinMode = Array.isArray(stdio) ? stdio[0] : stdio;
        if (stdinMode === 'pipe') {
          let stdinText = '';
          // 'end' (readable side) is the safe signal: all piped bytes have
          // been delivered as 'data' events. 'finish' can fire earlier,
          // while transformed data is still buffered unread.
          child.stdin.on('data', (c: Buffer) => {
            stdinText += c.toString('utf8');
          });
          child.stdin.on('end', () => {
            respond(stdinText);
          });
        } else {
          setImmediate(() => {
            respond('');
          });
        }
        return child;
      },
    },
  };
}

// A grep(1) good enough for the check-ports pipeline: -v inverts, -E uses
// the pattern as a JS RegExp (the ported EREs are JS-compatible), anything
// else is a fixed-string match. The pattern is the first non-flag arg.
// Exit code follows grep: 0 when at least one line is printed, else 1.
export function grepHandler(argv: string[], stdinText: string) {
  const args = argv.slice(1); // argv[0] is the program path
  const flags = args.filter((a) => a.startsWith('-')).join('');
  const pat = args.find((a) => !a.startsWith('-')) ?? '';
  const invert = flags.includes('v');
  const ere = flags.includes('E');
  const re = ere ? new RegExp(pat) : null;
  // grep reads records: a trailing newline is not an empty record
  // (middle empty lines are real records and -v keeps them)
  const records = stdinText.split('\n');
  if (records.at(-1) === '') {
    records.pop();
  }
  const lines = records.filter((l) => {
    const m = re !== null ? re.test(l) : l.includes(pat);
    return invert ? !m : m;
  });
  return {
    code: lines.length === 0 ? 1 : 0,
    stdout: lines.length === 0 ? '' : `${lines.join('\n')}\n`,
  };
}

export interface CtxFiles {
  accountsLua?: string;
  checkReset?: string;
  configEnv?: string;
  debugLua?: string;
  limitsLua?: string;
  ratelimitStats?: string;
  stats?: Record<string, string>; // yyyymmdd → file content
  usersLua?: string;
}

export interface TestCtx {
  ctx: ServerContext;
  dir: string;
}

// ServerContext rooted at a fresh temp dir; stats files land in
// <dir>/stats as <ymd>.stats like /var/lib/nxd-stats.
export function makeCtx(files: CtxFiles = {}, nowMs?: number): TestCtx {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-test-'));
  const statsDir = join(dir, 'stats');
  mkdirSync(statsDir, { recursive: true });
  for (const [ymd, content] of Object.entries(files.stats ?? {})) {
    writeFileSync(join(statsDir, `${ymd}.stats`), content);
  }
  const paths = {
    accountsLua: join(dir, 'accounts.lua'),
    checkReset: join(dir, 'check-reset'),
    configEnv: join(dir, 'config.env'),
    debugDir: join(dir, 'debug'),
    debugLua: join(dir, 'debug.lua'),
    gravityDb: join(dir, 'gravity.db'),
    limitsLua: join(dir, 'limits.lua'),
    ratelimitStats: join(dir, 'ratelimit.stats'),
    statsDir,
    usersLua: join(dir, 'users.lua'),
  };
  mkdirSync(paths.debugDir, { recursive: true });
  const write = (path: string, content: string | undefined) => {
    if (content !== undefined) {
      writeFileSync(path, content);
    }
  };
  write(paths.accountsLua, files.accountsLua);
  write(paths.checkReset, files.checkReset);
  write(paths.configEnv, files.configEnv);
  write(paths.debugLua, files.debugLua);
  write(paths.limitsLua, files.limitsLua);
  write(paths.ratelimitStats, files.ratelimitStats);
  write(paths.usersLua, files.usersLua);
  const ctx: ServerContext = { ...paths };
  if (nowMs !== undefined) {
    ctx.nowMs = nowMs;
  }
  return { ctx, dir };
}

export function makeIo(): { err: string[]; io: Io; out: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    err,
    io: {
      err: { write: (c: string) => void err.push(c) },
      out: { write: (c: string) => void out.push(c) },
    },
    out,
  };
}

export const outText = (chunks: string[]): string => chunks.join('');
export const errText = (chunks: string[]): string => chunks.join('');

// Fixture data shared by the entry tests — two accounts, four profiles,
// one stats-off row, limits on user/account/ip.
export const FIXTURE = {
  accountsLua: `return {
  { id="a1x", contact="a1x@example.com", max_users=5, max_profiles=20 },
  { id="b2y", contact="b2y@example.com", max_users=3, max_profiles=10 },
}
`,
  configEnv: 'DOMAIN=example.com\n',
  debugLua: 'return {\n  ["a1x_liisa"] = 1893456000,\n}\n',
  limitsLua: `return {
  a1x_liisa = 100,
  ["@a1x"] = 500,
  _ip = 50,
  b2y_anna = 0,
}
`,
  usersLua: `return {
  { user="a1x_liisa", profile="default", dl="d1", path="/p1", sni="s1.example.com", ecs="10.200.1.1/32", acct="a1x" },
  { user="a1x_liisa", profile="kids", dl="d2", path="/p2", sni="s2.example.com", ecs="10.200.1.2/32", acct="a1x" },
  { user="a1x_matti", profile="default", dl="d3", path="/p3", sni="s3.example.com", ecs="10.200.2.1/32", acct="a1x", stats=false },
  { user="b2y_anna", profile="default", dl="d4", path="/p4", sni="s4.example.com", ecs="10.201.1.1/32", acct="b2y" },
}
`,
};

// pihole-FTL handler: group_concat queries get the IP out of the SQL and
// answer from `groups`; own_list domainlist queries answer `domains`.
export function piholeHandler(opts: {
  domains?: string;
  groups?: Record<string, string>;
}): SpawnHandler {
  return (argv) => {
    const sql = argv.at(-1) ?? '';
    if (sql.includes('group_concat')) {
      const m = /c\.ip='([^']+)'/.exec(sql);
      const ip = m?.[1] ?? '';
      return { stdout: `${opts.groups?.[ip] ?? ''}\n` };
    }
    if (sql.includes('domainlist')) {
      return { stdout: opts.domains ?? '' };
    }
    return { stdout: '' };
  };
}

export { bin };
