#!/usr/bin/env node
// check-details.ts — the deep diagnostic view; getDetails collects,
// this renders the report verbatim.
import type { IpRow } from '../../core/checks/details.ts';
import type { CommandStreams } from '../../core/runtime/cli.ts';
import type { ServerContext } from '../../core/runtime/context.ts';

import { getDetails } from '../../core/checks/details.ts';
import {
  fileCheckStderr,
  formatFileCheckStatus,
} from '../../core/checks/files.ts';
import {
  formatAge,
  formatFixedDecimals,
  formatLocalTime,
  formatShortNumber,
  formatThousands,
  joinOrDash,
  listsRowText,
  padLeft,
  padRight,
  parseLeadingNumber,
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
  const d = await getDetails(ctx);
  const nowSec = Math.floor(d.nowMilliseconds / 1000);
  const wl = windowLabel(d.sinceSeconds, nowSec);

  // helpers: the row writers fix each section's label width; ipl
  // prints the tag-resolved IP rows.
  const webRow = createRowWriter(io, 6);
  const upkeepRow = createRowWriter(io, 4);
  const machineRow = createRowWriter(io, 10);
  const ipl = (items: IpRow[]): void => {
    for (const { count, tag, value } of items) {
      io.stdout.write(
        `  ${padLeft(formatThousands(count), 6)} · ${value.slice(0, 19)} · ${tag}\n`,
      );
    }
  };

  // file-check's diagnostics and a mid-run crash go to our stderr,
  // like check-all
  io.stderr.write(fileCheckStderr(d.files));

  const fs = formatFileCheckStatus(d.files);

  const lim =
    d.limits.ip + d.limits.user === 0
      ? '0'
      : `${d.limits.ip + d.limits.user} refused`;

  const drp = d.dropped.reduce((s, x) => s + x.count, 0);

  let bkText = 'backup none';
  if (d.backup !== null) {
    const count = d.backup.count === '' ? '0' : d.backup.count;
    const free = d.backup.free === '' ? '?' : d.backup.free;
    bkText = `backup ${Math.trunc((nowSec - d.backup.timestampSeconds) / 3600)}h ago · ${count} ${count === '1' ? 'copy' : 'copies'} · ${free} free`;
  }

  const largest = joinOrDash(
    d.dirs.map(
      (x) =>
        `${x.path} ${x.size >= 1024 ? `${formatFixedDecimals(x.size / 1024, 1)}G` : `${x.size}M`}`,
    ),
    ' · ',
  );

  // the report verbatim
  io.stdout.write(
    `== ${d.hostname} ${formatLocalTime(d.nowMilliseconds)} · ${wl} ==\n\n`,
  );
  io.stdout.write(
    `DOT · ${d.dot.connections} ${pluralForm(d.dot.connections, 'conn', 'conns')} · ${d.dot.open === null ? 'unknown' : `${d.dot.open} active`}${d.dot.blocked > 0 ? ` · ${d.dot.blocked} blocked` : ''}\n`,
  );
  if (d.dot.accepted.length > 0) {
    ipl(d.dot.accepted);
  }
  io.stdout.write('\n');
  io.stdout.write(
    `DNS · today · ${formatShortNumber(d.dnsToday.queries)} q · blocked ${d.dnsToday.queries > 0 ? `${formatFixedDecimals((d.dnsToday.blocked / d.dnsToday.queries) * 100, 0)}%` : '-'}\n`,
  );
  io.stdout.write(
    `VPN · ${d.vpn.peers} ${pluralForm(d.vpn.peers, 'peer', 'peers')} · ${d.vpn.active} active · ${d.vpn.lastHandshakeSeconds > 0 ? `last ${formatAge(nowSec - d.vpn.lastHandshakeSeconds)} ago` : 'never'}\n\n`,
  );
  io.stdout.write(
    `WEB · ${d.other.requests} req · ${d.other.ipCount} ${pluralForm(d.other.ipCount, 'IP', 'IPs')}\n`,
  );
  if (d.other.statuses.length > 0) {
    webRow(
      'Status',
      d.other.statuses.map((s) => `${s.value}×${s.count}`).join(' · '),
    );
  }
  for (const { count, value } of d.other.paths) {
    // right-aligned count, then the uri's first field
    io.stdout.write(
      `  ${padLeft(String(count), 6)} · ${value.trim().split(/\s+/)[0] ?? ''}\n`,
    );
  }
  if (d.other.ips.length > 0) {
    ipl(d.other.ips);
  }
  io.stdout.write('\n');
  io.stdout.write(`SECURITY · limits ${lim} · dropped ${drp} · files ${fs}\n`);
  const limitEntries = d.limits.ip + d.limits.user > 0 ? d.limits.entries : [];
  for (const entry of limitEntries) {
    io.stdout.write(
      `  ${padLeft(entry.value, 6)} · ${entry.key === 'ip' ? 'per-IP limit' : entry.key}\n`,
    );
  }
  for (const { count, fields } of d.dropped) {
    io.stdout.write(
      `  ${padLeft(String(count), 6)} · ${fields[0] ?? ''} ${fields[1] ?? ''} ${fields[2] ?? ''}\n`,
    );
  }
  const fileChanges = fs === 'OK' ? [] : d.files.changes;
  for (const line of fileChanges.slice(0, 3)) {
    const fields = line.replace(/^ +/, '').split(/\s+/);
    const changeKind = fields[0] ?? '';
    // the path is fields 2+ joined by single spaces
    const rawPath = fields.slice(1).join(' ');
    const shortPath =
      rawPath.length > 35 ? `..${rawPath.slice(rawPath.length - 35)}` : rawPath;
    io.stdout.write(`  ${padRight(changeKind, 7)} · ${shortPath}\n`);
  }
  if (fileChanges.length > 3) {
    io.stdout.write(`  + ${fileChanges.length - 3} more\n`);
  }
  io.stdout.write('\n');
  io.stdout.write(`UPKEEP · ${bkText}\n`);
  upkeepRow(
    'Cert',
    `${d.cert.mainDays === null ? '-' : `${d.cert.mainDays}d`} left · DoT ${d.cert.dotDays === null ? '-' : `${d.cert.dotDays}d`}`,
  );
  // the same lists-table row check shows
  upkeepRow('Lists', listsRowText(d.lists));
  io.stdout.write('\n');
  io.stdout.write('MACHINE\n');
  machineRow(
    'Memory',
    `${d.mem.usedMegabytes}/${d.mem.totalMegabytes}MB · swap ${d.mem.swapMegabytes ?? 0}MB`,
  );
  machineRow('Top', joinOrDash(d.top, ' · '));
  machineRow(
    'Pressure',
    `cpu ${d.psi.cpu} · mem ${d.psi.memory} · io ${d.psi.io}%`,
  );
  if (d.ssd !== null) {
    machineRow(
      'SSD',
      `${d.ssd.life ?? '-'}% life · ${d.ssd.temperatureCelsius ?? '-'}°C`,
    );
    machineRow(
      'SSD wear',
      `${d.ssd.hostWrites32MiB === undefined ? '-' : formatFixedDecimals((parseLeadingNumber(d.ssd.hostWrites32MiB) * 32) / 1024, 0)}GiB written · ${d.ssd.erases ?? '-'} erases`,
    );
    machineRow(
      'SSD errors',
      `bad ${d.ssd.badBlockCount} · fails ${d.ssd.failureCount} · realloc ${d.ssd.reallocatedEventCount}`,
    );
  }
  machineRow('Disk', `${d.disk.used}/${d.disk.size}GB`);
  machineRow('Largest', largest);
  machineRow(
    'Temp',
    `${d.temperatureCelsius ?? '?'}°C · throttled ${d.throttled}`,
  );
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
