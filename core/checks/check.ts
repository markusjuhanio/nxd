// core/checks/check.ts — getCheck collects the data for the health
// overview: services, certs, DoH/DoT/DNS/DNSSEC probes, the 24 h
// network numbers, machine gauges, status files and the warn list.
// The command renders the report verbatim. A stale or missing
// updates snapshot is refreshed before the display logic runs.
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';

import type { RateLimitStats } from '../dnsdist/ratelimit.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { JobState } from '../system/jobs.ts';
import type { UpdatesStatus } from '../system/updates.ts';
import type { FileCheckResult } from './files.ts';
import type { ListSourcesStatus } from './lists.ts';
import type { DnsProbeResults } from './probes.ts';

import { readAccountRows } from '../accounts/accounts.ts';
import { readCurrentBundleVersion } from '../cdb/bundle.ts';
import {
  buildWildcardCertificatePath,
  readCertificateDaysLeft,
  readCertificateEndDate,
} from '../dnsdist/certs.ts';
import { readRateLimit } from '../dnsdist/ratelimit.ts';
import { parseDohDump, readTodayStatsTotals } from '../dnsdist/stats.ts';
import { listScanEntries } from '../lists/entries.ts';
import { parseLeadingNumber } from '../pure/format.ts';
import { programPaths } from '../runtime/bin.ts';
import { parseEnvironmentFile } from '../runtime/config.ts';
import { run } from '../runtime/exec.ts';
import { modificationTimeSeconds, readIfExists } from '../runtime/fsx.ts';
import { type ScanDiscoveryRun, scanQueueDbPath } from '../scamwatch/queue.ts';
import { scanQueueStatus } from '../scamwatch/status.ts';
import { readJobStates } from '../system/jobs.ts';
import {
  readUpdateCheckStatus,
  refreshUpdateStatus,
} from '../system/updates.ts';
import { readProfiles } from '../users/users.ts';
import { runFileCheck } from './files.ts';
import { readListSourcesStatus } from './lists.ts';
import {
  collectOwnProcessIds,
  findTopProcess,
  parseDfLastLineNumber,
  parseDfUsedAndSize,
  parseSensorsCore0Temperature,
  parseSmartctlOutput,
  readCpuIdlePercent,
  readDfOutput,
  readLoadAverages,
  readMemoryInfo,
  readPressureStallAverage300,
  readSensorsOutput,
  readSmartctlOutput,
  readTopOutput,
  readUptimeSeconds,
  readUptimeText,
} from './machine.ts';
import {
  extractDotSourceIps,
  filterAcceptedDotLines,
  filterDroppedFirewallLines,
} from './ports.ts';
import {
  collectCaddyLogEntries,
  countOpenDotSockets,
  findUnexpectedListeningPorts,
  probeDohStatusCode,
  probeDotWireReply,
  readOldestProfileAgeDays,
  readWireGuardPeerCounts,
  runDnsProbes,
} from './probes.ts';
import { readCheckWindow } from './since.ts';
import { readBackupStatus } from './status.ts';

// the warn names that go to the `machine` half of
// the status line; everything else is `network`.
export const MACHINE_WARNING_NAMES = new Set([
  'memory',
  'swap',
  'disk',
  'temp',
  'load',
  'cpu-wait',
  'ssd',
  'reboot',
]);

// the watched services
export const CHECK_SERVICES = ['caddy', 'dnsdist', 'unbound', 'api'] as const;

export interface CheckData {
  backup: { count: string; free: string; ts: number } | null;
  // dnsdist's loaded bundle version vs the on-disk `current`
  bundle: { current: number | null; loaded: number | null };
  cert: { dotDays: number | null; dotSame: boolean; mainDays: number };
  counts: { accounts: number; profiles: number; users: number };
  disk: { size: number; used: number };
  dns: DnsProbeResults;
  doh: { lastTimestamp: number | null; reqs: number };
  dohCode: string;
  dot: { conns: number; ips: number; open: number | null };
  dotOk: boolean;
  dropped: number;
  files: FileCheckResult;
  hostname: string;
  idle: string;
  jobs: JobState[];
  limits: RateLimitStats;
  listening: string | null; // null = the `ss` probe failed
  lists: ListSourcesStatus | null;
  load: { l1: string; l15: string; l5: string };
  mem: {
    swapMb: number | null;
    totalMb: number;
    usedMb: number;
  };
  nowMs: number;
  other: { ips: number; reqs: number };
  profAgeDays: number | null;
  psi: string;
  queriesToday: { blocked: number; queries: number };
  reboot: boolean;
  rsyslog: string;
  scanDiscovery: ScanDiscoveryRun[] | null;
  scanEntries: { active: number; soonestMs: null | number } | null;
  scanReview: { candidates: number } | null;
  servicesDown: string[];
  sinceSec: number;
  ssd: { life: string | undefined; ok: boolean; tempC: string | undefined };
  tempC: number | null;
  top: string;
  updates: UpdatesStatus | null;
  // dnsdist's backend states from /run/dnsdist/upstream;
  // null when the file is missing/empty or holds no usable lines
  upstream: {
    active: 'unbound' | 'fallback' | 'none';
    fallback: 'up' | 'down' | 'unknown';
  } | null;
  uptime: string;
  vpn: { active: number; peers: number };
  warn: string[]; // push order, exactly as check-all built it
}

export const getCheck = async (context: ServerContext): Promise<CheckData> => {
  const domain =
    parseEnvironmentFile(readIfExists(context.configEnv) ?? '').DOMAIN ?? '';
  const mainCertificatePath = buildWildcardCertificatePath(context);
  // the store's profile rows feed every scan below
  // (a missing store reads as empty)
  const profileRows = readProfiles(context);
  const nowMilliseconds = context.dependencies.nowMilliseconds ?? Date.now();
  const nowSeconds = Math.floor(nowMilliseconds / 1000);
  const selfPids = collectOwnProcessIds();
  const warnings: string[] = [];

  // the services
  const servicesDown: string[] = [];
  for (const service of CHECK_SERVICES) {
    const result = await run([programPaths.systemctl, 'is-active', service], {
      allowFail: true,
      runner: context.dependencies.runner,
    });
    if (result.stdout.trim() !== 'active') {
      servicesDown.push(service);
    }
  }
  if (servicesDown.length > 0) {
    warnings.push('services');
  }

  // days left on the main cert and the DoT cert next to it. A missing
  // or unparsable end date reads as epoch 0, so mainDays stays a
  // number (a huge negative) instead of null.
  const mainCertificateEnd = readCertificateEndDate(mainCertificatePath);
  const mainDays =
    readCertificateDaysLeft(mainCertificatePath, nowSeconds) ??
    Math.trunc(-nowSeconds / 86400);
  if (mainDays < 30) {
    warnings.push('cert');
  }

  const dotCertificatePath = join(context.dnsdistTlsDir, 'wildcard.crt');
  const dotCertificateEnd = readCertificateEndDate(dotCertificatePath);
  let dotDays: number | null = null;
  let dotSame = false;
  if (dotCertificateEnd === '') {
    warnings.push('dot-cert');
  } else if (dotCertificateEnd !== mainCertificateEnd) {
    dotDays = readCertificateDaysLeft(dotCertificatePath, nowSeconds);
    if (dotDays !== null && dotDays < 21) {
      warnings.push('dot-cert');
    }
  } else {
    dotSame = true;
  }

  // the WireGuard peers and the active-in-300s count (the collector
  // also yields lastHandshakeSeconds; CheckData.vpn keeps only
  // {active, peers})
  const { active, peers } = await readWireGuardPeerCounts(context);

  // the kernel window once: dropped connections, DoT accepts, the
  // services' outbound blocks. A dead journalctl tolerates to zeros.
  const { kernel, start } = await readCheckWindow(context, nowMilliseconds);

  const dropped = filterDroppedFirewallLines(kernel).length;
  if (dropped > 50) {
    warnings.push('dropped');
  }

  const dotLines = filterAcceptedDotLines(kernel);

  const dnsdistOutboundBlockCount = kernel.filter((line) =>
    line.includes('DNSDIST-OUT'),
  ).length;
  if (dnsdistOutboundBlockCount > 0) {
    warnings.push('dnsdist-out');
  }

  const caddyOutboundBlockCount = kernel.filter((line) =>
    line.includes('CADDY-OUT'),
  ).length;
  if (caddyOutboundBlockCount > 0) {
    warnings.push('caddy-out');
  }

  // every non-empty log line must be good/nochg — accepts both the
  // old bare-response format and the new labeled `<host> <response>`
  // lines, so a mixed/transition log still reads correctly.
  const ovhLines = (readIfExists(context.ovhDynLog) ?? '')
    .split('\n')
    .filter((line) => line.trim() !== '');
  const ovhAge = nowSeconds - modificationTimeSeconds(context.ovhDynLog);
  if (
    ovhLines.length === 0 ||
    !ovhLines.every((line) => /(^| )(good|nochg)( |$)/.test(line)) ||
    ovhAge >= 900
  ) {
    warnings.push('ovh-dyn');
  }

  const dotConns = dotLines.length;
  const dotIps = new Set(extractDotSourceIps(dotLines)).size;

  // memory: MemAvailable plus the meminfo used/total. A missing
  // MemAvailable reads as null — `null < 200` would be true, so the
  // guard is explicit.
  const memoryInfo = readMemoryInfo();
  if (
    memoryInfo.memoryAvailableMegabytes !== null &&
    memoryInfo.memoryAvailableMegabytes < 200
  ) {
    warnings.push('memory');
  }

  // the root filesystem's free space (the warn) and used/size (the
  // Disk row)
  const availGb = parseDfLastLineNumber(
    await readDfOutput(context, ['-BG', '--output=avail', '/']),
  );
  if (availGb < 3) {
    warnings.push('disk');
  }

  const diskUsage = parseDfUsedAndSize(
    await readDfOutput(context, ['-BG', '--output=used,size', '/']),
  );

  // CPU temperature
  const tempC = parseSensorsCore0Temperature(await readSensorsOutput(context));
  if (tempC !== null && tempC > 80) {
    warnings.push('temp');
  }

  // SSD health. The attributes stay raw strings: a numeric compare
  // treats a non-integer as no-match instead of coercing it, and empty
  // does not default to 0 — so the compares use parseIntegerAttribute.
  const smartctlStatus = parseSmartctlOutput(await readSmartctlOutput(context));
  const ssdLifeText = smartctlStatus.attributes.get('Remaining_Lifetime_Perc');
  const ssdTemperatureText = smartctlStatus.attributes.get(
    'Temperature_Celsius',
  );

  const parseIntegerAttribute = (
    attributeText: string | undefined,
  ): number | null =>
    attributeText !== undefined && /^[+-]?\d+$/.test(attributeText)
      ? Number(attributeText)
      : null;
  const ssdLife = parseIntegerAttribute(ssdLifeText);
  const ssdTemperature = parseIntegerAttribute(ssdTemperatureText);

  const ssdFailureCount = [
    'Reallocated_Event_Count',
    'Program_Fail_Cnt_Total',
    'Erase_Fail_Count_Total',
  ].reduce(
    (total, name) =>
      total +
      (smartctlStatus.attributes.has(name)
        ? parseLeadingNumber(smartctlStatus.attributes.get(name) ?? '')
        : 0),
    0,
  );

  const ssdOk =
    smartctlStatus.passedCount === 1 &&
    ssdFailureCount <= 0 &&
    (ssdLifeText === undefined || ssdLife === null || ssdLife >= 80) &&
    (ssdTemperatureText === undefined ||
      ssdTemperature === null ||
      ssdTemperature <= 60);
  if (!ssdOk) {
    warnings.push('ssd');
  }

  // load
  const { fifteenMinutes, fiveMinutes, oneMinute } = readLoadAverages();
  const fifteenMinuteLoadInteger = fifteenMinutes.split('.')[0];
  if (
    /^[0-9]+$/.test(fifteenMinuteLoadInteger) &&
    Number(fifteenMinuteLoadInteger) >= 1
  ) {
    warnings.push('load');
  }

  // CPU pressure (some avg300)
  const psi = readPressureStallAverage300('/proc/pressure/cpu') ?? '0';
  const cpuPressureInteger = psi.split('.')[0];
  if (/^[0-9]+$/.test(cpuPressureInteger) && Number(cpuPressureInteger) >= 10) {
    warnings.push('cpu-wait');
  }

  // swap (a missing meminfo value never warns)
  if (
    memoryInfo.swapUsedMegabytes !== null &&
    memoryInfo.swapUsedMegabytes > 100
  ) {
    warnings.push('swap');
  }

  // the cpuidle share (read but not shown)
  const cpuIdle = readCpuIdlePercent(readUptimeSeconds());

  // the top process of the second snapshot
  const topProcess =
    findTopProcess(await readTopOutput(context), selfPids) ?? 'n/a';

  // the DoH self-check through the client path (Caddy's :443 wildcard
  // route → dnsdist); the first profile's sni is the credential,
  // falling back to test.<domain> like the DoT probe below
  const dohCode = await probeDohStatusCode({
    sni: profileRows[0]?.sni || `test.${domain}`,
  });
  if (dohCode !== '200') {
    warnings.push('doh-test');
  }

  // the DoT wire probe with the first sni name (empty falls back to
  // test.<domain> here too)
  const sni = profileRows[0]?.sni || `test.${domain}`;
  const dotOk = await probeDotWireReply({ sni });
  if (!dotOk) {
    warnings.push('dot-test');
  }

  // DNS resolves, ads are blocked, DNSSEC validates
  const dnsProbeResults = await runDnsProbes(context);
  if (dnsProbeResults.dnsok === '') {
    warnings.push('dns-test');
  }
  if (dnsProbeResults.adblock === 'NOT blocked') {
    warnings.push('adblock');
  }
  if (dnsProbeResults.dnssec === 'FAIL') {
    warnings.push('dnssec');
  }

  // the update snapshot: refreshed when the caddy binary is newer than
  // its TS= (or the file is missing), then read back fresh
  let updateStatus = readUpdateCheckStatus(context);
  const newestInput = modificationTimeSeconds(programPaths.caddy);
  if (
    updateStatus === null ||
    updateStatus.ts === null ||
    newestInput > updateStatus.ts
  ) {
    try {
      await refreshUpdateStatus(context);
    } catch {
      // a failed refresh keeps the old file — display what is there
    }
    updateStatus = readUpdateCheckStatus(context);
  }

  if (updateStatus === null) {
    warnings.push('update-check');
  } else if (
    updateStatus.ts !== null &&
    nowSeconds - updateStatus.ts > 172800
  ) {
    warnings.push('update-check');
  } else if (updateStatus.upd !== '') {
    warnings.push('update');
  }
  if (updateStatus !== null && updateStatus.err !== '') {
    warnings.push('update-check');
  }

  // the oldest signed profile (an empty glob gives an empty age)
  const profileAge = readOldestProfileAgeDays(context, nowSeconds);
  if (profileAge !== null && profileAge > 9) {
    warnings.push('profile-old');
  }

  // the DoT sockets held open
  const openDotSocketCount = await countOpenDotSockets(context);

  // the caddy log window — every line is web traffic (DoH does not
  // log here)
  const entries = collectCaddyLogEntries(context, start.startSeconds);
  const otherIps = new Set(
    entries
      .map((entry) => entry.remoteIp)
      .filter((ip): ip is string => ip !== null),
  ).size;

  // unexpected listening ports; a failed `ss` probe (null) warns too —
  // it must not show as "Listening · OK"
  const unexpectedListeningPorts = await findUnexpectedListeningPorts(context);
  if (unexpectedListeningPorts === null || unexpectedListeningPorts !== '') {
    warnings.push('listening');
  }

  // the request count cap and the file drift
  if (entries.length > 500) {
    warnings.push('caddy-requests');
  }

  const files = await runFileCheck(context, { accept: false });
  // a crash mid-run warns too — the text it truncated may still read OK
  if (files.kind !== 'ok' || files.crash !== null) {
    warnings.push('files');
  }

  // the admin status files
  const backupStatus = readBackupStatus(context);
  if (backupStatus === null) {
    warnings.push('backup');
  } else if (
    Math.trunc((nowSeconds - backupStatus.timestampSeconds) / 3600) > 36
  ) {
    warnings.push('backup');
  }

  // the Admin log row probes the rsyslog daemon — the same is-active
  // probe as the CHECK_SERVICES probes above
  const rsyslog = (
    await run([programPaths.systemctl, 'is-active', 'rsyslog'], {
      allowFail: true,
      runner: context.dependencies.runner,
    })
  ).stdout.trim();
  if (rsyslog !== 'active') {
    warnings.push('admin-log');
  }

  // the lists fetcher status: a failed download, a stale list or an
  // empty table trips the 'lists' warn (a missing store reads null —
  // the row renders 'unknown')
  const lists = readListSourcesStatus(context, nowSeconds);
  if (lists === null || lists.bad > 0 || lists.total === 0) {
    warnings.push('lists');
  }

  // the Bundle row's data: the version dnsdist reports it loaded vs
  // the on-disk `current` MANIFEST. Any drift — missing, behind or
  // ahead — means dnsdist is not running the bundle on disk.
  const loadedText = (readIfExists(context.dnsdistBundleVersion) ?? '').trim();
  const bundle = {
    current: readCurrentBundleVersion(context),
    loaded: /^\d+$/.test(loadedText) ? Number(loadedText) : null,
  };
  if (bundle.loaded !== bundle.current) {
    warnings.push('bundle');
  }

  // one status file per cron job under adminAuditDir/jobs, plus the
  // bundle pair above as a derived entry; any non-ok state warns
  const jobs = readJobStates(context, nowSeconds, bundle);
  if (jobs.some((job) => job.state !== 'ok')) {
    warnings.push('jobs');
  }

  // the Resolver row's data: dnsdist's maintenance() dumps
  // getServers() as name=up|down lines. A missing or empty file, or
  // any unrecognized line, reads as null (the row shows 'unknown', no
  // warn). unbound down means traffic sits on the fallback path, and
  // dns4eu down means failover would fail — both warn.
  const upstreamLines = readIfExists(context.dnsdistUpstream);
  const upstreamStates = new Map<string, string>();
  let upstreamUsable = upstreamLines !== null;

  if (upstreamLines !== null) {
    for (const line of upstreamLines.split('\n')) {
      const trimmedLine = line.trim();
      if (trimmedLine === '') {
        continue;
      }
      const match = /^([a-z0-9-]+)=(up|down)$/.exec(trimmedLine);
      if (match === null || (match[1] !== 'unbound' && match[1] !== 'dns4eu')) {
        upstreamUsable = false;
        break;
      }
      upstreamStates.set(match[1], match[2]);
    }
    upstreamUsable = upstreamUsable && upstreamStates.size > 0;
  }

  const unboundState = upstreamStates.get('unbound');
  const dns4euState = upstreamStates.get('dns4eu');
  const upstream: CheckData['upstream'] =
    upstreamUsable && unboundState !== undefined
      ? {
          active:
            unboundState === 'up'
              ? 'unbound'
              : dns4euState === 'down'
                ? 'none'
                : 'fallback',
          fallback:
            dns4euState === 'up' || dns4euState === 'down'
              ? dns4euState
              : 'unknown',
        }
      : null;
  if (upstream !== null) {
    if (upstream.active !== 'unbound') {
      warnings.push('fallback');
    }
    if (upstream.fallback === 'down') {
      warnings.push('fallback-down');
    }
  }

  // the DoH USAGE row's data: dnsdist dumps per-minute query buckets
  // and the last hit. A bucket counts when its minute overlaps the
  // window start; a missing file reads as 0/never.
  const { buckets: dohBuckets, lastTimestamp: dohLastTimestamp } = parseDohDump(
    readIfExists(context.dnsdistDoh) ?? '',
  );
  const dohWindowStartMinute = Math.floor(start.startSeconds / 60) * 60;

  let dohReqs = 0;
  for (const [minuteEpoch, requestCount] of dohBuckets) {
    if (minuteEpoch >= dohWindowStartMinute) {
      dohReqs += requestCount;
    }
  }

  // today's dnsdist totals
  const today = readTodayStatsTotals(context, nowMilliseconds);

  // the reboot-required marker
  const reboot = existsSync(context.rebootRequired);
  if (reboot) {
    warnings.push('reboot');
  }

  // users and profiles from the store's profile rows, accounts from
  // the store (a missing store counts 0)
  const users = new Set(profileRows.map((profileRow) => profileRow.user)).size;
  const profiles = profileRows.length;
  const accounts = readAccountRows(context).length;

  // scam candidates awaiting review and per-source discovery last
  // runs; null when the queue DB is absent — reading it would create
  // it — or unreadable. The check must never break on the scan queue.
  let scanReview: CheckData['scanReview'] = null;
  let scanDiscovery: CheckData['scanDiscovery'] = null;
  if (existsSync(scanQueueDbPath(context))) {
    try {
      const status = scanQueueStatus(context);
      scanReview = { candidates: status.candidates };
      scanDiscovery = status.discoveryRuns;
    } catch {
      scanReview = null;
      scanDiscovery = null;
    }
  }

  if (scanReview !== null && scanReview.candidates > 0) {
    warnings.push('scan-review');
  }

  // the DOMAIN SCAN Entries row: active scan_entries
  // (manual and scan-published) with the soonest expiry. Null when the
  // store cannot be read, like the scan queue fields above.
  let scanEntries: CheckData['scanEntries'] = null;
  if (existsSync(context.dataDb)) {
    try {
      const scanEntryRows = listScanEntries(context).filter(
        (row) => row.state === 'active',
      );
      scanEntries = {
        active: scanEntryRows.length,
        soonestMs:
          scanEntryRows.length === 0
            ? null
            : Math.min(...scanEntryRows.map((row) => row.expiresMs)),
      };
    } catch {
      scanEntries = null;
    }
  }

  return {
    backup:
      backupStatus === null
        ? null
        : {
            count: backupStatus.count,
            free: backupStatus.free,
            ts: backupStatus.timestampSeconds,
          },
    bundle,
    cert: { dotDays, dotSame, mainDays },
    counts: { accounts, profiles, users },
    disk: { size: diskUsage.size, used: diskUsage.used },
    dns: dnsProbeResults,
    doh: { lastTimestamp: dohLastTimestamp, reqs: dohReqs },
    dohCode,
    dot: { conns: dotConns, ips: dotIps, open: openDotSocketCount },
    dotOk,
    dropped,
    files,
    hostname: hostname(),
    idle: cpuIdle,
    jobs,
    limits: readRateLimit(context),
    listening: unexpectedListeningPorts,
    lists,
    load: { l1: oneMinute, l15: fifteenMinutes, l5: fiveMinutes },
    mem: {
      swapMb: memoryInfo.swapUsedMegabytes,
      totalMb: memoryInfo.totalMegabytes,
      usedMb: memoryInfo.usedMegabytes,
    },
    nowMs: nowMilliseconds,
    other: { ips: otherIps, reqs: entries.length },
    profAgeDays: profileAge,
    psi,
    queriesToday: { blocked: today.blocked, queries: today.queries },
    reboot,
    rsyslog,
    scanDiscovery,
    scanEntries,
    scanReview,
    servicesDown,
    sinceSec: start.startSeconds,
    ssd: { life: ssdLifeText, ok: ssdOk, tempC: ssdTemperatureText },
    tempC,
    top: topProcess,
    updates: updateStatus,
    upstream,
    uptime: readUptimeText(),
    vpn: { active, peers },
    warn: warnings,
  };
};
