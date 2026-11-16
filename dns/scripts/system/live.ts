#!/usr/bin/env node
// live.ts — real-time view of DoH, DoT, VPN, web, firewall and
// rate-limit events (ports live.sh + live-sec.inc, no set -e). Seven
// sources run as stream() children with the awk line-parsers ported to
// JS; the two polls become intervals. Ctrl-C kills everything like the
// bash trap — stream()'s killOnExit hooks cover process exit/signals.
import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';
import type { StreamHandle } from '../../../core/runtime/exec.ts';

import { makeIpTagger } from '../../../core/checks/iptag.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { run, stream } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { dohTokens } from '../../../core/users/users.ts';

const ESC = '\u001b';

// Per-stream line serialization: awk's `tag ip | getline` blocks the whole
// pipeline, so a slow PTR lookup must not let later lines print first.
const serialized = (
  fn: (line: string) => Promise<void>,
): ((line: string) => void) => {
  let tail = Promise.resolve();
  return (line) => {
    tail = tail.then(() => fn(line));
  };
};

// awk's f(): match the pattern, strip the '"key":'/'"' wrapper.
const field = (re: RegExp, s: string): string => {
  const m = re.exec(s);
  if (m === null) {
    return '';
  }
  return m[0].replace(/^"[a-z_]+":"?/, '').replace(/"$/, '');
};

// journalctl -o short: "Nov 16 12:34:56 host daemon: …" — $3 is the time.
const syslogTime = (line: string): string => {
  return line.trim().split(/\s+/)[2] ?? '';
};

// strftime %H:%M:%S of epoch seconds (local time like date).
const hms = (sec: number): string => {
  const d = new Date(sec * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

const nowHms = (): string => hms(Date.now() / 1000);

// the ratelimit.stats "key=value" rows: v is the rest after the first '='
// (IFS='=' read -r k v).
const rlEntries = (text: string): [string, string][] => {
  const rows: [string, string][] = [];
  for (const line of text.split('\n')) {
    if (line === '') {
      continue;
    }
    const i = line.indexOf('=');
    rows.push(i < 0 ? [line, ''] : [line.slice(0, i), line.slice(i + 1)]);
  }
  return rows;
};

export const main = async (
  ctx: ServerContext,
  args: string[],
  io: Io,
): Promise<number> => {
  // live.sh:4-5 — [0-9]+ >= 5 or the usage line
  const iv = args.length === 0 || args[0] === '' ? '30' : args[0];
  if (!/^[0-9]+$/.test(iv) || Number(iv) < 5) {
    io.out.write('usage: live [seconds, min 5]\n');
    return 1;
  }
  const ivSec = Number(iv);
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const dohre = new RegExp(dohTokens(usersText).join('|'));
  const tagger = await makeIpTagger(ctx);
  const print = (line: string) => {
    io.out.write(`${line}\n`);
  };

  // live.sh:10-11 — clear the screen, then the header
  await run([bin.clear], {
    allowFail: true,
    runner: ctx.runner,
    stdout: 'inherit',
  });
  print(
    `live: DoH per ${iv} s, DoT, SSH, SUDO, FILE, VPN, WEB, FW, OUT, LIMIT · ctrl-c to quit`,
  );

  const handles: StreamHandle[] = [];
  const opts = { runner: ctx.runner, stderr: 'ignore' as const }; // 2>/dev/null

  // live.sh:14-33 — access.log: DoH bucketed per interval, the rest as WEB
  let dohBucket = -1; // awk st: "" until the first DoH line sets it
  let dohCount = 0;
  handles.push(
    stream([bin.tail, '-n0', '-F', `${ctx.caddyLogDir}/access.log`], {
      ...opts,
      onLine: serialized(async (line) => {
        const ts = Number(field(/"ts":[0-9]+/, line));
        if (dohre.test(line)) {
          const b = Math.floor(ts / ivSec);
          if (dohBucket === -1) {
            dohBucket = b;
          }
          if (b > dohBucket) {
            print(
              `${hms(dohBucket * ivSec + ivSec)}  ${ESC}[2mDoH   ${dohCount} req/${ivSec}s${ESC}[0m`,
            );
            dohBucket = b;
            dohCount = 0;
          }
          dohCount++;
          return;
        }
        const ip = field(/"remote_ip":"[^"]+"/, line);
        const code = field(/"status":[0-9]+/, line);
        const meth = field(/"method":"[A-Z]+"/, line);
        let uri = field(/"uri":"[^"]*"/, line);
        uri = uri.replace(/\/p-[A-Za-z0-9_-]+/g, '/p-***');
        if (uri.length > 28) {
          uri = `${uri.slice(0, 27)}~`;
        }
        const col = /^[45]/.test(code)
          ? `${ESC}[33m`
          : Number(code) === 0
            ? `${ESC}[2m`
            : `${ESC}[32m`;
        const tg = await tagger.tag(ip);
        print(
          `${hms(ts)}  ${col}WEB   ${code} ${meth} ${uri} · ${ip} · ${tg}${ESC}[0m`,
        );
      }),
    }),
  );

  // live.sh:36-42 — FW: dropped packets from the kernel log
  handles.push(
    stream([bin.journalctl, '-k', '-f', '-n0', '--no-pager', '-o', 'short'], {
      ...opts,
      onLine: serialized(async (line) => {
        if (!line.includes('UFW BLOCK')) {
          return;
        }
        if (/DST=(224|239|255)\./.test(line)) {
          return;
        }
        let src = '';
        let dpt = '';
        let pr = '';
        let syn = false;
        for (const f of line.split(/\s+/)) {
          if (f.startsWith('SRC=')) {
            src = f.slice(4);
          }
          if (f.startsWith('DPT=')) {
            dpt = f.slice(4);
          }
          if (f.startsWith('PROTO=')) {
            pr = f.slice(6);
          }
          if (f === 'SYN') {
            syn = true;
          }
        }
        const dp = Number(dpt);
        if ((dp === 80 || dp === 443 || dp === 853) && !syn) {
          return;
        }
        const t = /^[0-9.]+$/.test(src) ? await tagger.tag(src) : '-';
        print(
          `${syslogTime(line)}  ${ESC}[31mFW    ${src} -> ${dpt === '' ? '-' : `:${dpt}`} ${pr} · ${t}${ESC}[0m`,
        );
      }),
    }),
  );

  // live.sh:59-65 — DoT: UFW ALLOW DPT=853 remembered, DOT-REAL confirms
  let dotLast = '';
  handles.push(
    stream([bin.journalctl, '-k', '-f', '-n0', '--no-pager', '-o', 'short'], {
      ...opts,
      onLine: serialized(async (line) => {
        if (!/DOT-REAL|UFW ALLOW.* DPT=853 /.test(line)) {
          return;
        }
        if (/UFW ALLOW/.test(line)) {
          // live.sh:62 — last ^SRC= field wins
          let src = '';
          for (const f of line.split(/\s+/)) {
            if (f.startsWith('SRC=')) {
              src = f.slice(4);
            }
          }
          dotLast = src;
          return;
        }
        const ip = dotLast === '' ? 'local' : dotLast;
        dotLast = '';
        const t = /^[0-9.]+$/.test(ip) ? await tagger.tag(ip) : '-';
        print(
          `${syslogTime(line)}  ${ESC}[36mDoT   conn · ${ip} · ${t}${ESC}[0m`,
        );
      }),
    }),
  );

  // live-sec.inc:2-25 — SSH logins and sudo commands
  handles.push(
    stream(
      [
        bin.journalctl,
        '-f',
        '-n0',
        '--no-pager',
        '-o',
        'short',
        '-t',
        'sshd-session',
        '-t',
        'sshd',
        '-t',
        'sudo',
      ],
      {
        ...opts,
        onLine: serialized(async (line) => {
          if (/sudo/.test(line)) {
            const u = line.trim().split(/\s+/)[5] ?? '';
            if (/incorrect password attempt/.test(line)) {
              print(
                `${syslogTime(line)}  ${ESC}[31mSUDO  wrong password · ${u}${ESC}[0m`,
              );
              return;
            }
            const cm = /COMMAND=.*/.exec(line);
            if (cm === null) {
              return;
            }
            let c = cm[0].slice(8);
            if (/live\.(sh|ts)/.test(c)) {
              return;
            }
            c = c.replace(/^\/[^ ]*\//, '');
            if (c.length > 36) {
              c = `${c.slice(0, 35)}~`;
            }
            print(`${syslogTime(line)}  ${ESC}[33mSUDO  ${u} · ${c}${ESC}[0m`);
            return;
          }
          let u = '';
          let ip = '';
          const f = line.split(/\s+/);
          for (let i = 0; i < f.length; i++) {
            if (f[i] === 'from') {
              ip = f[i + 1] ?? '';
            }
            if (f[i] === 'for') {
              u = f[i + 1] ?? '';
              if (u === 'invalid') {
                u = f[i + 3] ?? '';
              }
            }
            if (f[i] === 'user' && f[i - 1] === 'Invalid') {
              u = f[i + 1] ?? '';
            }
          }
          let col: string;
          let lab: string;
          if (/Accepted /.test(line)) {
            col = `${ESC}[33m`;
            lab = 'login';
          } else if (
            /Invalid user /.test(line) ||
            (/Failed /.test(line) && !/invalid user/.test(line))
          ) {
            col = `${ESC}[31m`;
            lab = 'failed';
          } else {
            return;
          }
          const t = /^[0-9.]+$/.test(ip) ? await tagger.tag(ip) : '-';
          print(
            `${syslogTime(line)}  ${col}SSH   ${lab} · ${u} · ${ip} · ${t}${ESC}[0m`,
          );
        }),
      },
    ),
  );

  // live-sec.inc:27-30 — file changes from the admin-audit log
  handles.push(
    stream([bin.tail, '-n0', '-F', `${ctx.adminAuditDir}/files.log`], {
      ...opts,
      onLine: (line) => {
        // live-sec.inc:28 — substr($1,12,8) and $0 after the first space
        const t = (line.trim().split(/\s+/)[0] ?? '').slice(11, 19);
        const sp = line.indexOf(' ');
        let r = sp < 0 ? line : line.slice(sp + 1);
        if (r.length > 36) {
          r = `${r.slice(0, 35)}~`;
        }
        print(`${t}  ${ESC}[31mFILE  changed · ${r}${ESC}[0m`);
      },
    }),
  );

  // live-sec.inc:32-35 — outbound DNS blocked by the firewall
  handles.push(
    stream([bin.journalctl, '-k', '-f', '-n0', '--no-pager', '-o', 'short'], {
      ...opts,
      onLine: (line) => {
        if (!line.includes('DNSDIST-OUT')) {
          return;
        }
        // live-sec.inc:33-34 — $i ~ /^DST=/ and /^DPT=/ per field
        let d = '';
        let p = '';
        for (const f of line.split(/\s+/)) {
          if (f.startsWith('DST=')) {
            d = f.slice(4);
          }
          if (f.startsWith('DPT=')) {
            p = f.slice(4);
          }
        }
        print(
          `${syslogTime(line)}  ${ESC}[31mOUT   dnsdist · ${d}:${p} blocked${ESC}[0m`,
        );
      },
    }),
  );

  // live.sh:45-55 — LIMIT: ratelimit.stats deltas every 2 s
  const lp = new Map<string, number>();
  for (const [k, v] of rlEntries(readIfExists(ctx.ratelimitStats) ?? '')) {
    if (/^[0-9]+$/.test(v)) {
      lp.set(k, Number(v));
    }
  }
  const limitTimer = setInterval(() => {
    const text = readIfExists(ctx.ratelimitStats);
    if (text === null) {
      return; // [ -r "$STATS" ] || continue
    }
    for (const [k, v] of rlEntries(text)) {
      if (!/^[0-9]+$/.test(v)) {
        continue;
      }
      const d = Number(v) - (lp.get(k) ?? 0);
      if (d > 0) {
        print(`${nowHms()}  ${ESC}[35mLIMIT +${d} refused · ${k}${ESC}[0m`);
      }
      lp.set(k, Number(v));
    }
  }, 2000);
  limitTimer.unref();

  // live.sh:68-78 — VPN: new WireGuard handshakes every 5 s
  const wgShow = async (what: string): Promise<string> => {
    try {
      return (
        await run([bin.wg, 'show', 'wg0', what], {
          allowFail: true,
          runner: ctx.runner,
          stderr: 'ignore', // 2>/dev/null
        })
      ).stdout;
    } catch {
      return '';
    }
  };
  // live.sh:69-77 — HS keeps the raw timestamp strings (bash `[ != 0 ]`
  // and `!= "$t"` are string compares: '00' counts as a handshake)
  const hs = new Map<string, string>();
  for (const line of (await wgShow('latest-handshakes')).split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f.length >= 2) {
      hs.set(f[0], f[1]);
    }
  }
  const vpnTimer = setInterval(() => {
    void (async () => {
      for (const line of (await wgShow('latest-handshakes')).split('\n')) {
        const f = line.trim().split(/\s+/);
        if (f.length < 2) {
          continue;
        }
        const [k, t] = f;
        if (t !== '0' && (hs.get(k) ?? '0') !== t) {
          // awk '$1==k{print $2}' prints EVERY match; cut -d/ -f1 per line
          const vip = (await wgShow('allowed-ips'))
            .split('\n')
            .filter((l) => l.trim().split(/\s+/)[0] === k)
            .map((l) => (l.trim().split(/\s+/)[1] ?? '').split('/')[0])
            .join('\n');
          print(`${nowHms()}  ${ESC}[36mVPN   ${vip} handshake${ESC}[0m`);
        }
        hs.set(k, t);
      }
    })();
  }, 5000);
  vpnTimer.unref();

  // live.sh:81 — `wait`: stay alive until the streams die
  await Promise.all(handles.map((h) => h.closed));
  clearInterval(limitTimer);
  clearInterval(vpnTimer);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
