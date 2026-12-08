// core/checks/probes.ts — the network probes and small file probes
// the health report runs, shared by check-all.ts (all of them) and
// check-details.ts (the caddy log window). The DoH probe runs over
// node:http2 (dnsdist's DoH is h2-only) and the DoT wire probe over
// node:tls; both are injectable for tests. Everything else stays
// spawn/file reads. The helpers used outside checks live elsewhere:
// the cert readers in core/dnsdist/certs.ts, the DoH transport in
// core/dnsdist/doh.ts, the caddy log window in core/system/caddy.ts,
// the updates-status reader in core/system/updates.ts, modificationTimeSeconds in
// core/runtime/fsx.ts.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { connect as tlsConnect } from 'node:tls';

import type { ServerContext } from '../runtime/context.ts';
import type { CaddyEntry } from '../system/caddy.ts';

import { probeDohHttpStatus } from '../dnsdist/doh.ts';
import { DOH_PATH, MOBILECONFIG_FILE_NAME } from '../pure/doh.ts';
import { compareStrings, parseLeadingNumber } from '../pure/format.ts';
import {
  parseWireGuardShowRows,
  WIREGUARD_ACTIVE_SECONDS,
} from '../pure/wireguard.ts';
import { programPaths } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';
import { modificationTimeSeconds } from '../runtime/fsx.ts';
import { caddyEntry, caddyLogSince } from '../system/caddy.ts';

// DoH probe

// the fixed 'example.com A' wire query, base64url'd (it is appended
// to ?dns= verbatim)
const DOH_QUERY = 'AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE';

// Minimal https surface — tests inject a fake; the real one wraps
// node:http2: TCP to loopback :443 — Caddy's DoH route, the path
// clients actually use — SNI and :authority for the profile's DoT
// name, the credential.
export interface DohRequest {
  (opts: {
    path: string;
    sni: string;
    timeoutMs: number;
  }): Promise<{ statusCode: number }>;
}

const nodeDohRequest: DohRequest = async (opts) => {
  return { statusCode: await probeDohHttpStatus(opts) };
};

// the HTTP status code as a string; any failure is '000'.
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

// DoT wire probe

// the wire query: id 0x1234 / example.com A with an EDNS OPT like a
// real client (AR=1) — the DNS4EU fallback drops EDNS-less TCP
// queries, so a bare query would false-fail while unbound is down
const DOT_QUERY = Buffer.from(
  '0028123401000001000000000001076578616d706c6503636f6d0000010001' +
    '00002904d0000000000000',
  'hex',
);

// Returns the first reply bytes (only the first 6 are read)
// or null when nothing arrives inside the 2 s window.
export type DotWire = (servername: string) => Promise<Buffer | null>;

const nodeDotWire: DotWire = (servername) => {
  return new Promise((resolve) => {
    let done = false;
    const sock = tlsConnect({
      host: '127.0.0.1',
      port: 853,
      rejectUnauthorized: false, // the probe does not verify the server cert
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
    }, 2000); // the socket stays open for a 2 s reply window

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

// OK when the first 6 reply bytes match ^[0-9a-f]{4}123481 (length,
// id 0x1234, flags 0x81..)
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

// DNS probes

export interface DnsProbes {
  adblock: string; // 'blocked' | 'NOT blocked'
  dnsok: string; // first answer of the example.com lookup
  dnssec: string; // 'OK' | 'FAIL'
}

// stdout is used whatever the exit code; a spawn failure reads as
// empty output (stderr passes through)
export const digOut = async (
  ctx: ServerContext,
  args: string[],
): Promise<string> => {
  try {
    const r = await run([programPaths.dig, ...args], {
      allowFail: true,
      runner: ctx.dependencies.runner,
    });
    return r.stdout;
  } catch {
    return '';
  }
};

export const dnsProbes = async (ctx: ServerContext): Promise<DnsProbes> => {
  // the literal first line, empty first line included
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

  // DNSSEC: the first `status:` word of the broken-name lookup, and
  // the count of ' ad'-flagged lines on the signed one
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

// WireGuard peers

// `wg show wg0 latest-handshakes`: peer count, peers whose handshake is
// under WIREGUARD_ACTIVE_SECONDS old, and the newest handshake epoch (0 = none). nowSec
// defaults off ctx so every caller compares against the same clock.
export const wgPeers = async (
  ctx: ServerContext,
): Promise<{ active: number; lastHandshakeSec: number; peers: number }> => {
  const nowSec = Math.floor(
    (ctx.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  const out = (
    await run([programPaths.wg, 'show', 'wg0', 'latest-handshakes'], {
      allowFail: true,
      runner: ctx.dependencies.runner,
      stderr: 'ignore',
    })
  ).stdout;
  let active = 0;
  let lastHandshakeSec = 0;
  let peers = 0;
  for (const row of parseWireGuardShowRows(out)) {
    peers++;
    const t = parseLeadingNumber(row.value);
    if (t > 0 && nowSec - t < WIREGUARD_ACTIVE_SECONDS) {
      active++;
    }
    if (t > lastHandshakeSec) {
      lastHandshakeSec = t;
    }
  }

  return { active, lastHandshakeSec, peers };
};

// profile signing age

// Oldest /srv/profile/*/nxd_doh.mobileconfig mtime in days, or null when
// the glob is empty — null means no profile-old warn, and the row
// prints `oldest signed d ago` with an empty age.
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
  for (const name of names.sort(compareStrings)) {
    // a missing target is skipped — the rest still count
    const mt = modificationTimeSeconds(
      join(ctx.profileRoot, name, MOBILECONFIG_FILE_NAME),
    );
    if (mt > 0) {
      oldest = Math.min(oldest, mt);
    }
  }

  if (oldest === Number.POSITIVE_INFINITY) {
    return null; // empty glob / all stat failures
  }

  return Math.trunc((nowSec - oldest) / 86400);
};

// DoT open sockets

// the count of the established sport-853 sockets whose local address
// is not loopback. $4 is the local address column.
export const dotOpen = async (ctx: ServerContext): Promise<number | null> => {
  try {
    const r = await run(
      [programPaths.ss, '-tnH', 'state', 'established', '( sport = :853 )'],
      { allowFail: true, runner: ctx.dependencies.runner },
    );
    // drop only the phantom element after a trailing newline;
    // a genuinely empty line still counts.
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

// the window's caddy log lines already parsed: caddyLogSince +
// caddyEntry per line, in file order
export const caddyEntries = (
  ctx: ServerContext,
  sinceSec: number,
): CaddyEntry[] => {
  return caddyLogSince(ctx, sinceSec).map((l) => caddyEntry(l));
};

// listening ports

// The allowlist names the sockets expected to listen on the server.
const EXPECTED =
  ' tcp/22 tcp/53 tcp/80 tcp/443 tcp/853 tcp/5335 tcp/8053 tcp/8080 tcp/8853 udp/53 udp/443 udp/5335 udp/51820 ';

// the listening sockets below port 32768 outside EXPECTED, sorted
// unique — the UNEXPECTED value verbatim ("k " per hit, trailing
// space included); check-all prints "NEW $UNEXPECTED". null when `ss`
// itself failed (spawn error, timeout) — "no data" is not "no
// unexpected ports"
export const listeningPorts = async (
  ctx: ServerContext,
): Promise<string | null> => {
  let out: string;
  try {
    out = (
      await run([programPaths.ss, '-tulnH'], {
        allowFail: true,
        runner: ctx.dependencies.runner,
      })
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
    // the port is the last :-field, kept raw for output; only the
    // compare coerces to a number
    const p = local.split(':').at(-1) ?? '';
    if (parseLeadingNumber(p) >= 32768) {
      continue;
    }

    const k = `${f[0] ?? ''}/${p}`;
    if (!EXPECTED.includes(` ${k} `)) {
      seen.add(k);
    }
  }

  return [...seen].sort(compareStrings).reduce((s, k) => `${s}${k} `, '');
};
