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
  (await capture(['date', format])).stdout.trim();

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
    const r = await capture(['crontab', '-l', '-u', u]);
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
    const ls = await capture(['ls', '-l', f]);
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
  const pack = spawn('tar', ['cf', '-', ...args], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const unpack = spawn('tar', ['xf', '-', '-C', filesDir], {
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
    await run(stateDir, 'date.txt', ['date', '-Is']);
    await run(stateDir, 'uptime.txt', ['uptime']);
    await run(stateDir, 'who.txt', ['who', '-a']);
    await run(stateDir, 'w.txt', ['w']);
    await run(stateDir, 'last.txt', ['last', '-F', '-n', '100']);
    await run(stateDir, 'lastb.txt', ['lastb', '-F', '-n', '100']);
    await run(stateDir, 'ps.txt', ['ps', 'auxwwf']);
    await run(stateDir, 'ss.txt', ['ss', '-tupanw']);
    await run(stateDir, 'ip-addr.txt', ['ip', 'addr']);
    await run(stateDir, 'ip-route.txt', ['ip', 'route']);
    await run(stateDir, 'ip-neigh.txt', ['ip', 'neigh']);
    await run(stateDir, 'ufw.txt', ['ufw', 'status', 'verbose']);
    await run(stateDir, 'iptables.txt', ['iptables-save']);
    await run(stateDir, 'ip6tables.txt', ['ip6tables-save']);
    await run(stateDir, 'nft.txt', ['nft', 'list', 'ruleset']);
    await run(stateDir, 'services.txt', [
      'systemctl',
      'list-units',
      '--type=service',
      '--all',
      '--no-pager',
    ]);
    await run(stateDir, 'timers.txt', [
      'systemctl',
      'list-timers',
      '--all',
      '--no-pager',
    ]);
    await run(stateDir, 'unit-files.txt', [
      'systemctl',
      'list-unit-files',
      '--no-pager',
    ]);
    await run(stateDir, 'lsmod.txt', ['lsmod']);
    await run(stateDir, 'mount.txt', ['mount']);
    await run(stateDir, 'df.txt', ['df', '-h']);
    await run(stateDir, 'tmp.txt', [
      'ls',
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
    await run(stateDir, 'sudo-users.txt', ['getent', 'group', 'sudo']);

    log(
      'checking installed packages against their checksums (takes a few minutes)...',
    );
    await run(stateDir, 'dpkg-verify.txt', ['dpkg', '--verify']);
    await run(stateDir, 'packages.txt', ['dpkg', '-l']);
    await run(stateDir, 'apt-history.txt', ['cat', '/var/log/apt/history.log']);

    log('listing files changed in the last 7 days...');
    await run(stateDir, 'recent-files.txt', [
      'find',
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
      'find',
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
      'journalctl',
      '--since',
      '-3 days',
      '-o',
      'short-iso',
      '--no-pager',
    ]);
    await run(stateDir, 'kernel-log.txt', [
      'journalctl',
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
      'find',
      ['.', '-type', 'f', '-exec', 'sha256sum', '{}', '+'],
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
      spawn('tar', ['czf', '-', '-C', w, name], {
        stdio: ['ignore', outFd, 'inherit'],
      }),
    );
    closeSync(outFd);
    try {
      const sha = await capture(['sha256sum', out]);
      writeFileSync(`${out}.sha256`, sha.stdout.replace('  /dev/shm/', '  '), {
        flag: 'wx',
      });
    } catch (err) {
      // a pre-existing .sha256 must not orphan the fresh .tgz and have
      // every later retry trip on the orphan — the conflict stays the error
      rmSync(out, { force: true });
      throw err;
    }
    const user = process.env.SUDO_USER || 'root';
    await waitClose(
      spawn('chown', [`${user}:`, out, `${out}.sha256`], {
        stdio: 'inherit',
      }),
    );
    await waitClose(
      spawn('chmod', ['600', out, `${out}.sha256`], { stdio: 'inherit' }),
    );
    const size = (await capture(['du', '-h', out])).stdout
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
