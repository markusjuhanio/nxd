// core/checks/check.ts — the fast health overview (ports check-all.sh, no
// set -e): services, cert, DoH/DoT/DNS/DNSSEC probes, the 24 h network
// numbers, machine gauges, admin status files, gravity age, update
// snapshot and the warn list. getCheck returns all of it typed; the
// command renders the report (check-all.sh:129-169) verbatim. The Updates
// row differs on purpose (S8): a stale or missing snapshot is refreshed
// through checkUpdates before the display logic runs.
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';

import type { RatelimitStats } from '../dnsdist/ratelimit.ts';
import type { ServerContext } from '../runtime/context.ts';
import type { FileCheckResult } from './files.ts';
import type { GravityStatus } from './gravity.ts';
import type { ListsStatus } from './lists.ts';
import type { DnsProbes, UpdatesStatus } from './probes.ts';

import { accountRows } from '../accounts/accounts.ts';
import { currentBundleVersion } from '../cdb/bundle.ts';
import { readRatelimit } from '../dnsdist/ratelimit.ts';
import { statsDayFiles } from '../dnsdist/stats.ts';
import { awkNum } from '../pure/format.ts';
import { bin } from '../runtime/bin.ts';
import { parseEnvFile } from '../runtime/config.ts';
import { run } from '../runtime/exec.ts';
import { readIfExists } from '../runtime/fsx.ts';
import { renderedStoreFiles, storeFileDiffs } from '../store/publish.ts';
import { checkUpdates } from '../system/update-check.ts';
import { dohTokens, firstDohPath } from '../users/users.ts';
import { checkFiles } from './files.ts';
import { gravityStatus } from './gravity.ts';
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
import { dotAcceptedLines, droppedLines } from './ports.ts';
import {
  caddyEntry,
  caddyLogSince,
  certEnddate,
  dnsProbes,
  dohProbe,
  dotOpen,
  dotProbe,
  enddateSec,
  listeningPorts,
  mtimeSec,
  profileAgeDays,
  updatesStatus,
} from './probes.ts';
import { checkSince, kernelJournal } from './since.ts';
import { backupStatus, manualBackupStatus } from './status.ts';

// check-all.sh:122-125 — the warn names that go to the `machine` half of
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

export interface CheckData {
  backup: { count: string; teleporterMissing: boolean; ts: number } | null;
  // stage C1 — dnsdist's loaded bundle version vs the on-disk `current`
  bundle: { current: number | null; loaded: number | null };
  cert: { dotDays: number | null; dotSame: boolean; mainDays: number };
  counts: { accounts: number; profiles: number; users: number };
  disk: { availGb: number; size: number; used: number };
  dns: DnsProbes;
  doh: { lastTs: number | null; reqs: number };
  dohCode: string;
  dot: { conns: number; ips: number; open: number };
  dotOk: boolean;
  dropped: number;
  files: FileCheckResult;
  gravity: GravityStatus;
  hostname: string;
  idle: string;
  limits: RatelimitStats;
  listening: string;
  lists: ListsStatus | null;
  load: { l1: string; l15: string; l5: string };
  manualBackup: { teleporterMissing: boolean; ts: number } | null;
  mem: {
    availMb: number | null;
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
  servicesDown: string[];
  sinceSec: number;
  ssd: { life: string | undefined; ok: boolean; tempC: string | undefined };
  tempC: number | null;
  top: string;
  updates: UpdatesStatus | null;
  uptime: string;
  vpn: { active: number; peers: number };
  warn: string[]; // push order, exactly as check-all.sh built it
}

export const getCheck = async (ctx: ServerContext): Promise<CheckData> => {
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const crt = join(
    ctx.caddyAcmeDir,
    `wildcard_.${domain}`,
    `wildcard_.${domain}.crt`,
  );
  // the store renders the exact users.lua text — every scan below reads
  // what the store would write, and drift vs the files is checked later
  const rendered = renderedStoreFiles(ctx);
  const usersText = rendered?.usersLua ?? '';
  const nowMs = ctx.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const selfPids = ownPidChain();
  const warn: string[] = [];

  // check-all.sh:9-13 — the four services
  const servicesDown: string[] = [];
  for (const s of ['caddy', 'dnsdist', 'unbound', 'pihole-FTL'] as const) {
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

  // check-all.sh:15-26 — cert days + the DoT cert alongside
  const end = certEnddate(crt);
  const mainDays = Math.trunc((enddateSec(end) - nowSec) / 86400);
  if (mainDays < 30) {
    warn.push('cert');
  }
  const dend = certEnddate(join(ctx.dnsdistTlsDir, 'wildcard.crt'));
  let dotDays: number | null = null;
  let dotSame = false;
  if (dend === '') {
    warn.push('dot-cert');
  } else if (dend !== end) {
    dotDays = Math.trunc((enddateSec(dend) - nowSec) / 86400);
    if (dotDays < 21) {
      warn.push('dot-cert');
    }
  } else {
    dotSame = true;
  }

  // check-all.sh:28 — wg peers + active-in-300s count
  const wgOut = (
    await run([bin.wg, 'show', 'wg0', 'latest-handshakes'], {
      allowFail: true,
      runner: ctx.runner,
    })
  ).stdout;
  let peers = 0;
  let active = 0;
  for (const line of wgOut.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    peers++;
    const t = awkNum(line.trim().split(/\s+/)[1] ?? '');
    if (t > 0 && nowSec - t < 300) {
      active++;
    }
  }

  // check-all.sh:31-41 — the kernel window once: dropped conns, DoT
  // accepts, dnsdist's outbound blocks. A dead journalctl tolerates to
  // zeros like the invisible mid-pipe stage did (spawn-level delta in the
  // plan's Limits).
  const since = checkSince(ctx, nowSec);
  const kernel = await kernelJournal(ctx, since).catch(() => []);
  const dropped = droppedLines(kernel).length;
  if (dropped > 50) {
    warn.push('dropped');
  }
  const dotLines = dotAcceptedLines(kernel);
  const dout = kernel.filter((l) => l.includes('DNSDIST-OUT')).length;
  if (dout > 0) {
    warn.push('dnsdist-out');
  }
  const ovhAge = nowSec - mtimeSec(ctx.ovhDynLog);
  if (
    !/^(good|nochg)/m.test(readIfExists(ctx.ovhDynLog) ?? '') ||
    ovhAge >= 900
  ) {
    warn.push('ovh-dyn');
  }
  const dotConns = dotLines.length;
  const dotIps = new Set(
    [...dotLines.join('\n').matchAll(/SRC=(\S+)/g)].map((m) => m[1]),
  ).size;

  // check-all.sh:43-44 — memory: MemAvailable + meminfo used/total. A
  // missing MemAvailable reads as null — `null < 200` would be true, so
  // the guard is explicit like the [ -lt ] error→false it mirrors.
  const mi = memInfo();
  if (mi.memAvailMb !== null && mi.memAvailMb < 200) {
    warn.push('memory');
  }

  // check-all.sh:47-48,122-125 — root filesystem avail (warn) and used/size
  // (the Disk row)
  const availGb = dfTailNumber(
    await dfText(ctx, ['-BG', '--output=avail', '/']),
  );
  if (availGb < 3) {
    warn.push('disk');
  }
  const dfs = dfUsedSize(await dfText(ctx, ['-BG', '--output=used,size', '/']));

  // check-all.sh:50-51 — CPU temperature
  const tempC = parseSensorsCore0(await sensorsText(ctx));
  if (tempC !== null && tempC > 80) {
    warn.push('temp');
  }

  // check-all.sh:53-58 — SSD health. The bash keeps the $10 fields raw:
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

  // check-all.sh:60-61 — load
  const { l1, l15, l5 } = loadAvg();
  const l15int = l15.split('.')[0];
  if (/^[0-9]+$/.test(l15int) && Number(l15int) >= 1) {
    warn.push('load');
  }

  // check-all.sh:63-64 — CPU pressure (some avg300)
  const psi = psiAvg300('/proc/pressure/cpu') ?? '0';
  const psiInt = psi.split('.')[0];
  if (/^[0-9]+$/.test(psiInt) && Number(psiInt) >= 10) {
    warn.push('cpu-wait');
  }

  // check-all.sh:66-67 — swap (${SWAP:-0} → missing reads as 0)
  if (mi.swapUsedMb !== null && mi.swapUsedMb > 100) {
    warn.push('swap');
  }

  // check-all.sh:69-77 — cpuidle share + throttle count (read but not shown)
  const idle = cpuIdlePct(uptimeSeconds());
  // check-all.sh:79 — top process of the second snapshot
  const top = topProcess(await topText(ctx), selfPids) ?? 'n/a';

  // check-extra.inc:1-4 — the DoH self-check through caddy
  const dohPath = firstDohPath(usersText) ?? '';
  const dohCode = await dohProbe({ dohPath, domain });
  if (dohCode !== '200') {
    warn.push('doh-test');
  }

  // check-extra.inc:6-8 — the DoT wire probe with the first sni name
  // (${DOTNAME:-test.$DOMAIN} defaults on empty too)
  const sni = /sni="([^"]+)"/.exec(usersText)?.[1] || `test.${domain}`;
  const dotOk = await dotProbe({ sni });
  if (!dotOk) {
    warn.push('dot-test');
  }

  // check-extra.inc:10-17 — DNS resolves, ads blocked, DNSSEC validates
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

  // check-extra.inc:19-27 — the update snapshot; S8 addition: refresh it
  // when /etc/pihole/versions or the caddy binary is newer than its TS=
  // (or the file is missing), then read the fresh one.
  let st = updatesStatus(ctx);
  const newestInput = Math.max(
    mtimeSec(ctx.piholeVersions),
    mtimeSec(bin.caddy),
  );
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

  // check-extra.inc:29-30 — oldest signed profile (empty glob → empty age)
  const profAge = profileAgeDays(ctx, nowSec);
  if (profAge !== null && profAge > 9) {
    warn.push('profile-old');
  }

  // check-extra.inc:31 — DoT sockets held open
  const dotOpenN = await dotOpen(ctx);

  // check-extra.inc:32-38 — the caddy log window. Classification stays
  // raw-line like the bash: token anywhere + 127.0.0.1 anywhere; only the
  // field extraction (ts/remote_ip) goes through the parsed entry.
  const wlog = caddyLogSince(ctx, since.sinceSec);
  const dohre = new RegExp(`(${dohTokens(usersText).join('|')})`);
  const isDoh = (l: string) => dohre.test(l);
  const isLocal = (l: string) => /127\.0\.0\.1/.test(l);
  const dohLines = wlog.filter((l) => isDoh(l) && !isLocal(l));
  const dohReqs = dohLines.length;
  let lastTs: number | null = null;
  if (dohLines.length !== 0) {
    // "ts":[0-9]+ parity — the regex grabbed the integer part of the
    // fractional Caddy timestamp, so truncate before the age math.
    const t = caddyEntry(dohLines.at(-1) ?? '').ts;
    lastTs = t === null ? null : Math.trunc(t);
  }
  const notDoh = wlog.filter((l) => !isDoh(l)).length;
  const otherIps = new Set(
    wlog
      .filter((l) => !isDoh(l))
      .map((l) => caddyEntry(l).remoteIp)
      .filter((ip): ip is string => ip !== null),
  ).size;

  // check-extra.inc:39-41 — unexpected listening ports
  const unexpected = await listeningPorts(ctx);
  if (unexpected !== '') {
    warn.push('listening');
  }

  // check-all.sh:83-84 — request count cap + file drift
  if (notDoh > 500) {
    warn.push('caddy-requests');
  }
  const files = await checkFiles(ctx, { accept: false });
  const filesStatus = (files.text.split('\n')[0] ?? '').replace(
    /^Files · /,
    '',
  );
  if (filesStatus !== 'OK') {
    warn.push('files');
  }
  // the generated data files are outside file-check's watch set — a
  // mismatch vs the store render is drift (fix: data-import republish);
  // a missing store is nothing to verify against, not a warn
  if (rendered !== null && storeFileDiffs(ctx, rendered).length > 0) {
    warn.push('lua-drift');
  }

  // check-all.sh:85-112 — the admin status files
  const bk = backupStatus(ctx);
  if (bk === null) {
    warn.push('backup');
  } else if (Math.trunc((nowSec - bk.ts) / 3600) > 36) {
    warn.push('backup');
  }
  const mbk = manualBackupStatus(ctx);
  if (mbk === null) {
    warn.push('manual-backup');
  } else if (nowSec - mbk.ts > 14 * 86400) {
    warn.push('manual-backup');
  }
  // decision 2026-11-17 option b: a backup that finished without its
  // teleporter export records TELEPORTER=missing in the status file
  if (bk?.teleporterMissing === true || mbk?.teleporterMissing === true) {
    warn.push('teleporter');
  }
  // the Admin log row probes the rsyslog daemon — same is-active probe
  // as the four services above
  const rsyslog = (
    await run([bin.systemctl, 'is-active', 'rsyslog'], {
      allowFail: true,
      runner: ctx.runner,
    })
  ).stdout.trim();
  if (rsyslog !== 'active') {
    warn.push('admin-log');
  }

  // check-all.sh:113-114 — gravity age; roadmap 2b A3 adds the
  // fetcher status: a failed download, a stale list or an empty
  // table trips the same 'lists' warn (a missing store reads null —
  // no suffix, gravity decides alone)
  const gravity = await gravityStatus(ctx, nowSec);
  const lists = listsStatus(ctx, nowSec);
  if (
    gravity.late ||
    (lists !== null && (lists.bad > 0 || lists.total === 0))
  ) {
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

  // check-all.sh:116-118 — today's dnsdist totals
  const todayFiles = statsDayFiles(ctx, 1, nowMs);
  const todayFile = todayFiles.length === 0 ? undefined : todayFiles[0];
  const allLine = (
    todayFile !== undefined ? (readIfExists(todayFile.path) ?? '') : ''
  )
    .split('\n')
    .find((l) => l.trim().split(/\s+/)[0] === '_all');
  const statF = allLine?.trim().split(/\s+/) ?? [];
  // ${SQ:-0}/awk -v coercion: a non-numeric field reads as 0
  const queries = awkNum(statF[1] ?? '');
  const blocked = awkNum(statF[2] ?? '');

  // check-all.sh:119-121 — reboot-required marker
  const reboot = existsSync(ctx.rebootRequired);
  if (reboot) {
    warn.push('reboot');
  }

  // check-all.sh:126-128 — users/profiles from users.lua, accounts from
  // the store since b2-2 (a missing store counts 0 like a missing file)
  const users = new Set(
    [...usersText.matchAll(/user="([^"]+)"/g)].map((m) => m[1]),
  ).size;
  const profiles = usersText
    .split('\n')
    .filter((l) => l.includes('user=')).length;
  const accounts = accountRows(ctx).length;

  return {
    backup: bk,
    bundle,
    cert: { dotDays, dotSame, mainDays },
    counts: { accounts, profiles, users },
    disk: { availGb, size: dfs.size, used: dfs.used },
    dns,
    doh: { lastTs, reqs: dohReqs },
    dohCode,
    dot: { conns: dotConns, ips: dotIps, open: dotOpenN },
    dotOk,
    dropped,
    files,
    gravity,
    hostname: hostname(),
    idle,
    limits: readRatelimit(ctx),
    listening: unexpected,
    lists,
    load: { l1, l15, l5 },
    manualBackup: mbk,
    mem: {
      availMb: mi.memAvailMb,
      swapMb: mi.swapUsedMb,
      totalMb: mi.totalMb,
      usedMb: mi.usedMb,
    },
    nowMs,
    other: { ips: otherIps, reqs: notDoh },
    profAgeDays: profAge,
    psi,
    queriesToday: { blocked, queries },
    reboot,
    rsyslog,
    servicesDown,
    sinceSec: since.sinceSec,
    ssd: { life: ssdl, ok: ssdOk, tempC: ssdt },
    tempC,
    top,
    updates: st,
    uptime: uptimeText(),
    vpn: { active, peers },
    warn,
  };
};
