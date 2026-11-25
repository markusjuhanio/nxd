#!/usr/bin/env node
// collect-evidence.mts — port of collect-evidence: evidence collection
// after a suspected break-in, without changing anything being examined.
// Run a copy from the Mac, not the server's own copy (an intruder may have
// changed it):
//   scp collect-evidence.mts mini:/tmp/  &&  ssh -t mini sudo node /tmp/collect-evidence.mts
// Writes /dev/shm/evidence-<host>-<time>.tgz (RAM, owned by the sudo user,
// 600) and a .sha256 next to it. The package holds secrets (/etc,
// /opt/nxd/dns/data): keep it encrypted, never share.
// Standalone by design (ts-core Q18): only node: builtins — the run
// copy lives in /tmp and the server's repo copy cannot be trusted, so
// nothing from core/ may be imported.
import type { ChildProcess } from 'node:child_process';

import { spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { hostname } from 'node:os';

// tool paths pinned absolute (scan F3): the run premise is a possibly-
// compromised server, so PATH resolution is untrusted — a planted binary
// would run as root or forge the evidence. Values owner-verified on mini
// 2026-11-25 (`command -v`/`ls`); they copy the same Debian merged-/usr
// locations core/runtime/bin.ts holds (Repo checklist coupling — this
// file cannot import it, standalone). lastb is absent on mini; a missing
// binary resolves to an empty capture like a PATH miss did.
const BIN = {
  cat: '/usr/bin/cat',
  chmod: '/usr/bin/chmod',
  chown: '/usr/bin/chown',
  crontab: '/usr/bin/crontab',
  date: '/usr/bin/date',
  df: '/usr/bin/df',
  dpkg: '/usr/bin/dpkg',
  du: '/usr/bin/du',
  find: '/usr/bin/find',
  getent: '/usr/bin/getent',
  ip: '/usr/bin/ip',
  ip6tablesSave: '/usr/sbin/ip6tables-save',
  iptablesSave: '/usr/sbin/iptables-save',
  journalctl: '/usr/bin/journalctl',
  last: '/usr/bin/last',
  lastb: '/usr/bin/lastb',
  ls: '/usr/bin/ls',
  lsmod: '/usr/bin/lsmod',
  mount: '/usr/bin/mount',
  nft: '/usr/sbin/nft',
  ps: '/usr/bin/ps',
  sha256sum: '/usr/bin/sha256sum',
  ss: '/usr/bin/ss',
  systemctl: '/usr/bin/systemctl',
  tar: '/usr/bin/tar',
  ufw: '/usr/sbin/ufw',
  uptime: '/usr/bin/uptime',
  w: '/usr/bin/w',
  who: '/usr/bin/who',
} as const;

// root only, private umask; cli.ts:151-155 error
// convention (message on stderr, exit 1)
if (process.getuid?.() !== 0) {
  console.error(`run as root: sudo node ${process.argv[1]}`);
  process.exit(1);
}
process.umask(0o077);

// log lines go to stderr like bash `echo "$*" >&2`
const log = (msg: string): void => {
  console.error(msg);
};

interface Capture {
  code: number | null;
  stderr: string;
  stdout: string;
}

// run() never stops on a command's failure: any
// exit code, signal or missing binary resolves here, output stays captured
const capture = (argv: string[]): Promise<Capture> =>
  new Promise((resolve) => {
    const child = spawn(argv[0], argv.slice(1), {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => {
      out.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      err.push(chunk);
    });
    child.on('error', () => {
      resolve({ code: null, stderr: '', stdout: '' });
    });
    child.on('close', (code) => {
      resolve({
        code,
        stderr: Buffer.concat(err).toString('utf8'),
        stdout: Buffer.concat(out).toString('utf8'),
      });
    });
  });

const waitClose = (child: ChildProcess): Promise<void> =>
  new Promise((resolve) => {
    child.on('error', () => {
      resolve();
    });
    child.on('close', () => {
      resolve();
    });
  });

// `date` keeps the exact GNU formats the bash version printed ($() parity:
// trailing newlines stripped by trim)
const dateOut = async (format: string): Promise<string> =>
  (await capture([BIN.date, format])).stdout.trim();

// `# <argv>` + `# <date -Is>` headers, then the
// command's stdout+stderr into state/<file>; one shared fd is bash
// `> file 2>&1` (interleaved, streamed — no output cap)
const run = async (
  stateDir: string,
  file: string,
  argv: string[],
): Promise<void> => {
  const path = `${stateDir}/${file}`;
  const fd = openSync(path, 'w');
  try {
    writeSync(fd, `# ${argv.join(' ')}\n`);
    writeSync(fd, `# ${await dateOut('-Is')}\n`);
    const child = spawn(argv[0], argv.slice(1), {
      stdio: ['ignore', fd, fd],
    });
    await new Promise<void>((resolve) => {
      child.on('error', (err) => {
        try {
          writeSync(fd, `${err.message}\n`);
        } catch {
          // state file already closed — nothing more to record
        }
        resolve();
      });
      child.on('close', () => {
        resolve();
      });
    });
  } finally {
    closeSync(fd);
  }
};

// same two `#` header lines for the built-in collectors; collect() runs
// after the timestamp like the bash command substitution did
const writeState = async (
  stateDir: string,
  file: string,
  label: string,
  collect: () => Promise<string> | string,
): Promise<void> => {
  const path = `${stateDir}/${file}`;
  const fd = openSync(path, 'w');
  try {
    writeSync(fd, `# ${label}\n# ${await dateOut('-Is')}\n`);
    writeSync(fd, await collect());
  } finally {
    closeSync(fd);
  }
};

// /proc/[0-9]*/exe readlinks; "(deleted)" marks a
// removed-but-running program. Glob sort = lexical, same as bash.
const procExe = (): string => {
  let out = '';
  const pids = readdirSync('/proc')
    .filter((n) => /^[0-9]/.test(n))
    .sort();
  for (const pid of pids) {
    let link = '';
    try {
      link = readlinkSync(`/proc/${pid}/exe`);
    } catch {
      // kernel thread or exited process — bash printed an empty field
    }
    out += `${pid} ${link}\n`;
  }
  return out;
};

// `crontab -l -u` per /etc/passwd user, printed
// only on exit 0; $( ) strips trailing newlines before printf's \n
const crontabs = async (): Promise<string> => {
  let users: string[] = [];
  try {
    users = readFileSync('/etc/passwd', 'utf8')
      .split('\n')
      .map((line) => line.split(':')[0])
      .filter((u) => u !== '');
  } catch {
    // unreadable passwd — bash's cut produced an empty list the same way
  }
  let out = '';
  for (const u of users) {
    const r = await capture([BIN.crontab, '-l', '-u', u]);
    if (r.code === 0) {
      out += `== ${u}\n${r.stdout.replace(/\n+$/, '')}\n`;
    }
  }
  return out;
};

// /home/* glob entries: sorted, dot entries skipped (bash glob never
// matches them), missing /home = empty list
const homeEntries = (): string[] => {
  if (!existsSync('/home')) {
    return [];
  }
  return readdirSync('/home')
    .filter((n) => !n.startsWith('.'))
    .sort();
};

// /root/.ssh/authorized_keys first, then each
// existing /home/<u>/.ssh/authorized_keys (== file, ls -l, cat)
const authorizedKeys = async (): Promise<string> => {
  const files = ['/root/.ssh/authorized_keys'];
  for (const h of homeEntries()) {
    files.push(`/home/${h}/.ssh/authorized_keys`);
  }
  let out = '';
  for (const f of files) {
    if (!existsSync(f)) {
      continue;
    }
    out += `== ${f}\n`;
    const ls = await capture([BIN.ls, '-l', f]);
    out += `${ls.stdout}${ls.stderr}`;
    try {
      out += readFileSync(f, 'utf8'); // cat
    } catch (err) {
      out += `${err instanceof Error ? err.message : String(err)}\n`;
    }
  }
  return out;
};

// `tar cf - … | tar xf - -C files` per entry
// stderr ignored on both sides and exit codes ignored (bash had no set -e)
const pipeTar = async (args: string[], filesDir: string): Promise<void> => {
  const pack = spawn(BIN.tar, ['cf', '-', ...args], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const unpack = spawn(BIN.tar, ['xf', '-', '-C', filesDir], {
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  pack.on('error', () => {
    // a spawn failure must not leave tar xf waiting on stdin forever
    unpack.stdin.destroy();
  });
  unpack.on('error', () => {
    pack.stdout.destroy();
  });
  unpack.on('close', () => {
    // tar xf gone (early exit included) — close tar cf's stdout so it dies
    // like bash's SIGPIPE instead of blocking on a readerless pipe
    pack.stdout.destroy();
  });
  // an early tar xf exit gives EPIPE on the pipe — bash let tar cf die of
  // SIGPIPE and continued to the next dir; swallow it the same way
  const ignoreStreamError = (): void => {
    // stream 'error' events carry no information we act on
  };
  pack.stdout.on('error', ignoreStreamError);
  unpack.stdin.on('error', ignoreStreamError);
  pack.stdout.pipe(unpack.stdin);
  await Promise.all([waitClose(pack), waitClose(unpack)]);
};

const main = async (): Promise<void> => {
  // name, temp dir, cleanup on every exit
  const name = `evidence-${hostname()}-${await dateOut('+%Y%m%d-%H%M%S')}`;
  const w = mkdtempSync('/dev/shm/.ev.');
  const e = `${w}/${name}`;
  const stateDir = `${e}/state`;
  const filesDir = `${e}/files`;
  const cleanup = (): void => {
    rmSync(w, { force: true, recursive: true });
  };
  // trap 'rm -rf "$W"' EXIT incl. signals — signals.ts parity
  // inlined: cleanup once, exit 128+signo
  process.on('SIGHUP', () => {
    cleanup();
    process.exit(129);
  });
  process.on('SIGINT', () => {
    cleanup();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(143);
  });
  try {
    mkdirSync(stateDir, { recursive: true });
    mkdirSync(filesDir, { recursive: true });
    log('collecting volatile state first (it is lost on shutdown)...');
    await run(stateDir, 'date.txt', [BIN.date, '-Is']);
    await run(stateDir, 'uptime.txt', [BIN.uptime]);
    await run(stateDir, 'who.txt', [BIN.who, '-a']);
    await run(stateDir, 'w.txt', [BIN.w]);
    await run(stateDir, 'last.txt', [BIN.last, '-F', '-n', '100']);
    await run(stateDir, 'lastb.txt', [BIN.lastb, '-F', '-n', '100']);
    await run(stateDir, 'ps.txt', [BIN.ps, 'auxwwf']);
    await run(stateDir, 'ss.txt', [BIN.ss, '-tupanw']);
    await run(stateDir, 'ip-addr.txt', [BIN.ip, 'addr']);
    await run(stateDir, 'ip-route.txt', [BIN.ip, 'route']);
    await run(stateDir, 'ip-neigh.txt', [BIN.ip, 'neigh']);
    await run(stateDir, 'ufw.txt', [BIN.ufw, 'status', 'verbose']);
    await run(stateDir, 'iptables.txt', [BIN.iptablesSave]);
    await run(stateDir, 'ip6tables.txt', [BIN.ip6tablesSave]);
    await run(stateDir, 'nft.txt', [BIN.nft, 'list', 'ruleset']);
    await run(stateDir, 'services.txt', [
      BIN.systemctl,
      'list-units',
      '--type=service',
      '--all',
      '--no-pager',
    ]);
    await run(stateDir, 'timers.txt', [
      BIN.systemctl,
      'list-timers',
      '--all',
      '--no-pager',
    ]);
    await run(stateDir, 'unit-files.txt', [
      BIN.systemctl,
      'list-unit-files',
      '--no-pager',
    ]);
    await run(stateDir, 'lsmod.txt', [BIN.lsmod]);
    await run(stateDir, 'mount.txt', [BIN.mount]);
    await run(stateDir, 'df.txt', [BIN.df, '-h']);
    await run(stateDir, 'tmp.txt', [
      BIN.ls,
      '-laR',
      '/tmp',
      '/var/tmp',
      '/dev/shm',
    ]);
    // open files of running processes: deleted-but-running programs show
    // as "(deleted)"
    await writeState(
      stateDir,
      'proc-exe.txt',
      '/proc/[0-9]*/exe readlink',
      procExe,
    );
    await writeState(
      stateDir,
      'crontabs.txt',
      'crontab -l -u per /etc/passwd user',
      crontabs,
    );
    await writeState(
      stateDir,
      'authorized-keys.txt',
      'authorized_keys under /root and /home/*',
      authorizedKeys,
    );
    await run(stateDir, 'sudo-users.txt', [BIN.getent, 'group', 'sudo']);

    log(
      'checking installed packages against their checksums (takes a few minutes)...',
    );
    await run(stateDir, 'dpkg-verify.txt', [BIN.dpkg, '--verify']);
    await run(stateDir, 'packages.txt', [BIN.dpkg, '-l']);
    await run(stateDir, 'apt-history.txt', [
      BIN.cat,
      '/var/log/apt/history.log',
    ]);

    log('listing files changed in the last 7 days...');
    await run(stateDir, 'recent-files.txt', [
      BIN.find,
      '/etc',
      '/usr',
      '/opt',
      '/root',
      '/home',
      '/var/lib',
      '/var/spool',
      '/srv',
      '-xdev',
      '-type',
      'f',
      '-newermt',
      '7 days ago',
      '-not',
      '-path',
      '/var/lib/nxd-stats/*',
      '-printf',
      '%TY-%Tm-%Td %TH:%TM %u:%g %m %s %p\\n',
    ]);
    await run(stateDir, 'suid-files.txt', [
      BIN.find,
      '/',
      '-xdev',
      '-type',
      'f',
      '(',
      '-perm',
      '-4000',
      '-o',
      '-perm',
      '-2000',
      ')',
      '-printf',
      '%TY-%Tm-%Td %u:%g %m %p\\n',
    ]);

    log('copying logs and configuration...');
    await run(stateDir, 'journal.txt', [
      BIN.journalctl,
      '--since',
      '-3 days',
      '-o',
      'short-iso',
      '--no-pager',
    ]);
    await run(stateDir, 'kernel-log.txt', [
      BIN.journalctl,
      '_TRANSPORT=kernel',
      '--since',
      '-3 days',
      '-o',
      'short-iso',
      '--no-pager',
    ]);
    for (const d of [
      '/var/lib/admin-audit',
      '/var/log',
      '/etc',
      '/opt/nxd',
      '/root/.ssh',
      '/srv',
    ]) {
      if (existsSync(d)) {
        await pipeTar(['--ignore-failed-read', d], filesDir);
      }
    }
    for (const h of homeEntries()) {
      const sshDir = `/home/${h}/.ssh`;
      try {
        if (!statSync(sshDir).isDirectory()) {
          continue;
        }
      } catch {
        continue;
      }
      // .bash_history may not exist — GNU tar warns and still archives .ssh
      await pipeTar([sshDir, `/home/${h}/.bash_history`], filesDir);
    }
    if (existsSync('/root/.bash_history')) {
      await pipeTar(['/root/.bash_history'], filesDir);
    }

    log('packing...');
    // MANIFEST.sha256 over every collected file
    const manifestFd = openSync(`${e}/MANIFEST.sha256`, 'w');
    const manifest = spawn(
      BIN.find,
      ['.', '-type', 'f', '-exec', BIN.sha256sum, '{}', '+'],
      { cwd: e, stdio: ['ignore', manifestFd, 'inherit'] },
    );
    await waitClose(manifest);
    closeSync(manifestFd);

    // 'wx' — the /dev/shm name is predictable, so a planted symlink or
    // an existing file fails the run instead of being followed/written
    // over. tar writes the archive to stdout, redirected into the fd.
    const out = `/dev/shm/${name}.tgz`;
    const outFd = openSync(out, 'wx', 0o600);
    await waitClose(
      spawn(BIN.tar, ['czf', '-', '-C', w, name], {
        stdio: ['ignore', outFd, 'inherit'],
      }),
    );
    closeSync(outFd);
    try {
      const sha = await capture([BIN.sha256sum, out]);
      writeFileSync(`${out}.sha256`, sha.stdout.replace('  /dev/shm/', '  '), {
        flag: 'wx',
      });
    } catch (err) {
      // a pre-existing .sha256 must not orphan the fresh .tgz and have
      // every later retry trip on the orphan — the conflict stays the error
      rmSync(out, { force: true });
      throw err;
    }
    // SUDO_USER is environment input: a `-`-leading or otherwise odd
    // value would parse as a flag — shape-check it and `--`-guard the
    // operands anyway (scan F3)
    const sudoUser = process.env.SUDO_USER ?? '';
    const user = /^[a-z_][a-z0-9_-]*$/.test(sudoUser) ? sudoUser : 'root';
    await waitClose(
      spawn(BIN.chown, ['--', `${user}:`, out, `${out}.sha256`], {
        stdio: 'inherit',
      }),
    );
    await waitClose(
      spawn(BIN.chmod, ['600', out, `${out}.sha256`], { stdio: 'inherit' }),
    );
    const size = (await capture([BIN.du, '-h', out])).stdout
      .trim()
      .split(/\s+/)[0];
    log(
      `done: ${out} (${size}). copy it to the Mac, compare the .sha256, then delete it from /dev/shm.`,
    );
  } finally {
    cleanup();
  }
};

try {
  await main();
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}
