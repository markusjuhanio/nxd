// core/checks/details.ts — the deep diagnostic view (ports
// check-details.sh, no set -e): DoH/DoT/DNS/VPN/other-traffic stats for
// the window, rate limits and dropped packets, file drift, upkeep and
// the machine block. getDetails returns all of it typed — client/IP rows
// arrive already tag-resolved — and the command renders the report
// (check-details.sh:129-175) verbatim.
import { globSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';

import type { RatelimitStats } from '../dnsdist/ratelimit.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { FileCheckResult } from './files.ts';
import type { GravityStatus } from './gravity.ts';
import type { ListsStatus } from './lists.ts';

import { readRatelimit } from '../dnsdist/ratelimit.ts';
import { statsDayFiles } from '../dnsdist/stats.ts';
import { awkNum, countList, fmtF } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { renderedStoreFiles } from '../store/publish.ts';
import { dohTokens } from '../users/users.ts';
import { checkFiles } from './files.ts';
import { gravityStatus } from './gravity.ts';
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
import { dotAcceptedLines, dotBlockedLines, droppedLines } from './ports.ts';
import {
  caddyEntry,
  caddyLogSince,
  certEnddate,
  dotOpen,
  enddateSec,
} from './probes.ts';
import { checkSince, kernelJournal } from './since.ts';
import { backupStatus, manualBackupStatus } from './status.ts';

// check-details.sh:109 — first path of the wildcard cert glob (or '').
// globSync returns cwd-relative unsorted paths — the sort keeps the old
// nested sortedReaddir walk's first-hit order.
const firstWildcardCrt = (ctx: ServerContext): string => {
  const parent = dirname(ctx.caddyAcmeDir);
  try {
    const hit = globSync('*/wildcard_.*/wildcard_.*.crt', { cwd: parent })
      .sort()
      .at(0);
    return hit === undefined ? '' : join(parent, hit);
  } catch {
    return '';
  }
};

const certDays = (crt: string, nowSec: number): number | null => {
  const e = certEnddate(crt);
  return e === '' ? null : Math.trunc((enddateSec(e) - nowSec) / 86400);
};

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
    teleporterMissing: boolean;
    ts: number;
  } | null;
  cert: { dot: number | null; main: number | null };
  dirs: { path: string; size: number }[];
  disk: { size: number; used: number };
  dnsToday: { blocked: number; queries: number };
  doh: {
    clients: IpRow[]; // top3
    durations: number[];
    lastTs: number | null;
    status: CountRow[];
    total: number;
  };
  dot: { accepted: IpRow[]; blocked: number; conns: number; open: number };
  dropped: { fields: string[]; n: number }[]; // top3 SRC/PROTO/DPT tuples
  files: FileCheckResult;
  gravity: GravityStatus;
  hostname: string;
  limits: RatelimitStats;
  lists: ListsStatus | null;
  lvl: 'BAD' | 'IDLE' | 'OK' | 'WARN';
  manualBackup: { teleporterMissing: boolean; ts: number } | null;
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
  // DoH tokens from the store's users.lua render — the store is the
  // authority; a missing store degrades to no tokens like a missing file
  const usersText = renderedStoreFiles(ctx)?.usersLua ?? '';
  const nowMs = ctx.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const since = checkSince(ctx, nowSec);
  const tagger = await makeIpTagger(ctx);

  // check-details.sh:3,11-13 — the log window split into DoH and other.
  // The bash uri regex was `"uri":"(tok)[?"]`: token at the uri's start
  // followed by `?` or the closing quote — the parsed equivalent is
  // `u === tok || u.startsWith(tok + '?')` per token. The local check
  // stays a raw-line /127\.0\.0\.1/ like the bash's grep -v.
  const tokens = dohTokens(usersText);
  const isDohUri = (l: string): boolean => {
    const u = caddyEntry(l).uri;
    return u !== null && tokens.some((t) => u === t || u.startsWith(`${t}?`));
  };
  const isLocal = (l: string) => /127\.0\.0\.1/.test(l);
  const all = caddyLogSince(ctx, since.sinceSec);
  const dohl = all.filter((l) => isDohUri(l) && !isLocal(l));
  const other = all.filter((l) => !isDohUri(l));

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

  // check-details.sh:46-56 — DoH counts
  const total = dohl.length;
  const status = countList(
    dohl
      .map((l) => caddyEntry(l).status)
      .filter((s): s is number => s !== null)
      .map(String),
  );
  const okn = status.find((s) => s.v === '200')?.n ?? 0;
  const lvl =
    total === 0
      ? 'IDLE'
      : (okn / total) * 100 >= 99
        ? 'OK'
        : (okn / total) * 100 >= 95
          ? 'WARN'
          : 'BAD';
  const durations = dohl
    .map((l) => caddyEntry(l).duration)
    .filter((d): d is number => d !== null);
  let lastTs: number | null = null;
  if (dohl.length !== 0) {
    // "ts":[0-9]+ parity — same integer-part truncation as check.ts.
    const t = caddyEntry(dohl.at(-1) ?? '').ts;
    lastTs = t === null ? null : Math.trunc(t);
  }
  const clients = await tagRows(
    countList(
      dohl
        .map((l) => caddyEntry(l).remoteIp)
        .filter((ip): ip is string => ip !== null),
    ).slice(0, 3),
  );

  // check-details.sh:58-63 — the kernel window once: DoT accepts, DoT
  // outbound blocks, dropped lines (spawn-failure tolerance: plan Limits)
  const kernel = await kernelJournal(ctx, since).catch(() => []);
  const dotl = dotAcceptedLines(kernel);
  const dotips = await tagRows(
    countList(
      [...dotl.join('\n').matchAll(/SRC=(\S+)/g)].map((m) => m[1]),
    ).slice(0, 2),
  );
  const dotOpenN = await dotOpen(ctx);
  const dotblk = dotBlockedLines(kernel).length;

  // check-details.sh:65-68 — today's dnsdist totals
  const todayFiles = statsDayFiles(ctx, 1, nowMs);
  const todayFile = todayFiles.length === 0 ? undefined : todayFiles[0];
  const allLine = (
    todayFile !== undefined ? (readIfExists(todayFile.path) ?? '') : ''
  )
    .split('\n')
    .find((l) => l.trim().split(/\s+/)[0] === '_all');
  const statF = allLine?.trim().split(/\s+/) ?? [];
  const phq = awkNum(statF[1] ?? '');
  const phb = awkNum(statF[2] ?? '');

  // check-details.sh:70-75 — WireGuard
  const wgl = (
    await run([bin.wg, 'show', 'wg0', 'latest-handshakes'], {
      allowFail: true,
      runner: ctx.runner,
      stderr: 'ignore',
    })
  ).stdout;
  // grep -c . counts any non-empty line
  const wgLines = wgl.split('\n').filter((l) => l !== '');
  const peers = wgLines.length;
  let wgact = 0;
  let lastHandshakeSec = 0;
  for (const line of wgLines) {
    const t = awkNum(line.trim().split(/\s+/)[1] ?? '');
    if (t > 0 && nowSec - t < 300) {
      wgact++;
    }
    if (t > lastHandshakeSec) {
      lastHandshakeSec = t;
    }
  }

  // check-details.sh:77-83 — other traffic
  const oreq = other.length;
  const oips = countList(
    other
      .map((l) => caddyEntry(l).remoteIp)
      .filter((ip): ip is string => ip !== null),
  );
  const ost = countList(
    other
      .map((l) => caddyEntry(l).status)
      .filter((s): s is number => s !== null)
      .map(String),
  );
  const opl = countList(
    other
      .map((l) => caddyEntry(l).uri?.slice(0, 24) ?? '')
      .filter((s) => s !== ''),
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
  const mbk = manualBackupStatus(ctx);
  const wcrt = firstWildcardCrt(ctx);
  const gravity = await gravityStatus(ctx, nowSec);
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
    dnsToday: { blocked: phb, queries: phq },
    doh: { clients, durations, lastTs, status, total },
    dot: {
      accepted: dotips,
      blocked: dotblk,
      conns: dotl.length,
      open: dotOpenN,
    },
    dropped: drop.map(({ n, v }) => ({ fields: v.split(/\s+/), n })),
    files,
    gravity,
    hostname: hostname(),
    limits: rl,
    lists,
    lvl,
    manualBackup: mbk,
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
