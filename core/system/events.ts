// core/system/events.ts — real-time view of DoT, VPN, web, firewall
// and rate-limit events. The streams run as stream() children with
// line parsers in JS; the polls run as intervals. Ctrl-C kills
// everything — stream()'s killOnExit hooks cover process exit/signals.
// One journalctl -k stream feeds the three kernel-log matchers; the
// access-log lines parse through caddyEntry (JSON.parse).
import type { ServerContext } from '../runtime/context.ts';
import type { StreamHandle } from '../runtime/exec-stream.ts';

import { makeIpTagger } from '../checks/iptag.ts';
import { parseRateLimitEntries } from '../dnsdist/ratelimit.ts';
import {
  parseDohDump,
  updateDohBucketsAndCountNewRequests,
} from '../dnsdist/stats.ts';
import { formatLocalDateTime } from '../pure/format.ts';
import { parseWireGuardShowRows } from '../pure/wireguard.ts';
import { programPaths } from '../runtime/bin.ts';
import { stream } from '../runtime/exec-stream.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { caddyEntry } from './caddy.ts';

const ESC = '\u001b';

// Control bytes (incl. ESC) smuggled inside a log-derived field die at
// extraction — the emit templates' own color escapes are added after.
// Written as a negated class (printable ASCII and the non-ASCII range
// stay allowed) to keep no-control-regex quiet.
const stripCtl = (s: string): string => {
  return s.replace(/[^\x20-\x7e\u0080-\uffff]/g, '');
};

// Per-stream line serialization: a slow PTR lookup must not let later
// lines print first. The .catch keeps the queue alive when a handler
// ever rejects — without it tail stays rejected and every later line
// is silently skipped.
export const serialized = (
  fn: (line: string) => Promise<void>,
): ((line: string) => void) => {
  let tail = Promise.resolve();
  return (line) => {
    tail = tail.then(() => fn(line)).catch(() => {});
  };
};

// journalctl -o short: "Nov 16 12:34:56 host daemon: …" — the third
// field is the time.
const syslogTime = (line: string): string => {
  return stripCtl(line.trim().split(/\s+/)[2] ?? '');
};

// %H:%M:%S of epoch milliseconds, local time.
const hms = (ms: number): string => formatLocalDateTime(ms).slice(11);

const nowHms = (): string => hms(Date.now());

// DoH window accumulator for live's `N req/Ns` ticks: each call adds the
// dump's growth since the last call and, once `now - since` reaches the
// ivSec window, returns the total (0-growth windows return null). A
// missing dump restarts the window — the file is rewritten every second
// while dnsdist runs, so a gap means the counters are gone anyway.
export const dohWindow = (
  ivSec: number,
  seedText: string | null,
  startNow = Date.now(),
): ((text: string | null, now: number) => number | null) => {
  const prev = parseDohDump(seedText ?? '').buckets;
  const windowMs = ivSec * 1000;
  let acc = 0;
  let since = startNow;
  return (text, now) => {
    if (text === null) {
      acc = 0;
      since = now;
      return null;
    }
    acc += updateDohBucketsAndCountNewRequests(prev, text);
    if (now - since < windowMs) {
      return null;
    }
    const n = acc;
    acc = 0;
    since = now;
    return n > 0 ? n : null;
  };
};

export const liveEvents = async (
  ctx: ServerContext,
  emit: (line: string) => void,
  ivSec = 30,
): Promise<void> => {
  const tagger = await makeIpTagger(ctx);

  // clear the screen, then the header
  await run([programPaths.clear], {
    allowFail: true,
    runner: ctx.dependencies.runner,
    stdout: 'inherit',
  });
  emit(
    `live: DoH per ${ivSec} s, DoT, SSH, SUDO, FILE, VPN, WEB, FW, OUT, LIMIT · ctrl-c to quit`,
  );

  const handles: StreamHandle[] = [];
  const opts = { runner: ctx.dependencies.runner, stderr: 'ignore' as const }; // silent probes

  // access.log: every line is WEB (DoH no longer logs there)
  handles.push(
    stream([programPaths.tail, '-n0', '-F', `${ctx.caddyLogDir}/access.log`], {
      ...opts,
      onLine: serialized(async (line) => {
        const e = caddyEntry(line);
        const ts = e.ts ?? 0;
        const ip = stripCtl(e.remoteIp ?? '');
        const code = e.status === null ? '' : String(e.status);
        const meth = stripCtl(e.method ?? '');
        let uri = stripCtl(e.uri ?? '');
        uri = uri.replace(/\/p-[A-Za-z0-9_-]+/g, '/p-***');
        if (uri.length > 28) {
          uri = `${uri.slice(0, 27)}~`;
        }

        const col = /^[45]/.test(code)
          ? `${ESC}[33m`
          : Number(code) === 0
            ? `${ESC}[2m`
            : `${ESC}[32m`;
        const tg = stripCtl(await tagger.tag(ip)); // PTR-derived — remote-controlled text
        emit(
          `${hms(ts * 1000)}  ${col}WEB   ${code} ${meth} ${uri} · ${ip} · ${tg}${ESC}[0m`,
        );
      }),
    }),
  );

  // one journalctl -k -f stream feeds the three kernel-log matchers;
  // each keeps its own serialized queue so per-matcher line order is
  // unchanged
  let dotLast = '';
  const fwLine = serialized(async (line: string) => {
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
        src = stripCtl(f.slice(4));
      }
      if (f.startsWith('DPT=')) {
        dpt = stripCtl(f.slice(4));
      }
      if (f.startsWith('PROTO=')) {
        pr = stripCtl(f.slice(6));
      }
      if (f === 'SYN') {
        syn = true;
      }
    }

    // re-connects to web/DoT ports are routine — only SYNs print
    const dp = Number(dpt);
    if ((dp === 80 || dp === 443 || dp === 853) && !syn) {
      return;
    }

    const t = /^[0-9.]+$/.test(src) ? stripCtl(await tagger.tag(src)) : '-';
    emit(
      `${syslogTime(line)}  ${ESC}[31mFW    ${src} -> ${dpt === '' ? '-' : `:${dpt}`} ${pr} · ${t}${ESC}[0m`,
    );
  });
  const dotLine = serialized(async (line: string) => {
    if (!/DOT-REAL|UFW ALLOW.* DPT=853 /.test(line)) {
      return;
    }
    if (/UFW ALLOW/.test(line)) {
      // last ^SRC= field wins
      let src = '';
      for (const f of line.split(/\s+/)) {
        if (f.startsWith('SRC=')) {
          src = stripCtl(f.slice(4));
        }
      }
      dotLast = src;
      return;
    }
    const ip = dotLast === '' ? 'local' : dotLast;
    dotLast = '';
    const t = /^[0-9.]+$/.test(ip) ? stripCtl(await tagger.tag(ip)) : '-';
    emit(`${syslogTime(line)}  ${ESC}[36mDoT   conn · ${ip} · ${t}${ESC}[0m`);
  });
  const outLine = (line: string) => {
    let who = '';
    if (line.includes('DNSDIST-OUT')) {
      who = 'dnsdist';
    } else if (line.includes('CADDY-OUT')) {
      who = 'caddy';
    }
    if (who === '') {
      return;
    }
    // extract the DST= and DPT= fields
    let d = '';
    let p = '';
    for (const f of line.split(/\s+/)) {
      if (f.startsWith('DST=')) {
        d = stripCtl(f.slice(4));
      }
      if (f.startsWith('DPT=')) {
        p = stripCtl(f.slice(4));
      }
    }
    emit(
      `${syslogTime(line)}  ${ESC}[31mOUT   ${who} · ${d}:${p} blocked${ESC}[0m`,
    );
  };
  handles.push(
    stream(
      [programPaths.journalctl, '-k', '-f', '-n0', '--no-pager', '-o', 'short'],
      {
        ...opts,
        onLine: (line) => {
          fwLine(line);
          dotLine(line);
          outLine(line);
        },
      },
    ),
  );

  // SSH logins and sudo commands
  handles.push(
    stream(
      [
        programPaths.journalctl,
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
            const u = stripCtl(line.trim().split(/\s+/)[5] ?? '');
            if (/incorrect password attempt/.test(line)) {
              emit(
                `${syslogTime(line)}  ${ESC}[31mSUDO  wrong password · ${u}${ESC}[0m`,
              );
              return;
            }

            const cm = /COMMAND=.*/.exec(line);
            if (cm === null) {
              return;
            }
            let c = stripCtl(cm[0].slice(8));
            if (/live\.(sh|ts)/.test(c)) {
              return;
            }
            c = c.replace(/^\/[^ ]*\//, '');
            if (c.length > 36) {
              c = `${c.slice(0, 35)}~`;
            }
            emit(`${syslogTime(line)}  ${ESC}[33mSUDO  ${u} · ${c}${ESC}[0m`);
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
          u = stripCtl(u);
          ip = stripCtl(ip);
          const t = /^[0-9.]+$/.test(ip) ? stripCtl(await tagger.tag(ip)) : '-';
          emit(
            `${syslogTime(line)}  ${col}SSH   ${lab} · ${u} · ${ip} · ${t}${ESC}[0m`,
          );
        }),
      },
    ),
  );

  // file changes from the admin-audit log
  handles.push(
    stream([programPaths.tail, '-n0', '-F', `${ctx.adminAuditDir}/files.log`], {
      ...opts,
      onLine: (line) => {
        // the time chars of the first field, and the rest of the line
        // after the first space
        const t = stripCtl((line.trim().split(/\s+/)[0] ?? '').slice(11, 19));
        const sp = line.indexOf(' ');
        let r = stripCtl(sp < 0 ? line : line.slice(sp + 1));
        if (r.length > 36) {
          r = `${r.slice(0, 35)}~`;
        }
        emit(`${t}  ${ESC}[31mFILE  changed · ${r}${ESC}[0m`);
      },
    }),
  );

  // LIMIT: ratelimit.stats deltas every 2 s
  const lp = new Map<string, number>();
  for (const { key: k, value: v } of parseRateLimitEntries(
    readIfExists(ctx.ratelimitStats) ?? '',
  )) {
    if (/^[0-9]+$/.test(v)) {
      lp.set(k, Number(v));
    }
  }
  const limitTimer = setInterval(() => {
    const text = readIfExists(ctx.ratelimitStats);
    if (text === null) {
      return; // unreadable stats file → skip this tick
    }
    for (const { key: k, value: v } of parseRateLimitEntries(text)) {
      if (!/^[0-9]+$/.test(v)) {
        continue;
      }
      const d = Number(v) - (lp.get(k) ?? 0);
      if (d > 0) {
        emit(
          `${nowHms()}  ${ESC}[35mLIMIT +${d} refused · ${stripCtl(k)}${ESC}[0m`,
        );
      }
      lp.set(k, Number(v));
    }
  }, 2000);
  limitTimer.unref();

  // DoH ticks: the per-minute buckets dnsdist dumps to /run/dnsdist/doh
  // (the same file check's DoH row reads — counts only, no new logging),
  // summed over the ivSec window.
  // The poll IS the window so every tick closes it exactly; the clamp
  // only guards Node's ~24.8-day (2^31 ms) timer overflow.
  const dohMs = ivSec * 1000;
  const dohTick = dohWindow(ivSec, readIfExists(ctx.dnsdistDoh));
  const dohTimer = setInterval(
    () => {
      const n = dohTick(readIfExists(ctx.dnsdistDoh), Date.now());
      if (n !== null) {
        emit(`${nowHms()}  ${ESC}[36mDoH   ${n} req/${ivSec}s${ESC}[0m`);
      }
    },
    Math.min(dohMs, 2147483647),
  );
  dohTimer.unref();

  // VPN: new WireGuard handshakes every 5 s
  const wgShow = async (what: string): Promise<string> => {
    try {
      return (
        await run([programPaths.wg, 'show', 'wg0', what], {
          allowFail: true,
          runner: ctx.dependencies.runner,
          stderr: 'ignore', // silent probe
        })
      ).stdout;
    } catch {
      return '';
    }
  };

  // the seed map: a changed timestamp string later prints as a new
  // handshake, except '0' (no handshake yet)
  const hs = new Map<string, string>();
  for (const row of parseWireGuardShowRows(await wgShow('latest-handshakes'))) {
    if (row.value !== '') {
      hs.set(row.key, row.value);
    }
  }

  const vpnTimer = setInterval(() => {
    void (async () => {
      for (const row of parseWireGuardShowRows(
        await wgShow('latest-handshakes'),
      )) {
        if (row.value === '') {
          continue;
        }
        const k = row.key;
        const t = row.value;
        if (t !== '0' && (hs.get(k) ?? '0') !== t) {
          // every matching line prints; the part before / is the ip
          const vip = stripCtl(
            parseWireGuardShowRows(await wgShow('allowed-ips'))
              .filter((r) => r.key === k)
              .map((r) => r.value.split('/')[0])
              .join('\n'),
          );
          emit(`${nowHms()}  ${ESC}[36mVPN   ${vip} handshake${ESC}[0m`);
        }
        hs.set(k, t);
      }
    })();
  }, 5000);
  vpnTimer.unref();

  // stay alive until the streams die
  await Promise.all(handles.map((h) => h.closed));
  clearInterval(limitTimer);
  clearInterval(dohTimer);
  clearInterval(vpnTimer);
};
