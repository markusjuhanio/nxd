// core/checks/details.ts — the deep diagnostic view (ports
// check-details.sh, no set -e): DoH/DoT/DNS/VPN/other-traffic stats for
// the window, rate limits and dropped packets, file drift, upkeep and
// the machine block. getDetails returns all of it typed — client/IP rows
// arrive already tag-resolved — and the command renders the report
// (check-details.sh:129-175) verbatim.
import { hostname } from 'node:os';
import { join } from 'node:path';

import type { RatelimitStats } from '../dnsdist/ratelimit.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { FileCheckResult } from './files.ts';
import type { ListsStatus } from './lists.ts';

import { certDays, wildcardCrt } from '../dnsdist/certs.ts';
import { readRatelimit } from '../dnsdist/ratelimit.ts';
import { todayTotals } from '../dnsdist/stats.ts';
import { awkNum, countList, fmtF } from '../pure/format.ts';
import { checkFiles } from './files.ts';
import { makeIpTagger } from './iptag.ts';
import { listsStatus } from './lists.ts';
import {
  dfText,
  dfUsedSize,
  duText,
  memInfo,
  ownPidChain,
  parseDu,
  parseSensorsCore0,
  parseSmartctl,
  psiAvg300,
  psText,
  psTop,
  sensorsText,
  smartctlText,
  throttleCount,
} from './machine.ts';
import {
  dotAcceptedLines,
  dotBlockedLines,
  dotSrcIps,
  droppedLines,
} from './ports.ts';
import { caddyEntries, dotOpen, wgPeers } from './probes.ts';
import { checkWindow } from './since.ts';
import { backupStatus } from './status.ts';

export interface CountRow {
  n: number;
  v: string;
}
export interface IpRow extends CountRow {
  tag: string;
}

export interface DetailsData {
  backup: {
    count: string;
    free: string;
    ts: number;
  } | null;
  cert: { dot: number | null; main: number | null };
  dirs: { path: string; size: number }[];
  disk: { size: number; used: number };
  dnsToday: { blocked: number; queries: number };
  dot: {
    accepted: IpRow[];
    blocked: number;
    conns: number;
    open: number | null;
  };
  dropped: { fields: string[]; n: number }[]; // top3 SRC/PROTO/DPT tuples
  files: FileCheckResult;
  hostname: string;
  limits: RatelimitStats;
  lists: ListsStatus | null;
  mem: { swapMb: number | null; totalMb: number; usedMb: number };
  nowMs: number;
  other: {
    ipCount: number;
    ips: IpRow[]; // top3
    paths: CountRow[]; // top3, uri's first 24 chars
    reqs: number;
    statuses: CountRow[];
  };
  psi: { cpu: string; io: string; memory: string }; // '' or the fmtF value
  sinceSec: number;
  ssd: {
    bad: string;
    erases: string | undefined;
    fails: number;
    life: string | undefined;
    realloc: string;
    tempC: string | undefined;
    writes32MiB: string | undefined;
  } | null; // null ⇔ no smartctl output → rows skipped
  tempC: number | null;
  throttled: string;
  top: string[]; // psTop 'comm NM' rows — '-' in command when empty
  vpn: { active: number; lastHandshakeSec: number; peers: number };
}

export const getDetails = async (ctx: ServerContext): Promise<DetailsData> => {
  const nowMs = ctx.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const tagger = await makeIpTagger(ctx);
  const { kernel, since } = await checkWindow(ctx, nowMs);

  // check-details.sh:3,11-13 — the log window. DoH left Caddy's log at
  // roadmap 4f, so every access-log line is web traffic now.
  const other = caddyEntries(ctx, since.sinceSec);

  const tagRows = async (rows: CountRow[]): Promise<IpRow[]> => {
    const out: IpRow[] = [];
    for (const { n, v } of rows) {
      if (v === '') {
        continue;
      }
      out.push({ n, tag: await tagger.tag(v), v });
    }
    return out;
  };

  // check-details.sh:58-63 — the kernel window once: DoT accepts, DoT
  // outbound blocks, dropped lines (spawn-failure tolerance: plan Limits)
  const dotl = dotAcceptedLines(kernel);
  const dotips = await tagRows(countList(dotSrcIps(dotl)).slice(0, 2));
  const dotOpenN = await dotOpen(ctx);
  const dotblk = dotBlockedLines(kernel).length;

  // check-details.sh:65-68 — today's dnsdist totals
  const today = todayTotals(ctx, nowMs);

  // check-details.sh:70-75 — WireGuard
  const { active: wgact, lastHandshakeSec, peers } = await wgPeers(ctx);

  // check-details.sh:77-83 — other traffic
  const oreq = other.length;
  const oips = countList(
    other.map((e) => e.remoteIp).filter((ip): ip is string => ip !== null),
  );
  const ost = countList(
    other
      .map((e) => e.status)
      .filter((s): s is number => s !== null)
      .map(String),
  );
  const opl = countList(
    other.map((e) => e.uri?.slice(0, 24) ?? '').filter((s) => s !== ''),
  ).slice(0, 3);
  const otl = await tagRows(oips.slice(0, 3));

  // check-details.sh:85-91 — security: limits, drops, files
  const rl = readRatelimit(ctx);
  const drop = countList(
    droppedLines(kernel).map((l) =>
      l
        .trim()
        .split(/\s+/)
        .filter((f) => /^(SRC|PROTO|DPT)=/.test(f))
        .map((f) => f.replace(/^[A-Z]+=/, ''))
        .join(' '),
    ),
  ).slice(0, 3);
  const files = await checkFiles(ctx, { accept: false });

  // check-details.sh:93-109 — upkeep rows
  const bk = backupStatus(ctx);
  const wcrt = wildcardCrt(ctx);
  // the same fetcher status check's `Lists` row shows (roadmap 2b A3)
  const lists = listsStatus(ctx, nowSec);

  // check-details.sh:111-126 — machine values
  const mi = memInfo();
  const topm = psTop(await psText(ctx), ownPidChain());
  const psi = (name: string): string => {
    const v = psiAvg300(`/proc/pressure/${name}`);
    // psi(): printf "%.1f" of the avg300 value, '' when absent
    return v === null ? '' : fmtF(Number(v), 1);
  };
  const smText = await smartctlText(ctx);
  const sm = parseSmartctl(smText);
  // the bash keeps the $10 fields raw: ${X:-0}/${X:-?} defaults and the
  // printf arithmetic coerce at use time
  const ssd =
    smText === ''
      ? null
      : {
          bad: sm.attrs.get('Initial_Bad_Block_Count') ?? '0',
          erases: sm.attrs.get('Total_Erase_Count'),
          fails:
            (sm.attrs.has('Program_Fail_Cnt_Total')
              ? awkNum(sm.attrs.get('Program_Fail_Cnt_Total') ?? '')
              : 0) +
            (sm.attrs.has('Erase_Fail_Count_Total')
              ? awkNum(sm.attrs.get('Erase_Fail_Count_Total') ?? '')
              : 0),
          life: sm.attrs.get('Remaining_Lifetime_Perc'),
          realloc: sm.attrs.get('Reallocated_Event_Count') ?? '0',
          tempC: sm.attrs.get('Temperature_Celsius'),
          writes32MiB: sm.attrs.get('Host_Writes_32MiB'),
        };
  const du = parseDu(await duText(ctx));
  const tempC = parseSensorsCore0(await sensorsText(ctx));
  const dfs = dfUsedSize(await dfText(ctx, ['-BG', '--output=used,size', '/']));

  return {
    backup: bk,
    cert: {
      dot: certDays(join(ctx.dnsdistTlsDir, 'wildcard.crt'), nowSec),
      main: certDays(wcrt, nowSec),
    },
    dirs: du,
    disk: dfs,
    dnsToday: { blocked: today.blocked, queries: today.queries },
    dot: {
      accepted: dotips,
      blocked: dotblk,
      conns: dotl.length,
      open: dotOpenN,
    },
    dropped: drop.map(({ n, v }) => ({ fields: v.split(/\s+/), n })),
    files,
    hostname: hostname(),
    limits: rl,
    lists,
    mem: { swapMb: mi.swapUsedMb, totalMb: mi.totalMb, usedMb: mi.usedMb },
    nowMs,
    other: {
      ipCount: oips.length,
      ips: otl,
      paths: opl,
      reqs: oreq,
      statuses: ost,
    },
    psi: { cpu: psi('cpu'), io: psi('io'), memory: psi('memory') },
    sinceSec: since.sinceSec,
    ssd,
    tempC,
    throttled: throttleCount(),
    top: topm,
    vpn: { active: wgact, lastHandshakeSec, peers },
  };
};
