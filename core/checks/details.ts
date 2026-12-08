// core/checks/details.ts — the deep diagnostic view: DoH/DoT/DNS/VPN/
// other-traffic stats for the window, rate limits and dropped packets,
// file drift, upkeep and the machine block. getDetails returns it
// typed — client/IP rows arrive already tag-resolved.
import { hostname } from 'node:os';
import { join } from 'node:path';

import type { RateLimitStats } from '../dnsdist/ratelimit.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { FileCheckResult } from './files.ts';
import type { ListSourcesStatus } from './lists.ts';

import {
  buildWildcardCertificatePath,
  readCertificateDaysLeft,
} from '../dnsdist/certs.ts';
import { readRateLimit } from '../dnsdist/ratelimit.ts';
import { readTodayStatsTotals } from '../dnsdist/stats.ts';
import {
  countAndSortValues,
  formatFixedDecimals,
  parseLeadingNumber,
} from '../pure/format.ts';
import { runFileCheck } from './files.ts';
import { createIpTagger } from './iptag.ts';
import { readListSourcesStatus } from './lists.ts';
import {
  collectOwnProcessIds,
  parseDfUsedAndSize,
  parseDiskUsageOutput,
  parseSensorsCore0Temperature,
  parseSmartctlOutput,
  parseTopMemoryProcesses,
  readDfOutput,
  readDiskUsageOutput,
  readMemoryInfo,
  readPressureStallAverage300,
  readPsOutput,
  readSensorsOutput,
  readSmartctlOutput,
  readThrottleCount,
} from './machine.ts';
import {
  extractDotSourceIps,
  filterAcceptedDotLines,
  filterBlockedDotLines,
  filterDroppedFirewallLines,
} from './ports.ts';
import {
  collectCaddyLogEntries,
  countOpenDotSockets,
  readWireGuardPeerCounts,
} from './probes.ts';
import { readCheckWindow } from './since.ts';
import { readBackupStatus } from './status.ts';

export interface CountRow {
  count: number;
  value: string;
}
export interface IpRow extends CountRow {
  tag: string;
}

export interface DetailsData {
  backup: {
    count: string;
    free: string;
    timestampSeconds: number;
  } | null;
  cert: { dotDays: number | null; mainDays: number | null };
  dirs: { path: string; size: number }[];
  disk: { size: number; used: number };
  dnsToday: { blocked: number; queries: number };
  dot: {
    accepted: IpRow[];
    blocked: number;
    connections: number;
    open: number | null;
  };
  dropped: { count: number; fields: string[] }[]; // top3 SRC/PROTO/DPT tuples
  files: FileCheckResult;
  hostname: string;
  limits: RateLimitStats;
  lists: ListSourcesStatus | null;
  mem: {
    swapMegabytes: number | null;
    totalMegabytes: number;
    usedMegabytes: number;
  };
  nowMilliseconds: number;
  other: {
    ipCount: number;
    ips: IpRow[]; // top3
    paths: CountRow[]; // top3, uri's first 24 chars
    requests: number;
    statuses: CountRow[];
  };
  psi: { cpu: string; io: string; memory: string }; // '' or the fixed-decimal value
  sinceSeconds: number;
  ssd: {
    badBlockCount: string;
    erases: string | undefined;
    failureCount: number;
    hostWrites32MiB: string | undefined;
    life: string | undefined;
    reallocatedEventCount: string;
    temperatureCelsius: string | undefined;
  } | null; // null ⇔ no smartctl output → rows skipped
  temperatureCelsius: number | null;
  throttled: string;
  top: string[]; // parseTopMemoryProcesses 'comm NM' rows — '-' in command when empty
  vpn: { active: number; lastHandshakeSeconds: number; peers: number };
}

export const getDetails = async (
  context: ServerContext,
): Promise<DetailsData> => {
  const nowMilliseconds = context.dependencies.nowMilliseconds ?? Date.now();
  const nowSeconds = Math.floor(nowMilliseconds / 1000);
  const tagger = await createIpTagger(context);
  const { kernel, start } = await readCheckWindow(context, nowMilliseconds);

  // the log window — every access-log line is web traffic (DoH does
  // not log here)
  const webEntries = collectCaddyLogEntries(context, start.startSeconds);

  const addTagsToCountRows = async (rows: CountRow[]): Promise<IpRow[]> => {
    const taggedRows: IpRow[] = [];
    for (const { count, value } of rows) {
      if (value === '') {
        continue;
      }
      taggedRows.push({ count, tag: await tagger.tagIp(value), value });
    }
    return taggedRows;
  };

  // the kernel window once: DoT accepts, DoT outbound blocks, dropped
  // lines (a spawn failure tolerates to zeros)
  const acceptedDotLines = filterAcceptedDotLines(kernel);
  const acceptedDotIpRows = await addTagsToCountRows(
    countAndSortValues(extractDotSourceIps(acceptedDotLines)).slice(0, 2),
  );
  const openDotSocketCount = await countOpenDotSockets(context);
  const blockedDotCount = filterBlockedDotLines(kernel).length;

  // today's dnsdist totals
  const today = readTodayStatsTotals(context, nowMilliseconds);

  // the WireGuard peers
  const {
    active: activeWireGuardPeerCount,
    lastHandshakeSeconds,
    peers,
  } = await readWireGuardPeerCounts(context);

  // the other traffic: request count, client IPs, statuses, paths
  const webRequestCount = webEntries.length;
  const webIpCounts = countAndSortValues(
    webEntries
      .map((entry) => entry.remoteIp)
      .filter((ip): ip is string => ip !== null),
  );
  const webStatusCounts = countAndSortValues(
    webEntries
      .map((entry) => entry.status)
      .filter((status): status is number => status !== null)
      .map(String),
  );
  const webPathCounts = countAndSortValues(
    webEntries
      .map((entry) => entry.uri?.slice(0, 24) ?? '')
      .filter((text) => text !== ''),
  ).slice(0, 3);
  const taggedWebIpRows = await addTagsToCountRows(webIpCounts.slice(0, 3));

  // security: limits, drops, files
  const rateLimitStats = readRateLimit(context);

  const droppedGroups = countAndSortValues(
    filterDroppedFirewallLines(kernel).map((line) =>
      line
        .trim()
        .split(/\s+/)
        .filter((field) => /^(SRC|PROTO|DPT)=/.test(field))
        .map((field) => field.replace(/^[A-Z]+=/, ''))
        .join(' '),
    ),
  ).slice(0, 3);
  const files = await runFileCheck(context, { accept: false });

  // upkeep rows
  const backupStatus = readBackupStatus(context);
  const wildcardCertificatePath = buildWildcardCertificatePath(context);
  // the same fetcher status the check's `Lists` row shows
  const lists = readListSourcesStatus(context, nowSeconds);

  // the machine values
  const memoryInfo = readMemoryInfo();
  const topMemoryRows = parseTopMemoryProcesses(
    await readPsOutput(context),
    collectOwnProcessIds(),
  );

  const psi = (name: string): string => {
    const pressureValue = readPressureStallAverage300(`/proc/pressure/${name}`);
    // one decimal of the avg300 value, '' when absent
    return pressureValue === null
      ? ''
      : formatFixedDecimals(Number(pressureValue), 1);
  };

  const smartctlOutput = await readSmartctlOutput(context);
  const smartctlStatus = parseSmartctlOutput(smartctlOutput);
  // the smartctl fields stay raw strings: missing values default at
  // use time and numeric fields coerce there
  const ssd =
    smartctlOutput === ''
      ? null
      : {
          badBlockCount:
            smartctlStatus.attributes.get('Initial_Bad_Block_Count') ?? '0',
          erases: smartctlStatus.attributes.get('Total_Erase_Count'),
          failureCount:
            (smartctlStatus.attributes.has('Program_Fail_Cnt_Total')
              ? parseLeadingNumber(
                  smartctlStatus.attributes.get('Program_Fail_Cnt_Total') ?? '',
                )
              : 0) +
            (smartctlStatus.attributes.has('Erase_Fail_Count_Total')
              ? parseLeadingNumber(
                  smartctlStatus.attributes.get('Erase_Fail_Count_Total') ?? '',
                )
              : 0),
          hostWrites32MiB: smartctlStatus.attributes.get('Host_Writes_32MiB'),
          life: smartctlStatus.attributes.get('Remaining_Lifetime_Perc'),
          reallocatedEventCount:
            smartctlStatus.attributes.get('Reallocated_Event_Count') ?? '0',
          temperatureCelsius: smartctlStatus.attributes.get(
            'Temperature_Celsius',
          ),
        };
  const diskUsageRows = parseDiskUsageOutput(
    await readDiskUsageOutput(context),
  );
  const temperatureCelsius = parseSensorsCore0Temperature(
    await readSensorsOutput(context),
  );
  const diskUsage = parseDfUsedAndSize(
    await readDfOutput(context, ['-BG', '--output=used,size', '/']),
  );

  return {
    backup: backupStatus,
    cert: {
      dotDays: readCertificateDaysLeft(
        join(context.dnsdistTlsDir, 'wildcard.crt'),
        nowSeconds,
      ),
      mainDays: readCertificateDaysLeft(wildcardCertificatePath, nowSeconds),
    },
    dirs: diskUsageRows,
    disk: diskUsage,
    dnsToday: { blocked: today.blocked, queries: today.queries },
    dot: {
      accepted: acceptedDotIpRows,
      blocked: blockedDotCount,
      connections: acceptedDotLines.length,
      open: openDotSocketCount,
    },
    dropped: droppedGroups.map(({ count, value }) => ({
      count,
      fields: value.split(/\s+/),
    })),
    files,
    hostname: hostname(),
    limits: rateLimitStats,
    lists,
    mem: {
      swapMegabytes: memoryInfo.swapUsedMegabytes,
      totalMegabytes: memoryInfo.totalMegabytes,
      usedMegabytes: memoryInfo.usedMegabytes,
    },
    nowMilliseconds,
    other: {
      ipCount: webIpCounts.length,
      ips: taggedWebIpRows,
      paths: webPathCounts,
      requests: webRequestCount,
      statuses: webStatusCounts,
    },
    psi: { cpu: psi('cpu'), io: psi('io'), memory: psi('memory') },
    sinceSeconds: start.startSeconds,
    ssd,
    temperatureCelsius,
    throttled: readThrottleCount(),
    top: topMemoryRows,
    vpn: { active: activeWireGuardPeerCount, lastHandshakeSeconds, peers },
  };
};
