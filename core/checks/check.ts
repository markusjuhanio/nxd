// core/checks/check.ts — the fast health overview (ports check-all, no
// set -e): services, cert, DoH/DoT/DNS/DNSSEC probes, the 24 h network
// numbers, machine gauges, admin status files, update snapshot and the
// warn list. getCheck returns all of it typed; the
// command renders the report verbatim. The Updates
// row differs on purpose (S8): a stale or missing snapshot is refreshed
// through checkUpdates before the display logic runs.
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';

import type { RatelimitStats } from '../dnsdist/ratelimit.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { JobState } from '../system/jobs.ts';
import type { UpdatesStatus } from '../system/updates.ts';
import type { FileCheckResult } from './files.ts';
import type { ListsStatus } from './lists.ts';
import type { DnsProbes } from './probes.ts';

import { accountRows } from '../accounts/accounts.ts';
import { currentBundleVersion } from '../cdb/bundle.ts';
import { certDays, certEnddate, wildcardCrt } from '../dnsdist/certs.ts';
import { readRatelimit } from '../dnsdist/ratelimit.ts';
import { dohDump, todayTotals } from '../dnsdist/stats.ts';
import { scanEntryList } from '../lists/entries.ts';
import { awkNum } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { run } from '../runtime/exec.ts';
import { mtimeSec, readIfExists } from '../runtime/fsx.ts';
import {
  type ScanDiscoveryRun,
  scanQueueDbPath,
  scanQueueStatus,
} from '../scamwatch/queue.ts';
import { jobsStatus } from '../system/jobs.ts';
import { checkUpdates, updatesStatus } from '../system/updates.ts';
import { storeProfiles } from '../users/users.ts';
import { checkFiles } from './files.ts';
import { listsStatus } from './lists.ts';
import {
  cpuIdlePct,
  dfTailNumber,
  dfText,
  dfUsedSize,
  loadAvg,
  memInfo,
  ownPidChain,
  parseSensorsCore0,
  parseSmartctl,
  psiAvg300,
  sensorsText,
  smartctlText,
  topProcess,
  topText,
  uptimeSeconds,
  uptimeText,
} from './machine.ts';
import { dotAcceptedLines, dotSrcIps, droppedLines } from './ports.ts';
import {
  caddyEntries,
  dnsProbes,
  dohProbe,
  dotOpen,
  dotProbe,
  listeningPorts,
  profileAgeDays,
  wgPeers,
} from './probes.ts';
import { checkWindow } from './since.ts';
import { backupStatus } from './status.ts';

// the warn names that go to the `machine` half of
// the status line; everything else is `network`.
export const machineWarns = new Set([
  'memory',
  'swap',
  'disk',
  'temp',
  'load',
  'cpu-wait',
  'ssd',
  'reboot',
]);

// the watched services (pihole-FTL gone at C2-3)
export const CHECK_SERVICES = ['caddy', 'dnsdist', 'unbound', 'api'] as const;

export interface CheckData {
  backup: { count: string; ts: number } | null;
  // stage C1 — dnsdist's loaded bundle version vs the on-disk `current`
  bundle: { current: number | null; loaded: number | null };
  cert: { dotDays: number | null; dotSame: boolean; mainDays: number };
  counts: { accounts: number; profiles: number; users: number };
  disk: { size: number; used: number };
  dns: DnsProbes;
  doh: { lastTs: number | null; reqs: number };
  dohCode: string;
  dot: { conns: number; ips: number; open: number | null };
  dotOk: boolean;
  dropped: number;
  files: FileCheckResult;
  hostname: string;
  idle: string;
  jobs: JobState[];
  limits: RatelimitStats;
  listening: string | null; // null = the `ss` probe failed
  lists: ListsStatus | null;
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
  // roadmap 4c — dnsdist's backend states from /run/dnsdist/upstream;
  // null when the file is missing/empty or holds no usable lines
  upstream: {
    active: 'unbound' | 'fallback' | 'none';
    fallback: 'up' | 'down' | 'unknown';
  } | null;
  uptime: string;
  vpn: { active: number; peers: number };
  warn: string[]; // push order, exactly as check-all built it
}

export const getCheck = async (ctx: ServerContext): Promise<CheckData> => {
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const crt = wildcardCrt(ctx);
  // the store's profile rows feed every scan below (the generated
  // users.lua is gone since C2-2 — a missing store reads as empty)
  const profRows = storeProfiles(ctx);
  const nowMs = ctx.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const selfPids = ownPidChain();
  const warn: string[] = [];

  // the services
  const servicesDown: string[] = [];
  for (const s of CHECK_SERVICES) {
    const r = await run([bin.systemctl, 'is-active', s], {
      allowFail: true,
      runner: ctx.runner,
    });
    if (r.stdout.trim() !== 'active') {
      servicesDown.push(s);
    }
  }
  if (servicesDown.length > 0) {
    warn.push('services');
  }

  // cert days + the DoT cert alongside. A
  // missing/unparsable enddate reads as epoch 0 like the bash
  // arithmetic — certDays' null falls back to that (huge negative) so
  // mainDays stays a number.
  const end = certEnddate(crt);
  const mainDays = certDays(crt, nowSec) ?? Math.trunc(-nowSec / 86400);
  if (mainDays < 30) {
    warn.push('cert');
  }
  const dcrt = join(ctx.dnsdistTlsDir, 'wildcard.crt');
  const dend = certEnddate(dcrt);
  let dotDays: number | null = null;
  let dotSame = false;
  if (dend === '') {
    warn.push('dot-cert');
  } else if (dend !== end) {
    dotDays = certDays(dcrt, nowSec);
    if (dotDays !== null && dotDays < 21) {
      warn.push('dot-cert');
    }
  } else {
    dotSame = true;
  }

  // wg peers + active-in-300s count (the shared
  // collector also yields lastHandshakeSec; CheckData.vpn keeps only
  // {active, peers})
  const { active, peers } = await wgPeers(ctx);

  // the kernel window once: dropped conns, DoT
  // accepts, the services' outbound blocks. A dead journalctl tolerates
  // to zeros like the invisible mid-pipe stage did (spawn-level delta in
  // the plan's Limits).
  const { kernel, since } = await checkWindow(ctx, nowMs);
  const dropped = droppedLines(kernel).length;
  if (dropped > 50) {
    warn.push('dropped');
  }
  const dotLines = dotAcceptedLines(kernel);
  const dout = kernel.filter((l) => l.includes('DNSDIST-OUT')).length;
  if (dout > 0) {
    warn.push('dnsdist-out');
  }
  const cout = kernel.filter((l) => l.includes('CADDY-OUT')).length;
  if (cout > 0) {
    warn.push('caddy-out');
  }
  const ovhAge = nowSec - mtimeSec(ctx.ovhDynLog);
  if (
    !/^(good|nochg)/m.test(readIfExists(ctx.ovhDynLog) ?? '') ||
    ovhAge >= 900
  ) {
    warn.push('ovh-dyn');
  }
  const dotConns = dotLines.length;
  const dotIps = new Set(dotSrcIps(dotLines)).size;

  // memory: MemAvailable + meminfo used/total. A
  // missing MemAvailable reads as null — `null < 200` would be true, so
  // the guard is explicit like the [ -lt ] error→false it mirrors.
  const mi = memInfo();
  if (mi.memAvailMb !== null && mi.memAvailMb < 200) {
    warn.push('memory');
  }

  // root filesystem avail (warn) and used/size
  // (the Disk row)
  const availGb = dfTailNumber(
    await dfText(ctx, ['-BG', '--output=avail', '/']),
  );
  if (availGb < 3) {
    warn.push('disk');
  }
  const dfs = dfUsedSize(await dfText(ctx, ['-BG', '--output=used,size', '/']));

  // CPU temperature
  const tempC = parseSensorsCore0(await sensorsText(ctx));
  if (tempC !== null && tempC > 80) {
    warn.push('temp');
  }

  // SSD health. The bash keeps the $10 fields raw:
  // `[ "$X" -lt N ]` errors (false) on non-integers, `${X:-0}` only
  // defaults on empty — so attrs stay strings and compares use intAttr.
  const sm = parseSmartctl(await smartctlText(ctx));
  const ssdl = sm.attrs.get('Remaining_Lifetime_Perc');
  const ssdt = sm.attrs.get('Temperature_Celsius');
  const intAttr = (s: string | undefined): number | null =>
    s !== undefined && /^[+-]?\d+$/.test(s) ? Number(s) : null;
  const ssdlN = intAttr(ssdl);
  const ssdtN = intAttr(ssdt);
  const ssdbad = [
    'Reallocated_Event_Count',
    'Program_Fail_Cnt_Total',
    'Erase_Fail_Count_Total',
  ].reduce(
    (s, k) => s + (sm.attrs.has(k) ? awkNum(sm.attrs.get(k) ?? '') : 0),
    0,
  );
  const ssdOk =
    sm.passed === 1 &&
    ssdbad <= 0 &&
    (ssdl === undefined || ssdlN === null || ssdlN >= 80) &&
    (ssdt === undefined || ssdtN === null || ssdtN <= 60);
  if (!ssdOk) {
    warn.push('ssd');
  }

  // load
  const { l1, l15, l5 } = loadAvg();
  const l15int = l15.split('.')[0];
  if (/^[0-9]+$/.test(l15int) && Number(l15int) >= 1) {
    warn.push('load');
  }

  // CPU pressure (some avg300)
  const psi = psiAvg300('/proc/pressure/cpu') ?? '0';
  const psiInt = psi.split('.')[0];
  if (/^[0-9]+$/.test(psiInt) && Number(psiInt) >= 10) {
    warn.push('cpu-wait');
  }

  // swap (${SWAP:-0} → missing reads as 0)
  if (mi.swapUsedMb !== null && mi.swapUsedMb > 100) {
    warn.push('swap');
  }

  // cpuidle share + throttle count (read but not shown)
  const idle = cpuIdlePct(uptimeSeconds());
  // top process of the second snapshot
  const top = topProcess(await topText(ctx), selfPids) ?? 'n/a';

  // the DoH self-check through the client path
  // (Caddy's :443 wildcard route → dnsdist); the first profile's sni
  // is the credential (the same
  // ${DOTNAME:-test.$DOMAIN} fallback shape as the DoT probe below)
  const dohCode = await dohProbe({
    sni: profRows[0]?.sni || `test.${domain}`,
  });
  if (dohCode !== '200') {
    warn.push('doh-test');
  }

  // the DoT wire probe with the first sni name
  // (${DOTNAME:-test.$DOMAIN} defaults on empty too)
  const sni = profRows[0]?.sni || `test.${domain}`;
  const dotOk = await dotProbe({ sni });
  if (!dotOk) {
    warn.push('dot-test');
  }

  // DNS resolves, ads blocked, DNSSEC validates
  const dns = await dnsProbes(ctx);
  if (dns.dnsok === '') {
    warn.push('dns-test');
  }
  if (dns.adblock === 'NOT blocked') {
    warn.push('adblock');
  }
  if (dns.dnssec === 'FAIL') {
    warn.push('dnssec');
  }

  // the update snapshot; S8 addition: refresh it
  // when the caddy binary is newer than its TS= (or the file is
  // missing), then read the fresh one.
  let st = updatesStatus(ctx);
  const newestInput = mtimeSec(bin.caddy);
  if (st === null || st.ts === null || newestInput > st.ts) {
    try {
      await checkUpdates(ctx);
    } catch {
      // refresh failure keeps the old file — display what is there
    }
    st = updatesStatus(ctx);
  }
  if (st === null) {
    warn.push('update-check');
  } else if (st.ts !== null && nowSec - st.ts > 172800) {
    warn.push('update-check');
  } else if (st.upd !== '') {
    warn.push('update');
  }
  if (st !== null && st.err !== '') {
    warn.push('update-check');
  }

  // oldest signed profile (empty glob → empty age)
  const profAge = profileAgeDays(ctx, nowSec);
  if (profAge !== null && profAge > 9) {
    warn.push('profile-old');
  }

  // DoT sockets held open
  const dotOpenN = await dotOpen(ctx);

  // the caddy log window. DoH left the log at
  // roadmap 4f, so every line is web traffic now.
  const entries = caddyEntries(ctx, since.sinceSec);
  const otherIps = new Set(
    entries.map((e) => e.remoteIp).filter((ip): ip is string => ip !== null),
  ).size;

  // unexpected listening ports; a failed `ss`
  // probe (null) warns too — it must not show as "Listening · OK"
  const unexpected = await listeningPorts(ctx);
  if (unexpected === null || unexpected !== '') {
    warn.push('listening');
  }

  // request count cap + file drift
  if (entries.length > 500) {
    warn.push('caddy-requests');
  }
  const files = await checkFiles(ctx, { accept: false });
  // a crash mid-run warns too — the text it truncated may still read OK
  if (files.kind !== 'ok' || files.crash !== null) {
    warn.push('files');
  }

  // the admin status files
  const bk = backupStatus(ctx);
  if (bk === null) {
    warn.push('backup');
  } else if (Math.trunc((nowSec - bk.ts) / 3600) > 36) {
    warn.push('backup');
  }
  // the Admin log row probes the rsyslog daemon — same is-active probe
  // as the CHECK_SERVICES probes above
  const rsyslog = (
    await run([bin.systemctl, 'is-active', 'rsyslog'], {
      allowFail: true,
      runner: ctx.runner,
    })
  ).stdout.trim();
  if (rsyslog !== 'active') {
    warn.push('admin-log');
  }

  // the lists fetcher status: a failed
  // download, a stale list or an empty table trips the 'lists' warn
  // (a missing store reads null — the row renders 'unknown')
  const lists = listsStatus(ctx, nowSec);
  if (lists === null || lists.bad > 0 || lists.total === 0) {
    warn.push('lists');
  }

  // stage C1 — the Bundle row's data: the version dnsdist reports it
  // loaded (/run/dnsdist/bundle.version, written by maintenance()) vs
  // the on-disk `current` MANIFEST. Any drift — missing, behind or
  // ahead — means dnsdist is not running the bundle on disk.
  const loadedText = (readIfExists(ctx.dnsdistBundleVersion) ?? '').trim();
  const bundle = {
    current: currentBundleVersion(ctx),
    loaded: /^\d+$/.test(loadedText) ? Number(loadedText) : null,
  };
  if (bundle.loaded !== bundle.current) {
    warn.push('bundle');
  }

  // roadmap 4d D1 — the job-status record: one file per cron job under
  // adminAuditDir/jobs, plus the bundle pair above as a derived entry;
  // any non-ok state warns on the network half like 'backup'/'lists'
  const jobs = jobsStatus(ctx, nowSec, bundle);
  if (jobs.some((j) => j.state !== 'ok')) {
    warn.push('jobs');
  }

  // roadmap 4c — the Resolver row's data: dnsdist's maintenance()
  // dumps getServers() as name=up|down lines. A missing/empty file or
  // any unrecognized line reads as null (the row shows 'unknown', no
  // warn); unbound down means traffic sits on the fallback path and
  // dns4eu down means failover would fail — warn for both.
  const upstreamLines = readIfExists(ctx.dnsdistUpstream);
  const upStates = new Map<string, string>();
  let upUsable = upstreamLines !== null;
  if (upstreamLines !== null) {
    for (const line of upstreamLines.split('\n')) {
      const t = line.trim();
      if (t === '') {
        continue;
      }
      const m = /^([a-z0-9-]+)=(up|down)$/.exec(t);
      if (m === null || (m[1] !== 'unbound' && m[1] !== 'dns4eu')) {
        upUsable = false;
        break;
      }
      upStates.set(m[1], m[2]);
    }
    upUsable = upUsable && upStates.size > 0;
  }
  const unboundState = upStates.get('unbound');
  const dns4euState = upStates.get('dns4eu');
  const upstream: CheckData['upstream'] =
    upUsable && unboundState !== undefined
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
      warn.push('fallback');
    }
    if (upstream.fallback === 'down') {
      warn.push('fallback-down');
    }
  }

  // the DoH USAGE row's data: dnsdist's maintenance() dumps per-minute
  // query buckets + the last hit (`last=` then one
  // <minute-epoch>=<count> line each). A bucket counts when its minute
  // overlaps the window start; a missing file reads as 0/never.
  const { buckets: dohBuckets, lastTs: dohLastTs } = dohDump(
    readIfExists(ctx.dnsdistDoh) ?? '',
  );
  const dohFloor = Math.floor(since.sinceSec / 60) * 60;
  let dohReqs = 0;
  for (const [m, n] of dohBuckets) {
    if (m >= dohFloor) {
      dohReqs += n;
    }
  }

  // today's dnsdist totals
  const today = todayTotals(ctx, nowMs);

  // reboot-required marker
  const reboot = existsSync(ctx.rebootRequired);
  if (reboot) {
    warn.push('reboot');
  }

  // users/profiles from the store's profile
  // rows, accounts from the store since b2-2 (a missing store counts 0
  // like a missing file)
  const users = new Set(profRows.map((p) => p.user)).size;
  const profiles = profRows.length;
  const accounts = accountRows(ctx).length;

  // scam candidates awaiting review and per-source discovery last runs;
  // null when the queue DB is absent — scanQueueStatus's openScanQueue
  // would create it — or unreadable. The check must never break on the
  // scan queue.
  let scanReview: CheckData['scanReview'] = null;
  let scanDiscovery: CheckData['scanDiscovery'] = null;
  if (existsSync(scanQueueDbPath(ctx))) {
    try {
      const status = scanQueueStatus(ctx);
      scanReview = { candidates: status.candidates };
      scanDiscovery = status.discoveryRuns;
    } catch {
      scanReview = null;
      scanDiscovery = null;
    }
  }
  if (scanReview !== null && scanReview.candidates > 0) {
    warn.push('scan-review');
  }

  // roadmap 6d-2 — the DOMAIN SCAN Entries row: active scan_entries
  // (manual and scan-published) with the soonest expiry. Null when the
  // store cannot be read, like the scan queue fields above.
  let scanEntries: CheckData['scanEntries'] = null;
  if (existsSync(ctx.dataDb)) {
    try {
      const scanEntryRows = scanEntryList(ctx).filter(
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
    backup: bk,
    bundle,
    cert: { dotDays, dotSame, mainDays },
    counts: { accounts, profiles, users },
    disk: { size: dfs.size, used: dfs.used },
    dns,
    doh: { lastTs: dohLastTs, reqs: dohReqs },
    dohCode,
    dot: { conns: dotConns, ips: dotIps, open: dotOpenN },
    dotOk,
    dropped,
    files,
    hostname: hostname(),
    idle,
    jobs,
    limits: readRatelimit(ctx),
    listening: unexpected,
    lists,
    load: { l1, l15, l5 },
    mem: {
      swapMb: mi.swapUsedMb,
      totalMb: mi.totalMb,
      usedMb: mi.usedMb,
    },
    nowMs,
    other: { ips: otherIps, reqs: entries.length },
    profAgeDays: profAge,
    psi,
    queriesToday: { blocked: today.blocked, queries: today.queries },
    reboot,
    rsyslog,
    scanDiscovery,
    scanEntries,
    scanReview,
    servicesDown,
    sinceSec: since.sinceSec,
    ssd: { life: ssdl, ok: ssdOk, tempC: ssdt },
    tempC,
    top,
    updates: st,
    upstream,
    uptime: uptimeText(),
    vpn: { active, peers },
    warn,
  };
};
