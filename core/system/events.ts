// core/system/events.ts — real-time view of DoT, VPN, web, firewall and
// rate-limit events. streams run as stream() children with JS line
// parsers, polls run as intervals; stream()'s killOnExit kills all on
// exit/signals. one journalctl -k stream feeds the kernel-log matchers;
// access-log lines parse through parseCaddyLogEntry.
import type { ServerContext } from '../runtime/context.ts';
import type { StreamHandle } from '../runtime/exec-stream.ts';

import { createIpTagger, type IpTagger } from '../checks/iptag.ts';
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
import { parseCaddyLogEntry } from './caddy.ts';

const ANSI_ESCAPE = '\u001b';

// control bytes inside a log-derived field die at extraction — the
// emit templates' own color escapes are added after. written as a
// negated class (printable ASCII and the non-ASCII range stay allowed)
// to keep no-control-regex quiet.
const stripControlCharacters = (text: string): string => {
  return text.replace(/[^\x20-\x7e\u0080-\uffff]/g, '');
};

// the emitted rows are single lines; an over-long field ends with '~'
// instead of wrapping. the WEB uri and the SUDO/FILE texts clip at
// different lengths.
const WEB_URI_MAX_LENGTH = 28;
const TEXT_MAX_LENGTH = 36;
const clipToMaxLength = (text: string, maxLength: number): string => {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}~` : text;
};

// the poll intervals: ratelimit.stats deltas, WireGuard handshakes, and
// Node's setInterval ceiling (2^31 ms, ~24.8 days) that the DoH window
// clamps to.
const LIMIT_POLL_MILLISECONDS = 2000;
const VPN_POLL_MILLISECONDS = 5000;
const MAX_TIMER_MILLISECONDS = 2147483647;

// per-stream line ordering: a slow PTR lookup must not let later lines
// print first. the .catch keeps the queue alive when a handler ever
// rejects — without it tail stays rejected and every later line is
// silently skipped.
export const createSerializedLineHandler = (
  handler: (line: string) => Promise<void>,
): ((line: string) => void) => {
  let tail = Promise.resolve();
  return (line) => {
    tail = tail.then(() => handler(line)).catch(() => {});
  };
};

// journalctl -o short: "Nov 16 12:34:56 host daemon: …" — the third
// field is the time.
const extractSyslogTime = (line: string): string => {
  return stripControlCharacters(line.trim().split(/\s+/)[2] ?? '');
};

// %H:%M:%S of epoch milliseconds, local time.
const formatTimeOfDay = (milliseconds: number): string =>
  formatLocalDateTime(milliseconds).slice(11);

const formatCurrentTimeOfDay = (): string => formatTimeOfDay(Date.now());

// DoH window accumulator for the `N req/Ns` ticks: each call adds the
// dump's growth since the last call and, once `now - since` reaches the
// intervalSeconds window, returns the total (0-growth windows return
// null). a missing dump restarts the window — the file is rewritten
// every second while dnsdist runs, so a gap means the counters are gone.
export const createDohRequestWindow = (
  intervalSeconds: number,
  seedText: string | null,
  startNow = Date.now(),
): ((text: string | null, now: number) => number | null) => {
  const previousBuckets = parseDohDump(seedText ?? '').buckets;
  const windowMilliseconds = intervalSeconds * 1000;
  let accumulatedRequests = 0;
  let since = startNow;
  return (text, now) => {
    if (text === null) {
      accumulatedRequests = 0;
      since = now;
      return null;
    }
    accumulatedRequests += updateDohBucketsAndCountNewRequests(
      previousBuckets,
      text,
    );
    if (now - since < windowMilliseconds) {
      return null;
    }
    const requestCount = accumulatedRequests;
    accumulatedRequests = 0;
    since = now;
    return requestCount > 0 ? requestCount : null;
  };
};

const createAccessLogLineHandler = (
  tagger: IpTagger,
  emit: (line: string) => void,
): ((line: string) => void) => {
  return createSerializedLineHandler(async (line) => {
    const entry = parseCaddyLogEntry(line);
    const timestamp = entry.ts ?? 0;
    const ip = stripControlCharacters(entry.remoteIp ?? '');
    const code = entry.status === null ? '' : String(entry.status);
    const method = stripControlCharacters(entry.method ?? '');
    let uri = stripControlCharacters(entry.uri ?? '');
    uri = uri.replace(/\/p-[A-Za-z0-9_-]+/g, '/p-***');
    uri = clipToMaxLength(uri, WEB_URI_MAX_LENGTH);

    let color: string;
    if (/^[45]/.test(code)) {
      color = `${ANSI_ESCAPE}[33m`;
    } else if (Number(code) === 0) {
      color = `${ANSI_ESCAPE}[2m`;
    } else {
      color = `${ANSI_ESCAPE}[32m`;
    }
    const tag = stripControlCharacters(await tagger.tagIp(ip)); // PTR-derived — remote-controlled text
    emit(
      `${formatTimeOfDay(timestamp * 1000)}  ${color}WEB   ${code} ${method} ${uri} · ${ip} · ${tag}${ANSI_ESCAPE}[0m`,
    );
  });
};

const createKernelLineHandlers = (
  tagger: IpTagger,
  emit: (line: string) => void,
): {
  dotLine: (line: string) => void;
  firewallLine: (line: string) => void;
  outboundLine: (line: string) => void;
} => {
  let lastAllowedDotSourceIp = '';
  const firewallLine = createSerializedLineHandler(async (line: string) => {
    if (!line.includes('UFW BLOCK')) {
      return;
    }
    if (/DST=(224|239|255)\./.test(line)) {
      return;
    }
    let sourceIp = '';
    let destinationPort = '';
    let protocol = '';
    let isSyn = false;
    for (const field of line.split(/\s+/)) {
      if (field.startsWith('SRC=')) {
        sourceIp = stripControlCharacters(field.slice(4));
      }
      if (field.startsWith('DPT=')) {
        destinationPort = stripControlCharacters(field.slice(4));
      }
      if (field.startsWith('PROTO=')) {
        protocol = stripControlCharacters(field.slice(6));
      }
      if (field === 'SYN') {
        isSyn = true;
      }
    }

    // re-connects to web/DoT ports are routine — only SYNs print
    const destinationPortNumber = Number(destinationPort);
    if (
      (destinationPortNumber === 80 ||
        destinationPortNumber === 443 ||
        destinationPortNumber === 853) &&
      !isSyn
    ) {
      return;
    }

    const peerTag = /^[0-9.]+$/.test(sourceIp)
      ? stripControlCharacters(await tagger.tagIp(sourceIp))
      : '-';
    emit(
      `${extractSyslogTime(line)}  ${ANSI_ESCAPE}[31mFW    ${sourceIp} -> ${destinationPort === '' ? '-' : `:${destinationPort}`} ${protocol} · ${peerTag}${ANSI_ESCAPE}[0m`,
    );
  });
  const dotLine = createSerializedLineHandler(async (line: string) => {
    if (!/DOT-REAL|UFW ALLOW.* DPT=853 /.test(line)) {
      return;
    }
    if (/UFW ALLOW/.test(line)) {
      // last ^SRC= field wins
      let sourceIp = '';
      for (const field of line.split(/\s+/)) {
        if (field.startsWith('SRC=')) {
          sourceIp = stripControlCharacters(field.slice(4));
        }
      }
      lastAllowedDotSourceIp = sourceIp;
      return;
    }
    const ip = lastAllowedDotSourceIp === '' ? 'local' : lastAllowedDotSourceIp;
    lastAllowedDotSourceIp = '';
    const peerTag = /^[0-9.]+$/.test(ip)
      ? stripControlCharacters(await tagger.tagIp(ip))
      : '-';
    emit(
      `${extractSyslogTime(line)}  ${ANSI_ESCAPE}[36mDoT   conn · ${ip} · ${peerTag}${ANSI_ESCAPE}[0m`,
    );
  });
  const outboundLine = (line: string) => {
    let serviceName = '';
    if (line.includes('DNSDIST-OUT')) {
      serviceName = 'dnsdist';
    } else if (line.includes('CADDY-OUT')) {
      serviceName = 'caddy';
    }
    if (serviceName === '') {
      return;
    }
    // extract the DST= and DPT= fields
    let destination = '';
    let port = '';
    for (const field of line.split(/\s+/)) {
      if (field.startsWith('DST=')) {
        destination = stripControlCharacters(field.slice(4));
      }
      if (field.startsWith('DPT=')) {
        port = stripControlCharacters(field.slice(4));
      }
    }
    emit(
      `${extractSyslogTime(line)}  ${ANSI_ESCAPE}[31mOUT   ${serviceName} · ${destination}:${port} blocked${ANSI_ESCAPE}[0m`,
    );
  };
  return { dotLine, firewallLine, outboundLine };
};

const createAuthLineHandler = (
  tagger: IpTagger,
  emit: (line: string) => void,
): ((line: string) => void) => {
  return createSerializedLineHandler(async (line) => {
    if (/sudo/.test(line)) {
      const user = stripControlCharacters(line.trim().split(/\s+/)[5] ?? '');
      if (/incorrect password attempt/.test(line)) {
        emit(
          `${extractSyslogTime(line)}  ${ANSI_ESCAPE}[31mSUDO  wrong password · ${user}${ANSI_ESCAPE}[0m`,
        );
        return;
      }

      const commandMatch = /COMMAND=.*/.exec(line);
      if (commandMatch === null) {
        return;
      }
      let commandText = stripControlCharacters(commandMatch[0].slice(8));
      if (/live\.(sh|ts)/.test(commandText)) {
        return;
      }
      commandText = commandText.replace(/^\/[^ ]*\//, '');
      commandText = clipToMaxLength(commandText, TEXT_MAX_LENGTH);
      emit(
        `${extractSyslogTime(line)}  ${ANSI_ESCAPE}[33mSUDO  ${user} · ${commandText}${ANSI_ESCAPE}[0m`,
      );
      return;
    }

    let user = '';
    let sourceIp = '';
    const fields = line.split(/\s+/);
    for (let index = 0; index < fields.length; index++) {
      if (fields[index] === 'from') {
        sourceIp = fields[index + 1] ?? '';
      }
      if (fields[index] === 'for') {
        user = fields[index + 1] ?? '';
        if (user === 'invalid') {
          user = fields[index + 3] ?? '';
        }
      }
      if (fields[index] === 'user' && fields[index - 1] === 'Invalid') {
        user = fields[index + 1] ?? '';
      }
    }

    let color: string;
    let actionLabel: string;
    if (/Accepted /.test(line)) {
      color = `${ANSI_ESCAPE}[33m`;
      actionLabel = 'login';
    } else if (
      /Invalid user /.test(line) ||
      (/Failed /.test(line) && !/invalid user/.test(line))
    ) {
      color = `${ANSI_ESCAPE}[31m`;
      actionLabel = 'failed';
    } else {
      return;
    }
    user = stripControlCharacters(user);
    sourceIp = stripControlCharacters(sourceIp);
    const peerTag = /^[0-9.]+$/.test(sourceIp)
      ? stripControlCharacters(await tagger.tagIp(sourceIp))
      : '-';
    emit(
      `${extractSyslogTime(line)}  ${color}SSH   ${actionLabel} · ${user} · ${sourceIp} · ${peerTag}${ANSI_ESCAPE}[0m`,
    );
  });
};

const createFileChangeLineHandler = (
  emit: (line: string) => void,
): ((line: string) => void) => {
  return (line) => {
    // the time chars of the first field, and the rest of the line
    // after the first space
    const timestamp = stripControlCharacters(
      (line.trim().split(/\s+/)[0] ?? '').slice(11, 19),
    );
    const spaceIndex = line.indexOf(' ');
    const changeText = clipToMaxLength(
      stripControlCharacters(
        spaceIndex < 0 ? line : line.slice(spaceIndex + 1),
      ),
      TEXT_MAX_LENGTH,
    );
    emit(
      `${timestamp}  ${ANSI_ESCAPE}[31mFILE  changed · ${changeText}${ANSI_ESCAPE}[0m`,
    );
  };
};

const startLimitPoll = (
  context: ServerContext,
  emit: (line: string) => void,
): NodeJS.Timeout => {
  const lastLimitValues = new Map<string, number>();
  for (const { key, value } of parseRateLimitEntries(
    readIfExists(context.ratelimitStats) ?? '',
  )) {
    if (/^[0-9]+$/.test(value)) {
      lastLimitValues.set(key, Number(value));
    }
  }
  const limitTimer = setInterval(() => {
    const text = readIfExists(context.ratelimitStats);
    if (text === null) {
      return; // unreadable stats file → skip this tick
    }
    for (const { key, value } of parseRateLimitEntries(text)) {
      if (!/^[0-9]+$/.test(value)) {
        continue;
      }
      const delta = Number(value) - (lastLimitValues.get(key) ?? 0);
      if (delta > 0) {
        emit(
          `${formatCurrentTimeOfDay()}  ${ANSI_ESCAPE}[35mLIMIT +${delta} refused · ${stripControlCharacters(key)}${ANSI_ESCAPE}[0m`,
        );
      }
      lastLimitValues.set(key, Number(value));
    }
  }, LIMIT_POLL_MILLISECONDS);
  limitTimer.unref();
  return limitTimer;
};

const startDohPoll = (
  context: ServerContext,
  emit: (line: string) => void,
  intervalSeconds: number,
): NodeJS.Timeout => {
  // the poll is the window so every tick closes it exactly; the clamp
  // only guards Node's ~24.8-day (2^31 ms) timer overflow.
  const dohMilliseconds = intervalSeconds * 1000;
  const dohTick = createDohRequestWindow(
    intervalSeconds,
    readIfExists(context.dnsdistDoh),
  );
  const dohTimer = setInterval(
    () => {
      const requestCount = dohTick(
        readIfExists(context.dnsdistDoh),
        Date.now(),
      );
      if (requestCount !== null) {
        emit(
          `${formatCurrentTimeOfDay()}  ${ANSI_ESCAPE}[36mDoH   ${requestCount} req/${intervalSeconds}s${ANSI_ESCAPE}[0m`,
        );
      }
    },
    Math.min(dohMilliseconds, MAX_TIMER_MILLISECONDS),
  );
  dohTimer.unref();
  return dohTimer;
};

const startVpnPoll = async (
  context: ServerContext,
  emit: (line: string) => void,
): Promise<NodeJS.Timeout> => {
  const readWireGuardShowOutput = async (what: string): Promise<string> => {
    try {
      return (
        await run([programPaths.wg, 'show', 'wg0', what], {
          allowFail: true,
          runner: context.dependencies.runner,
          stderr: 'ignore', // silent probe
        })
      ).stdout;
    } catch {
      return '';
    }
  };

  // the seed map: a changed timestamp string later prints as a new
  // handshake, except '0' (no handshake yet)
  const handshakeByPublicKey = new Map<string, string>();
  for (const row of parseWireGuardShowRows(
    await readWireGuardShowOutput('latest-handshakes'),
  )) {
    if (row.value !== '') {
      handshakeByPublicKey.set(row.key, row.value);
    }
  }

  const vpnTimer = setInterval(() => {
    void (async () => {
      for (const row of parseWireGuardShowRows(
        await readWireGuardShowOutput('latest-handshakes'),
      )) {
        if (row.value === '') {
          continue;
        }
        const publicKey = row.key;
        const handshakeText = row.value;
        if (
          handshakeText !== '0' &&
          (handshakeByPublicKey.get(publicKey) ?? '0') !== handshakeText
        ) {
          // every matching line prints; the part before / is the ip
          const peerIp = stripControlCharacters(
            parseWireGuardShowRows(await readWireGuardShowOutput('allowed-ips'))
              .filter((row) => row.key === publicKey)
              .map((row) => row.value.split('/')[0])
              .join('\n'),
          );
          emit(
            `${formatCurrentTimeOfDay()}  ${ANSI_ESCAPE}[36mVPN   ${peerIp} handshake${ANSI_ESCAPE}[0m`,
          );
        }
        handshakeByPublicKey.set(publicKey, handshakeText);
      }
    })();
  }, VPN_POLL_MILLISECONDS);
  vpnTimer.unref();
  return vpnTimer;
};

export const streamLiveEvents = async (
  context: ServerContext,
  emit: (line: string) => void,
  intervalSeconds = 30,
): Promise<void> => {
  const tagger = await createIpTagger(context);

  // clear the screen, then the header
  await run([programPaths.clear], {
    allowFail: true,
    runner: context.dependencies.runner,
    stdout: 'inherit',
  });
  emit(
    `live: DoH per ${intervalSeconds} s, DoT, SSH, SUDO, FILE, VPN, WEB, FW, OUT, LIMIT · ctrl-c to quit`,
  );

  const handles: StreamHandle[] = [];
  const streamOptions = {
    runner: context.dependencies.runner,
    stderr: 'ignore' as const,
  }; // silent probes

  // access.log: every line is WEB (DoH does not log there)
  handles.push(
    stream(
      [programPaths.tail, '-n0', '-F', `${context.caddyLogDir}/access.log`],
      {
        ...streamOptions,
        onLine: createAccessLogLineHandler(tagger, emit),
      },
    ),
  );

  // one journalctl -k -f stream feeds the three kernel-log matchers;
  // each keeps its own serialized queue so per-matcher line order is
  // unchanged
  const kernelLines = createKernelLineHandlers(tagger, emit);
  handles.push(
    stream(
      [programPaths.journalctl, '-k', '-f', '-n0', '--no-pager', '-o', 'short'],
      {
        ...streamOptions,
        onLine: (line) => {
          kernelLines.firewallLine(line);
          kernelLines.dotLine(line);
          kernelLines.outboundLine(line);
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
        ...streamOptions,
        onLine: createAuthLineHandler(tagger, emit),
      },
    ),
  );

  // file changes from the admin-audit log
  handles.push(
    stream(
      [programPaths.tail, '-n0', '-F', `${context.adminAuditDir}/files.log`],
      {
        ...streamOptions,
        onLine: createFileChangeLineHandler(emit),
      },
    ),
  );

  // LIMIT: ratelimit.stats deltas every 2 s
  const limitTimer = startLimitPoll(context, emit);

  // DoH ticks: the per-minute buckets dnsdist dumps to /run/dnsdist/doh
  // (the same file check's DoH row reads — counts only, no new logging),
  // summed over the intervalSeconds window.
  const dohTimer = startDohPoll(context, emit, intervalSeconds);

  // VPN: new WireGuard handshakes every 5 s
  const vpnTimer = await startVpnPoll(context, emit);

  // stay alive until the streams die
  await Promise.all(handles.map((handle) => handle.closed));
  clearInterval(limitTimer);
  clearInterval(dohTimer);
  clearInterval(vpnTimer);
};
