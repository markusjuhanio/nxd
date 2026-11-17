#!/usr/bin/env node
// check-all.ts — the fast health overview (ports check-all.sh, no
// set -e): services, cert, DoH/DoT/DNS/DNSSEC probes, the 24 h network
// numbers, machine gauges, admin status files, gravity age, update
// snapshot and the warn assembly. The Updates row differs on purpose
// (S8): a stale or missing snapshot is refreshed through checkUpdates
// before the display logic runs.
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';
import type { UpdateFetch } from '../../../core/system/update-check.ts';

import { fileCheck } from '../../../core/checks/files.ts';
import { gravityStatus } from '../../../core/checks/gravity.ts';
import {
  cpuIdlePct,
  dfTailNumber,
  dfText,
  dfUsedSize,
  freeText,
  loadAvg,
  logSpacePct,
  memInfo,
  ownPidChain,
  parseFree,
  parseSensorsCore0,
  parseSmartctl,
  psiAvg300,
  sensorsText,
  smartctlText,
  topProcess,
  topText,
  uptimeSeconds,
  uptimeText,
} from '../../../core/checks/machine.ts';
import { droppedPorts } from '../../../core/checks/ports.ts';
import {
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
} from '../../../core/checks/probes.ts';
import { checkSince } from '../../../core/checks/since.ts';
import {
  adminLogStatus,
  backupStatus,
  manualBackupStatus,
} from '../../../core/checks/status.ts';
import { readRatelimit } from '../../../core/dnsdist/ratelimit.ts';
import { statsDayFiles } from '../../../core/dnsdist/stats.ts';
import { fmtF, localHm, padRight, pl } from '../../../core/pure/format.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { parseEnvFile } from '../../../core/runtime/config.ts';
import { pipe, run } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { checkUpdates } from '../../../core/system/update-check.ts';
import { dohTokens, firstDohPath } from '../../../core/users/users.ts';

const row = (io: Io, label: string, value: string): void => {
  // check-all.sh:132 ff — printf "  %-10s · %s\n"
  io.out.write(`  ${padRight(label, 10)} · ${value}\n`);
};

// awk numeric coercion of a field: leading numeric prefix, else 0.
const awkNum = (s: string): number => {
  const m = /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:e[+-]?[0-9]+)?)/i.exec(
    s,
  );
  return m ? Number(m[1]) : 0;
};

// updateFetch feeds the Updates-row refresh (checkUpdates' own dep).
export interface CheckAllDeps {
  updateFetch?: UpdateFetch;
}

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
  deps: CheckAllDeps = {},
): Promise<number> => {
  const domain = parseEnvFile(readIfExists(ctx.configEnv) ?? '').DOMAIN ?? '';
  const crt = join(
    ctx.caddyAcmeDir,
    `wildcard_.${domain}`,
    `wildcard_.${domain}.crt`,
  );
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  const selfPids = ownPidChain();
  const warn: string[] = [];

  // check-all.sh:9-13 — the four services
  let bad = '';
  for (const s of ['caddy', 'dnsdist', 'unbound', 'pihole-FTL'] as const) {
    const r = await run([bin.systemctl, 'is-active', s], {
      allowFail: true,
      runner: ctx.runner,
    });
    if (r.stdout.trim() !== 'active') {
      bad += ` ${s}`;
    }
  }
  const svc = bad === '' ? 'OK (4/4)' : `DOWN:${bad}`;
  if (bad !== '') {
    warn.push('services');
  }

  // check-all.sh:15-26 — cert days + the DoT cert alongside
  const end = await certEnddate(ctx, crt, false);
  const days = Math.trunc((enddateSec(end) - nowSec) / 86400);
  let cert = `${days}d left`;
  if (days < 30) {
    cert += ' LOW';
    warn.push('cert');
  }
  const dend = await certEnddate(
    ctx,
    join(ctx.dnsdistTlsDir, 'wildcard.crt'),
    true,
  );
  if (dend === '') {
    cert += ' · DoT missing';
    warn.push('dot-cert');
  } else if (dend !== end) {
    const ddays = Math.trunc((enddateSec(dend) - nowSec) / 86400);
    cert += ` · DoT ${ddays}d`;
    if (ddays < 21) {
      warn.push('dot-cert');
    }
  }

  // check-all.sh:28 — wg peers + active-in-300s count
  const wgOut = (
    await run([bin.wg, 'show', 'wg0', 'latest-handshakes'], {
      allowFail: true,
      runner: ctx.runner,
    })
  ).stdout;
  let wgn = 0;
  let wga = 0;
  for (const line of wgOut.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    wgn++;
    const t = awkNum(line.trim().split(/\s+/)[1] ?? '');
    if (t > 0 && nowSec - t < 300) {
      wga++;
    }
  }
  const wg = `${wgn} ${wgn === 1 ? 'peer' : 'peers'}, ${wga} active`;

  // check-all.sh:31-32 — dropped connections in the window (wc -l)
  const low = (await droppedPorts(ctx)).stdout.match(/\n/g)?.length ?? 0;
  if (low > 50) {
    warn.push('dropped');
  }

  // check-all.sh:34-41 — DoT conns in the window + outbound DNS blocks
  const since = checkSince(ctx, nowSec);
  const dotLines = (
    await pipe(
      [
        [bin.journalctl, '_TRANSPORT=kernel', '--since', since.sinceDate],
        [bin.grep, 'UFW ALLOW'],
        [bin.grep, 'DPT=853'],
        [bin.grep, '-v', 'SRC=127.0.0.1 '],
      ],
      { allowFail: true, runner: ctx.runner },
    )
  ).last.stdout;
  const dout = (
    await pipe(
      [
        [bin.journalctl, '_TRANSPORT=kernel', '--since', since.sinceDate],
        [bin.grep, 'DNSDIST-OUT'],
      ],
      { allowFail: true, runner: ctx.runner },
    )
  ).last.stdout
    .split('\n')
    .filter((l) => l !== '').length;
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
  const dot = dotLines.split('\n').filter((l) => l !== '').length;
  const dotIp = new Set([...dotLines.matchAll(/SRC=(\S+)/g)].map((m) => m[1]))
    .size;

  // check-all.sh:43-44 — memory: free available + meminfo used/total
  const free = parseFree(await freeText(ctx));
  const mi = memInfo();
  const memUsed = `${mi.usedMb}/${mi.totalMb}MB`;
  // [ "$MEM" -lt 200 ] errors (false) when the Mem: row/field is missing
  if (free.memAvail < 200) {
    warn.push('memory');
  }

  // check-all.sh:47-48 — root filesystem free space
  const disk = dfTailNumber(await dfText(ctx, ['-BG', '--output=avail', '/']));
  if (disk < 3) {
    warn.push('disk');
  }

  // check-all.sh:50-51 — CPU temperature
  const temp = parseSensorsCore0(await sensorsText(ctx));
  if (temp !== null && temp > 80) {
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
  const ssd = ssdOk ? 'OK' : 'CHECK';

  // check-all.sh:60-61 — load
  const { l1, l15, l5 } = loadAvg();
  const l15int = l15.split('.')[0];
  if (/^[0-9]+$/.test(l15int) && Number(l15int) >= 1) {
    warn.push('load');
  }

  // check-all.sh:63-64 — CPU pressure (some avg300)
  const psiRaw = psiAvg300('/proc/pressure/cpu') ?? '0';
  const psiInt = psiRaw.split('.')[0];
  if (/^[0-9]+$/.test(psiInt) && Number(psiInt) >= 10) {
    warn.push('cpu-wait');
  }

  // check-all.sh:66-67 — swap (${SWAP:-0} → missing reads as 0)
  const swap = Number.isNaN(free.swapUsed) ? 0 : free.swapUsed;
  if (swap > 100) {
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
  const dotTest = (await dotProbe({ sni })) ? 'OK' : 'FAIL';
  if (dotTest === 'FAIL') {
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
      await checkUpdates(ctx, io, deps.updateFetch ?? fetch);
    } catch {
      // refresh failure keeps the old file — display what is there
    }
    st = updatesStatus(ctx);
  }
  let updates: string;
  if (st === null) {
    updates = 'not checked yet';
    warn.push('update-check');
  } else if (st.ts !== null && nowSec - st.ts > 172800) {
    updates = 'not checked for 2 days';
    warn.push('update-check');
  } else {
    updates = st.upd !== '' ? st.upd : 'none';
    if (st.upd !== '') {
      warn.push('update');
    }
  }
  if (st !== null && st.err !== '') {
    updates += ` · could not check ${st.err}`;
    warn.push('update-check');
  }

  // check-extra.inc:29-30 — oldest signed profile (empty glob → empty age)
  const profAge = profileAgeDays(ctx, nowSec);
  if (profAge !== null && profAge > 9) {
    warn.push('profile-old');
  }

  // check-extra.inc:31 — DoT sockets held open
  const dotOpenN = await dotOpen(ctx);

  // check-extra.inc:32-38 — the caddy log window
  const wlog = caddyLogSince(ctx, since.sinceSec);
  const dohre = new RegExp(`(${dohTokens(usersText).join('|')})`);
  const isDoh = (l: string) => dohre.test(l);
  const isLocal = (l: string) => /127\.0\.0\.1/.test(l);
  const dohLines = wlog.filter((l) => isDoh(l) && !isLocal(l));
  const dohn = dohLines.length;
  const lastTs = /"ts":([0-9]+)/.exec(dohLines.at(-1) ?? '')?.[1];
  const dohAge =
    lastTs !== undefined
      ? `${Math.trunc((nowSec - Number(lastTs)) / 60)}min ago`
      : 'never';
  const notDoh = wlog.filter((l) => !isDoh(l)).length;
  const otherIps = new Set(
    wlog
      .filter((l) => !isDoh(l))
      .flatMap((l) => [...l.matchAll(/"remote_ip":"([^"]+)"/g)])
      .map((m) => m[1]),
  ).size;

  // check-extra.inc:39-41 — unexpected listening ports
  const unexpected = await listeningPorts(ctx);
  if (unexpected !== '') {
    warn.push('listening');
  }

  // check-extra2.inc:1-2 — /var/log use
  if ((await logSpacePct(ctx)) > 80) {
    warn.push('log-space');
  }

  // check-all.sh:83-84 — request count cap + file drift
  if (notDoh > 500) {
    warn.push('caddy-requests');
  }
  let filesOut = '';
  try {
    await fileCheck(
      ctx,
      { accept: false },
      {
        err: { write: (c) => io.err.write(c) }, // bash: stderr not captured
        out: {
          write: (c: string) => {
            filesOut += c;
          },
        },
      },
    );
  } catch (e) {
    // bash file-check.sh has no set -e: a crash mid-run prints stderr
    // noise and check keeps whatever stdout the pipeline captured
    io.err.write(`${e instanceof Error ? e.message : String(e)}\n`);
  }
  const files = (filesOut.split('\n')[0] ?? '').replace(/^Files · /, '');
  if (files !== 'OK') {
    warn.push('files');
  }

  // check-all.sh:85-112 — the admin status files
  const bk = backupStatus(ctx);
  let backup: string;
  if (bk === null) {
    backup = 'none';
    warn.push('backup');
  } else {
    const bkh = Math.trunc((nowSec - bk.ts) / 3600);
    // ${BKN:-0} and [ "${BKN:-0}" = 1 ] are string ops on the raw field
    const bkn = bk.count === '' ? '0' : bk.count;
    backup = `${bkh}h ago · ${bkn} ${bkn === '1' ? 'copy' : 'copies'}`;
    if (bkh > 36) {
      backup += ' · LATE';
      warn.push('backup');
    }
  }
  const mbk = manualBackupStatus(ctx);
  let manbk: string;
  if (mbk === null) {
    manbk = 'none';
    warn.push('manual-backup');
  } else {
    const mbSecs = nowSec - mbk.ts;
    manbk = `${Math.trunc(mbSecs / 86400)}d ago`;
    if (mbSecs > 14 * 86400) {
      manbk += ' · LATE';
      warn.push('manual-backup');
    }
  }
  const alf = adminLogStatus(ctx);
  let adminLog: string;
  if (alf === null) {
    adminLog = 'none';
    warn.push('admin-log');
  } else {
    const alSecs = nowSec - alf.ts;
    adminLog = `${Math.trunc(alSecs / 3600)}h ago`;
    if (alSecs > 7200) {
      adminLog += ' · LATE';
      warn.push('admin-log');
    }
  }

  // check-all.sh:113-114 — gravity age
  const gravity = await gravityStatus(ctx, nowSec);
  if (gravity.late) {
    warn.push('lists');
  }

  // check-all.sh:116-118 — today's dnsdist totals
  const todayFiles = statsDayFiles(ctx, 1, ctx.nowMs ?? Date.now());
  const todayFile = todayFiles.length === 0 ? undefined : todayFiles[0];
  const allLine = (
    todayFile !== undefined ? (readIfExists(todayFile.path) ?? '') : ''
  )
    .split('\n')
    .find((l) => l.trim().split(/\s+/)[0] === '_all');
  const statF = allLine?.trim().split(/\s+/) ?? [];
  // ${SQ:-0}/awk -v coercion: a non-numeric field reads as 0
  const sq = awkNum(statF[1] ?? '');
  const sb = awkNum(statF[2] ?? '');
  const qtoday = `${Math.trunc(sq)} today · ${sq > 0 ? `${fmtF((sb / sq) * 100, 0)}% blocked` : '- blocked'}`;

  // check-all.sh:119-121 — window label + reboot-required marker
  const wl =
    since.sinceSec > nowSec - 86400
      ? `since ${localHm(since.sinceSec * 1000)}`
      : '24h';
  let reboot = '';
  if (existsSync(ctx.rebootRequired)) {
    reboot = ' · REBOOT needed';
    warn.push('reboot');
  }

  // check-all.sh:122-125 — warn split → status line
  const machineWarns = new Set([
    'memory',
    'swap',
    'disk',
    'log-space',
    'temp',
    'load',
    'cpu-wait',
    'ssd',
    'reboot',
  ]);
  const nw = warn.filter((w) => !machineWarns.has(w));
  const mw = warn.filter((w) => machineWarns.has(w));
  const ns = nw.length === 0 ? 'OK' : `CHECK ${nw.join(' ')}`;
  const ms = mw.length === 0 ? 'OK' : `CHECK ${mw.join(' ')}`;
  const stLine = `network ${ns} · machine ${ms}`;

  // check-all.sh:126-128 — counts from the Lua files
  const nusers = new Set(
    [...usersText.matchAll(/user="([^"]+)"/g)].map((m) => m[1]),
  ).size;
  const nprofs = usersText
    .split('\n')
    .filter((l) => l.includes('user=')).length;
  const naccts = (readIfExists(ctx.accountsLua) ?? '')
    .split('\n')
    .filter((l) => l.includes('{ id=')).length;

  // check-all.sh:129-169 — the report verbatim
  io.out.write(
    `== ${hostname()} ${localHm(ctx.nowMs ?? Date.now())} == ${stLine}\n\n`,
  );
  io.out.write('WORKS\n');
  row(io, 'Services', svc);
  row(io, 'DoH test', dohCode === '200' ? 'OK' : `FAIL (HTTP ${dohCode})`);
  row(io, 'DoT test', dotTest);
  row(
    io,
    'DNS',
    `${dns.dnsok !== '' ? 'OK' : 'FAIL'} · ads ${dns.adblock} · DNSSEC ${dns.dnssec}`,
  );
  io.out.write('\n');
  io.out.write(`USAGE · ${wl}\n`);
  row(
    io,
    'Users',
    `${naccts} ${pl(naccts, 'account', 'accounts')} · ${nusers} ${pl(nusers, 'user', 'users')} · ${nprofs} ${pl(nprofs, 'profile', 'profiles')}`,
  );
  row(io, 'VPN', wg.replace(', ', ' · ')); // ${WG/, / · }
  row(io, 'DoH', `${dohn} req · last ${dohAge}`);
  row(
    io,
    'DoT',
    `${dot} ${pl(dot, 'conn', 'conns')} · ${dotIp} ${pl(dotIp, 'IP', 'IPs')} · ${dotOpenN} active`,
  );
  row(io, 'Queries', qtoday);
  io.out.write('\n');
  io.out.write(`SECURITY · ${wl}\n`);
  row(io, 'Other', `${notDoh} req · ${otherIps} ${pl(otherIps, 'IP', 'IPs')}`);
  row(io, 'Dropped', String(low));
  row(io, 'Listening', unexpected === '' ? 'OK' : `NEW ${unexpected}`);
  row(io, 'Files', files);
  row(io, 'Admin log', adminLog);
  io.out.write('\n');
  io.out.write('UPKEEP\n');
  row(io, 'Cert', cert);
  row(io, 'Profiles', `oldest signed ${profAge ?? ''}d ago`);
  row(io, 'Backup', backup);
  row(io, 'Manual', manbk);
  row(io, 'Lists', gravity.text);
  row(io, 'Updates', updates);
  const rl = readRatelimit(ctx);
  row(
    io,
    'Limits',
    rl.ip + rl.user === 0 ? 'none' : `ip ${rl.ip} · users ${rl.user}`,
  );
  io.out.write('\n');
  io.out.write('MACHINE\n');
  row(io, 'Uptime', `${uptimeText()}${reboot}`);
  row(io, 'Memory', `${memUsed} · swap ${swap}MB`);
  const dfs = dfUsedSize(await dfText(ctx, ['-BG', '--output=used,size', '/']));
  row(io, 'Disk', `${dfs.used}/${dfs.size}GB`);
  row(io, 'SSD', `${ssd} · ${ssdl ?? '-'}% life · ${ssdt ?? '-'}°C`);
  const dfl = dfUsedSize(
    await dfText(ctx, ['-BM', '--output=used,size', '/var/log']),
  );
  row(io, 'Log space', `${dfl.used}/${dfl.size}MB`);
  row(io, 'Temp', `${temp ?? '?'}°C · load ${l1} ${l5} ${l15}`);
  row(io, 'CPU', `idle ${idle} · wait ${psiRaw}%`);
  row(io, 'Top', top);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
