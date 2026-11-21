#!/usr/bin/env node
// check-all.ts — the fast health overview; getCheck collects, this
// renders the report (check-all.sh:129-169) verbatim.
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getCheck, machineWarns } from '../../core/checks/check.ts';
import { windowLabel } from '../../core/checks/since.ts';
import { fmtF, localHm, padRight, pl } from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const d = await getCheck(ctx);
  const nowSec = Math.floor(d.nowMs / 1000);
  const row = (label: string, value: string): void => {
    // check-all.sh:132 ff — printf "  %-10s · %s\n"
    io.out.write(`  ${padRight(label, 10)} · ${value}\n`);
  };

  // file-check's stderr was never captured — the diagnostics and a
  // mid-run crash go to ours like bash
  io.err.write(
    d.files.diagnostics + (d.files.crash === null ? '' : `${d.files.crash}\n`),
  );

  // check-all.sh:122-125 — warn split → status line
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
      ? 'OK (4/4)'
      : `DOWN:${d.servicesDown.map((s) => ` ${s}`).join('')}`;
  const dohAge =
    d.doh.lastTs === null
      ? 'never'
      : `${Math.trunc((nowSec - d.doh.lastTs) / 60)}min ago`;
  const vpn = `${d.vpn.peers} ${d.vpn.peers === 1 ? 'peer' : 'peers'} · ${d.vpn.active} active`;
  const qtoday = `${Math.trunc(d.queriesToday.queries)} today · ${d.queriesToday.queries > 0 ? `${fmtF((d.queriesToday.blocked / d.queriesToday.queries) * 100, 0)}% blocked` : '- blocked'}`;
  const files = (d.files.text.split('\n')[0] ?? '').replace(/^Files · /, '');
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
      : `${Math.trunc((nowSec - d.backup.ts) / 3600)}h ago · ${bkn} ${bkn === '1' ? 'copy' : 'copies'}${Math.trunc((nowSec - d.backup.ts) / 3600) > 36 ? ' · LATE' : ''}${d.backup.teleporterMissing ? ' · teleporter missing' : ''}`;
  const manbk =
    d.manualBackup === null
      ? 'none'
      : `${Math.trunc((nowSec - d.manualBackup.ts) / 86400)}d ago${nowSec - d.manualBackup.ts > 14 * 86400 ? ' · LATE' : ''}${d.manualBackup.teleporterMissing ? ' · teleporter missing' : ''}`;
  const limits =
    d.limits.ip + d.limits.user === 0
      ? 'none'
      : `ip ${d.limits.ip} · users ${d.limits.user}`;

  // check-all.sh:129-169 — the report verbatim
  io.out.write(`== ${d.hostname} ${localHm(d.nowMs)} == ${stLine}\n\n`);
  io.out.write('WORKS\n');
  row('Services', svc);
  row('DoH test', d.dohCode === '200' ? 'OK' : `FAIL (HTTP ${d.dohCode})`);
  row('DoT test', d.dotOk ? 'OK' : 'FAIL');
  row(
    'DNS',
    `${d.dns.dnsok !== '' ? 'OK' : 'FAIL'} · ads ${d.dns.adblock} · DNSSEC ${d.dns.dnssec}`,
  );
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
    `${d.dot.conns} ${pl(d.dot.conns, 'conn', 'conns')} · ${d.dot.ips} ${pl(d.dot.ips, 'IP', 'IPs')} · ${d.dot.open} active`,
  );
  row('Queries', qtoday);
  io.out.write('\n');
  io.out.write(`SECURITY · ${wl}\n`);
  row(
    'Other',
    `${d.other.reqs} req · ${d.other.ips} ${pl(d.other.ips, 'IP', 'IPs')}`,
  );
  row('Dropped', String(d.dropped));
  row('Listening', d.listening === '' ? 'OK' : `NEW ${d.listening}`);
  row('Files', files);
  row('Admin log', d.rsyslog === 'active' ? 'OK' : `rsyslog ${d.rsyslog}`);
  io.out.write('\n');
  io.out.write('UPKEEP\n');
  row('Cert', cert);
  row('Profiles', `oldest signed ${d.profAgeDays ?? ''}d ago`);
  row('Backup', backup);
  row('Manual', manbk);
  // roadmap 2b A3 — the fetcher status rides the gravity age text:
  // ` · fetch ok/total` plus bad-row counters (no store → no suffix)
  const lists =
    d.lists === null
      ? d.gravity.text
      : `${d.gravity.text} · fetch ${d.lists.ok}/${d.lists.total}` +
        (d.lists.failed > 0 ? ` · ${d.lists.failed} failed` : '') +
        (d.lists.stale > 0 ? ` · ${d.lists.stale} stale` : '');
  row('Lists', lists);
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
