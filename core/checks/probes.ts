// core/checks/probes.ts — port of check-extra.inc (1fc8c82:dns/scripts/
// lib/check-extra.inc:1-41): the network probes and small file probes the
// health report runs, shared by check-all.ts (all of them) and
// check-details.ts (the caddy log window). The `curl --resolve` DoH probe
// becomes node:http2 (dnsdist's DoH is h2-only since 2.1) and the
// `openssl s_client | od` DoT wire probe
// node:tls — the wrappers have no "hold stdin open, read later" form;
// both are injectable for tests. Everything else stays spawn/file reads.
import { X509Certificate } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { connect as http2Connect } from 'node:http2';
import { join } from 'node:path';
import { connect as tlsConnect } from 'node:tls';
import { gunzipSync } from 'node:zlib';

import type { ServerContext } from '../runtime/context.ts';

import { DOH_PATH } from '../pure/doh.ts';
import { awkNum, cmpStr } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { parseEnvFile, sedValues } from '../runtime/config.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';

// ---------- DoH probe (check-extra.inc:2-4) ----------

// check-extra.inc:2 — the fixed 'example.com A' wire query, base64url'd
// like the bash variable (it is appended to ?dns= verbatim).
const DOH_QUERY = 'AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE';

// Minimal https surface — tests inject a fake; the real one wraps
// node:http2 like curl --http2 --resolve <sni>:443:127.0.0.1 (TCP to
// loopback :443 — Caddy's DoH route, the path clients actually use —
// SNI and :authority for the profile's DoT name, the credential).
export interface DohRequest {
  (opts: {
    path: string;
    sni: string;
    timeoutMs: number;
  }): Promise<{ statusCode: number }>;
}

// dnsdist's DoH is HTTP/2-only — the nghttp2 backend answers HTTP/1.1
// with 505 — so the probe negotiates h2 via ALPN on a TLS socket to
// loopback :443 (Caddy's wildcard DoH route → h2c to dnsdist :8053)
// while the profile's SNI stays the servername/authority (the
// credential — Caddy copies it into the x-nxd-sni header for dnsdist).
// timeoutMs <= 0 means no timer.
export const dohHttpStatus = (opts: {
  path: string;
  sni: string;
  timeoutMs: number;
}): Promise<number> => {
  return new Promise((resolve, reject) => {
    const client = http2Connect('https://127.0.0.1:443', {
      createConnection: () => {
        const sock = tlsConnect({
          ALPNProtocols: ['h2'],
          host: '127.0.0.1',
          port: 443,
          servername: opts.sni,
        });
        sock.on('error', (err) => {
          done(() => {
            reject(err);
          });
        });
        return sock;
      },
    });
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const done = (fn: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      client.close();
      fn();
    };
    if (opts.timeoutMs > 0) {
      timer = setTimeout(() => {
        done(() => {
          reject(new Error('timeout'));
        });
      }, opts.timeoutMs);
    }
    client.on('error', (err) => {
      done(() => {
        reject(err);
      });
    });
    const req = client.request({
      ':authority': opts.sni,
      ':method': 'GET',
      ':path': opts.path,
    });
    req.on('response', (headers) => {
      const status = headers[':status'] ?? 0;
      req.resume(); // drain so the stream ends
      req.on('end', () => {
        done(() => {
          resolve(status);
        });
      });
      req.on('error', (err) => {
        done(() => {
          reject(err);
        });
      });
    });
    req.on('error', (err) => {
      done(() => {
        reject(err);
      });
    });
    req.end();
  });
};

const nodeDohRequest: DohRequest = async (opts) => {
  return { statusCode: await dohHttpStatus(opts) };
};

// check-extra.inc:3-4 — curl -m 5 -w %{http_code}; any failure is '000'.
export const dohProbe = async (opts: {
  get?: DohRequest;
  sni: string; // the profile's DoT name — the DoH credential
}): Promise<string> => {
  const get = opts.get ?? nodeDohRequest;
  try {
    const res = await get({
      path: `${DOH_PATH}?dns=${DOH_QUERY}`,
      sni: opts.sni,
      timeoutMs: 5000,
    });
    return String(res.statusCode);
  } catch {
    return '000';
  }
};

// ---------- DoT wire probe (check-extra.inc:6-8) ----------

// check-extra.inc:7 — the 29-byte query printf wrote verbatim; now the
// same id 0x1234 / example.com A shape but with an EDNS OPT like a real
// client (AR=1): the DNS4EU fallback drops EDNS-less TCP queries, so a
// bare query would false-fail while unbound is down (roadmap 4c —
// TCP length 0x0028 / message 40 bytes).
const DOT_QUERY = Buffer.from(
  '0028123401000001000000000001076578616d706c6503636f6d0000010001' +
    '00002904d0000000000000',
  'hex',
);

// Returns the first reply bytes (openssl's stdout, od reads 6 of them)
// or null when nothing arrives inside the bash's 2 s window.
export type DotWire = (servername: string) => Promise<Buffer | null>;

const nodeDotWire: DotWire = (servername) => {
  return new Promise((resolve) => {
    let done = false;
    const sock = tlsConnect({
      host: '127.0.0.1',
      port: 853,
      rejectUnauthorized: false, // openssl s_client does not abort on verify
      servername,
    });
    const finish = (reply: Buffer | null) => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timer);
      sock.destroy();
      resolve(reply);
    };
    const timer = setTimeout(() => {
      finish(null);
    }, 2000); // check-extra.inc:7 — (printf …; sleep 2) keeps the socket 2 s
    sock.once('secureConnect', () => {
      sock.write(DOT_QUERY);
    });
    sock.once('data', (chunk: Buffer) => {
      finish(chunk.subarray(0, 6));
    });
    sock.once('error', () => {
      finish(null);
    });
    sock.once('close', () => {
      finish(null);
    });
  });
};

// check-extra.inc:8 — OK when the first 6 reply bytes match
// ^[0-9a-f]{4}123481 (length, id 0x1234, flags 0x81..).
export const dotProbe = async (opts: {
  sni: string;
  wire?: DotWire;
}): Promise<boolean> => {
  const wire = opts.wire ?? nodeDotWire;
  let reply: Buffer | null;
  try {
    reply = await wire(opts.sni);
  } catch {
    reply = null;
  }
  const hex = (reply ?? Buffer.alloc(0)).subarray(0, 6).toString('hex');
  return /^[0-9a-f]{4}123481/.test(hex);
};

// ---------- DNS probes (check-extra.inc:10-17) ----------

export interface DnsProbes {
  adblock: string; // 'blocked' | 'NOT blocked'
  dnsok: string; // first answer of the example.com lookup
  dnssec: string; // 'OK' | 'FAIL'
}

// bash $(...) parity: stdout is used whatever the exit code; a spawn
// failure reads as empty output (stderr passes through like the scripts).
const digOut = async (ctx: ServerContext, args: string[]): Promise<string> => {
  try {
    const r = await run([bin.dig, ...args], {
      allowFail: true,
      runner: ctx.runner,
    });
    return r.stdout;
  } catch {
    return '';
  }
};

export const dnsProbes = async (ctx: ServerContext): Promise<DnsProbes> => {
  // check-extra.inc:10 — dig +short | head -n1 (the literal first line,
  // empty first line included)
  const dnsok =
    (
      await digOut(ctx, [
        '+short',
        '+time=3',
        '+tries=1',
        '@127.0.0.1',
        'example.com',
      ])
    ).split('\n')[0] ?? '';
  // check-extra.inc:12-13
  const ads =
    (
      await digOut(ctx, [
        '+short',
        '+time=3',
        '+tries=1',
        '@127.0.0.1',
        'ad2.doubleclick.net',
      ])
    ).split('\n')[0] ?? '';
  const adblock =
    ads === '' || ads === '0.0.0.0' || ads === '::' ? 'blocked' : 'NOT blocked';
  // check-extra.inc:15-16 — status: word of the broken name, ' ad' flag on
  // the signed one (grep -oP first match / grep -c count)
  const badsigOut = await digOut(ctx, [
    '+time=3',
    '+tries=1',
    '@127.0.0.1',
    '-p',
    '5335',
    'dnssec-failed.org',
  ]);
  const badsig = /status: ([A-Z]+)/.exec(badsigOut)?.[1] ?? '';
  const goodsigOut = await digOut(ctx, [
    '+dnssec',
    '+time=3',
    '+tries=1',
    '@127.0.0.1',
    '-p',
    '5335',
    'isc.org',
  ]);
  const goodsig = goodsigOut
    .split('\n')
    .filter((l) => /flags:.* ad[ ;]/.test(l)).length;
  const dnssec = badsig === 'SERVFAIL' && goodsig > 0 ? 'OK' : 'FAIL';
  return { adblock, dnsok, dnssec };
};

// ---------- cert enddate (check-all.sh:15,19 / check-details.sh:108) ----------

// openssl x509 -in <crt> -noout -enddate | cut -d= -f2 — '' on failure.
// X509Certificate.validTo prints the same "Nov  5 12:34:56 2026 GMT" text
// openssl does (verified against its format); a missing or unparsable file
// is '' like openssl's error path — its stderr leak on the two
// non-quiet call sites is gone with the spawn (plan Limits).
export const certEnddate = (crt: string): string => {
  try {
    return new X509Certificate(readFileSync(crt)).validTo;
  } catch {
    return '';
  }
};

// date -d "<enddate>" +%s — openssl's date text through GNU date; a parse
// failure behaves like the empty $( ) in the bash arithmetic → 0.
export const enddateSec = (end: string): number => {
  const ms = Date.parse(end);
  return Number.isNaN(ms) ? 0 : Math.floor(ms / 1000);
};

// check-all.sh:13-15 / sync-dnsdist-cert.sh:6-7 — the Caddy wildcard
// cert path, `wildcard_.` literal prefix + $DOMAIN; an empty DOMAIN
// leaves the trailing dot like bash's unset variable.
export const wildcardCrt = (ctx: ServerContext): string => {
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  return join(
    ctx.caddyAcmeDir,
    `wildcard_.${domain}`,
    `wildcard_.${domain}.crt`,
  );
};

// check-all.sh:16 / check-details.sh:108 — days left on a cert: '' on
// the enddate probe (missing/unparsable) is null; otherwise truncated
// days like the bash $(( (E - NOW) / 86400 )).
export const certDays = (crt: string, nowSec: number): number | null => {
  const e = certEnddate(crt);
  return e === '' ? null : Math.trunc((enddateSec(e) - nowSec) / 86400);
};

// ---------- WireGuard peers (check-all.sh:28 / check-details.sh:70-75) ----------

// `wg show wg0 latest-handshakes`: peer count, peers whose handshake is
// under 300 s old, and the newest handshake epoch (0 = none). nowSec
// defaults off ctx so every caller compares against the same clock.
export const wgPeers = async (
  ctx: ServerContext,
): Promise<{ active: number; lastHandshakeSec: number; peers: number }> => {
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  const out = (
    await run([bin.wg, 'show', 'wg0', 'latest-handshakes'], {
      allowFail: true,
      runner: ctx.runner,
      stderr: 'ignore',
    })
  ).stdout;
  let active = 0;
  let lastHandshakeSec = 0;
  let peers = 0;
  for (const line of out.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    peers++;
    const t = awkNum(line.trim().split(/\s+/)[1] ?? '');
    if (t > 0 && nowSec - t < 300) {
      active++;
    }
    if (t > lastHandshakeSec) {
      lastHandshakeSec = t;
    }
  }
  return { active, lastHandshakeSec, peers };
};

// ---------- update snapshot (check-extra.inc:19-27 parsing) ----------

export interface UpdatesStatus {
  err: string;
  ts: number | null; // null = bash arithmetic error → the [ -gt ] test fails
  upd: string;
}

// check-extra.inc:22 — $(( NOW - ${UPTS:-0} )): an empty TS= is the ${…:-0}
// default; a signed decimal epoch parses; anything else fails the [ -gt ]
// test → the stored UPD shows. The bash arithmetic also accepted hex/octal/
// bare identifiers — that emulation is dropped (hand-corruption only, plan
// Limits).
const epochOrNull = (w: string): number | null => {
  const s = (w === '' ? '0' : w).trim();
  return /^[+-]?[0-9]+$/.test(s) ? Number(s) : null;
};

export const updatesStatus = (ctx: ServerContext): UpdatesStatus | null => {
  // check-extra.inc:20-22 — [ -r "$UPF" ] guard
  const text = readIfExists(join(ctx.nxdUpdatesDir, 'status'));
  if (text === null) {
    return null;
  }
  return {
    err: sedValues(text, 'ERR'),
    ts: epochOrNull(sedValues(text, 'TS')),
    upd: sedValues(text, 'UPD'),
  };
};

// stat -c %Y as integer seconds; a missing/unreadable file is 0 like
// `stat … 2>/dev/null || echo 0` (check-all.sh:38).
export const mtimeSec = (path: string): number => {
  try {
    return Math.floor(statSync(path).mtimeMs / 1000);
  } catch {
    return 0;
  }
};

// ---------- profile signing age (check-extra.inc:29-30) ----------

// Oldest /srv/profile/*/nxd_doh.mobileconfig mtime in days, or null when
// the glob is empty — bash then leaves PROFAGE unset: stat/arithmetic
// errors on stderr (not reproduced, plan Limits), no profile-old warn,
// and the row prints `oldest signed d ago`.
export const profileAgeDays = (
  ctx: ServerContext,
  nowSec: number,
): number | null => {
  let names: string[];
  try {
    names = readdirSync(ctx.profileRoot);
  } catch {
    return null;
  }
  let oldest = Number.POSITIVE_INFINITY;
  for (const name of names.sort(cmpStr)) {
    // stat prints an error for a missing target but still outputs the rest
    const mt = mtimeSec(join(ctx.profileRoot, name, 'nxd_doh.mobileconfig'));
    if (mt > 0) {
      oldest = Math.min(oldest, mt);
    }
  }
  if (oldest === Number.POSITIVE_INFINITY) {
    return null; // empty glob / all stat failures → PROFAGE unset
  }
  return Math.trunc((nowSec - oldest) / 86400);
};

// ---------- DoT open sockets (check-extra.inc:31) ----------

// ss -tnH state established '( sport = :853 )' | awk '$4 !~ /^127\.0\.0\.1:/' | wc -l
// $4 is the local address column.
export const dotOpen = async (ctx: ServerContext): Promise<number | null> => {
  try {
    const r = await run(
      [bin.ss, '-tnH', 'state', 'established', '( sport = :853 )'],
      { allowFail: true, runner: ctx.runner },
    );
    // awk records: drop only the phantom element after a trailing newline;
    // a genuinely empty line still counts ($4='' !~ /^127/ is true).
    const lines = r.stdout.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }
    return lines.filter((l) => !/^\s*\S+\s+\S+\s+\S+\s+127\.0\.0\.1:/.test(l))
      .length;
  } catch {
    // a failed `ss` (spawn error, timeout) must not read as "0 active"
    return null;
  }
};

// ---------- caddy log window (check-extra.inc:32-33, check-details.sh:11) ----------

// { zcat -f access-*.log.gz 2>/dev/null; cat access.log; } | awk ts>=SINCE
// Rotated files gunzip'd in glob order first, then the live log; only
// lines with "ts":N >= sinceSec survive. The lines stay raw — consumers
// apply their own greps/field extraction.
export const caddyLogSince = (
  ctx: ServerContext,
  sinceSec: number,
): string[] => {
  const lines: string[] = [];
  const pushText = (text: string) => {
    for (const line of text.split('\n')) {
      const m = /"ts":([0-9]+)/.exec(line);
      if (m !== null && Number(m[1]) >= sinceSec) {
        lines.push(line);
      }
    }
  };
  let names: string[];
  try {
    names = readdirSync(ctx.caddyLogDir);
  } catch {
    names = [];
  }
  for (const name of names
    .filter((n) => /^access-.*\.log\.gz$/.test(n))
    .sort(cmpStr)) {
    let buf: Buffer;
    try {
      buf = readFileSync(join(ctx.caddyLogDir, name));
    } catch {
      continue; // zcat -f on a vanishing file: stderr dropped, nothing out
    }
    try {
      buf = gunzipSync(buf);
    } catch {
      // zcat -f passes non-gzip content through unchanged
    }
    pushText(buf.toString('utf8'));
  }
  const cur = readIfExists(join(ctx.caddyLogDir, 'access.log'));
  if (cur !== null) {
    pushText(cur);
  }
  return lines;
};

// One JSON.parse per caddy access-log line — the fields the reports extract
// (server/caddy/Caddyfile `format json`). A field is null when absent or
// mistyped — the same "no match" as the per-field regexes it replaces (the
// digit regexes never matched a JSON string/bool either). Malformed JSON
// yields all-null fields.
export interface CaddyEntry {
  duration: number | null;
  method: string | null;
  remoteIp: string | null;
  status: number | null;
  ts: number | null;
  uri: string | null;
}
export const caddyEntry = (line: string): CaddyEntry => {
  let o: unknown;
  try {
    o = JSON.parse(line);
  } catch {
    o = null;
  }
  const obj = (v: unknown): Record<string, unknown> =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  const e = obj(o);
  const request = obj(e['request']);
  const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);
  const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  return {
    duration: num(e['duration']),
    method: str(request['method']),
    remoteIp: str(request['remote_ip']),
    status: num(e['status']),
    ts: num(e['ts']),
    uri: str(request['uri']),
  };
};

// check-extra.inc:32-38 / check-details.sh:3 — the window's caddy log
// lines already parsed: caddyLogSince + caddyEntry per line, in file
// order.
export const caddyEntries = (
  ctx: ServerContext,
  sinceSec: number,
): CaddyEntry[] => {
  return caddyLogSince(ctx, sinceSec).map((l) => caddyEntry(l));
};

// ---------- listening ports ----------

// The allowlist = the ports that really listen on mini (owner `ss
// -tulnH` 2026-11-23, roadmap 4d server checks).
const EXPECTED =
  ' tcp/22 tcp/53 tcp/80 tcp/443 tcp/853 tcp/5335 tcp/8053 tcp/8853 udp/53 udp/443 udp/5335 udp/51820 ';

// ss -tulnH | awk '{n=split($5,a,":"); p=a[n]; if (p+0<32768) print $1"/"p}'
// | sort -u | filter EXPECTED → the UNEXPECTED value verbatim ("k " per
// hit, trailing space included) — check-all prints "NEW $UNEXPECTED".
// null when `ss` itself failed (spawn error, timeout) — "no data" is
// not "no unexpected ports"
export const listeningPorts = async (
  ctx: ServerContext,
): Promise<string | null> => {
  let out: string;
  try {
    out = (
      await run([bin.ss, '-tulnH'], { allowFail: true, runner: ctx.runner })
    ).stdout;
  } catch {
    return null;
  }
  const seen = new Set<string>();
  for (const line of out.split('\n')) {
    if (line === '') {
      continue;
    }
    const f = line.trim().split(/\s+/);
    const local = f[4] ?? '';
    // awk: p = last :-field, kept raw for output; the check is p+0<32768
    const p = local.split(':').at(-1) ?? '';
    if (awkNum(p) >= 32768) {
      continue;
    }
    const k = `${f[0] ?? ''}/${p}`;
    if (!EXPECTED.includes(` ${k} `)) {
      seen.add(k);
    }
  }
  return [...seen].sort(cmpStr).reduce((s, k) => `${s}${k} `, '');
};
