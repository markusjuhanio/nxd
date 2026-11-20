#!/usr/bin/env node
// check-details.ts — the deep diagnostic view; getDetails collects,
// this renders the report (check-details.sh:129-175) verbatim.
import type { IpRow } from '../../core/checks/details.ts';
import type { Io } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getDetails } from '../../core/checks/details.ts';
import { windowLabel } from '../../core/checks/since.ts';
import {
  ago,
  awkNum,
  fmt,
  fmtF,
  kfmt,
  localHm,
  padLeft,
  padRight,
  pl,
} from '../../core/pure/format.ts';
import { isMainModule, runEntry } from '../../core/runtime/cli.ts';

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const d = await getDetails(ctx);
  const nowSec = Math.floor(d.nowMs / 1000);
  const wl = windowLabel(d.sinceSec, nowSec);

  // helpers (check-details.sh:15-44): row carries the current width like
  // the bash LW variable; ipl prints the tag-resolved IP rows.
  let lw = 10;
  const row = (label: string, value: string) => {
    io.out.write(`  ${padRight(label, lw)} · ${value}\n`);
  };
  const ipl = (items: IpRow[]): void => {
    for (const { n, tag, v } of items) {
      io.out.write(`  ${padLeft(fmt(n), 6)} · ${v.slice(0, 19)} · ${tag}\n`);
    }
  };

  // check-details.sh:46-56 — the DoH numbers for the header + rows
  const okn = d.doh.status.find((s) => s.v === '200')?.n ?? 0;
  const pct =
    d.doh.total === 0 ? '-' : `${fmtF((okn / d.doh.total) * 100, 1)}%`;
  const speed =
    d.doh.durations.length === 0
      ? '-'
      : `avg ${fmtF((d.doh.durations.reduce((a, b) => a + b, 0) / d.doh.durations.length) * 1000, 0)}ms · max ${fmtF(Math.max(...d.doh.durations) * 1000, 0)}ms`;
  const last =
    d.doh.lastTs === null
      ? 'never'
      : `${Math.trunc((nowSec - d.doh.lastTs) / 60)}m`;
  const err = d.doh.status
    .filter((s) => s.v !== '200')
    .slice(0, 3)
    .map((s) => `${s.n}×${s.v}`)
    .join(' · ');

  // bash $(file-check 2>&1): one merged buffer in write order — the
  // diagnostics all precede the report text, a crash lands last
  const fc = (
    d.files.diagnostics +
    d.files.text +
    (d.files.crash === null ? '' : `${d.files.crash}\n`)
  ).replace(/\n+$/, '');
  const fh = fc.split('\n')[0] ?? '';
  const fs = fh.replace(/^Files · /, '');

  const lim =
    d.limits.ip + d.limits.user === 0
      ? '0'
      : `${d.limits.ip + d.limits.user} refused`;
  const drp = d.dropped.reduce((s, x) => s + x.n, 0);

  const bkText =
    d.backup === null
      ? 'backup none'
      : `backup ${Math.trunc((nowSec - d.backup.ts) / 3600)}h ago · ${d.backup.count === '' ? '0' : d.backup.count} ${(d.backup.count === '' ? '0' : d.backup.count) === '1' ? 'copy' : 'copies'} · ${d.backup.free === '' ? '?' : d.backup.free} free${d.backup.teleporterMissing ? ' · teleporter missing' : ''}`;
  const mbkText =
    d.manualBackup === null
      ? 'manual none'
      : `manual ${Math.trunc((nowSec - d.manualBackup.ts) / 86400)}d ago${d.manualBackup.teleporterMissing ? ' · teleporter missing' : ''}`;

  const largest =
    d.dirs.length === 0
      ? '-'
      : d.dirs
          .map(
            (x) =>
              `${x.path} ${x.size >= 1024 ? `${fmtF(x.size / 1024, 1)}G` : `${x.size}M`}`,
          )
          .join(' · ');

  // check-details.sh:129-175 — the report verbatim
  io.out.write(`== ${d.hostname} ${localHm(d.nowMs)} · ${wl} == ${d.lvl}\n\n`);
  io.out.write(`DOH · ${fmt(d.doh.total)} req · ${pct} ok\n`);
  lw = 6;
  row('Speed', `${speed} · last ${last}`);
  if (err !== '') {
    row('Errors', err);
  }
  if (d.doh.clients.length > 0) {
    ipl(d.doh.clients);
  } else {
    io.out.write('  no clients\n');
  }
  io.out.write('\n');
  io.out.write(
    `DOT · ${d.dot.conns} ${pl(d.dot.conns, 'conn', 'conns')} · ${d.dot.open} active${d.dot.blocked > 0 ? ` · ${d.dot.blocked} blocked` : ''}\n`,
  );
  if (d.dot.accepted.length > 0) {
    ipl(d.dot.accepted);
  }
  io.out.write('\n');
  io.out.write(
    `DNS · today · ${kfmt(d.dnsToday.queries)} q · blocked ${d.dnsToday.queries > 0 ? `${fmtF((d.dnsToday.blocked / d.dnsToday.queries) * 100, 0)}%` : '-'}\n`,
  );
  io.out.write(
    `VPN · ${d.vpn.peers} ${pl(d.vpn.peers, 'peer', 'peers')} · ${d.vpn.active} active · ${d.vpn.lastHandshakeSec > 0 ? `last ${ago(nowSec - d.vpn.lastHandshakeSec)} ago` : 'never'}\n\n`,
  );
  io.out.write(
    `OTHER · ${d.other.reqs} req · ${d.other.ipCount} ${pl(d.other.ipCount, 'IP', 'IPs')}\n`,
  );
  lw = 6;
  if (d.other.statuses.length > 0) {
    row('Status', d.other.statuses.map((s) => `${s.v}×${s.n}`).join(' · '));
  }
  for (const { n, v } of d.other.paths) {
    // check-details.sh:146 — %6s of the count, %s of the uri's first field
    io.out.write(
      `  ${padLeft(String(n), 6)} · ${v.trim().split(/\s+/)[0] ?? ''}\n`,
    );
  }
  if (d.other.ips.length > 0) {
    ipl(d.other.ips);
  }
  io.out.write('\n');
  io.out.write(`SECURITY · limits ${lim} · dropped ${drp} · files ${fs}\n`);
  if (d.limits.ip + d.limits.user > 0) {
    for (const e of d.limits.entries) {
      io.out.write(
        `  ${padLeft(e.value, 6)} · ${e.key === 'ip' ? 'per-IP limit' : e.key}\n`,
      );
    }
  }
  for (const { fields, n } of d.dropped) {
    io.out.write(
      `  ${padLeft(String(n), 6)} · ${fields[0] ?? ''} ${fields[1] ?? ''} ${fields[2] ?? ''}\n`,
    );
  }
  if (fs !== 'OK') {
    const rest = fc.split('\n').slice(1);
    if (rest.at(-1) === '') {
      rest.pop();
    }
    for (const line of rest.slice(0, 3)) {
      const clean = line.replace(/^ +/, '');
      const s = clean.split(/\s+/)[0] ?? '';
      // awk $1=""; sub(/^ /,"") rebuilds $0 with single OFS — the path
      // is fields 2+ joined by single spaces
      let p = clean.split(/\s+/).slice(1).join(' ');
      if (p.length > 35) {
        p = `..${p.slice(p.length - 35)}`;
      }
      io.out.write(`  ${padRight(s, 7)} · ${p}\n`);
    }
    const m = rest.length;
    if (m > 3) {
      io.out.write(`  + ${m - 3} more\n`);
    }
  }
  io.out.write('\n');
  io.out.write(`UPKEEP · ${bkText} · ${mbkText}\n`);
  lw = 4;
  row(
    'Cert',
    `${d.cert.main === null ? '-' : `${d.cert.main}d`} left · DoT ${d.cert.dot === null ? '-' : `${d.cert.dot}d`}`,
  );
  // roadmap 2b A3 — the same fetch suffix as check's `Lists` row
  row(
    'Lists',
    d.lists === null
      ? d.gravity.text
      : `${d.gravity.text} · fetch ${d.lists.ok}/${d.lists.total}` +
          (d.lists.failed > 0 ? ` · ${d.lists.failed} failed` : '') +
          (d.lists.stale > 0 ? ` · ${d.lists.stale} stale` : ''),
  );
  io.out.write('\n');
  io.out.write('MACHINE\n');
  lw = 10;
  row(
    'Memory',
    `${d.mem.usedMb}/${d.mem.totalMb}MB · swap ${d.mem.swapMb ?? 0}MB`,
  );
  row('Top', d.top.length === 0 ? '-' : d.top.join(' · '));
  row('Pressure', `cpu ${d.psi.cpu} · mem ${d.psi.memory} · io ${d.psi.io}%`);
  if (d.ssd !== null) {
    row('SSD', `${d.ssd.life ?? '-'}% life · ${d.ssd.tempC ?? '-'}°C`);
    row(
      'SSD wear',
      `${d.ssd.writes32MiB === undefined ? '-' : fmtF((awkNum(d.ssd.writes32MiB) * 32) / 1024, 0)}GiB written · ${d.ssd.erases ?? '-'} erases`,
    );
    row(
      'SSD errors',
      `bad ${d.ssd.bad} · fails ${d.ssd.fails} · realloc ${d.ssd.realloc}`,
    );
  }
  row('Disk', `${d.disk.used}/${d.disk.size}GB`);
  row('Largest', largest);
  row('Temp', `${d.tempC ?? '?'}°C · throttled ${d.throttled}`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
