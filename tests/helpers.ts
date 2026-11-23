import type { SpawnOptions } from 'node:child_process';
// tests/helpers.ts — fixtures shared by the core and entry-point tests:
// a temp-dir ServerContext, captured Io, and a Runner whose FakeChildren
// answer the external programs the commands spawn (the check-ports grep
// pipeline, tail, the S3 jobs' find/xargs/awk/journalctl/caddy, and
// S4a's dig). No real program is executed.
import type { Stats } from 'node:fs';

import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PassThrough, Readable } from 'node:stream';

import type { CdbEntry } from '../core/cdb/write.ts';
import type { Io } from '../core/runtime/cli.ts';
import type { ServerContext } from '../core/runtime/context.ts';
import type { Runner, SpawnedChild } from '../core/runtime/exec.ts';
import type {
  AccountRow,
  DebugRow,
  LimitRow,
  OwnDomainRow,
  ProfileRow,
  StoreRows,
} from '../core/store/db.ts';

import { wireName } from '../core/cdb/names.ts';
import { encodeBlockValue } from '../core/cdb/records.ts';
import { writeCdb } from '../core/cdb/write.ts';
import { bin } from '../core/runtime/bin.ts';
import { NxdError } from '../core/runtime/errors.ts';
import {
  insertOwnDomainRow,
  listDebugRows,
  openStore,
  readStore,
  replaceStoreRows,
  STORE_SCHEMA,
} from '../core/store/db.ts';
import { configCdbEntries } from '../core/system/bundle-build.ts';
import { usersCdbEntries } from '../core/users/users-cdb.ts';

export class FakeChild extends EventEmitter {
  exit(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.stdout.end();
    this.stderr.end();
    this.stdin.end();
    setImmediate(() => this.emit('close', code, signal));
  }
  fail(message: string): void {
    this.stdout.end();
    this.stderr.end();
    this.stdin.end();
    setImmediate(() => {
      this.emit('error', new Error(message));
      this.emit('close', null, null);
    });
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
) =>
  | {
      code?: number;
      signal?: NodeJS.Signals;
      spawnError?: string;
      stderr?: string;
      stdout?: string;
    }
  | undefined;

export const makeRunner = (
  handlers: Partial<Record<string, SpawnHandler>>,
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
        calls.push({ argv, child, options });
        const respond = (stdinText: string) => {
          // '*' is the catch-all for argv[0] paths a test cannot predict
          // (e.g. update-caddy's mkdtemp-built binary); exact keys win.
          // install defaults to the real fs handler: writeStore publishes
          // the bundle on every write, so a no-op install would leave the
          // bundle dir missing and fail the store write for every caller
          const handler =
            handlers[argv[0]] ??
            (argv[0] === bin.install ? installHandler : handlers['*']);
          const res = handler?.(argv, stdinText) ?? {};
          if (res.spawnError !== undefined) {
            child.fail(res.spawnError);
            return;
          }
          if (res.stdout !== undefined && res.stdout !== '') {
            child.stdout.write(res.stdout);
          }
          if (res.stderr !== undefined && res.stderr !== '') {
            child.stderr.write(res.stderr);
          }
          child.exit(
            res.code ?? (res.signal === undefined ? 0 : null),
            res.signal ?? null,
          );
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
};

// A grep(1) good enough for the check-ports pipeline: -v inverts, -E uses
// the pattern as a JS RegExp (the ported EREs are JS-compatible), anything
// else is a fixed-string match. The pattern is the first non-flag arg.
// Exit code follows grep: 0 when at least one line is printed, else 1.
export const grepHandler = (argv: string[], stdinText: string) => {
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
};

// ---------- S3 job handlers ----------

// find(1) good enough for the file-check snapshot:
// roots are the args before the first flag; -xdev/-type/-name/-mmin/
// -delete/-print0/-printf are honoured. Predicates apply per entry — a
// dir that fails -name/-type/-mmin still has its children visited (each
// child gets its own test), like find's implicit -a. -delete removes
// matches (fixtures only produce file matches, so rmdir is enough for
// the dir case). Missing roots are skipped like find's diagnostic.
export const findHandler = (
  argv: string[],
): {
  code?: number;
  stderr?: string;
  stdout?: string;
} => {
  const args = argv.slice(1);
  const firstFlag = args.findIndex((a) => a.startsWith('-'));
  const roots = firstFlag < 0 ? args : args.slice(0, firstFlag);
  const flags = firstFlag < 0 ? [] : args.slice(firstFlag);
  const opt = (name: string): string | undefined => {
    const i = flags.indexOf(name);
    return i >= 0 ? flags[i + 1] : undefined;
  };
  const type = opt('-type');
  const name = opt('-name');
  const mmin = opt('-mmin');
  const mtime = opt('-mtime');
  const printfFmt = opt('-printf');
  const print0 = flags.includes('-print0');
  const del = flags.includes('-delete');
  const glob = (pat: string): RegExp => {
    return new RegExp(
      `^${pat
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.')}$`,
    );
  };
  const nameRe = name === undefined ? null : glob(name);
  const mminCut =
    mmin !== undefined && mmin.startsWith('+')
      ? Date.now() - Number(mmin.slice(1)) * 60000
      : null;
  const mtimeCut =
    mtime !== undefined && mtime.startsWith('+')
      ? Date.now() - Number(mtime.slice(1)) * 86400000
      : null;
  const out: string[] = [];
  let failed = false;
  const match = (path: string, st: Stats): boolean => {
    if (type === 'f' && !st.isFile()) {
      return false;
    }
    if (type === 'l' && !st.isSymbolicLink()) {
      return false;
    }
    if (type === 'd' && !st.isDirectory()) {
      return false;
    }
    if (nameRe !== null && !nameRe.test(basename(path))) {
      return false;
    }
    if (mminCut !== null && st.mtimeMs >= mminCut) {
      return false;
    }
    if (mtimeCut !== null && st.mtimeMs >= mtimeCut) {
      return false;
    }
    return true;
  };
  const emit = (path: string, st: Stats) => {
    if (del) {
      try {
        if (st.isDirectory()) {
          rmdirSync(path); // find -delete is depth-first; empty dirs only
        } else {
          unlinkSync(path);
        }
      } catch {
        failed = true;
      }
      return;
    }
    if (printfFmt !== undefined) {
      out.push(
        printfFmt
          .replaceAll('%p', path)
          .replaceAll('%l', readlinkSync(path))
          .replaceAll('\\t', '\t')
          .replaceAll('\\n', '\n'),
      );
      return;
    }
    out.push(print0 ? `${path}\0` : `${path}\n`);
  };
  const walk = (path: string, rootDev: number) => {
    let st;
    try {
      st = lstatSync(path);
    } catch {
      failed = true;
      return;
    }
    if (st.isDirectory()) {
      if (match(path, st)) {
        emit(path, st);
      }
      let ents: string[];
      try {
        ents = readdirSync(path);
      } catch {
        failed = true;
        return;
      }
      for (const e of ents) {
        const child = join(path, e);
        let cst;
        try {
          cst = lstatSync(child);
        } catch {
          continue;
        }
        // -xdev: do not descend into other filesystems
        if (cst.isDirectory() && cst.dev !== rootDev) {
          continue;
        }
        walk(child, rootDev);
      }
      return;
    }
    if (match(path, st)) {
      emit(path, st);
    }
  };
  for (const root of roots) {
    let st;
    try {
      st = statSync(root);
    } catch {
      failed = true;
      continue;
    }
    walk(root, st.dev);
  }
  return {
    code: failed ? 1 : 0,
    stdout: out.join(''),
  };
};

// xargs -0 -r sha256sum emulation: NUL-separated paths on stdin become
// "<sha256>  <path>\n" lines (two spaces = coreutils text mode). Missing
// files produce the GNU diagnostic on stderr and a nonzero exit.
export const xargsHandler = (
  _argv: string[],
  stdinText: string,
): { code?: number; stderr?: string; stdout?: string } => {
  const paths = stdinText.split('\0').filter((p) => p !== '');
  if (paths.length === 0) {
    return { stdout: '' }; // -r: do not run on empty input
  }
  const out: string[] = [];
  const errs: string[] = [];
  for (const p of paths) {
    try {
      const hex = createHash('sha256').update(readFileSync(p)).digest('hex');
      out.push(`${hex}  ${p}\n`);
    } catch (err) {
      errs.push(
        `sha256sum: ${p}: ${(err as NodeJS.ErrnoException).code ?? 'error'}\n`,
      );
    }
  }
  return {
    code: errs.length === 0 ? 0 : 1,
    stderr: errs.join(''),
    stdout: out.join(''),
  };
};

// install -m MODE [-o O -g G] SRC DST — performs a REAL copy so tests can
// assert the installed content (the mktemp+install writers of S5). Mode
// comes from the -m argument; src/dst are the last two argv words. A
// missing source is a silent no-op like the old `() => ({})` fakes —
// tests stub openssl smime so signed.mobileconfig never exists, while
// the bundle publish's own files must really be installed. With -d
// every trailing arg is a directory to create (the A4 publisher's -d).
export const installHandler = (
  argv: string[],
): NonNullable<ReturnType<SpawnHandler>> => {
  const mi = argv.indexOf('-m');
  const mode = mi >= 0 ? Number.parseInt(argv[mi + 1] ?? '', 8) : 0o644;
  if (argv.includes('-d')) {
    // trailing args that aren't flag values are the directories
    const valueFlags = new Set(['-m', '-o', '-g']);
    const dirs: string[] = [];
    for (let i = 1; i < argv.length; i++) {
      const a = argv[i] ?? '';
      if (valueFlags.has(a)) {
        i++;
        continue;
      }
      if (!a.startsWith('-')) {
        dirs.push(a);
      }
    }
    try {
      for (const d of dirs) {
        mkdirSync(d, { mode, recursive: true });
        chmodSync(d, mode);
      }
      return {};
    } catch (err) {
      return {
        code: 1,
        stderr: `install: cannot create directory: ${(err as NodeJS.ErrnoException).code ?? 'error'}\n`,
      };
    }
  }
  const src = argv.at(-2) ?? '';
  const dst = argv.at(-1) ?? '';
  // missing source → silent success like the old `() => ({})` fakes:
  // tests stub openssl smime, so signed.mobileconfig never exists, yet
  // bundle publishing must still really install its own files
  if (!existsSync(src)) {
    return {};
  }
  try {
    copyFileSync(src, dst);
    chmodSync(dst, mode);
    return {};
  } catch (err) {
    return {
      code: 1,
      stderr: `install: cannot stat '${src}': ${(err as NodeJS.ErrnoException).code ?? 'error'}\n`,
    };
  }
};

// cp(1) good enough for the file copies the code under test runs:
// SRC DST are the last two argv words (-p and any flags skipped); a REAL
// copyFileSync so tests can assert the destination, with the source's
// mode preserved like cp -p. Missing source → code 1.
export const cpHandler = (
  argv: string[],
): { code?: number; stderr?: string; stdout?: string } => {
  const src = argv.at(-2) ?? '';
  const dst = argv.at(-1) ?? '';
  try {
    copyFileSync(src, dst);
    chmodSync(dst, statSync(src).mode & 0o7777);
    return {};
  } catch (err) {
    return {
      code: 1,
      stderr: `cp: cannot stat '${src}': ${(err as NodeJS.ErrnoException).code ?? 'error'}\n`,
    };
  }
};

// awk '{h=$1; $1=""; sub(/^ /,""); print $0 "\t" h}' — the file-check
// snapshot hash program: first whitespace field is the hash, the rest is
// the path with whitespace runs collapsed to single spaces (awk OFS).
// An empty record prints a lone tab like awk does.
export const awkHandler = (
  _argv: string[],
  stdinText: string,
): { stdout?: string } => {
  const records = stdinText.split('\n');
  if (records.at(-1) === '') {
    records.pop();
  }
  const out: string[] = [];
  for (const line of records) {
    const t = line.trim();
    if (t === '') {
      out.push('\t\n');
      continue;
    }
    const f = t.split(/\s+/);
    out.push(`${f.slice(1).join(' ')}\t${f[0]}\n`);
  }
  return { stdout: out.join('') };
};

// ---------- retired-file fixtures ----------
// accounts.lua is the one retired data file whose TEXT fixtures survive
// (del-account tests); the parser is the strict shape check the deleted
// core/store/import.ts ran — kept test-side only.

const LUA_UNSAFE = /["\\\n\r]/;

const luaSafe = (v: string, file: string, line: number): string => {
  if (LUA_UNSAFE.test(v)) {
    throw new NxdError('invalid', `${file}: line ${line}: unsafe value`);
  }
  return v;
};

// The 'return {' … '}' wrapper every data file shared; the middle lines
// are checked by the per-file parser. A missing file (null) is an empty
// set; a present-but-empty or wrongly wrapped file is an error.
const middleLines = (text: string | null, file: string): string[] => {
  if (text === null) {
    return [];
  }
  const lines = text.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  if (lines[0] !== 'return {') {
    throw new NxdError('invalid', `${file}: line 1 is not 'return {'`);
  }
  if (lines.at(-1) !== '}') {
    throw new NxdError('invalid', `${file}: last line is not '}'`);
  }
  return lines.slice(1, -1);
};

// accounts.lua rows — the retired file's writer shape. Unindented
// `{ id=…, contact=…, max_users=N, max_profiles=N },`; leading spaces
// are tolerated; field order and values are strict.
const ACCOUNT_ROW_RE =
  /^ *\{ id="([^"]*)", contact="([^"]*)", max_users=([0-9]+), max_profiles=([0-9]+) \},$/;

export const parseAccountRows = (text: string | null): AccountRow[] => {
  const rows: AccountRow[] = [];
  const seen = new Set<string>();
  const lines = middleLines(text, 'accounts.lua');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const n = i + 2;
    if (line.trim() === '') {
      continue;
    }
    const m = ACCOUNT_ROW_RE.exec(line);
    if (m === null) {
      throw new NxdError(
        'invalid',
        `accounts.lua: line ${n} is not a canonical row`,
      );
    }
    if (seen.has(m[1])) {
      throw new NxdError('invalid', `accounts.lua: line ${n}: duplicate id`);
    }
    seen.add(m[1]);
    rows.push({
      contact: luaSafe(m[2], 'accounts.lua', n),
      id: luaSafe(m[1], 'accounts.lua', n),
      maxProfiles: m[4],
      maxUsers: m[3],
    });
  }
  return rows;
};

export interface CtxFiles {
  caddyOvhEnv?: string;
  checkReset?: string;
  configEnv?: string;
  dnsdistDoh?: string;
  ovhDynhostEnv?: string;
  ratelimitStats?: string;
  safesearchLua?: string;
  stats?: Record<string, string>; // yyyymmdd → file content
}

export interface TestCtx {
  ctx: ServerContext;
  dir: string;
}

// ServerContext rooted at a fresh temp dir; stats files land in
// <dir>/stats as <ymd>.stats like /var/lib/nxd-stats.
export const makeCtx = (files: CtxFiles = {}, nowMs?: number): TestCtx => {
  const dir = mkdtempSync(join(tmpdir(), 'nxd-test-'));
  const statsDir = join(dir, 'stats');
  mkdirSync(statsDir, { recursive: true });
  for (const [ymd, content] of Object.entries(files.stats ?? {})) {
    writeFileSync(join(statsDir, `${ymd}.stats`), content);
  }
  const paths = {
    adminAuditDir: join(dir, 'admin-audit'),
    backupMountDir: join(dir, 'mnt-backup'),
    backupRecipient: join(dir, 'backup-recipient.txt'),
    backupRoot: join(dir, 'root'),
    binDir: join(dir, 'bin'),
    bundleDir: join(dir, 'bundle'),
    caddyAcmeDir: join(dir, 'caddy-acme'),
    caddyfile: join(dir, 'Caddyfile'),
    caddyLogDir: join(dir, 'caddy-log'),
    caddyOvhEnv: join(dir, 'caddy-ovh.env'),
    checkReset: join(dir, 'check-reset'),
    configEnv: join(dir, 'config.env'),
    dataDb: join(dir, 'data.sqlite'),
    debugDir: join(dir, 'debug'),
    deployLog: join(dir, 'nxd-deploy.log'),
    deployStateDir: join(dir, 'deploy-state'),
    dnsdistBundleVersion: join(dir, 'bundle.version'),
    dnsdistConf: join(dir, 'dnsdist.conf'),
    dnsdistDoh: join(dir, 'doh'),
    dnsdistTlsDir: join(dir, 'dnsdist-tls'),
    dnsdistUpstream: join(dir, 'upstream'),
    fileCheckPaths: [join(dir, 'fc')],
    listsDir: join(dir, 'lists'),
    listsSrcDir: join(dir, 'lists-src'),
    nxdPublicDir: join(dir, 'nxd-public'),
    nxdUpdatesDir: join(dir, 'nxd-updates'),
    ovhDynhostEnv: join(dir, 'ovh-dynhost.env'),
    ovhDynLog: join(dir, 'ovh-dyn.log'),
    profileRoot: join(dir, 'profile-root'),
    profileStateDir: join(dir, 'profile-state'),
    publicBuiltDir: join(dir, 'public-built'),
    publicFontsDir: join(dir, 'public-fonts'),
    publicIndex: join(dir, 'public-root/index.html'),
    publicPageTemplate: join(dir, 'public-page.template.html'),
    ratelimitStats: join(dir, 'ratelimit.stats'),
    rebootRequired: join(dir, 'reboot-required'),
    repoDir: join(dir, 'repo'),
    safesearchLua: join(dir, 'safesearch.lua'),
    sbinDir: join(dir, 'sbin'),
    statsDir,
    threatsDir: join(dir, 'threats'),
  };
  mkdirSync(paths.backupRoot, { recursive: true });
  mkdirSync(paths.debugDir, { recursive: true });
  mkdirSync(paths.fileCheckPaths[0], { recursive: true });
  mkdirSync(paths.profileRoot, { recursive: true });
  mkdirSync(paths.profileStateDir, { recursive: true });
  const write = (path: string, content: string | undefined) => {
    if (content !== undefined) {
      writeFileSync(path, content);
    }
  };
  write(paths.caddyOvhEnv, files.caddyOvhEnv);
  write(paths.checkReset, files.checkReset);
  write(paths.configEnv, files.configEnv);
  write(paths.dnsdistDoh, files.dnsdistDoh);
  write(paths.ovhDynhostEnv, files.ovhDynhostEnv);
  write(paths.ratelimitStats, files.ratelimitStats);
  write(paths.safesearchLua, files.safesearchLua);
  const ctx: ServerContext = { ...paths };
  if (nowMs !== undefined) {
    ctx.nowMs = nowMs;
  }
  return { ctx, dir };
};

export const makeIo = (
  tty = false,
): {
  err: string[];
  io: Io;
  out: string[];
} => {
  const out: string[] = [];
  const err: string[] = [];
  return {
    err,
    io: {
      err: { write: (c: string) => void err.push(c) },
      out: { write: (c: string) => void out.push(c) },
      tty,
    },
    out,
  };
};

export const stdoutText = (chunks: string[]): string => chunks.join('');
export const stderrText = (chunks: string[]): string => chunks.join('');

// Install calls outside the bundle dir — writeStore publishes the cdb
// bundle on every write now, so a test asserting "no install" filters
// out the bundle's own install steps
export const nonBundleInstalls = (
  calls: SpawnCall[],
  ctx: ServerContext,
): SpawnCall[] =>
  calls.filter(
    (c) =>
      c.argv[0] === bin.install &&
      !String(c.argv.at(-1)).startsWith(ctx.bundleDir),
  );

// A stdin stream for Io.in: the text arrives like piped input and the
// stream ends after it ('' = immediate EOF). isTTY marks it as a
// terminal so confirm() prints its prompt like bash read -p.
export const inText = (text: string, isTTY = false): Readable => {
  const s = Readable.from([text]);
  (s as { isTTY?: boolean }).isTTY = isTTY;
  return s;
};

// Fixture data shared by the entry tests — two accounts, four profiles,
// one stats-off row, limits on user/account/ip.
export const FIXTURE = {
  accountsLua: `return {
  { id="a1x", contact="a1x@example.com", max_users=5, max_profiles=20 },
  { id="b2y", contact="b2y@example.com", max_users=3, max_profiles=10 },
}
`,
  configEnv: 'DOMAIN=example.com\n',
  // Two accounts, four profiles, one stats-off row, limits on
  // user/account/ip — the store rows the deleted users.lua/limits.lua/
  // debug.lua fixtures carried (C2-2).
  debug: [{ epoch: '1893456000', user: 'a1x_liisa' }] satisfies DebugRow[],
  limits: [
    { key: 'a1x_liisa', value: '100' },
    { key: '@a1x', value: '500' },
    { key: '_ip', value: '50' },
    { key: 'b2y_anna', value: '0' },
  ] satisfies LimitRow[],
  profiles: [
    {
      acct: 'a1x',
      dl: 'd1',
      path: '/p1',
      profile: 'default',
      sni: 's1.example.com',
      statsOff: false,
      user: 'a1x_liisa',
    },
    {
      acct: 'a1x',
      dl: 'd2',
      path: '/p2',
      profile: 'kids',
      sni: 's2.example.com',
      statsOff: false,
      user: 'a1x_liisa',
    },
    {
      acct: 'a1x',
      dl: 'd3',
      path: '/p3',
      profile: 'default',
      sni: 's3.example.com',
      statsOff: true,
      user: 'a1x_matti',
    },
    {
      acct: 'b2y',
      dl: 'd4',
      path: '/p4',
      profile: 'default',
      sni: 's4.example.com',
      statsOff: false,
      user: 'b2y_anna',
    },
  ] satisfies ProfileRow[],
};

// dig +short handler (safesearch-update): answers are keyed
// "<target> <type>" (the last two argv words) → canned stdout lines;
// a missing key answers '' like an empty lookup.
export const digHandler = (answers: Record<string, string>): SpawnHandler => {
  return (argv) => ({ stdout: answers[`${argv.at(-2)} ${argv.at(-1)}`] ?? '' });
};

// A full-pass restore-test fixture: files.tgz + a zip in the outer root,
// every need_dir/need_file path and one cert leaf inside rootfs (shared by
// the core and command restore tests).
export const makeBackupFixture = (root: string, rootfs: string): void => {
  mkdirSync(root, { recursive: true });
  mkdirSync(rootfs, { recursive: true });
  writeFileSync(join(root, 'files.tgz'), 'tgz');
  mkdirSync(join(root, 'state'), { recursive: true });
  for (const f of ['packages.txt', 'versions.txt', 'hostname.txt', 'ufw.txt']) {
    writeFileSync(join(root, 'state', f), 'x');
  }
  // roadmap 2b1 — the store snapshot backup puts in state/;
  // default journal mode keeps it a clean single readOnly-openable file
  const dataDb = new DatabaseSync(join(root, 'state', 'data.sqlite'));
  dataDb.exec(STORE_SCHEMA);
  dataDb.close();
  for (const d of [
    'etc',
    'opt',
    'srv',
    'usr/local',
    'var/lib/caddy',
    'var/lib/admin-audit',
    'home/markus',
    'opt/nxd/dns/data',
    'etc/caddy',
    'etc/dnsdist',
    'etc/unbound',
    'etc/systemd/system',
    'etc/ufw',
    'etc/cron.d',
    'etc/ssh',
    'etc/NetworkManager/system-connections',
    'home/markus/configs',
    'home/markus/.ssh',
    'var/spool/cron/crontabs',
    'etc/apt/apt.conf.d/20auto-upgrades',
    'etc/apt/sources.list.d',
    'etc/apt/preferences.d',
    'etc/apt/keyrings',
    'etc/dnsdist/tls',
    'usr/local/bin',
    'usr/local/sbin',
    'srv/profile',
  ]) {
    mkdirSync(join(rootfs, d), { recursive: true });
  }
  for (const f of [
    'opt/nxd/dns/data/safesearch.lua',
    'opt/nxd/dns/backup-recipient.txt',
    'etc/caddy/Caddyfile',
    'etc/dnsdist/dnsdist.conf',
    'etc/ufw/before.rules',
    'etc/cron.d/nxd',
    'etc/resolv.conf',
    'var/spool/cron/crontabs/root',
  ]) {
    writeFileSync(join(rootfs, f), 'x');
  }
  mkdirSync(
    join(rootfs, 'var/lib/caddy/.local/share/caddy/certificates/ca1/leaf1'),
    { recursive: true },
  );
};

// ---------- shared command fixtures (S13a: users commands live in core/) ----------

// The pinned "now" behind fixtureCtx and tests that build ctxs directly.
export const FIXTURE_NOW = new Date(2026, 10, 14, 12, 0, 0).getTime();

// The default StoreRows for seedStore: the FIXTURE row arrays plus the
// accounts.lua text parsed (the file is retired, the store is the
// account source). Pass overrides for a custom content, e.g.
// fixtureRows({ accounts: parseAccountRows(tight) }).
export const fixtureRows = (over: Partial<StoreRows> = {}): StoreRows => {
  return {
    accounts: parseAccountRows(FIXTURE.accountsLua),
    debug: [...FIXTURE.debug],
    limits: [...FIXTURE.limits],
    profiles: [...FIXTURE.profiles],
    ...over,
  };
};

// Seeds ctx.dataDb with store rows — the post-import state every
// writeStore caller needs: limits.lua is DB-authoritative since
// roadmap 2(b2-1), so a publish renders the DB rows, not the file.
// The default set is fixtureRows(); pass rows for a custom content.
export const seedStore = (ctx: ServerContext, rows?: StoreRows): void => {
  const db = openStore(ctx.dataDb);
  try {
    replaceStoreRows(db, rows ?? fixtureRows());
  } finally {
    db.close();
  }
};

// Removes the store files seedStore/writeStore leave in the ctx dir —
// for tests that assert the database was NOT created.
export const dropStore = (ctx: ServerContext): void => {
  for (const suffix of ['', '-shm', '-wal']) {
    rmSync(`${ctx.dataDb}${suffix}`, { force: true });
  }
};

// Writes real cdb images into <bundleDir>/current — the same bytes
// publishBundle installs (a plain dir; readers don't need the `current`
// symlink). users.cdb/config.cdb default to the store's own generator
// output — the generator path, so fixtures can never disagree with
// what dnsdist will read; pass entries to hand-build any file.
export const seedBundle = (
  ctx: ServerContext,
  opts: {
    blocklist?: CdbEntry[];
    config?: CdbEntry[];
    users?: CdbEntry[];
  } = {},
): void => {
  const dir = join(ctx.bundleDir, 'current');
  mkdirSync(dir, { recursive: true });
  let users = opts.users;
  let config = opts.config;
  if (users === undefined || config === undefined) {
    const db = openStore(ctx.dataDb);
    try {
      users ??= usersCdbEntries(db).entries;
      config ??= configCdbEntries(ctx, db).entries;
    } finally {
      db.close();
    }
  }
  writeCdb(join(dir, 'users.cdb'), users);
  writeCdb(join(dir, 'blocklist.cdb'), opts.blocklist ?? []);
  writeCdb(join(dir, 'config.cdb'), config);
};

// Blocklist fixture entry in the shape seedBundle's blocklist option
// takes: wire-format key + the two-byte exact/below category mask.
export const blkEntry = (name: string, exact: number, below = 0): CdbEntry => ({
  key: wireName(name),
  value: encodeBlockValue(exact, below),
});

// The store's debug_expiries rows — the deleted debug.lua's content as
// data (debug-user/debug-log tests assert on these).
export const storeDebugRows = (
  ctx: ServerContext,
): { epoch: string; user: string }[] => {
  return readStore(ctx.dataDb, listDebugRows) ?? [];
};

// Inserts own-domain rows straight into the store — the CLI writers go
// through writeStore, tests seed the table directly.
export const ownRows = (ctx: ServerContext, rows: OwnDomainRow[]): void => {
  const db = openStore(ctx.dataDb);
  try {
    for (const r of rows) {
      insertOwnDomainRow(db, r);
    }
  } finally {
    db.close();
  }
};

// makeCtx preloaded with the FIXTURE env files at FIXTURE_NOW — the
// default ctx for the command tests. The store is seeded too: the
// writers are store-authoritative since roadmap 2 and every reader
// consumes it. Pass `rows` (a Partial<StoreRows>) to override any
// table — the deleted usersLua/limitsLua/debugLua fixture texts are
// row arrays now (FIXTURE.profiles & co, LIFE_PROFILES, PUB_PROFILES).
export const fixtureCtx = (
  extra: Parameters<typeof makeCtx>[0] & { rows?: Partial<StoreRows> } = {},
) => {
  const { rows: rowOver, ...files } = extra;
  const t = makeCtx({ configEnv: FIXTURE.configEnv, ...files }, FIXTURE_NOW);
  seedStore(t.ctx, fixtureRows(rowOver));
  // writeStore publishes the cdb bundle on every write — a runner-less
  // test needs real install/cp behaviour or the bundle publish spawns
  // the real /usr/bin/install (-g _dnsdist fails off-server)
  t.ctx.runner = makeRunner({
    [bin.cp]: cpHandler,
    [bin.install]: installHandler,
  }).runner;
  return t;
};

// A real PEM for the in-process certEnddate (X509Certificate) — the
// openssl x509 spawn is gone (S5a). Generated with
// `openssl req -x509 -newkey ec -days 365 -subj /CN=test.example.com`;
// its notAfter is X509_DATE.
export const TEST_CRT_PEM = `-----BEGIN CERTIFICATE-----
MIICGTCCAcACCQDpUz+Yjd0+AzAKBggqhkjOPQQDAjAbMRkwFwYDVQQDDBB0ZXN0
LmV4YW1wbGUuY29tMB4XDTI2MTExODIwMzEwNVoXDTI3MTExODIwMzEwNVowGzEZ
MBcGA1UEAwwQdGVzdC5leGFtcGxlLmNvbTCCAUswggEDBgcqhkjOPQIBMIH3AgEB
MCwGByqGSM49AQECIQD/////AAAAAQAAAAAAAAAAAAAAAP///////////////zBb
BCD/////AAAAAQAAAAAAAAAAAAAAAP///////////////AQgWsY12Ko6k+ez671V
dpiGvGUdBrDMU7D2O848PifSYEsDFQDEnTYIhucEk2pmeOETnSa3gZ9+kARBBGsX
0fLhLEJH+Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT+NC4v4af5uO5+tKfA+eFivO
M1drMV7Oy7ZAaDe/UfUCIQD/////AAAAAP//////////vOb6racXnoTzucrC/GMl
UQIBAQNCAASRTE5CN/CCZt6AQOo4r/GLVZtCfrPh8GK1YEt0dh+lFpzmztBQryOB
PdL8MxYj3nW0zP/uOGVeuhGgc240Bc4FMAoGCCqGSM49BAMCA0cAMEQCIF0h8rh1
ZNXGjeSMHRG5AhLYZ99kTFU01DdN7jfQFRCuAiAucNlpNZloKswfLgKylOhUdACj
jAZN2JBvsH/L37GSXA==
-----END CERTIFICATE-----
`;
export const X509_DATE = 'Nov 18 20:31:05 2027 GMT';

// Writes TEST_CRT_PEM where mobileconfig.ts's certEnddate reads it:
// <caddyAcmeDir>/<domain>/<domain>.crt (the Caddy ACME pair path).
export const seedAcmeCert = (ctx: ServerContext, domain = 'example.com') => {
  const dir = join(ctx.caddyAcmeDir, domain);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${domain}.crt`), TEST_CRT_PEM);
};

// openssl smime signs silently; install runs for real (the bundle
// publish on every writeStore needs it) unless the caller overrides
export const profileRunner = (installOverride?: SpawnHandler) => {
  return makeRunner({
    [bin.install]: installOverride ?? installHandler,
    [bin.openssl]: () => ({}),
  });
};

// Fixture accounts.lua text + a third account with no users — parse
// input for fixtureRows/seedStore (del-account tests); the live file is
// retired since roadmap 2 b2-2.
export const ACCTS_C3Z = FIXTURE.accountsLua.replace(
  '}\n',
  '  { id="c3z", contact="c3z@example.com", max_users=1, max_profiles=5 },\n}\n',
);

// Profile rows with p-<hex> download paths so the rm -rf guards pass —
// the deleted LIFE_USERS lua text as store rows.
export const LIFE_PROFILES: ProfileRow[] = [
  {
    acct: 'a1x',
    dl: 'p-1111111111111111',
    path: '/dns-old1',
    profile: 'default',
    sni: 'old1.example.com',
    statsOff: false,
    user: 'a1x_liisa',
  },
  {
    acct: 'a1x',
    dl: 'p-2222222222222222',
    path: '/dns-old2',
    profile: 'kids',
    sni: 'old2.example.com',
    statsOff: false,
    user: 'a1x_liisa',
  },
  {
    acct: 'a1x',
    dl: 'p-3333333333333333',
    path: '/dns-old3',
    profile: 'default',
    sni: 'old3.example.com',
    statsOff: true,
    user: 'a1x_matti',
  },
];

// smime silent (the x509 enddate read is in-process now — seedAcmeCert
// writes the PEM certEnddate parses). Random hexes are node:crypto
// randomBytes in the lifecycle code — no `openssl rand` to stub.
export const opensslSeq = (): SpawnHandler => {
  return () => ({});
};

// Lifecycle runner: real cp, install ok, openssl silent, dig canned
// answer (the Pi-hole fakes are gone since C2-1 — own-domain rows are
// store rows the tests assert directly). Returns the recorded spawn
// calls.
export const lifeRunner = (opts: { digOut?: string } = {}) => {
  const { calls, runner } = makeRunner({
    [bin.cp]: cpHandler,
    [bin.dig]: () => ({ stdout: opts.digOut ?? '192.0.2.1\n' }),
    [bin.install]: installHandler,
    [bin.openssl]: opensslSeq(),
  });
  return { calls, runner };
};

// The public-page fixture shared by the core and command tests (step
// 5b-2): nxd_public rows covering default+kids only, a fonts dir with one
// .woff2 and the @@TABS@@/@@CARDS@@ template.
export const PUB_PROFILES: ProfileRow[] = [
  {
    acct: 'pub',
    dl: 'd1',
    path: '/d1',
    profile: 'default',
    sni: 's1.example.com',
    statsOff: false,
    user: 'nxd_public',
  },
  {
    acct: 'pub',
    dl: 'd2',
    path: '/d2',
    profile: 'kids',
    sni: 's2.example.com',
    statsOff: false,
    user: 'nxd_public',
  },
];

export const pubCtx = (): TestCtx => {
  const t = fixtureCtx({ rows: { profiles: PUB_PROFILES } });
  mkdirSync(t.ctx.publicFontsDir, { recursive: true });
  writeFileSync(join(t.ctx.publicFontsDir, 'f.woff2'), 'font');
  writeFileSync(
    t.ctx.publicPageTemplate,
    'HEAD\n<nav>@@TABS@@</nav>\n<main>@@CARDS@@</main>\nTAIL\n',
  );
  return t;
};

export const noSleep = async () => {};
export const doh200 = (): Promise<number> => Promise.resolve(200);

export { bin };
