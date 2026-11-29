#!/usr/bin/env node
// check-all.ts — the fast health overview; getCheck collects, this
// renders the report verbatim.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  CHECK_SERVICES,
  getCheck,
  machineWarns,
} from '../../core/checks/check.ts';
import { filesStatusText } from '../../core/checks/files.ts';
import {
  ago,
  fmtF,
  listsRowText,
  localHm,
  localYmd,
  padRight,
  pl,
  windowLabel,
} from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const d = await getCheck(ctx);
  const nowSec = Math.floor(d.nowMs / 1000);
  const row = (label: string, value: string): void => {
    // printf "  %-11s · %s\n" — 11 fits the longest label ('Scam review')
    io.out.write(`  ${padRight(label, 11)} · ${value}\n`);
  };

  // file-check's stderr was never captured — the diagnostics and a
  // mid-run crash go to ours like bash
  io.err.write(
    d.files.diagnostics + (d.files.crash === null ? '' : `${d.files.crash}\n`),
  );

  // warn split → status line
  const nw = d.warn.filter((w) => !machineWarns.has(w));
  const mw = d.warn.filter((w) => machineWarns.has(w));
  const stLine = `network ${nw.length === 0 ? 'OK' : `CHECK ${nw.join(' ')}`} · machine ${mw.length === 0 ? 'OK' : `CHECK ${mw.join(' ')}`}`;

  const wl = windowLabel(d.sinceSec, nowSec);
  const cert =
    `${d.cert.mainDays}d left${d.cert.mainDays < 30 ? ' LOW' : ''}` +
    (d.cert.dotDays === null
      ? d.cert.dotSame
        ? ''
        : ' · DoT missing'
      : ` · DoT ${d.cert.dotDays}d`);
  const svc =
    d.servicesDown.length === 0
      ? `OK (${CHECK_SERVICES.length}/${CHECK_SERVICES.length})`
      : `DOWN:${d.servicesDown.map((s) => ` ${s}`).join('')}`;
  // roadmap 4c — the Resolver row: which backend dnsdist reports as
  // serving, plus the fallback's health as a suffix
  const resolver =
    d.upstream === null
      ? 'unknown'
      : d.upstream.active === 'unbound'
        ? `unbound${d.upstream.fallback === 'down' ? ' · fallback down' : ''}`
        : d.upstream.active === 'fallback'
          ? 'FALLBACK dns4eu'
          : 'DOWN';
  const dohAge =
    d.doh.lastTs === null
      ? 'never'
      : `${Math.trunc((nowSec - d.doh.lastTs) / 60)}min ago`;
  const vpn = `${d.vpn.peers} ${d.vpn.peers === 1 ? 'peer' : 'peers'} · ${d.vpn.active} active`;
  const qtoday = `${Math.trunc(d.queriesToday.queries)} today · ${d.queriesToday.queries > 0 ? `${fmtF((d.queriesToday.blocked / d.queriesToday.queries) * 100, 0)}% blocked` : '- blocked'}`;
  const files = filesStatusText(d.files);
  let updates: string;
  if (d.updates === null) {
    updates = 'not checked yet';
  } else if (d.updates.ts !== null && nowSec - d.updates.ts > 172800) {
    updates = 'not checked for 2 days';
  } else {
    updates = d.updates.upd !== '' ? d.updates.upd : 'none';
  }
  if (d.updates !== null && d.updates.err !== '') {
    updates += ` · could not check ${d.updates.err}`;
  }
  const bkn = d.backup === null || d.backup.count === '' ? '0' : d.backup.count;
  const backup =
    d.backup === null
      ? 'none'
      : `${Math.trunc((nowSec - d.backup.ts) / 3600)}h ago · ${bkn} ${bkn === '1' ? 'copy' : 'copies'}${Math.trunc((nowSec - d.backup.ts) / 3600) > 36 ? ' · LATE' : ''}`;
  const limits =
    d.limits.ip + d.limits.user === 0
      ? 'none'
      : `ip ${d.limits.ip} · users ${d.limits.user}`;
  // roadmap 4d D1 — OK or the non-ok jobs as `<state> <name>` in the
  // jobsStatus table order
  const jobs = d.jobs.every((j) => j.state === 'ok')
    ? 'OK'
    : d.jobs
        .filter((j) => j.state !== 'ok')
        .map((j) => `${j.state} ${j.name}`)
        .join(' · ');

  // the report verbatim
  io.out.write(`== ${d.hostname} ${localHm(d.nowMs)} == ${stLine}\n\n`);
  io.out.write('WORKS\n');
  row('Services', svc);
  row('DoH test', d.dohCode === '200' ? 'OK' : `FAIL (HTTP ${d.dohCode})`);
  row('DoT test', d.dotOk ? 'OK' : 'FAIL');
  row(
    'DNS',
    `${d.dns.dnsok !== '' ? 'OK' : 'FAIL'} · ads ${d.dns.adblock} · DNSSEC ${d.dns.dnssec}`,
  );
  row('Resolver', resolver);
  io.out.write('\n');
  io.out.write(`USAGE · ${wl}\n`);
  row(
    'Users',
    `${d.counts.accounts} ${pl(d.counts.accounts, 'account', 'accounts')} · ${d.counts.users} ${pl(d.counts.users, 'user', 'users')} · ${d.counts.profiles} ${pl(d.counts.profiles, 'profile', 'profiles')}`,
  );
  row('VPN', vpn);
  row('DoH', `${d.doh.reqs} req · last ${dohAge}`);
  row(
    'DoT',
    `${d.dot.conns} ${pl(d.dot.conns, 'conn', 'conns')} · ${d.dot.ips} ${pl(d.dot.ips, 'IP', 'IPs')} · ${d.dot.open === null ? 'unknown' : `${d.dot.open} active`}`,
  );
  row('Queries', qtoday);
  io.out.write('\n');
  io.out.write(`SECURITY · ${wl}\n`);
  row(
    'Web',
    `${d.other.reqs} req · ${d.other.ips} ${pl(d.other.ips, 'IP', 'IPs')}`,
  );
  row('Dropped', String(d.dropped));
  row(
    'Listening',
    d.listening === null
      ? 'unknown'
      : d.listening === ''
        ? 'OK'
        : `NEW ${d.listening}`,
  );
  row('Files', files);
  row('Admin log', d.rsyslog === 'active' ? 'OK' : `rsyslog ${d.rsyslog}`);
  io.out.write('\n');
  io.out.write(`DOMAIN SCAN\n`);
  row(
    'Entries',
    d.scanEntries === null
      ? 'unknown'
      : d.scanEntries.active === 0
        ? 'none'
        : `${d.scanEntries.active} active · next expiry ` +
          localYmd(d.scanEntries.soonestMs ?? d.nowMs),
  );
  row(
    'Review',
    d.scanReview === null
      ? 'unknown'
      : d.scanReview.candidates > 0
        ? `${d.scanReview.candidates} to review · scan-queue`
        : 'none',
  );
  row(
    'Discovery',
    d.scanDiscovery === null
      ? 'unknown'
      : d.scanDiscovery.length === 0
        ? '-'
        : d.scanDiscovery
            .map((r) => `${r.source} ${ago((d.nowMs - r.lastMs) / 1000)} ago`)
            .join(' · '),
  );
  io.out.write('\n');
  io.out.write('UPKEEP\n');
  row('Cert', cert);
  row('Profiles', `oldest signed ${d.profAgeDays ?? ''}d ago`);
  row('Backup', backup);
  // roadmap 2b — the whole Lists row comes from the lists table
  // (C2-3: no more gravity.db age)
  row('Lists', listsRowText(d.lists));
  // stage C1 — the bundle version dnsdist loaded vs the disk's
  // `current`; drift also fires the `bundle` warn
  const bundle =
    d.bundle.loaded === d.bundle.current
      ? d.bundle.current === null
        ? 'none'
        : `v${d.bundle.current}`
      : `v${d.bundle.current ?? '-'} · loaded ${d.bundle.loaded ?? '-'} DRIFT`;
  row('Bundle', bundle);
  row('Updates', updates);
  row('Limits', limits);
  row('Jobs', jobs);
  io.out.write('\n');
  io.out.write('MACHINE\n');
  row('Uptime', `${d.uptime}${d.reboot ? ' · REBOOT needed' : ''}`);
  row(
    'Memory',
    `${d.mem.usedMb}/${d.mem.totalMb}MB · swap ${d.mem.swapMb ?? 0}MB`,
  );
  row('Disk', `${d.disk.used}/${d.disk.size}GB`);
  row(
    'SSD',
    `${d.ssd.ok ? 'OK' : 'CHECK'} · ${d.ssd.life ?? '-'}% life · ${d.ssd.tempC ?? '-'}°C`,
  );
  row(
    'Temp',
    `${d.tempC ?? '?'}°C · load ${d.load.l1} ${d.load.l5} ${d.load.l15}`,
  );
  row('CPU', `idle ${d.idle} · wait ${d.psi}%`);
  row('Top', d.top);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
