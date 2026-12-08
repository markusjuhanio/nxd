// core/checks/probes.ts — the network and file probes the health
// report runs. The DoH probe runs over node:http2 (dnsdist's DoH is
// h2-only), the DoT wire probe over node:tls; both are injectable for
// tests. Related helpers live elsewhere: the cert readers in
// core/dnsdist/certs.ts, the DoH transport in core/dnsdist/doh.ts,
// the caddy log window in core/system/caddy.ts, the updates-status
// reader in core/system/updates.ts, modificationTimeSeconds in
// core/runtime/fsx.ts.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { connect as tlsConnect } from 'node:tls';

import type { ServerContext } from '../runtime/context.ts';
import type { CaddyLogEntry } from '../system/caddy.ts';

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
import { parseCaddyLogEntry, readCaddyLogLinesSince } from '../system/caddy.ts';

// DoH probe

// the fixed 'example.com A' wire query, base64url'd (it is appended
// to ?dns= verbatim)
const DOH_QUERY = 'AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE';

// Minimal https surface — tests inject a fake; the real one wraps
// node:http2: TCP to loopback :443 — Caddy's DoH route, the path
// clients actually use — SNI and :authority for the profile's DoT
// name, the credential.
export interface DohStatusRequest {
  (options: {
    path: string;
    sni: string;
    timeoutMilliseconds: number;
  }): Promise<{ statusCode: number }>;
}

const requestDohStatusWithNode: DohStatusRequest = async (options) => {
  return {
    statusCode: await probeDohHttpStatus({
      path: options.path,
      sni: options.sni,
      timeoutMs: options.timeoutMilliseconds,
    }),
  };
};

// the HTTP status code as a string; any failure is '000'.
export const probeDohStatusCode = async (options: {
  request?: DohStatusRequest;
  sni: string; // the profile's DoT name — the DoH credential
}): Promise<string> => {
  const request = options.request ?? requestDohStatusWithNode;
  try {
    const response = await request({
      path: `${DOH_PATH}?dns=${DOH_QUERY}`,
      sni: options.sni,
      timeoutMilliseconds: 5000,
    });
    return String(response.statusCode);
  } catch {
    return '000';
  }
};

// DoT wire probe

// The wire query: id 0x1234 / example.com A with an EDNS OPT record
// like a real client. The DNS4EU fallback drops EDNS-less TCP
// queries, so a bare query would false-fail while unbound is down.
const DOT_PROBE_QUERY = Buffer.from(
  '0028123401000001000000000001076578616d706c6503636f6d0000010001' +
    '00002904d0000000000000',
  'hex',
);

// Returns the first reply bytes (only the first 6 are read)
// or null when nothing arrives inside the 2 s window.
export type DotWireProbe = (servername: string) => Promise<Buffer | null>;

const queryDotWireWithNode: DotWireProbe = (servername) => {
  return new Promise((resolve) => {
    let done = false;
    const socket = tlsConnect({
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
      socket.destroy();
      resolve(reply);
    };

    const timer = setTimeout(() => {
      finish(null);
    }, 2000); // the socket stays open for a 2 s reply window

    socket.once('secureConnect', () => {
      socket.write(DOT_PROBE_QUERY);
    });
    socket.once('data', (chunk: Buffer) => {
      finish(chunk.subarray(0, 6));
    });
    socket.once('error', () => {
      finish(null);
    });
    socket.once('close', () => {
      finish(null);
    });
  });
};

// OK when the first 6 reply bytes match ^[0-9a-f]{4}123481 (length,
// id 0x1234, flags 0x81..)
export const probeDotWireReply = async (options: {
  sni: string;
  wire?: DotWireProbe;
}): Promise<boolean> => {
  const wire = options.wire ?? queryDotWireWithNode;

  let reply: Buffer | null;
  try {
    reply = await wire(options.sni);
  } catch {
    reply = null;
  }

  const hex = (reply ?? Buffer.alloc(0)).subarray(0, 6).toString('hex');
  return /^[0-9a-f]{4}123481/.test(hex);
};

// DNS probes

export interface DnsProbeResults {
  adblock: string; // 'blocked' | 'NOT blocked'
  dnsok: string; // first answer of the example.com lookup
  dnssec: string; // 'OK' | 'FAIL'
}

// stdout is used whatever the exit code; a spawn failure reads as
// empty output (stderr passes through)
export const readDigOutput = async (
  context: ServerContext,
  args: string[],
): Promise<string> => {
  try {
    const result = await run([programPaths.dig, ...args], {
      allowFail: true,
      runner: context.dependencies.runner,
    });
    return result.stdout;
  } catch {
    return '';
  }
};

export const runDnsProbes = async (
  context: ServerContext,
): Promise<DnsProbeResults> => {
  // the literal first line, empty first line included
  const dnsAnswer =
    (
      await readDigOutput(context, [
        '+short',
        '+time=3',
        '+tries=1',
        '@127.0.0.1',
        'example.com',
      ])
    ).split('\n')[0] ?? '';
  const ads =
    (
      await readDigOutput(context, [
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
  const badSignatureOutput = await readDigOutput(context, [
    '+time=3',
    '+tries=1',
    '@127.0.0.1',
    '-p',
    '5335',
    'dnssec-failed.org',
  ]);
  const badSignatureStatus =
    /status: ([A-Z]+)/.exec(badSignatureOutput)?.[1] ?? '';

  const goodSignatureOutput = await readDigOutput(context, [
    '+dnssec',
    '+time=3',
    '+tries=1',
    '@127.0.0.1',
    '-p',
    '5335',
    'isc.org',
  ]);
  const goodSignatureCount = goodSignatureOutput
    .split('\n')
    .filter((line) => /flags:.* ad[ ;]/.test(line)).length;

  const dnssec =
    badSignatureStatus === 'SERVFAIL' && goodSignatureCount > 0 ? 'OK' : 'FAIL';
  return { adblock, dnsok: dnsAnswer, dnssec };
};

// WireGuard peers

// `wg show wg0 latest-handshakes`: peer count, peers whose handshake is
// under WIREGUARD_ACTIVE_SECONDS old, and the newest handshake epoch
// (0 = none). nowSeconds defaults off context so every caller
// compares against the same clock.
export const readWireGuardPeerCounts = async (
  context: ServerContext,
): Promise<{ active: number; lastHandshakeSeconds: number; peers: number }> => {
  const nowSeconds = Math.floor(
    (context.dependencies.nowMilliseconds ?? Date.now()) / 1000,
  );
  const out = (
    await run([programPaths.wg, 'show', 'wg0', 'latest-handshakes'], {
      allowFail: true,
      runner: context.dependencies.runner,
      stderr: 'ignore',
    })
  ).stdout;
  let active = 0;
  let lastHandshakeSeconds = 0;
  let peers = 0;
  for (const row of parseWireGuardShowRows(out)) {
    peers++;
    const handshakeSeconds = parseLeadingNumber(row.value);
    if (
      handshakeSeconds > 0 &&
      nowSeconds - handshakeSeconds < WIREGUARD_ACTIVE_SECONDS
    ) {
      active++;
    }
    if (handshakeSeconds > lastHandshakeSeconds) {
      lastHandshakeSeconds = handshakeSeconds;
    }
  }

  return { active, lastHandshakeSeconds, peers };
};

// profile signing age

// Oldest /srv/profile/*/nxd_doh.mobileconfig mtime in days, or null when
// the glob is empty — null means no profile-old warn, and the row
// prints `oldest signed d ago` with an empty age.
export const readOldestProfileAgeDays = (
  context: ServerContext,
  nowSeconds: number,
): number | null => {
  let names: string[];
  try {
    names = readdirSync(context.profileRoot);
  } catch {
    return null;
  }

  let oldest = Number.POSITIVE_INFINITY;
  for (const name of names.sort(compareStrings)) {
    // a missing target is skipped — the rest still count
    const modificationSeconds = modificationTimeSeconds(
      join(context.profileRoot, name, MOBILECONFIG_FILE_NAME),
    );
    if (modificationSeconds > 0) {
      oldest = Math.min(oldest, modificationSeconds);
    }
  }

  if (oldest === Number.POSITIVE_INFINITY) {
    return null; // empty glob / all stat failures
  }

  return Math.trunc((nowSeconds - oldest) / 86400);
};

// DoT open sockets

// the count of the established sport-853 sockets whose local address
// is not loopback. $4 is the local address column.
export const countOpenDotSockets = async (
  context: ServerContext,
): Promise<number | null> => {
  try {
    const result = await run(
      [programPaths.ss, '-tnH', 'state', 'established', '( sport = :853 )'],
      { allowFail: true, runner: context.dependencies.runner },
    );
    // drop only the phantom element after a trailing newline;
    // a genuinely empty line still counts.
    const lines = result.stdout.split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }
    return lines.filter(
      (line) => !/^\s*\S+\s+\S+\s+\S+\s+127\.0\.0\.1:/.test(line),
    ).length;
  } catch {
    // a failed `ss` (spawn error, timeout) must not read as "0 active"
    return null;
  }
};

// the window's caddy log lines already parsed, in file order
export const collectCaddyLogEntries = (
  context: ServerContext,
  sinceSeconds: number,
): CaddyLogEntry[] => {
  return readCaddyLogLinesSince(context, sinceSeconds).map((line) =>
    parseCaddyLogEntry(line),
  );
};

// listening ports

// The allowlist names the sockets expected to listen on the server.
const EXPECTED_LISTENING_PORTS =
  ' tcp/22 tcp/53 tcp/80 tcp/443 tcp/853 tcp/5335 tcp/8053 tcp/8080 tcp/8853 udp/53 udp/443 udp/5335 udp/51820 ';

// Listening sockets below port 32768 outside
// EXPECTED_LISTENING_PORTS, sorted unique — the UNEXPECTED value
// verbatim ("k " per hit, trailing space included); check-all prints
// "NEW $UNEXPECTED". null when `ss` itself failed (spawn error,
// timeout) — "no data" is not "no unexpected ports".
export const findUnexpectedListeningPorts = async (
  context: ServerContext,
): Promise<string | null> => {
  let out: string;
  try {
    out = (
      await run([programPaths.ss, '-tulnH'], {
        allowFail: true,
        runner: context.dependencies.runner,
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

    const fields = line.trim().split(/\s+/);
    const local = fields[4] ?? '';
    // the port is the last :-field, kept raw for output; only the
    // compare coerces to a number
    const portText = local.split(':').at(-1) ?? '';
    if (parseLeadingNumber(portText) >= 32768) {
      continue;
    }

    const portKey = `${fields[0] ?? ''}/${portText}`;
    if (!EXPECTED_LISTENING_PORTS.includes(` ${portKey} `)) {
      seen.add(portKey);
    }
  }

  return [...seen]
    .sort(compareStrings)
    .reduce((text, portKey) => `${text}${portKey} `, '');
};
