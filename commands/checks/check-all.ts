#!/usr/bin/env node
// check-all.ts — the fast health overview; getCheck collects, this
// renders the report verbatim.
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import {
  CHECK_SERVICES,
  getCheck,
  MACHINE_WARNING_NAMES,
} from '../../core/checks/check.ts';
import { formatFileCheckStatus } from '../../core/checks/files.ts';
import {
  formatAge,
  formatFixedDecimals,
  formatLocalDate,
  formatLocalTime,
  joinOrDash,
  listsRowText,
  pluralForm,
  windowLabel,
} from '../../core/pure/format.ts';
import {
  createRowWriter,
  isMainModule,
  runEntry,
} from '../../core/runtime/cli.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: CommandStreams,
): Promise<number> => {
  const d = await getCheck(ctx);
  const nowSec = Math.floor(d.nowMs / 1000);
  // 11 chars — wider than the longest labels ('Listening', 'Admin
  // log', 'Discovery', 9)
  const row = createRowWriter(io, 11);

  // file-check's diagnostics and a mid-run crash go to our stderr
  io.stderr.write(
    d.files.diagnostics + (d.files.crash === null ? '' : `${d.files.crash}\n`),
  );

  // warn split → status line
  const nw = d.warn.filter((w) => !MACHINE_WARNING_NAMES.has(w));
  const mw = d.warn.filter((w) => MACHINE_WARNING_NAMES.has(w));
  const stLine = `network ${nw.length === 0 ? 'OK' : `CHECK ${nw.join(' ')}`} · machine ${mw.length === 0 ? 'OK' : `CHECK ${mw.join(' ')}`}`;

  const wl = windowLabel(d.sinceSec, nowSec);

  // each block below builds one report row's value
  let cert = `${d.cert.mainDays}d left${d.cert.mainDays < 30 ? ' LOW' : ''}`;
  if (d.cert.dotDays === null) {
    if (!d.cert.dotSame) {
      cert += ' · DoT missing';
    }
  } else {
    cert += ` · DoT ${d.cert.dotDays}d`;
  }

  const svc =
    d.servicesDown.length === 0
      ? `OK (${CHECK_SERVICES.length}/${CHECK_SERVICES.length})`
      : `DOWN:${d.servicesDown.map((s) => ` ${s}`).join('')}`;

  // the Resolver row: which backend dnsdist reports as
  // serving, plus the fallback's health as a suffix
  let resolver: string;
  if (d.upstream === null) {
    resolver = 'unknown';
  } else if (d.upstream.active === 'unbound') {
    resolver = `unbound${d.upstream.fallback === 'down' ? ' · fallback down' : ''}`;
  } else if (d.upstream.active === 'fallback') {
    resolver = 'FALLBACK dns4eu';
  } else {
    resolver = 'DOWN';
  }

  const dohAge =
    d.doh.lastTimestamp === null
      ? 'never'
      : `${Math.trunc((nowSec - d.doh.lastTimestamp) / 60)}min ago`;

  const vpn = `${d.vpn.peers} ${d.vpn.peers === 1 ? 'peer' : 'peers'} · ${d.vpn.active} active`;

  const qtoday = `${Math.trunc(d.queriesToday.queries)} today · ${d.queriesToday.queries > 0 ? `${formatFixedDecimals((d.queriesToday.blocked / d.queriesToday.queries) * 100, 0)}% blocked` : '- blocked'}`;

  const files = formatFileCheckStatus(d.files);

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
  let backup = 'none';
  if (d.backup !== null) {
    const hours = Math.trunc((nowSec - d.backup.ts) / 3600);
    backup = `${hours}h ago · ${bkn} ${bkn === '1' ? 'copy' : 'copies'}`;
    if (hours > 36) {
      backup += ' · LATE';
    }
  }

  const limits =
    d.limits.ip + d.limits.user === 0
      ? 'none'
      : `ip ${d.limits.ip} · users ${d.limits.user}`;

  // OK or the non-ok jobs as `<state> <name>` in the
  // readJobStates table order
  const jobs = d.jobs.every((j) => j.state === 'ok')
    ? 'OK'
    : d.jobs
        .filter((j) => j.state !== 'ok')
        .map((j) => `${j.state} ${j.name}`)
        .join(' · ');

  let listening = 'unknown';
  if (d.listening === '') {
    listening = 'OK';
  } else if (d.listening !== null) {
    listening = `NEW ${d.listening}`;
  }

  let entries = 'unknown';
  if (d.scanEntries !== null) {
    entries =
      d.scanEntries.active === 0
        ? 'none'
        : `${d.scanEntries.active} active · next expiry ` +
          formatLocalDate(d.scanEntries.soonestMs ?? d.nowMs);
  }

  let review = 'unknown';
  if (d.scanReview !== null) {
    review =
      d.scanReview.candidates > 0
        ? `${d.scanReview.candidates} to review · scan-queue`
        : 'none';
  }

  let discovery = 'unknown';
  if (d.scanDiscovery !== null) {
    discovery = joinOrDash(
      d.scanDiscovery.map(
        (r) => `${r.source} ${formatAge((d.nowMs - r.lastMs) / 1000)} ago`,
      ),
      ' · ',
    );
  }

  // the bundle version dnsdist loaded vs the disk's
  // `current`; drift also fires the `bundle` warn
  let bundle: string;
  if (d.bundle.loaded !== d.bundle.current) {
    bundle = `v${d.bundle.current ?? '-'} · loaded ${d.bundle.loaded ?? '-'} DRIFT`;
  } else if (d.bundle.current === null) {
    bundle = 'none';
  } else {
    bundle = `v${d.bundle.current}`;
  }

  // the report verbatim
  io.stdout.write(
    `== ${d.hostname} ${formatLocalTime(d.nowMs)} == ${stLine}\n\n`,
  );
  io.stdout.write('WORKS\n');
  row('Services', svc);
  row('DoH test', d.dohCode === '200' ? 'OK' : `FAIL (HTTP ${d.dohCode})`);
  row('DoT test', d.dotOk ? 'OK' : 'FAIL');
  row(
    'DNS',
    `${d.dns.dnsok !== '' ? 'OK' : 'FAIL'} · ads ${d.dns.adblock} · DNSSEC ${d.dns.dnssec}`,
  );
  row('Resolver', resolver);
  io.stdout.write('\n');
  io.stdout.write(`USAGE · ${wl}\n`);
  row(
    'Users',
    `${d.counts.accounts} ${pluralForm(d.counts.accounts, 'account', 'accounts')} · ${d.counts.users} ${pluralForm(d.counts.users, 'user', 'users')} · ${d.counts.profiles} ${pluralForm(d.counts.profiles, 'profile', 'profiles')}`,
  );
  row('VPN', vpn);
  row('DoH', `${d.doh.reqs} req · last ${dohAge}`);
  row(
    'DoT',
    `${d.dot.conns} ${pluralForm(d.dot.conns, 'conn', 'conns')} · ${d.dot.ips} ${pluralForm(d.dot.ips, 'IP', 'IPs')} · ${d.dot.open === null ? 'unknown' : `${d.dot.open} active`}`,
  );
  row('Queries', qtoday);
  io.stdout.write('\n');
  io.stdout.write(`SECURITY · ${wl}\n`);
  row(
    'Web',
    `${d.other.reqs} req · ${d.other.ips} ${pluralForm(d.other.ips, 'IP', 'IPs')}`,
  );
  row('Dropped', String(d.dropped));
  row('Listening', listening);
  row('Files', files);
  row('Admin log', d.rsyslog === 'active' ? 'OK' : `rsyslog ${d.rsyslog}`);
  io.stdout.write('\n');
  io.stdout.write(`DOMAIN SCAN\n`);
  row('Entries', entries);
  row('Review', review);
  row('Discovery', discovery);
  io.stdout.write('\n');
  io.stdout.write('UPKEEP\n');
  row('Cert', cert);
  row('Profiles', `oldest signed ${d.profAgeDays ?? ''}d ago`);
  row('Backup', backup);
  // the whole Lists row comes from the lists table
  row('Lists', listsRowText(d.lists));
  row('Bundle', bundle);
  row('Updates', updates);
  row('Limits', limits);
  row('Jobs', jobs);
  io.stdout.write('\n');
  io.stdout.write('MACHINE\n');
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
