#!/usr/bin/env node
// check-details.ts — the deep diagnostic view (ports check-details.sh,
// no set -e): DoH/DoT/DNS/VPN/other-traffic stats for the window, rate
// limits and dropped packets, file drift, upkeep and the machine block.
import { readdirSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';

import type { Io } from '../../../core/runtime/cli.ts';
import type { ServerContext } from '../../../core/runtime/context.ts';

import { fileCheck } from '../../../core/checks/files.ts';
import { gravityStatus } from '../../../core/checks/gravity.ts';
import { makeIpTagger } from '../../../core/checks/iptag.ts';
import {
  dfText,
  dfUsedSize,
  duText,
  freeText,
  memInfo,
  ownPidChain,
  parseDu,
  parseFree,
  parseSensorsCore0,
  parseSmartctl,
  psiAvg300,
  psText,
  psTop,
  sensorsText,
  smartctlText,
  throttleCount,
} from '../../../core/checks/machine.ts';
import { droppedPorts } from '../../../core/checks/ports.ts';
import {
  caddyLogSince,
  certEnddate,
  dotOpen,
  enddateSec,
} from '../../../core/checks/probes.ts';
import { checkSince } from '../../../core/checks/since.ts';
import {
  backupStatus,
  manualBackupStatus,
} from '../../../core/checks/status.ts';
import { readRatelimit } from '../../../core/dnsdist/ratelimit.ts';
import { statsDayFiles } from '../../../core/dnsdist/stats.ts';
import {
  ago,
  fmt,
  fmtF,
  kfmt,
  localHm,
  padLeft,
  padRight,
  pl,
} from '../../../core/pure/format.ts';
import { bin } from '../../../core/runtime/bin.ts';
import { isMainModule, runEntry } from '../../../core/runtime/cli.ts';
import { pipe, run } from '../../../core/runtime/exec.ts';
import { readIfExists } from '../../../core/runtime/fsx.ts';
import { dohTokens } from '../../../core/users/users.ts';

// awk numeric coercion of a field: leading numeric prefix, else 0.
const awkNum = (s: string): number => {
  const m =
    /^[ \t]*([+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)/.exec(s);
  return m ? Number(m[1]) : 0;
};

// " count value" lines like sort|uniq -c + sort -rn: numeric desc on the
// count, ties whole-line descending.
const countList = (values: string[]): { n: number; v: string }[] => {
  const counts = new Map<string, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const rows = [...counts.entries()].map(([v, n]) => ({
    line: `${n} ${v}`,
    n,
    v,
  }));
  rows.sort(
    (a, b) => b.n - a.n || (a.line < b.line ? 1 : a.line > b.line ? -1 : 0),
  );
  return rows.map(({ n, v }) => ({ n, v }));
};

const firstField = (line: string, re: RegExp): string => {
  return re.exec(line)?.[1] ?? '';
};

const sortedReaddir = (dir: string): string[] => {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
};

// check-details.sh:109 — first path of the wildcard cert glob (or '').
const firstWildcardCrt = (ctx: ServerContext): string => {
  const parent = dirname(ctx.caddyAcmeDir);
  for (const inst of sortedReaddir(parent)) {
    for (const w of sortedReaddir(join(parent, inst)).filter((n) =>
      /^wildcard_\./.test(n),
    )) {
      const crt = sortedReaddir(join(parent, inst, w)).find((n) =>
        /^wildcard_\..*\.crt$/.test(n),
      );
      if (crt !== undefined) {
        return join(parent, inst, w, crt);
      }
    }
  }
  return '';
};

// cert_days() — openssl enddate → days or '-'.
const certDays = async (
  ctx: ServerContext,
  crt: string,
  nowSec: number,
): Promise<string> => {
  const e = await certEnddate(ctx, crt, true);
  if (e === '') {
    return '-';
  }
  return `${Math.trunc((enddateSec(e) - nowSec) / 86400)}d`;
};

export const main = async (
  ctx: ServerContext,
  _args: string[],
  io: Io,
): Promise<number> => {
  const usersText = readIfExists(ctx.usersLua) ?? '';
  const nowSec = Math.floor((ctx.nowMs ?? Date.now()) / 1000);
  const since = checkSince(ctx, nowSec);
  const tagger = await makeIpTagger(ctx);
  const wl =
    since.sinceSec > nowSec - 86400
      ? `since ${localHm(since.sinceSec * 1000)}`
      : '24h';

  // check-details.sh:3,11-13 — the log window split into DoH and other
  const dohre = new RegExp(`"uri":"(${dohTokens(usersText).join('|')})[?"]`);
  const all = caddyLogSince(ctx, since.sinceSec);
  const dohl = all.filter((l) => dohre.test(l) && !/127\.0\.0\.1/.test(l));
  const other = all.filter((l) => !dohre.test(l));

  // helpers (check-details.sh:15-44): row carries the current width like
  // the bash LW variable; ipl needs the tagger (async vs the getline).
  let lw = 10;
  const row = (label: string, value: string) => {
    io.out.write(`  ${padRight(label, lw)} · ${value}\n`);
  };
  const ipl = async (items: { n: number; v: string }[]): Promise<void> => {
    for (const { n, v } of items) {
      if (v === '') {
        continue;
      }
      io.out.write(
        `  ${padLeft(fmt(n), 6)} · ${v.slice(0, 19)} · ${await tagger.tag(v)}\n`,
      );
    }
  };

  // check-details.sh:46-56 — DoH counts
  const total = dohl.length;
  const statusN = countList(
    dohl.map((l) => firstField(l, /"status":([0-9]+)/)).filter((s) => s !== ''),
  );
  const okn = statusN.find((s) => s.v === '200')?.n ?? 0;
  // check-details.sh:50 — %.1f%% of ok/total*100
  const pct = total === 0 ? '-' : `${fmtF((okn / total) * 100, 1)}%`;
  const lvl =
    total === 0
      ? 'IDLE'
      : (okn / total) * 100 >= 99
        ? 'OK'
        : (okn / total) * 100 >= 95
          ? 'WARN'
          : 'BAD';
  const durations = dohl
    .map((l) => firstField(l, /"duration":([0-9.e+-]+)/))
    .filter((s) => s !== '')
    .map(awkNum);
  const speed =
    durations.length === 0
      ? '-'
      : `avg ${fmtF((durations.reduce((a, b) => a + b, 0) / durations.length) * 1000, 0)}ms · max ${fmtF(Math.max(...durations) * 1000, 0)}ms`;
  const lastTs = firstField(dohl.at(-1) ?? '', /"ts":([0-9]+)/);
  const last =
    lastTs === '' ? 'never' : `${Math.trunc((nowSec - Number(lastTs)) / 60)}m`;
  const err = statusN
    .filter((s) => s.v !== '200')
    .slice(0, 3)
    .map((s) => `${s.n}×${s.v}`)
    .join(' · ');
  const cl = countList(
    dohl
      .map((l) => firstField(l, /"remote_ip":"([^"]+)"/))
      .filter((s) => s !== ''),
  ).slice(0, 3);

  // check-details.sh:58-63 — DoT conns + opens + blocked
  const kernelSince = [
    bin.journalctl,
    '_TRANSPORT=kernel',
    '--since',
    since.sinceDate,
  ];
  const dotl = (
    await pipe(
      [
        kernelSince,
        [bin.grep, 'UFW ALLOW'],
        [bin.grep, 'DPT=853'],
        [bin.grep, '-v', 'SRC=127.0.0.1 '],
      ],
      { allowFail: true, runner: ctx.runner },
    )
  ).last.stdout;
  const dotn = dotl.split('\n').filter((l) => l !== '').length;
  const dotips = countList(
    [...dotl.matchAll(/SRC=(\S+)/g)].map((m) => m[1]),
  ).slice(0, 2);
  const dotOpenN = await dotOpen(ctx);
  const dotblk = (
    await pipe([kernelSince, [bin.grep, 'UFW BLOCK'], [bin.grep, 'DPT=853']], {
      allowFail: true,
      runner: ctx.runner,
    })
  ).last.stdout
    .split('\n')
    .filter((l) => l !== '').length;

  // check-details.sh:65-68 — today's dnsdist totals
  const todayFiles = statsDayFiles(ctx, 1, ctx.nowMs ?? Date.now());
  const todayFile = todayFiles.length === 0 ? undefined : todayFiles[0];
  const allLine = (
    todayFile !== undefined ? (readIfExists(todayFile.path) ?? '') : ''
  )
    .split('\n')
    .find((l) => l.trim().split(/\s+/)[0] === '_all');
  const statF = allLine?.trim().split(/\s+/) ?? [];
  const phq = awkNum(statF[1] ?? '');
  const phb = awkNum(statF[2] ?? '');
  const phpct = phq > 0 ? `${fmtF((phb / phq) * 100, 0)}%` : '-';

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
  const wgn = wgLines.length;
  let wgact = 0;
  let wglast = 0;
  for (const line of wgLines) {
    const t = awkNum(line.trim().split(/\s+/)[1] ?? '');
    if (t > 0 && nowSec - t < 300) {
      wgact++;
    }
    if (t > wglast) {
      wglast = t;
    }
  }
  const wgago = wglast > 0 ? `last ${ago(nowSec - wglast)} ago` : 'never';

  // check-details.sh:77-83 — other traffic
  const oreq = other.length;
  const oips = countList(
    other
      .map((l) => firstField(l, /"remote_ip":"([^"]+)"/))
      .filter((s) => s !== ''),
  );
  const onip = oips.length;
  const ost = countList(
    other
      .map((l) => firstField(l, /"status":([0-9]+)/))
      .filter((s) => s !== ''),
  )
    .map((s) => `${s.v}×${s.n}`)
    .join(' · ');
  const opl = countList(
    other
      .map((l) => firstField(l, /"uri":"([^"]+)"/).slice(0, 24))
      .filter((s) => s !== ''),
  ).slice(0, 3);
  const otl = oips.slice(0, 3);

  // check-details.sh:85-91 — security: limits, drops, files
  const rl = readRatelimit(ctx);
  const dropLines = (await droppedPorts(ctx)).stdout.split('\n');
  if (dropLines.at(-1) === '') {
    dropLines.pop();
  }
  const drop = countList(
    dropLines.map((l) =>
      l
        .trim()
        .split(/\s+/)
        .filter((f) => /^(SRC|PROTO|DPT)=/.test(f))
        .map((f) => f.replace(/^[A-Z]+=/, ''))
        .join(' '),
    ),
  ).slice(0, 3);
  const lim = rl.ip + rl.user === 0 ? '0' : `${rl.ip + rl.user} refused`;
  const drp = drop.reduce((s, d) => s + d.n, 0);
  const fcBuf: string[] = [];
  try {
    await fileCheck(
      ctx,
      { accept: false },
      {
        // bash `file-check 2>&1` — one merged buffer in write order
        err: {
          write: (c: string) => {
            fcBuf.push(c);
          },
        },
        out: {
          write: (c: string) => {
            fcBuf.push(c);
          },
        },
      },
    );
  } catch (e) {
    // no set -e in file-check.sh: a crash leaves partial stdout + stderr
    // noise in the merged buffer, not an aborted details report
    fcBuf.push(`${e instanceof Error ? e.message : String(e)}\n`);
  }
  // bash $(file-check 2>&1) strips trailing newlines
  const fc = fcBuf.join('').replace(/\n+$/, '');
  const fh = fc.split('\n')[0] ?? '';
  const fs = fh.replace(/^Files · /, '');

  // check-details.sh:93-109 — upkeep rows
  const bk = backupStatus(ctx);
  // check-details.sh:97 — ${BKN:-0} displays the raw value, pl compares '1'
  const bkn = bk === null || bk.count === '' ? '0' : bk.count;
  const bkText =
    bk === null
      ? 'backup none'
      : `backup ${Math.trunc((nowSec - bk.ts) / 3600)}h ago · ${bkn} ${bkn === '1' ? 'copy' : 'copies'} · ${bk.free === '' ? '?' : bk.free} free`;
  const mbk = manualBackupStatus(ctx);
  const mbkText =
    mbk === null
      ? 'manual none'
      : `manual ${Math.trunc((nowSec - mbk.ts) / 86400)}d ago`;

  // check-details.sh:111-126 — machine values
  const mi = memInfo();
  const memUsed = `${mi.usedMb}/${mi.totalMb}MB`;
  const free = parseFree(await freeText(ctx));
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
  const sl = sm.attrs.get('Remaining_Lifetime_Perc');
  const sdt = sm.attrs.get('Temperature_Celsius');
  const sw = sm.attrs.get('Host_Writes_32MiB');
  const se = sm.attrs.get('Total_Erase_Count');
  const sb = sm.attrs.get('Initial_Bad_Block_Count') ?? '0';
  const sf =
    (sm.attrs.has('Program_Fail_Cnt_Total')
      ? awkNum(sm.attrs.get('Program_Fail_Cnt_Total') ?? '')
      : 0) +
    (sm.attrs.has('Erase_Fail_Count_Total')
      ? awkNum(sm.attrs.get('Erase_Fail_Count_Total') ?? '')
      : 0);
  const sr = sm.attrs.get('Reallocated_Event_Count') ?? '0';
  const du = parseDu(await duText(ctx))
    .map(
      (d) =>
        `${d.path} ${d.size >= 1024 ? `${fmtF(d.size / 1024, 1)}G` : `${d.size}M`}`,
    )
    .join(' · ');
  const tempv = parseSensorsCore0(await sensorsText(ctx));
  const thr = throttleCount();

  // check-details.sh:129-175 — the report verbatim
  io.out.write(
    `== ${hostname()} ${localHm(ctx.nowMs ?? Date.now())} · ${wl} == ${lvl}\n\n`,
  );
  io.out.write(`DOH · ${fmt(total)} req · ${pct} ok\n`);
  lw = 6;
  row('Speed', `${speed} · last ${last}`);
  if (err !== '') {
    row('Errors', err);
  }
  if (cl.length > 0) {
    await ipl(cl);
  } else {
    io.out.write('  no clients\n');
  }
  io.out.write('\n');
  io.out.write(
    `DOT · ${dotn} ${pl(dotn, 'conn', 'conns')} · ${dotOpenN} active${dotblk > 0 ? ` · ${dotblk} blocked` : ''}\n`,
  );
  if (dotips.length > 0) {
    await ipl(dotips);
  }
  io.out.write('\n');
  io.out.write(`DNS · today · ${kfmt(phq)} q · blocked ${phpct}\n`);
  io.out.write(
    `VPN · ${wgn} ${pl(wgn, 'peer', 'peers')} · ${wgact} active · ${wgago}\n\n`,
  );
  io.out.write(`OTHER · ${oreq} req · ${onip} ${pl(onip, 'IP', 'IPs')}\n`);
  lw = 6;
  if (ost !== '') {
    row('Status', ost);
  }
  for (const { n, v } of opl) {
    // check-details.sh:146 — %6s of the count, %s of the uri's first field
    io.out.write(
      `  ${padLeft(String(n), 6)} · ${v.trim().split(/\s+/)[0] ?? ''}\n`,
    );
  }
  if (otl.length > 0) {
    await ipl(otl);
  }
  io.out.write('\n');
  io.out.write(`SECURITY · limits ${lim} · dropped ${drp} · files ${fs}\n`);
  if (rl.ip + rl.user > 0) {
    for (const e of rl.entries) {
      io.out.write(
        `  ${padLeft(e.value, 6)} · ${e.key === 'ip' ? 'per-IP limit' : e.key}\n`,
      );
    }
  }
  for (const { n, v } of drop) {
    const f = v.split(/\s+/);
    io.out.write(
      `  ${padLeft(String(n), 6)} · ${f[0] ?? ''} ${f[1] ?? ''} ${f[2] ?? ''}\n`,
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
      // awk $1=""; sub(/^ /,"") rebuilds $0 with single OFS — the path is
      // fields 2+ joined by single spaces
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
  const wcrt = firstWildcardCrt(ctx);
  row(
    'Cert',
    `${await certDays(ctx, wcrt, nowSec)} left · DoT ${await certDays(ctx, join(ctx.dnsdistTlsDir, 'wildcard.crt'), nowSec)}`,
  );
  const gravity = await gravityStatus(ctx, nowSec);
  row('Lists', gravity.text);
  io.out.write('\n');
  io.out.write('MACHINE\n');
  lw = 10;
  row(
    'Memory',
    `${memUsed} · swap ${Number.isNaN(free.swapUsed) ? 0 : free.swapUsed}MB`,
  );
  row('Top', topm.length === 0 ? '-' : topm.join(' · '));
  row(
    'Pressure',
    `cpu ${psi('cpu')} · mem ${psi('memory')} · io ${psi('io')}%`,
  );
  if (smText !== '') {
    row('SSD', `${sl ?? '-'}% life · ${sdt ?? '-'}°C`);
    row(
      'SSD wear',
      `${sw === undefined ? '-' : fmtF((awkNum(sw) * 32) / 1024, 0)}GiB written · ${se ?? '-'} erases`,
    );
    row('SSD errors', `bad ${sb} · fails ${sf} · realloc ${sr}`);
  }
  const dfs = dfUsedSize(await dfText(ctx, ['-BG', '--output=used,size', '/']));
  row('Disk', `${dfs.used}/${dfs.size}GB`);
  row('Largest', du === '' ? '-' : du);
  row('Temp', `${tempv ?? '?'}°C · throttled ${thr}`);
  return 0;
};

if (isMainModule(import.meta.url)) {
  await runEntry({ main, needsRoot: true });
}
